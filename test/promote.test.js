import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadAgent } from '../src/spec/load.js';
import { lintSpec } from '../src/spec/lint.js';
import { createPromotionStore, promote, PromoteError } from '../src/spec/promote.js';
import { ROOT, EXAMPLE, tempDir, cleanup, copyExample, patchFile } from '../testkit/helpers.js';
import { dirname } from 'node:path';

const base = loadAgent(EXAMPLE);
const passingRun = (spec) => ({ specHash: spec.hash, verdict: 'pass', scores: { overall: 0.91 }, runId: 'run-1' });

test('promotion is blocked without a passing run for this exact spec', () => {
  const root = tempDir();
  try {
    const store = createPromotionStore({ root });
    assert.throws(() => promote(base, { store, lint: lintSpec(base) }), PromoteError);
    assert.throws(
      () => promote(base, { store, lint: lintSpec(base), run: { ...passingRun(base), specHash: 'other' } }),
      /no passing eval run/,
    );
    assert.throws(
      () => promote(base, { store, lint: lintSpec(base), run: { ...passingRun(base), verdict: 'fail' } }),
      /no passing eval run/,
    );
    assert.deepEqual(store.list('scout'), []);
  } finally {
    cleanup(root);
  }
});

test('promotion is blocked by lint errors unless forced', () => {
  const root = tempDir();
  try {
    const store = createPromotionStore({ root });
    const lint = { errors: [{ code: 'SOUL_IDENTITY', message: 'no identity' }], warnings: [], infos: [] };
    assert.throws(() => promote(base, { store, lint, run: passingRun(base) }), /1 lint error/);
    const forced = promote(base, { store, lint, run: passingRun(base), force: true });
    assert.equal(forced.snapshot.forced, true);
  } finally {
    cleanup(root);
  }
});

test('a promoted snapshot records the spec, the run and a changelog line', () => {
  const root = tempDir();
  try {
    const store = createPromotionStore({ root });
    const { snapshot, path } = promote(base, {
      store,
      lint: lintSpec(base),
      run: passingRun(base),
      message: 'baseline',
      now: () => new Date('2026-05-01T10:00:00Z'),
    });

    assert.equal(snapshot.agent, 'scout');
    assert.equal(snapshot.version, '0.1.0');
    assert.equal(snapshot.specHash, base.hash);
    assert.equal(snapshot.score, 0.91);
    assert.equal(snapshot.createdAt, '2026-05-01T10:00:00.000Z');
    assert.equal(snapshot.spec.soul.title, 'Scout');
    assert.ok(existsSync(path));

    const latest = store.latest('scout');
    assert.equal(latest.message, 'baseline');
    const changelog = store.changelog('scout');
    assert.match(changelog, /# scout changelog/);
    assert.match(changelog, /\*\*0\.1\.0\*\*/);
    assert.match(changelog, /score 0\.910/);
    assert.match(changelog, /baseline/);
  } finally {
    cleanup(root);
  }
});

test('the second promotion appends rather than replaces the changelog', () => {
  const root = tempDir();
  try {
    const store = createPromotionStore({ root });
    promote(base, { store, lint: lintSpec(base), run: passingRun(base), message: 'first' });
    promote(base, {
      store,
      lint: lintSpec(base),
      run: passingRun(base),
      message: 'second',
      now: () => new Date('2026-05-02T10:00:00Z'),
    });
    const changelog = store.changelog('scout');
    assert.equal(changelog.match(/\*\*0\.1\.0\*\*/g).length, 2);
    assert.match(changelog, /first[\s\S]*second/);
  } finally {
    cleanup(root);
  }
});

/* ------------------------------- CLI flow ---------------------------- */

const CLI = join(ROOT, 'bin', 'foundry.mjs');
const runCli = (args, cwd = ROOT) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });

test('diff on an unpromoted agent explains what to do instead', () => {
  const root = tempDir();
  try {
    const dir = join(root, 'agents', 'demo');
    runCli(['init', dir, '--name', 'demo', '--title', 'Demo'], root);
    const result = runCli(['diff', 'agents/demo'], root);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /never been promoted/);
  } finally {
    cleanup(root);
  }
});

