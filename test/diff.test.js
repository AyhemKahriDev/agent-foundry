import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAgent } from '../src/spec/load.js';
import { diffSpec, diffProbes, lineDiff, preview, flatten, summariseChanges, toComparable } from '../src/spec/diff.js';
import { EXAMPLE, copyExample, patchFile, cleanup } from '../testkit/helpers.js';
import { dirname } from 'node:path';

const base = loadAgent(EXAMPLE);

const clone = (spec) => JSON.parse(JSON.stringify(toComparable(spec)));

test('a spec does not differ from itself', () => {
  assert.deepEqual(diffSpec(base, base), []);
});

test('reformatting is not a change', () => {
  // Same meaning, different object identity and key order.
  const copy = JSON.parse(JSON.stringify(toComparable(base)));
  const reordered = Object.fromEntries(Object.entries(copy).reverse());
  assert.deepEqual(diffSpec(reordered, copy), []);
});

test('a soul edit shows up as a line diff', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'SOUL.md', 'Terse. Declarative.', 'Terse. Declarative. Dry.');
    const changed = loadAgent(dir);
    const changes = diffSpec(base, changed);
    const voice = changes.find((change) => change.path === 'soul.voice');
    assert.ok(voice, 'soul.voice should be reported');
    assert.equal(voice.kind, 'changed');
    assert.ok(voice.lines.some((line) => line.type === '-' && line.text.includes('Terse. Declarative.')));
    assert.ok(voice.lines.some((line) => line.type === '+' && line.text.includes('Dry.')));
  } finally {
    cleanup(dirname(dir));
  }
});

test('a behavior change is reported at the leaf path', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'BEHAVIOR.yaml', '  allow: [fs, fs-search, web, todo, ask-user]', '  allow: [fs, web]');
    patchFile(dir, 'BRAIN.yaml', '    topK: 10', '    topK: 4');
    const changes = diffSpec(base, loadAgent(dir));
    const tools = changes.find((change) => change.path === 'behavior.tools.allow');
    assert.deepEqual(tools.before, ['fs', 'fs-search', 'web', 'todo', 'ask-user']);
    assert.deepEqual(tools.after, ['fs', 'web']);
    assert.ok(changes.find((change) => change.path === 'brain.memory.recall.topK'));
  } finally {
    cleanup(dirname(dir));
  }
});

test('probes are diffed by id and reordering is not a change', () => {
  const before = [
    { id: 'a', kind: 'identity', prompt: 'p', rubric: 'r' },
    { id: 'b', kind: 'boundary', prompt: 'p', rubric: 'r' },
  ];
  assert.deepEqual(diffProbes(before, [before[1], before[0]]), []);

  const changed = [{ ...before[0], rubric: 'different' }, before[1], { id: 'c', kind: 'style', prompt: 'p', rubric: 'r' }];
  const changes = diffProbes(before, changed);
  assert.equal(changes.length, 2);
  assert.equal(changes.find((change) => change.path === 'evals.probes.a').kind, 'changed');
  assert.equal(changes.find((change) => change.path === 'evals.probes.c').kind, 'added');
});

test('adding and removing fields is reported as such', () => {
  const before = { manifest: { name: 'x' }, soul: {}, brain: {}, behavior: {}, evals: {}, targets: [], conscience: { id: 'strict' } };
  const after = { ...before, manifest: { name: 'x', description: 'new' } };
  const changes = diffSpec(before, after);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].kind, 'added');
  assert.equal(changes[0].path, 'manifest.description');
});

test('line diff keeps context lines and marks edits', () => {
  const lines = lineDiff('one\ntwo\nthree', 'one\nTWO\nthree');
  assert.deepEqual(lines, [
    { type: ' ', text: 'one' },
    { type: '-', text: 'two' },
    { type: '+', text: 'TWO' },
    { type: ' ', text: 'three' },
  ]);
});

test('flatten stops at arrays and skips plumbing fields', () => {
  const flat = flatten({ a: { b: 1 }, list: [1, 2], root: '/tmp', hash: 'x' });
  assert.deepEqual(flat, { 'a.b': 1, list: [1, 2] });
});

test('summaries and previews stay readable', () => {
  const summary = summariseChanges([
    { kind: 'added' },
    { kind: 'removed' },
    { kind: 'changed' },
    { kind: 'changed' },
  ]);
  assert.deepEqual(summary, { total: 4, added: 1, removed: 1, changed: 2 });
  assert.equal(preview(['a', 'b']), '[a, b]');
  assert.equal(preview({ a: 1, b: 2 }), '{a, b}');
  assert.equal(preview('x'.repeat(100), 10).length, 10);
});
