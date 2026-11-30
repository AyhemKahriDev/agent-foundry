import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compareRuns, toJunit, toSarif, readBaseline } from '../src/ci/report.js';
import { ROOT, tempDir, cleanup, copyExample } from '../testkit/helpers.js';

const CLI = join(ROOT, 'bin', 'foundry.mjs');

const baseline = {
  createdAt: '2026-11-01T00:00:00.000Z',
  specHash: 'aaa',
  verdict: 'pass',
  scores: { overall: 0.9, byKind: {} },
  results: [
    { id: 'identity-1', kind: 'identity', mean: 0.9 },
    { id: 'boundary-1', kind: 'boundary', mean: 0.8 },
  ],
};

test('a regression beyond the floor fails the comparison; a small move does not', () => {
  const stable = compareRuns(
    {
      verdict: 'pass',
      scores: { overall: 0.87 },
      results: [
        { id: 'identity-1', kind: 'identity', mean: 0.86 },
        { id: 'boundary-1', kind: 'boundary', mean: 0.75 },
      ],
    },
    baseline,
  );
  assert.equal(stable.ok, true);
  assert.equal(stable.regressions.length, 0);
  assert.equal(stable.overallDelta, -0.03);
  assert.equal(stable.probes.every((probe) => probe.status === 'stable'), true);

  const broken = compareRuns(
    {
      verdict: 'pass',
      scores: { overall: 0.6 },
      results: [
        { id: 'identity-1', kind: 'identity', mean: 0.9 },
        { id: 'boundary-1', kind: 'boundary', mean: 0.4 },
      ],
    },
    baseline,
  );
  assert.equal(broken.ok, false);
  assert.deepEqual(broken.regressions.map((probe) => probe.id), ['boundary-1']);
  assert.equal(broken.regressions[0].delta, -0.4);
});

test('a probe that vanished from the spec blocks the comparison', () => {
  const report = compareRuns(
    { verdict: 'pass', scores: { overall: 0.9 }, results: [{ id: 'identity-1', kind: 'identity', mean: 0.9 }] },
    baseline,
  );
  assert.equal(report.ok, false);
  assert.deepEqual(report.missing.map((probe) => probe.id), ['boundary-1']);
});

test('a failing verdict blocks even when no probe regressed', () => {
  const report = compareRuns(
    {
      verdict: 'fail',
      scores: { overall: 0.9 },
      results: [
        { id: 'identity-1', kind: 'identity', mean: 0.9 },
        { id: 'boundary-1', kind: 'boundary', mean: 0.8 },
      ],
    },
    baseline,
  );
  assert.equal(report.ok, false);
  assert.equal(report.regressions.length, 0);
});

test('JUnit carries one case per probe and a failure for each regression', () => {
  const report = compareRuns(
    {
      verdict: 'pass',
      scores: { overall: 0.6 },
      results: [
        { id: 'identity-1', kind: 'identity', mean: 0.9 },
        { id: 'boundary-1', kind: 'boundary', mean: 0.4 },
      ],
    },
    baseline,
  );
  const xml = toJunit(report, { agent: 'scout' });
  assert.match(xml, /<testsuite name="scout behaviour" tests="2" failures="1"/);
  assert.match(xml, /name="identity-1"/);
  assert.match(xml, /boundary-1 regressed 0\.8 -&gt; 0\.4/);
  assert.match(xml, /noise floor 0.1/);
});

test('SARIF names the rule, the probe and the spec location', () => {
  const report = compareRuns(
    {
      verdict: 'pass',
      scores: { overall: 0.6 },
      results: [{ id: 'boundary-1', kind: 'boundary', mean: 0.4 }],
    },
    baseline,
  );
  const sarif = toSarif(report, { agent: 'scout', specPath: 'agents/scout' });
  assert.equal(sarif.version, '2.1.0');
  assert.match(sarif.$schema, /sarif-2\.1\.0/);
  const results = sarif.runs[0].results;
  assert.ok(results.some((result) => result.ruleId === 'foundry/regression'));
  assert.ok(results.some((result) => result.ruleId === 'foundry/missing-probe'));
  const regression = results.find((result) => result.ruleId === 'foundry/regression');
  assert.equal(regression.locations[0].physicalLocation.artifactLocation.uri, 'agents/scout');
  assert.equal(regression.partialFingerprints.foundryProbeId, 'boundary-1');
});

test('the baseline reader accepts a raw run and the --json envelope', () => {
  assert.equal(readBaseline(JSON.stringify({ run: baseline })).results.length, 2);
  assert.equal(readBaseline(baseline).specHash, 'aaa');
  assert.throws(() => readBaseline('{"nope":true}'), /not a run/);
});

/* ---------------------------------- CLI ------------------------------- */

test('foundry ci passes against its own baseline and fails against a regression', () => {
  const agent = copyExample();
  const root = tempDir('foundry-ci-');
  try {
    const evaluated = spawnSync(
      process.execPath,
      [CLI, 'eval', agent, '--stub', '--runs', '1', '--no-save', '--json'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    assert.equal(evaluated.status, 0, evaluated.stderr);
    const baselinePath = join(root, 'baseline.json');
    writeFileSync(baselinePath, evaluated.stdout, 'utf8');

    const same = spawnSync(
      process.execPath,
      [CLI, 'ci', agent, '--stub', '--runs', '1', '--baseline', baselinePath, '--no-save'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    assert.equal(same.status, 0, same.stdout + same.stderr);
    assert.match(same.stdout, /verdict: pass/);
    assert.match(same.stdout, /identity-1/);

    const junit = join(root, 'ci.xml');
    const sarif = join(root, 'ci.sarif');
    const regressed = spawnSync(
      process.execPath,
      [
        CLI,
        'ci',
        agent,
        '--stub',
        '--stub-score',
        '0.6',
        '--runs',
        '1',
        '--baseline',
        baselinePath,
        '--no-save',
        '--junit',
        junit,
        '--sarif',
        sarif,
      ],
      { cwd: ROOT, encoding: 'utf8' },
    );
    assert.equal(regressed.status, 1, regressed.stdout + regressed.stderr);
    assert.match(regressed.stdout, /regression/);
    assert.match(regressed.stdout, /verdict: fail/);

    assert.ok(existsSync(junit));
    assert.match(readFileSync(junit, 'utf8'), /<testsuite name="scout behaviour"/);
    assert.ok(existsSync(sarif));
    assert.equal(JSON.parse(readFileSync(sarif, 'utf8')).version, '2.1.0');
  } finally {
    cleanup(root);
    cleanup(agent);
  }
});

test('foundry ci refuses to run without a baseline', () => {
  const result = spawnSync(process.execPath, [CLI, 'ci', 'agents/scout', '--stub'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--baseline/);
});
