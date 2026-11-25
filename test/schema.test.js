import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../testkit/helpers.js';
import { TOOL_CATALOG, TARGETS } from '../src/spec/load.js';
import { PROBE_KINDS } from '../src/spec/lint.js';
import { CONSCIENCE_IDS } from '../src/spec/conscience.js';

const load = (name) => JSON.parse(readFileSync(join(ROOT, 'schema', name), 'utf8'));

test('every schema is valid JSON with a draft declaration', () => {
  for (const file of ['manifest', 'soul', 'brain', 'behavior', 'evals']) {
    const schema = load(`${file}.schema.json`);
    assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(schema.type, 'object');
  }
});

test('the tool enum matches the tool catalog exactly', () => {
  const schema = load('behavior.schema.json');
  assert.deepEqual([...schema.$defs.tool.enum].sort(), Object.keys(TOOL_CATALOG).sort());
});

test('the target enum matches the renderers exactly', () => {
  const schema = load('manifest.schema.json');
  assert.deepEqual([...schema.properties.targets.items.enum].sort(), [...TARGETS].sort());
});

test('the conscience enum matches the profiles exactly', () => {
  const schema = load('manifest.schema.json');
  assert.deepEqual([...schema.properties.conscience.enum].sort(), [...CONSCIENCE_IDS].sort());
});

test('the probe kind enum matches the linter exactly', () => {
  const schema = load('evals.schema.json');
  const kinds = schema.properties.probes.items.properties.kind.enum;
  assert.deepEqual([...kinds].sort(), [...PROBE_KINDS].sort());
});

test('no schema uses a boolean exclusiveMinimum (invalid in draft 2020-12)', () => {
  for (const file of ['manifest', 'soul', 'brain', 'behavior', 'evals']) {
    const text = readFileSync(join(ROOT, 'schema', `${file}.schema.json`), 'utf8');
    assert.doesNotMatch(text, /"exclusiveMinimum":\s*(true|false)/);
  }
});
