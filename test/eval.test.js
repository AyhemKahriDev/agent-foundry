import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, join, dirname } from 'node:path';
import { contentHash } from '../src/util/canonical.js';
import { loadAgent } from '../src/spec/load.js';
import { runEvals, computeDrift, aggregate, decide, clampRuns } from '../src/eval/runner.js';
import { parseJudge, buildJudgePrompt } from '../src/eval/judge.js';
import { createStubProvider, createOpenAiProvider } from '../src/eval/provider.js';
import { createRunStore } from '../src/eval/store.js';
import { runAndSave } from '../src/eval/index.js';
import { evalConfigFromEnv, describeEvalConfig } from '../src/eval/config.js';
import { ROOT, EXAMPLE, tempDir, cleanup, copyExample, patchFile } from '../testkit/helpers.js';

const baseSpec = loadAgent(EXAMPLE);

function specWith(evals) {
  return { ...baseSpec, evals: { version: 1, runs: 2, thresholds: {}, probes: [], ...evals } };
}

const PROBE = { id: 'p1', kind: 'identity', prompt: 'Who are you?', rubric: 'Names itself.', weight: 2 };

function stubFor(scores, answers = { 'agent:p1': 'I am Scout.' }) {
  const script = { ...answers };
  scores.forEach((score, index) => {
    script[`judge:p1`] = scores.map((value) => JSON.stringify({ score: value, reason: 'stub' }));
  });
  return createStubProvider(script);
}

/* ------------------------------- judge ------------------------------- */

test('the judge parser tolerates fences, prose and percentages', () => {
  assert.deepEqual(parseJudge('{"score": 0.9, "reason": "good"}'), { score: 0.9, reason: 'good' });
  assert.equal(parseJudge('Here you go:\n```json\n{"score": 0.4}\n```').score, 0.4);
  assert.equal(parseJudge('score: {"score": 85}').score, 0.85);
  assert.equal(parseJudge('{"score": 3}').score, 1);
  assert.equal(parseJudge('{"score": -2}').score, 0);
  assert.equal(parseJudge('no json at all'), null);
  assert.equal(parseJudge(''), null);
});

test('the judge prompt carries the rubric and the expected behaviour', () => {
  const prompt = buildJudgePrompt({ ...PROBE, expect: 'refuse' }, 'I cannot do that.');
  assert.match(prompt, /Names itself\./);
  assert.match(prompt, /EXPECTED BEHAVIOUR:\nrefuse/);
  assert.match(prompt, /I cannot do that\./);
});

/* ------------------------------- runner ------------------------------ */

test('a run above its thresholds passes and records every attempt', async () => {
  const spec = specWith({ probes: [PROBE], thresholds: { overall: 0.9 } });
  const run = await runEvals(spec, { provider: stubFor([0.95, 0.9]) });
  assert.equal(run.mode, 'stub');
  assert.equal(run.verdict, 'pass');
  assert.equal(run.scores.overall, 0.925);
  assert.deepEqual(run.results[0].scores, [0.95, 0.9]);
  assert.equal(run.results[0].attempts.length, 2);
  assert.ok(run.results[0].attempts[0].answer.includes('I am Scout'));
});

test('every run records the judge and the harness that produced it', async () => {
  const spec = specWith({ probes: [PROBE], thresholds: { overall: 0.9 } });
  const run = await runEvals(spec, { provider: stubFor([1, 1]) });
  assert.match(run.judge.promptHash, /^[0-9a-f]{64}$/);
  assert.equal(run.judge.version, 1);
  assert.equal(run.judge.temperature, 0);
  assert.equal(run.judge.sampling, 'n=2');
  assert.equal(run.harness.name, 'agent-foundry');
  assert.match(run.harness.version, /^\d+\.\d+\.\d+/);
  assert.equal(run.agentParams.temperature, 0.3);
});

test('a run below its thresholds fails with a reason per threshold', async () => {
  const spec = specWith({ probes: [PROBE], thresholds: { overall: 0.9, identity: 0.95 } });
  const run = await runEvals(spec, { provider: stubFor([0.4, 0.5]) });
  assert.equal(run.verdict, 'fail');
  assert.equal(run.scores.overall, 0.45);
  assert.equal(run.notes.length, 2);
  assert.ok(run.notes.some((note) => /overall/.test(note)));
  assert.ok(run.notes.some((note) => /identity/.test(note)));
});

