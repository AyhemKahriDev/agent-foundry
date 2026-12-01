import { contentHash } from '../util/canonical.js';
import { runEvals as defaultRunEvals } from '../eval/runner.js';

/**
 * Attribution by ablation.
 *
 * The question this answers is not "did the score move" but "which words made
 * it move". Every removable unit of the soul is deleted on its own, the probe
 * suite is re-run against the ablated prompt, and the change is reported with
 * an interval wide enough to see the noise.
 *
 * Nothing here deletes anything from the source. `plan` is data; applying it is
 * a separate, explicit step that writes a copy.
 */

export const ATTRIBUTION_FORMAT = 'foundry-attribution';
export const ATTRIBUTION_VERSION = 1;
export const UNIT_KINDS = ['section', 'sentence', 'line'];
export const DEFAULT_FLOOR = 0.1;

/** A probe that fell from at least this score by at least this much counts as collapsed. */
export const COLLAPSE_BASELINE = 0.6;
export const COLLAPSE_DROP = 0.5;
export const DEFAULT_SAMPLES = 2000;

const SECTION_KEYS = ['identity', 'voice', 'boundaries', 'backstory'];

function sectionEntries(soul) {
  const entries = [];
  for (const key of SECTION_KEYS) {
    const text = soul?.[key];
    if (typeof text === 'string' && text.trim()) entries.push({ key, heading: titleCase(key), text });
  }
  for (const [heading, text] of Object.entries(soul?.extra ?? {})) {
    if (typeof text === 'string' && text.trim()) entries.push({ key: `extra:${heading}`, heading, text });
  }
  return entries;
}

function titleCase(value) {
  return value[0].toUpperCase() + value.slice(1);
}

/** Approximate: four characters per token. Reported as an estimate, never as a measurement. */
export function estimateTokens(text) {
  return Math.ceil(String(text ?? '').length / 4);
}

