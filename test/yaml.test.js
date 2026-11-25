import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYaml, stringifyYaml, YamlError } from '../src/util/yaml.js';

test('parses nested mappings and sequences', () => {
  const value = parseYaml(`
name: scout
tools:
  allow: [fs, web]
  limits:
    maxSteps: 24
probes:
  - id: one
    kind: identity
  - id: two
    weight: 2
`);
  assert.equal(value.name, 'scout');
  assert.deepEqual(value.tools.allow, ['fs', 'web']);
  assert.equal(value.tools.limits.maxSteps, 24);
  assert.deepEqual(value.probes, [
    { id: 'one', kind: 'identity' },
    { id: 'two', weight: 2 },
  ]);
});

test('parses scalars, quoting and inline comments', () => {
  const value = parseYaml(`
a: true
b: no
c: null
d: 12.5
e: "a: b"
f: 'it''s'
g: plain # trailing comment
h: "@deepseek-ai/dsh-persona"
`);
  assert.equal(value.a, true);
  assert.equal(value.b, false);
  assert.equal(value.c, null);
  assert.equal(value.d, 12.5);
  assert.equal(value.e, 'a: b');
  assert.equal(value.f, "it's");
  assert.equal(value.g, 'plain');
  assert.equal(value.h, '@deepseek-ai/dsh-persona');
});

test('parses literal and folded block scalars with chomping', () => {
  const value = parseYaml(`
literal: |-
  line one
  line two

  line four
clip: |
  keeps trailing newline
folded: >-
  joins these
  lines together
`);
  assert.equal(value.literal, 'line one\nline two\n\nline four');
  assert.equal(value.clip, 'keeps trailing newline\n');
  assert.equal(value.folded, 'joins these lines together');
});

test('rejects duplicate keys', () => {
  assert.throws(() => parseYaml('a: 1\na: 2\n'), YamlError);
});

test('rejects tab indentation', () => {
  assert.throws(() => parseYaml('a:\n\tb: 1\n'), YamlError);
});

test('rejects trailing content that is not part of the document', () => {
  assert.throws(() => parseYaml('a: 1\n b: 2\n'), YamlError);
});

test('emits then parses back the same structure', () => {
  const input = {
    insert: [
      {
        id: 'preset-scout',
        name: '@deepseek-ai/dsh-agent-preset',
        config: {
          id: 'scout',
          order: 40,
          prefix: 'You are Scout.\n\n## Identity\n\nA line: with a colon.',
          plugins: [
            { id: 'persona', config: { suffix: '## How You Operate\n\n- one\n- two' } },
            { id: 'tool-fs', config: { applyPatch: false } },
          ],
          targets: ['a', 'b'],
          empty: [],
        },
      },
    ],
  };
  const text = stringifyYaml(input);
  assert.deepEqual(parseYaml(text), input);
});

test('quotes values that would otherwise change meaning', () => {
  const text = stringifyYaml({
    at: '@deepseek-ai/x',
    bool: 'true',
    num: '007',
    colon: 'a: b',
    hash: 'a # b',
    dash: '- leading dash',
    plain: 'safe-value',
  });
  const back = parseYaml(text);
  assert.equal(back.at, '@deepseek-ai/x');
  assert.equal(back.bool, 'true');
  assert.equal(back.num, '007');
  assert.equal(back.colon, 'a: b');
  assert.equal(back.hash, 'a # b');
  assert.equal(back.dash, '- leading dash');
  assert.equal(back.plain, 'safe-value');
  assert.match(text, /"@deepseek-ai\/x"/);
});
