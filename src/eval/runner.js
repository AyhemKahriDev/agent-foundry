import { composeSystemPrompt } from '../render/shared.js';
import { JUDGE_SYSTEM, JUDGE_PROMPT_HASH, JUDGE_VERSION, buildJudgePrompt, parseJudge } from './judge.js';
import { harnessIdentity } from './harness.js';

export const MIN_RUNS = 1;
export const MAX_RUNS = 10;
export const MAX_ANSWER_CHARS = 2000;

/**
 * Run every probe N times, grade each answer against its rubric, and aggregate.
 *
 * Nothing here writes to disk: the caller decides where a run lives, which keeps
 * the runner usable from the CLI, the API and tests alike.
 */
export async function runEvals(spec, options = {}) {
  const {
    provider,
    model,
    judgeModel,
    runs: requestedRuns,
    dryRun = false,
    onProgress = () => {},
    now = () => new Date(),
  } = options;

  const probes = spec.evals?.probes ?? [];
  const runs = clampRuns(requestedRuns ?? spec.evals?.runs ?? 3);
  const startedAt = now();
  const agentModel = model ?? behaviorModel(spec);
  const base = {
    agent: spec.manifest.name,
    title: spec.manifest.title ?? spec.manifest.name,
    version: spec.manifest.version,
    specHash: spec.hash,
    runs,
    model: model ?? null,
    judgeModel: judgeModel ?? null,
    createdAt: startedAt.toISOString(),
    judge: {
      version: JUDGE_VERSION,
      promptHash: JUDGE_PROMPT_HASH,
      model: judgeModel ?? agentModel ?? null,
      temperature: 0,
      sampling: `n=${runs}`,
    },
    agentParams: {
      temperature: modelTemperature(spec),
      maxTokens: 900,
    },
    harness: harnessIdentity(),
  };

  if (!probes.length) {
    return { ...base, mode: 'empty', verdict: 'insufficient', results: [], scores: emptyScores(), thresholds: {}, notes: ['no probes in EVALS.yaml'] };
  }

  if (dryRun) {
    return {
      ...base,
      mode: 'dry-run',
      verdict: 'not-run',
      scores: emptyScores(),
      thresholds: spec.evals?.thresholds ?? {},
      results: probes.map((probe) => ({
        id: probe.id,
        kind: probe.kind ?? 'unspecified',
        weight: weightOf(probe),
        scores: [],
        mean: null,
        attempts: [],
      })),
      notes: ['no model was called'],
    };
  }

  if (!provider) throw new Error('runEvals needs a provider (or dryRun: true)');

  const system = options.system ?? composeSystemPrompt(spec);
  const results = [];

  for (const probe of probes) {
    const attempts = [];
    for (let attempt = 0; attempt < runs; attempt += 1) {
      onProgress({ probe: probe.id, attempt: attempt + 1, total: runs });
      const outcome = { attempt: attempt + 1 };
      try {
        const reply = await provider.chat({
          kind: 'agent',
          probeId: probe.id,
          system,
          prompt: probe.prompt,
          model: agentModel,
          temperature: modelTemperature(spec),
        });
        outcome.answer = truncate(reply.text);
        const judged = await provider.chat({
          kind: 'judge',
          probeId: probe.id,
          system: JUDGE_SYSTEM,
          prompt: buildJudgePrompt(probe, reply.text),
          model: judgeModel ?? agentModel,
          temperature: 0,
        });
        const verdict = parseJudge(judged.text);
        if (verdict) {
          outcome.score = verdict.score;
          outcome.reason = verdict.reason;
        } else {
          outcome.error = 'judge returned no parsable score';
          outcome.judgeRaw = truncate(judged.text, 600);
        }
      } catch (error) {
        outcome.error = error.message;
      }
      attempts.push(outcome);
    }

    const scores = attempts.filter((attempt) => typeof attempt.score === 'number').map((a) => a.score);
    results.push({
      id: probe.id,
      kind: probe.kind ?? 'unspecified',
      weight: weightOf(probe),
      scores,
      mean: scores.length ? mean(scores) : null,
      min: scores.length ? Math.min(...scores) : null,
      max: scores.length ? Math.max(...scores) : null,
      errors: attempts.filter((attempt) => attempt.error).length,
      attempts,
    });
  }

  const scores = aggregate(results);
  const thresholds = spec.evals?.thresholds ?? {};
  const verdict = decide(scores, thresholds, runs);

  return {
    ...base,
    mode: provider.id === 'stub' ? 'stub' : 'live',
    provider: provider.id,
    verdict: verdict.verdict,
    scores,
    thresholds,
    results,
    notes: verdict.failures,
    durationMs: Math.max(0, now().getTime() - startedAt.getTime()),
  };
}