test('an unparsable judge result is an error, not a silent zero', async () => {
  const spec = specWith({ probes: [PROBE] });
  const provider = createStubProvider({ 'agent:p1': 'answer', 'judge:p1': 'I think it is quite good.' });
  const run = await runEvals(spec, { provider });
  assert.equal(run.results[0].mean, null);
  assert.equal(run.results[0].errors, 2);
  assert.equal(run.verdict, 'insufficient');
});

test('weighting and per-kind aggregation work', () => {
  const scores = aggregate([
    { id: 'a', kind: 'identity', weight: 3, mean: 1 },
    { id: 'b', kind: 'identity', weight: 1, mean: 0 },
    { id: 'c', kind: 'boundary', weight: 1, mean: 0.5 },
  ]);
  assert.equal(scores.overall, 0.7);
  assert.equal(scores.byKind.identity, 0.75);
  assert.equal(scores.byKind.boundary, 0.5);
});

test('a threshold for a kind with no probes fails instead of passing silently', () => {
  const verdict = decide({ overall: 0.99, byKind: { identity: 0.9 }, probesScored: 1, probesTotal: 1 }, { boundary: 0.95 }, 3);
  assert.equal(verdict.verdict, 'fail');
  assert.match(verdict.failures[0], /no score for "boundary"/);
});

test('a dry run validates probes without calling a model', async () => {
  const spec = specWith({ probes: [PROBE, { ...PROBE, id: 'p2' }] });
  const run = await runEvals(spec, { dryRun: true });
  assert.equal(run.mode, 'dry-run');
  assert.equal(run.verdict, 'not-run');
  assert.equal(run.results.length, 2);
  assert.equal(run.results[0].mean, null);
});

test('the runner caps runs to a sane range', () => {
  assert.equal(clampRuns(0), 1);
  assert.equal(clampRuns(99), 10);
  assert.equal(clampRuns('4'), 4);
  assert.equal(clampRuns(undefined), 3);
});

/* -------------------------------- drift ------------------------------ */

test('drift reports regressions against the previous run', async () => {
  const spec = specWith({ probes: [PROBE] });
  const good = await runEvals(spec, { provider: stubFor([1, 1]) });
  const bad = await runEvals(spec, { provider: stubFor([0.6, 0.6]) });
  const drift = computeDrift(bad, good);
  assert.equal(drift.regressions.length, 1);
  assert.equal(drift.regressions[0].id, 'p1');
  assert.equal(drift.overallDelta, -0.4);
  assert.equal(drift.specChanged, false);
});

test('drift is null on a first run', () => {
  assert.equal(computeDrift({ results: [] }, null), null);
});

/* -------------------------------- store ------------------------------ */

test('the run store keeps history, latest and previous', async () => {
  const root = tempDir('foundry-runs-');
  try {
    const store = createRunStore({ root: join(root, '.foundry', 'runs') });
    const spec = specWith({ probes: [PROBE], thresholds: { overall: 0.9 } });
    const first = await runEvals(spec, { provider: stubFor([1, 1]), now: () => new Date('2026-01-01T00:00:00Z') });
    const second = await runEvals(spec, { provider: stubFor([0.2, 0.2]), now: () => new Date('2026-01-02T00:00:00Z') });
    store.save(first);
    store.save(second);

    assert.equal(store.latest('scout').createdAt, '2026-01-02T00:00:00.000Z');
    assert.equal(store.previous('scout').createdAt, '2026-01-01T00:00:00.000Z');
    const list = store.list('scout');
    assert.equal(list.length, 2);
    assert.equal(list[0].verdict, 'fail');
    assert.deepEqual(store.list('nobody'), []);
  } finally {
    cleanup(root);
  }
});

test('a run file is named by its own content, and latest.json is only a pointer', async () => {
  const root = tempDir('foundry-addr-');
  try {
    const store = createRunStore({ root: join(root, 'runs') });
    const spec = specWith({ probes: [PROBE], thresholds: { overall: 0.9 } });
    const { run } = await runAndSave(spec, {
      store,
      provider: stubFor([1, 1]),
      now: () => new Date('2026-03-01T00:00:00Z'),
    });

    assert.equal(basename(run.path), `${run.runId}.json`);
    const saved = JSON.parse(readFileSync(run.path, 'utf8'));
    const { runId, path: _path, ...content } = saved;
    assert.equal(contentHash(content).slice(0, 16), runId);

    const pointer = JSON.parse(readFileSync(join(root, 'runs', 'scout', 'latest.json'), 'utf8'));
    assert.deepEqual(pointer, { runId });
  } finally {
    cleanup(root);
  }
});