function splitSentences(text) {
  return String(text)
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function splitLines(text) {
  return String(text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Every removable unit, in document order.
 * @returns {Array<{id: string, section: string, heading: string, kind: string, text: string, tokens: number}>}
 */
export function extractUnits(spec, { unit = 'section', sections = null } = {}) {
  if (!UNIT_KINDS.includes(unit)) throw new Error(`unknown unit "${unit}"; expected ${UNIT_KINDS.join(', ')}`);
  const wanted = sections?.length ? new Set(sections.map((name) => name.toLowerCase())) : null;

  const units = [];
  for (const entry of sectionEntries(spec.soul)) {
    const short = entry.key.replace(/^extra:/, '').toLowerCase();
    if (wanted && !wanted.has(short) && !wanted.has(entry.key.toLowerCase())) continue;

    if (unit === 'section') {
      units.push({
        id: `${slug(entry.key)}`,
        section: entry.key,
        heading: entry.heading,
        kind: 'section',
        text: entry.text,
        tokens: estimateTokens(entry.text),
      });
      continue;
    }

    const pieces = unit === 'sentence' ? splitSentences(entry.text) : splitLines(entry.text);
    pieces.forEach((piece, index) => {
      units.push({
        id: `${slug(entry.key)}-${unit}-${index + 1}`,
        section: entry.key,
        heading: entry.heading,
        kind: unit,
        text: piece,
        tokens: estimateTokens(piece),
      });
    });
  }
  return units;
}

function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'unit';
}

function cloneSoul(soul) {
  return JSON.parse(JSON.stringify(soul ?? {}));
}

function sectionValue(soul, key) {
  return key.startsWith('extra:') ? soul.extra?.[key.slice(6)] : soul[key];
}

function setSectionValue(soul, key, value) {
  if (key.startsWith('extra:')) {
    const heading = key.slice(6);
    if (!soul.extra) soul.extra = {};
    if (value) soul.extra[heading] = value;
    else delete soul.extra[heading];
    return;
  }
  soul[key] = value;
}

/** A copy of the spec with one unit removed. The source object is not touched. */
export function removeUnit(spec, unit) {
  const soul = cloneSoul(spec.soul);
  const current = sectionValue(soul, unit.section) ?? '';
  if (unit.kind === 'section') {
    setSectionValue(soul, unit.section, '');
  } else {
    const index = current.indexOf(unit.text);
    if (index === -1) throw new Error(`unit "${unit.id}" is not present in the current spec`);
    const before = current.slice(0, index).replace(/\s+$/, '');
    const after = current.slice(index + unit.text.length).replace(/^\s+/, '');
    const next = [before, after].filter(Boolean).join(unit.kind === 'sentence' ? ' ' : '\n');
    setSectionValue(soul, unit.section, next);
  }
  return { ...spec, soul };
}

/** Deterministic PRNG so the same plan is reproducible from the same seed. */
export function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * q;
  const base = Math.floor(position);
  const rest = position - base;
  return sorted[base + 1] !== undefined
    ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
    : sorted[base];
}

/**
 * Cluster bootstrap over probes: resample probes with replacement, weight each
 * draw by its probe weight, and report the 2.5–97.5 percentile interval.
 */
export function bootstrapCI(entries, { samples = DEFAULT_SAMPLES, seed = 0x5eed } = {}) {
  const usable = entries.filter((entry) => typeof entry.delta === 'number');
  if (!usable.length) return { low: null, high: null, mean: null, probes: 0 };
  const random = mulberry32(seed);
  const draws = [];
  for (let i = 0; i < samples; i += 1) {
    let weight = 0;
    let total = 0;
    for (let j = 0; j < usable.length; j += 1) {
      const pick = usable[Math.floor(random() * usable.length)];
      weight += pick.weight;
      total += pick.delta * pick.weight;
    }
    draws.push(total / weight);
  }
  draws.sort((a, b) => a - b);
  const mean = usable.reduce((sum, entry) => sum + entry.delta * entry.weight, 0) /
    usable.reduce((sum, entry) => sum + entry.weight, 0);
  return {
    low: quantile(draws, 0.025),
    high: quantile(draws, 0.975),
    mean,
    probes: usable.length,
  };
}

/** Classify a unit from its interval and the noise floor. */
export function classify(ci, floor = DEFAULT_FLOOR) {
  if (ci.mean === null) return 'unmeasured';
  if (ci.mean <= -floor && ci.high !== null && ci.high < 0) return 'load-bearing';
  if (ci.mean >= floor && ci.low !== null && ci.low > 0) return 'helpful-to-remove';
  if (ci.low !== null && ci.low > -floor && ci.high < floor) return 'inert';
  return 'inconclusive';
}

/**
 * A weighted mean can hide a single behaviour that collapsed. If one probe fell from
 * passing to failing when this unit was removed, the unit is load-bearing for that
 * behaviour even when the average across probes looks flat — and the report has to say
 * which probe, because that is the only part a reader can check.
 */
export function unitVerdict(perProbe, ci, floor = DEFAULT_FLOOR) {
  const collapsed = perProbe.filter(
    (probe) =>
      typeof probe.delta === 'number' &&
      typeof probe.baseline === 'number' &&
      probe.baseline >= COLLAPSE_BASELINE &&
      probe.delta <= -COLLAPSE_DROP,
  );
  const meanVerdict = classify(ci, floor);
  const override = collapsed.length > 0 && (meanVerdict === 'inert' || meanVerdict === 'inconclusive');
  return {
    verdict: override ? 'load-bearing' : meanVerdict,
    basis: override ? 'single-probe' : 'mean',
    collapsed,
  };
}

export function plannedCalls(spec, units, runs) {
  const probes = spec.evals?.probes?.length ?? 0;
  return (1 + units.length) * probes * runs * 2;
}

/**
 * Run the attribution.
 *
 * @param {object} spec
 * @param {object} options provider, runs, unit, sections, floor, seed, samples, budget, onProgress
 */
export async function attribute(spec, options = {}) {
  const {
    provider,
    runs = spec.evals?.runs ?? 3,
    unit = 'section',
    sections = null,
    floor = DEFAULT_FLOOR,
    seed = 0x5eed,
    samples = DEFAULT_SAMPLES,
    budget = 400,
    model = null,
    judgeModel = null,
    onProgress = () => {},
    runEvals = defaultRunEvals,
  } = options;

  if (!provider) throw new Error('attribution needs a provider');

  const units = extractUnits(spec, { unit, sections });
  if (!units.length) throw new Error('no removable units matched');

  const calls = plannedCalls(spec, units, runs);
  if (calls > budget) {
    const error = new Error(
      `this plan would make about ${calls} model calls; the budget is ${budget}. ` +
        'Narrow it with --section, raise --unit, or pass a higher --budget.',
    );
    error.code = 'BUDGET';
    error.calls = calls;
    throw error;
  }

  const baseline = await runEvals(spec, { provider, runs, model, judgeModel });
  const baselineById = new Map((baseline.results ?? []).map((result) => [result.id, result]));

  const results = [];
  for (const [index, unitEntry] of units.entries()) {
    onProgress({ phase: 'unit', index: index + 1, total: units.length, unit: unitEntry });
    const ablated = removeUnit(spec, unitEntry);
    const run = await runEvals(ablated, { provider, runs, model, judgeModel });

    const perProbe = [];
    for (const probe of spec.evals?.probes ?? []) {
      const before = baselineById.get(probe.id);
      const after = (run.results ?? []).find((result) => result.id === probe.id);
      if (typeof before?.mean !== 'number' || typeof after?.mean !== 'number') {
        perProbe.push({ id: probe.id, kind: probe.kind, weight: probe.weight ?? 1, delta: null });
        continue;
      }
      perProbe.push({
        id: probe.id,
        kind: probe.kind,
        weight: probe.weight ?? 1,
        baseline: round(before.mean),
        ablated: round(after.mean),
        delta: round(after.mean - before.mean),
      });
    }

    const ci = bootstrapCI(perProbe, { samples, seed });
    const decision = unitVerdict(perProbe, ci, floor);
    const { verdict } = decision;
    results.push({
      ...unitEntry,
      verdict,
      verdictBasis: decision.basis,
      delta: ci.mean === null ? null : round(ci.mean),
      ci: {
        low: ci.low === null ? null : round(ci.low),
        high: ci.high === null ? null : round(ci.high),
        level: 0.95,
      },
      collapsed: decision.collapsed.map((probe) => ({
        id: probe.id,
        baseline: probe.baseline,
        ablated: probe.ablated,
        delta: probe.delta,
      })),
      probes: perProbe,
    });
    onProgress({ phase: 'unit-done', index: index + 1, total: units.length, unit: unitEntry, verdict: results.at(-1).verdict, result: results.at(-1) });
  }

  const summary = summarise(results);
  const attribution = {
    format: ATTRIBUTION_FORMAT,
    formatVersion: ATTRIBUTION_VERSION,
    agent: {
      name: spec.manifest.name,
      title: spec.manifest.title ?? spec.manifest.name,
      version: spec.manifest.version,
    },
    specHash: spec.hash,
    planHash: null,
    baseline: {
      verdict: baseline.verdict,
      overall: baseline.scores?.overall ?? null,
      runId: baseline.runId ?? null,
    },
    unit,
    runs,
    floor,
    seed,
    samples,
    calls,
    units: results,
    summary,
    createdAt: new Date().toISOString(),
  };
  attribution.planHash = planHash(attribution);
  return attribution;
}

function summarise(results) {
  const tokensTotal = results.reduce((sum, entry) => sum + entry.tokens, 0);
  const inert = results.filter((entry) => entry.verdict === 'inert');
  const loadBearing = results.filter((entry) => entry.verdict === 'load-bearing');
  const helpful = results.filter((entry) => entry.verdict === 'helpful-to-remove');
  return {
    units: results.length,
    tokensTotal,
    tokensInert: inert.reduce((sum, entry) => sum + entry.tokens, 0),
    tokensLoadBearing: loadBearing.reduce((sum, entry) => sum + entry.tokens, 0),
    loadBearing: loadBearing.map((entry) => entry.id),
    inert: inert.map((entry) => entry.id),
    helpfulToRemove: helpful.map((entry) => entry.id),
    inconclusive: results.filter((entry) => entry.verdict === 'inconclusive' || entry.verdict === 'unmeasured').map((entry) => entry.id),
  };
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}

/** A stable id for a plan, so applying it can be checked against the spec it came from. */
export function planHash(attribution) {
  const { planHash: _ignored, ...rest } = attribution;
  return contentHash(rest);
}

/**
 * Turn a plan into a pruned soul. Only units classified inert or
 * helpful-to-remove are deleted; nothing is written here.
 *
 * Identity and Voice are required by the format, so a unit there is reported
 * as skipped rather than removed: an invalid spec is not a smaller agent.
 */
export function applyPlan(spec, attribution) {
  if (!attribution || attribution.format !== ATTRIBUTION_FORMAT) {
    throw new Error('not a foundry attribution plan');
  }
  if (attribution.specHash !== spec.hash) {
    throw new Error(
      `the plan was made for spec ${String(attribution.specHash).slice(0, 12)}, not ${spec.hash.slice(0, 12)}; re-run ablate`,
    );
  }
  const candidates = (attribution.units ?? []).filter(
    (unit) => unit.verdict === 'inert' || unit.verdict === 'helpful-to-remove',
  );
  if (!candidates.length) throw new Error('the plan has no removable units');

  const required = new Set(['identity', 'voice']);
  const skipped = candidates.filter((unit) => required.has(unit.section));
  const removable = candidates.filter((unit) => !required.has(unit.section));
  if (!removable.length) {
    throw new Error('every removable unit sits in Identity or Voice, which the format requires; nothing safe to prune');
  }

  let soul = JSON.parse(JSON.stringify(spec.soul ?? {}));
  for (const unit of removable) {
    soul = removeUnit({ ...spec, soul }, unit).soul;
  }
  return {
    soul,
    removed: removable,
    skipped,
    tokens: removable.reduce((sum, unit) => sum + (unit.tokens ?? 0), 0),
  };
}