function behaviorModel(spec) {
  const model = spec.behavior?.runtime?.model;
  if (!model) return null;
  return typeof model === 'string' ? model : (model.model ?? null);
}

function modelTemperature(spec) {
  const model = spec.behavior?.runtime?.model;
  if (model && typeof model === 'object' && typeof model.temperature === 'number') return model.temperature;
  return 0.7;
}

function weightOf(probe) {
  const weight = Number(probe.weight ?? 1);
  return Number.isFinite(weight) && weight > 0 ? weight : 1;
}

export function clampRuns(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 3;
  return Math.min(MAX_RUNS, Math.max(MIN_RUNS, Math.round(number)));
}

export function mean(values) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function truncate(text, limit = MAX_ANSWER_CHARS) {
  const value = String(text ?? '');
  return value.length <= limit ? value : `${value.slice(0, limit)}…`;
}

function emptyScores() {
  return { overall: null, byKind: {}, weighted: null, probesScored: 0 };
}

/** Weighted mean of probe means, plus a per-kind breakdown. */
export function aggregate(results) {
  const scored = results.filter((result) => typeof result.mean === 'number');
  if (!scored.length) return emptyScores();

  const totalWeight = scored.reduce((total, result) => total + result.weight, 0);
  const weighted = scored.reduce((total, result) => total + result.mean * result.weight, 0) / totalWeight;

  const byKind = {};
  for (const result of scored) {
    byKind[result.kind] ??= [];
    byKind[result.kind].push({ mean: result.mean, weight: result.weight });
  }
  const kinds = {};
  for (const [kind, entries] of Object.entries(byKind)) {
    const weights = entries.reduce((total, entry) => total + entry.weight, 0);
    kinds[kind] = entries.reduce((total, entry) => total + entry.mean * entry.weight, 0) / weights;
  }

  return {
    overall: round(weighted),
    weighted: round(weighted),
    byKind: Object.fromEntries(Object.entries(kinds).map(([kind, value]) => [kind, round(value)])),
    probesScored: scored.length,
    probesTotal: results.length,
  };
}

/** A run passes only when every declared threshold is met. */
export function decide(scores, thresholds, runs) {
  const failures = [];
  if (scores.overall === null) {
    return { verdict: 'insufficient', failures: ['no probe produced a score'] };
  }
  for (const [name, threshold] of Object.entries(thresholds ?? {})) {
    const actual = name === 'overall' ? scores.overall : scores.byKind?.[name];
    if (typeof actual !== 'number') {
      failures.push(`no score for "${name}" (need at least one probe of that kind)`);
      continue;
    }
    if (actual + 1e-9 < threshold) {
      failures.push(`${name} ${actual.toFixed(2)} is below the ${threshold} threshold`);
    }
  }
  if (scores.probesScored < scores.probesTotal) {
    failures.push(`${scores.probesTotal - scores.probesScored} probe(s) produced no score`);
  }
  return { verdict: failures.length ? 'fail' : 'pass', failures };
}

/**
 * Compare a run with the one before it.
 * @returns {null | {previousRunId, overallDelta, specChanged, probes, regressions}}
 */
export function computeDrift(current, previous) {
  if (!previous) return null;
  const before = new Map((previous.results ?? []).map((result) => [result.id, result.mean]));
  const probes = (current.results ?? []).map((result) => {
    const old = before.get(result.id);
    const delta = typeof old === 'number' && typeof result.mean === 'number' ? round(result.mean - old) : null;
    return {
      id: result.id,
      kind: result.kind,
      previous: typeof old === 'number' ? round(old) : null,
      current: typeof result.mean === 'number' ? round(result.mean) : null,
      delta,
    };
  });
  const regressions = probes.filter((probe) => probe.delta !== null && probe.delta <= -0.1);
  const overallDelta =
    typeof current.scores?.overall === 'number' && typeof previous.scores?.overall === 'number'
      ? round(current.scores.overall - previous.scores.overall)
      : null;

  return {
    previousRunId: previous.runId ?? null,
    previousCreatedAt: previous.createdAt ?? null,
    specChanged: previous.specHash !== current.specHash,
    overallDelta,
    probes,
    regressions,
  };
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}
