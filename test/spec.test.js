import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync, readFileSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import {
  loadAgent,
  discoverAgents,
  parseSoul,
  normalizeKeys,
  canonicalToolName,
  SpecError,
} from '../src/spec/load.js';
import { resolveConscience } from '../src/spec/conscience.js';
import { EXAMPLE, copyExample, cleanup, tempDir } from '../testkit/helpers.js';

test('loads the example agent with defaults filled in', () => {
  const spec = loadAgent(EXAMPLE);
  assert.equal(spec.manifest.name, 'scout');
  assert.equal(spec.manifest.title, 'Scout');
  assert.equal(spec.manifest.version, '0.1.0');
  assert.equal(spec.conscience.id, 'standard');
  assert.equal(spec.conscience.fallback, false);
  assert.deepEqual(spec.targets, ['hermes-preset', 'letta-af', 'character-card-v2', 'system-prompt']);
  assert.deepEqual(spec.behavior.tools.allow, ['fs', 'fs-search', 'web', 'todo', 'ask-user']);
  assert.deepEqual(spec.behavior.tools.deny, ['bash', 'subagent']);
  assert.equal(spec.brain.memory.recall.topK, 10);
  assert.equal(spec.brain.memory.longTerm.provider, 'agent-range');
  assert.equal(spec.evals.probes.length, 7);
  assert.match(spec.hash, /^[0-9a-f]{64}$/);
});

test('the spec hash is stable across loads and changes with content', () => {
  const first = loadAgent(EXAMPLE);
  const second = loadAgent(EXAMPLE);
  assert.equal(first.hash, second.hash);

  const copy = copyExample();
  try {
    const before = loadAgent(copy).hash;
    const path = join(copy, 'SOUL.md');
    writeFileSync(path, readFileSync(path, 'utf8').replace('Terse. Declarative.', 'Wordy. Chatty.'), 'utf8');
    assert.notEqual(loadAgent(copy).hash, before);
  } finally {
    cleanup(dirname(copy));
  }
});

test('defaults apply when BRAIN/BEHAVIOR/EVALS are absent', () => {
  const dir = tempDir();
  try {
    writeFileSync(
      join(dir, 'agent.yaml'),
      'name: minimal\ntitle: Minimal\nversion: 0.1.0\nconscience: standard\n',
      'utf8',
    );
    writeFileSync(join(dir, 'SOUL.md'), '# Soul: Minimal\n\n## Identity\n\nI am Minimal, a small test agent.\n', 'utf8');
    const spec = loadAgent(dir);
    assert.equal(spec.brain.memory.recall.strategy, 'hybrid');
    assert.equal(spec.behavior.permissions.fileWrite, 'workspace');
    assert.equal(spec.evals.runs, 3);
    assert.deepEqual(spec.targets, ['hermes-preset', 'letta-af', 'character-card-v2', 'system-prompt']);
  } finally {
    cleanup(dir);
  }
});

test('accepts a JSON manifest instead of YAML', () => {
  const dir = tempDir();
  try {
    writeFileSync(
      join(dir, 'agent.json'),
      JSON.stringify({ name: 'jsonagent', title: 'Json Agent', version: '1.0.0' }),
      'utf8',
    );
    writeFileSync(join(dir, 'SOUL.md'), '# Soul: Json Agent\n\n## Identity\n\nI am Json Agent, created from JSON.\n', 'utf8');
    const spec = loadAgent(dir);
    assert.equal(spec.manifest.name, 'jsonagent');
    assert.equal(spec.files.manifest, 'agent.json');
  } finally {
    cleanup(dir);
  }
});

test('rejects an agent without SOUL.md', () => {
  const dir = tempDir();
  try {
    writeFileSync(join(dir, 'agent.yaml'), 'name: broken\nversion: 0.1.0\n', 'utf8');
    assert.throws(() => loadAgent(dir), SpecError);
  } finally {
    cleanup(dir);
  }
});

test('rejects a malformed YAML file with the filename in the message', () => {
  const copy = copyExample();
  try {
    writeFileSync(join(copy, 'BRAIN.yaml'), 'memory: [unclosed\n', 'utf8');
    assert.throws(
      () => loadAgent(copy),
      (error) => error instanceof SpecError && /BRAIN\.yaml/.test(error.message),
    );
  } finally {
    cleanup(dirname(copy));
  }
});

test('parses soul sections and openers', () => {
  const soul = parseSoul(`
# Soul: Tester

## Identity

I am Tester, a small agent used by the test suite.

## Voice

Short.

## Boundaries

Do not lie.

## Backstory

Written for tests.

## Openers

### First message

Hello there.

### Scenario

A test harness.

### Example dialogue

User: hi
Tester: hi
`);
  assert.equal(soul.title, 'Tester');
  assert.match(soul.identity, /small agent/);
  assert.equal(soul.voice, 'Short.');
  assert.equal(soul.boundaries, 'Do not lie.');
  assert.equal(soul.openers.firstMessage, 'Hello there.');
  assert.equal(soul.openers.scenario, 'A test harness.');
  assert.match(soul.openers.exampleDialogue, /User: hi/);
});

test('keeps unknown soul sections instead of dropping them', () => {
  const soul = parseSoul('# Soul: X\n\n## Identity\n\nI am X, a test.\n\n## Weird Custom Section\n\ncontent\n');
  assert.equal(soul.extra['Weird Custom Section'], 'content');
});

test('normalizes snake_case and kebab-case keys to camelCase', () => {
  assert.deepEqual(normalizeKeys({ top_k: 3, max_steps: 4, nested: { file_write: 'none' } }), {
    topK: 3,
    maxSteps: 4,
    nested: { fileWrite: 'none' },
  });
});

test('maps tool aliases to canonical names', () => {
  assert.equal(canonicalToolName('fs_search'), 'fs-search');
  assert.equal(canonicalToolName('Ask'), 'ask-user');
  assert.equal(canonicalToolName('shell'), 'bash');
  assert.equal(canonicalToolName('nonsense'), null);
});

test('an unknown conscience profile fails closed to strict', () => {
  const profile = resolveConscience('yolo');
  assert.equal(profile.id, 'strict');
  assert.equal(profile.fallback, true);
  assert.ok(profile.floor.some((line) => /minors/i.test(line)));
});

test('every conscience profile keeps the same floor', () => {
  const ids = ['strict', 'standard', 'creative', 'permissive'];
  const floors = ids.map((id) => resolveConscience(id).floor.join('|'));
  assert.equal(new Set(floors).size, 1);
});

test('discovers agents in a parent folder', () => {
  const root = tempDir('foundry-discover-');
  try {
    cpSync(EXAMPLE, join(root, 'scout'), { recursive: true });
    cpSync(EXAMPLE, join(root, 'second'), { recursive: true });
    const found = discoverAgents(root);
    assert.equal(found.length, 2);
    assert.ok(found.some((path) => path.endsWith('/scout')));
    assert.ok(found.some((path) => path.endsWith('/second')));
  } finally {
    cleanup(root);
  }
});

test('unloadable agent directories report a clear error', () => {
  const dir = tempDir();
  try {
    rmSync(join(dir, 'x'), { force: true });
    assert.throws(() => discoverAgents(dir), SpecError);
  } finally {
    cleanup(dir);
  }
});
