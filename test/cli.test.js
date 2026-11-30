import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { ROOT, EXAMPLE, tempDir, cleanup, copyExample, patchFile } from '../testkit/helpers.js';

const CLI = join(ROOT, 'bin', 'foundry.mjs');

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
}

test('lint on the example agent exits clean', () => {
  const result = run(['lint', 'agents/scout']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /clean/);
  assert.match(result.stdout, /0 errors/);
});

test('lint emits machine-readable JSON on request', () => {
  const result = run(['lint', 'agents/scout', '--json']);
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.agents.length, 1);
  assert.equal(payload.agents[0].agent, 'scout');
  assert.equal(payload.agents[0].ok, true);
});

test('lint fails when a spec has an error', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'BEHAVIOR.yaml', '  allow: [fs, fs-search, web, todo, ask-user]', '  allow: [fs, nonsense]');
    const result = run(['lint', dir]);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /TOOL_UNKNOWN/);
  } finally {
    cleanup(dirname(dir));
  }
});

test('lint --strict fails on warnings only', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'SOUL.md', '## Boundaries', '## Notes');
    assert.equal(run(['lint', dir]).status, 0);
    assert.equal(run(['lint', dir, '--strict']).status, 1);
  } finally {
    cleanup(dirname(dir));
  }
});

test('render writes every target and reports it', () => {
  const out = tempDir();
  try {
    const result = run(['render', 'agents/scout', '--out', out]);
    assert.equal(result.status, 0, result.stderr);
    const files = readdirSync(join(out, 'scout', 'hermes-preset'));
    assert.deepEqual(files, ['scout.cordis.patch.yml']);
    assert.ok(existsSync(join(out, 'scout', 'letta-af', 'scout.af')));
    assert.ok(existsSync(join(out, 'scout', 'character-card-v2', 'scout.card.json')));
    assert.ok(existsSync(join(out, 'scout', 'system-prompt', 'scout.system.md')));
    assert.match(result.stdout, /4 targets/);
  } finally {
    cleanup(out);
  }
});

test('render --target limits the output', () => {
  const out = tempDir();
  try {
    const result = run(['render', 'agents/scout', '--out', out, '--target', 'system-prompt']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readdirSync(join(out, 'scout')), ['system-prompt']);
  } finally {
    cleanup(out);
  }
});

test('render rejects an unknown target', () => {
  const out = tempDir();
  try {
    const result = run(['render', 'agents/scout', '--out', out, '--target', 'openai-assistants']);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /unknown target/);
  } finally {
    cleanup(out);
  }
});

test('init scaffolds an agent that lints clean, and refuses to overwrite', () => {
  const root = tempDir();
  try {
    const dir = join(root, 'demo');
    const created = run(['init', dir, '--name', 'demo', '--title', 'Demo']);
    assert.equal(created.status, 0, created.stderr);
    assert.ok(existsSync(join(dir, 'SOUL.md')));
    assert.ok(existsSync(join(dir, 'EVALS.yaml')));

    const lint = run(['lint', dir]);
    assert.equal(lint.status, 0, lint.stdout);
    assert.match(lint.stdout, /clean/);

    const again = run(['init', dir, '--name', 'demo']);
    assert.equal(again.status, 2);
    assert.match(again.stderr, /refusing to write/);
  } finally {
    cleanup(root);
  }
});

test('inspect prints the spec summary and its hash', () => {
  const result = run(['inspect', 'agents/scout']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /scout 0\.1\.0/);
  assert.match(result.stdout, /conscience\s+standard/);
  assert.match(result.stdout, /hash\s+[0-9a-f]{64}/);
});

test('inspect --json returns the whole normalized spec', () => {
  const result = run(['inspect', 'agents/scout', '--json']);
  assert.equal(result.status, 0, result.stderr);
  const spec = JSON.parse(result.stdout);
  assert.equal(spec.manifest.name, 'scout');
  assert.equal(spec.soul.title, 'Scout');
  assert.equal(spec.hash.length, 64);
});

test('unknown commands exit with usage', () => {
  const result = run(['frobnicate']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown command/);
});

test('missing path exits with a clear error', () => {
  const result = spawnSync(process.execPath, [CLI, 'lint'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /lint needs a path/);
});

test('a missing agent directory reports the path', () => {
  const result = run(['lint', 'does-not-exist']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /no agent\.yaml/);
});

test('example path is the worked example', () => {
  assert.equal(EXAMPLE.endsWith(join('agents', 'scout')), true);
});
