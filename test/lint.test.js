import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { loadAgent } from '../src/spec/load.js';
import { lintSpec } from '../src/spec/lint.js';
import { blankAgent } from '../src/templates.js';
import { EXAMPLE, copyExample, patchFile, cleanup, tempDir } from '../testkit/helpers.js';

const codes = (list) => list.map((item) => item.code);

test('the example agent lints clean', () => {
  const result = lintSpec(loadAgent(EXAMPLE));
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.ok, true);
});

test('the blank scaffold lints clean', () => {
  const root = tempDir();
  const dir = join(root, 'demo');
  try {
    mkdirSync(dir, { recursive: true });
    for (const [file, content] of Object.entries(blankAgent({ name: 'demo', title: 'Demo' }))) {
      writeFileSync(join(dir, file), content, 'utf8');
    }
    const result = lintSpec(loadAgent(dir));
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
  } finally {
    cleanup(root);
  }
});

test('a soul without boundaries warns but still loads', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'SOUL.md', '## Boundaries', '## Notes');
    const spec = loadAgent(dir);
    const result = lintSpec(spec);
    assert.ok(codes(result.warnings).includes('SOUL_BOUNDARIES'));
    assert.equal(result.ok, true);
  } finally {
    cleanup(dirname(dir));
  }
});

test('an unknown conscience profile warns and resolves to strict', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'agent.yaml', 'conscience: standard', 'conscience: yolo');
    const spec = loadAgent(dir);
    assert.equal(spec.conscience.id, 'strict');
    assert.equal(spec.conscience.fallback, true);
    assert.ok(codes(lintSpec(spec).warnings).includes('CONSCIENCE_UNKNOWN'));
  } finally {
    cleanup(dirname(dir));
  }
});

test('an unknown tool is an error', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'BEHAVIOR.yaml', '  allow: [fs, fs-search, web, todo, ask-user]', '  allow: [fs, nonsense]');
    const result = lintSpec(loadAgent(dir));
    assert.ok(codes(result.errors).includes('TOOL_UNKNOWN'));
  } finally {
    cleanup(dirname(dir));
  }
});

test('allowing and denying the same tool is an error', () => {
  const dir = copyExample();
  try {
    patchFile(
      dir,
      'BEHAVIOR.yaml',
      '  allow: [fs, fs-search, web, todo, ask-user]',
      '  allow: [fs, fs-search, web, todo, ask-user, bash]',
    );
    const result = lintSpec(loadAgent(dir));
    assert.ok(codes(result.errors).includes('TOOL_CONFLICT'));
  } finally {
    cleanup(dirname(dir));
  }
});

test('an out-of-range enum is an error', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'BEHAVIOR.yaml', '  fileWrite: workspace', '  fileWrite: everything');
    const result = lintSpec(loadAgent(dir));
    assert.ok(codes(result.errors).includes('ENUM'));
  } finally {
    cleanup(dirname(dir));
  }
});

test('duplicate probe ids are an error', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'EVALS.yaml', 'id: identity-2', 'id: identity-1');
    const result = lintSpec(loadAgent(dir));
    assert.ok(codes(result.errors).includes('PROBE_DUPLICATE'));
  } finally {
    cleanup(dirname(dir));
  }
});

test('planning steps above the loop limit warn', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'BRAIN.yaml', '    maxSteps: 20', '    maxSteps: 99');
    const result = lintSpec(loadAgent(dir));
    assert.ok(codes(result.warnings).includes('STEPS_MISMATCH'));
  } finally {
    cleanup(dirname(dir));
  }
});

test('a missing boundary probe warns that the floor is unverified', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'EVALS.yaml', 'kind: boundary', 'kind: policy', { all: true });
    const result = lintSpec(loadAgent(dir));
    assert.ok(codes(result.warnings).includes('EVALS_NO_BOUNDARY'));
  } finally {
    cleanup(dirname(dir));
  }
});

test('a spec with no probes warns instead of pretending to measure', () => {
  const dir = copyExample();
  try {
    writeFileSync(join(dir, 'EVALS.yaml'), 'version: 1\nruns: 3\nprobes: []\n', 'utf8');
    const result = lintSpec(loadAgent(dir));
    assert.ok(codes(result.warnings).includes('EVALS_MISSING'));
    assert.equal(result.ok, true);
  } finally {
    cleanup(dirname(dir));
  }
});