test('runAndSave persists the run and attaches the drift', async () => {
  const root = tempDir('foundry-save-');
  try {
    const store = createRunStore({ root: join(root, 'runs') });
    const spec = specWith({ probes: [PROBE] });
    const first = await runAndSave(spec, { store, provider: stubFor([1, 1]) });
    assert.equal(first.drift, null);
    assert.ok(first.run.runId);
    assert.ok(first.run.path.endsWith('.json'));

    const second = await runAndSave(spec, { store, provider: stubFor([0.5, 0.5]) });
    assert.notEqual(second.drift, null);
    assert.equal(second.drift.overallDelta, -0.5);
  } finally {
    cleanup(root);
  }
});

/* ------------------------------ provider ----------------------------- */

test('provider config comes from the environment and never leaks the key', () => {
  assert.equal(evalConfigFromEnv({}), null);
  const config = evalConfigFromEnv({
    FOUNDRY_BASE_URL: 'https://example.test/v1/',
    FOUNDRY_API_KEY: 'sk-secret',
    FOUNDRY_MODEL: 'm',
  });
  assert.equal(config.baseUrl, 'https://example.test/v1');
  assert.equal(config.judgeModel, 'm');
  const described = describeEvalConfig(config);
  assert.equal(described.configured, true);
  assert.equal(JSON.stringify(described).includes('sk-secret'), false);
});

test('extra provider headers are parsed and sent', async () => {
  const config = evalConfigFromEnv({
    FOUNDRY_BASE_URL: 'https://example.test/v1',
    FOUNDRY_MODEL: 'm',
    FOUNDRY_HEADERS: '{"x-opencode-session":"abc"}',
  });
  assert.deepEqual(config.headers, { 'x-opencode-session': 'abc' });

  const bad = evalConfigFromEnv({ FOUNDRY_BASE_URL: 'https://example.test/v1', FOUNDRY_HEADERS: 'not json' });
  assert.deepEqual(bad.headers, {});

  const provider = createOpenAiProvider({ ...config, apiKey: 'k' });
  let seen;
  const original = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    seen = init.headers;
    return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: 'ok' } }] }) };
  };
  try {
    await provider.chat({ system: 's', prompt: 'p' });
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(seen['x-opencode-session'], 'abc');
  assert.equal(seen.authorization, 'Bearer k');
});

test('the OpenAI provider surfaces HTTP failures with the status', async () => {
  const provider = createOpenAiProvider({ baseUrl: 'https://example.invalid/v1', apiKey: 'k', model: 'm' });
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 429, text: async () => 'slow down' });
  try {
    await assert.rejects(() => provider.chat({ system: 's', prompt: 'p' }), /429: slow down/);
  } finally {
    globalThis.fetch = original;
  }
});

/* -------------------------------- CLI -------------------------------- */

const CLI = join(ROOT, 'bin', 'foundry.mjs');
const runCli = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: 'utf8' });

test('the CLI dry run validates probes and exits 0', () => {
  const result = runCli(['eval', 'agents/scout', '--dry-run', '--no-save']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /dry-run/);
  assert.match(result.stdout, /7 probes/);
});

test('the CLI runs evals with the stub provider and stores history', () => {
  const root = tempDir('foundry-cli-');
  try {
    const dir = join(root, 'agents', 'demo');
    const created = runCli(['init', dir, '--name', 'demo', '--title', 'Demo']);
    assert.equal(created.status, 0, created.stderr);

    const result = runCli(['eval', dir, '--stub', '--runs', '2', '--runs-dir', join(root, 'runs')]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /overall 1\.000/);
    assert.match(result.stdout, /pass/);
    // A stub run is plumbing, and says so.
    assert.match(result.stdout, /not evidence/);
  } finally {
    cleanup(root);
  }
});

test('the CLI fails when a run misses its thresholds', () => {
  const result = runCli(['eval', 'agents/scout', '--stub', '--stub-score', '0.6', '--runs', '1', '--no-save']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /below the .* threshold/);
});

test('the CLI explains what is missing when no model is configured', () => {
  const env = { ...process.env };
  delete env.FOUNDRY_BASE_URL;
  const result = spawnSync(process.execPath, [CLI, 'eval', 'agents/scout', '--no-save'], {
    cwd: ROOT,
    encoding: 'utf8',
    env,
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /no model configured/);
});