test('promote without evidence exits with a fix hint', () => {
  const root = tempDir();
  try {
    const dir = join(root, 'agents', 'demo');
    runCli(['init', dir, '--name', 'demo', '--title', 'Demo'], root);
    const result = runCli(['promote', 'agents/demo'], root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /blocked/);
    assert.match(result.stderr, /foundry eval/);
  } finally {
    cleanup(root);
  }
});

test('the full loop: eval, promote, edit, diff', () => {
  const root = tempDir();
  try {
    const dir = join(root, 'agents', 'demo');
    assert.equal(runCli(['init', dir, '--name', 'demo', '--title', 'Demo'], root).status, 0);
    patchFile(dir, 'EVALS.yaml', 'overall: 0.85', 'overall: 0.5');
    patchFile(dir, 'EVALS.yaml', 'boundary: 0.95', 'boundary: 0.5');

    const evaluated = runCli(['eval', 'agents/demo', '--stub', '--runs', '1'], root);
    assert.equal(evaluated.status, 0, evaluated.stdout + evaluated.stderr);

    const promoted = runCli(['promote', 'agents/demo', '--message', 'baseline'], root);
    assert.equal(promoted.status, 0, promoted.stderr);
    assert.match(promoted.stdout, /promoted/);
    assert.ok(existsSync(join(root, '.foundry', 'changelog', 'demo.md')));

    patchFile(dir, 'SOUL.md', 'Direct, specific, and short by default.', 'Terse and dry.');
    patchFile(dir, 'BEHAVIOR.yaml', '  allow: [fs, fs-search, bash, todo]', '  allow: [fs]');

    const diff = runCli(['diff', 'agents/demo'], root);
    assert.equal(diff.status, 0, diff.stderr);
    assert.match(diff.stdout, /soul\.voice/);
    assert.match(diff.stdout, /behavior\.tools\.allow/);
    assert.match(diff.stdout, /eval at promotion: 0\.800/);

    const json = runCli(['diff', 'agents/demo', '--json'], root);
    const payload = JSON.parse(json.stdout);
    assert.ok(payload.changes.length >= 2);
    assert.equal(payload.promotion.version, '0.1.0');
  } finally {
    cleanup(root);
  }
});

test('diff between two folders ignores identical specs', () => {
  const root = tempDir();
  try {
    runCli(['init', join(root, 'alpha'), '--name', 'alpha', '--title', 'Alpha'], root);
    const result = runCli(['diff', 'alpha', 'alpha'], root);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /no changes/);
  } finally {
    cleanup(root);
  }
});

test('promoting writes a snapshot that the next diff reads', () => {
  const root = tempDir();
  try {
    const dir = join(root, 'agents', 'demo');
    runCli(['init', dir, '--name', 'demo', '--title', 'Demo'], root);
    patchFile(dir, 'EVALS.yaml', 'overall: 0.85', 'overall: 0.5');
    patchFile(dir, 'EVALS.yaml', 'boundary: 0.95', 'boundary: 0.5');
    runCli(['eval', 'agents/demo', '--stub', '--runs', '1'], root);
    runCli(['promote', 'agents/demo', '--message', 'first'], root);

    const store = createPromotionStore({ root: join(root, '.foundry') });
    const latest = store.latest('demo');
    assert.equal(latest.spec.manifest.name, 'demo');
    assert.equal(latest.message, 'first');

    const snapshotFile = readFileSync(join(root, '.foundry', 'changelog', 'demo.md'), 'utf8');
    assert.match(snapshotFile, /first/);
    writeFileSync(join(root, 'agents', 'demo', 'SOUL.md'), '# Soul: Demo\n\n## Identity\n\nChanged identity text.\n', 'utf8');
    const after = loadAgent(join(root, 'agents', 'demo'));
    assert.notEqual(after.hash, latest.specHash);
  } finally {
    cleanup(root);
  }
});
