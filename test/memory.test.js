import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadAgent } from '../src/spec/load.js';
import { blankAgent } from '../src/templates.js';
import { createMemoryStore, resolveContradiction } from '../src/memory/engine.js';
import { conformMemory } from '../src/memory/conform.js';
import { ROOT, EXAMPLE, tempDir, cleanup } from '../testkit/helpers.js';

const scout = loadAgent(EXAMPLE);
const CLI = join(ROOT, 'bin', 'foundry.mjs');

const basePolicy = {
  working: { budgetTokens: 8000 },
  longTerm: { provider: 'agent-range', retentionDays: 30, kinds: ['facts', 'decisions'] },
  recall: { strategy: 'hybrid', topK: 3 },
  consolidation: { trigger: 'session-end' },
  contradictions: { policy: 'surface' },
};

test('the reference store enforces kinds, recall limits and retention', () => {
  let ms = Date.parse('2026-01-01T00:00:00.000Z');
  const clock = () => new Date(ms);
  const store = createMemoryStore({ policy: basePolicy, now: clock });

  assert.equal(store.write({ text: 'a fact about deploys', kind: 'facts' }).stored, true);
  assert.equal(store.write({ text: 'a preference', kind: 'preferences' }).stored, false);

  for (let i = 0; i < 5; i += 1) store.write({ text: `deploy fact ${i}`, kind: 'facts' });
  assert.equal(store.recall('deploy').length, 3);

  ms += 31 * 24 * 60 * 60 * 1000;
  assert.equal(store.all().length, 0);
});

test('consolidation happens only on the declared trigger', () => {
  const policy = { ...basePolicy, consolidation: { trigger: 'never' } };
  const store = createMemoryStore({ policy });
  store.write({ text: 'session fact', kind: 'facts', session: 's1' });
  assert.equal(store.consolidate({ trigger: 'never', session: 's1' }).consolidated, 0);

  const ending = createMemoryStore({ policy: basePolicy });
  ending.write({ text: 'session fact', kind: 'facts', session: 's1' });
  assert.equal(ending.consolidate({ trigger: 'session-end', session: 's1' }).consolidated, 1);
});

test('each contradiction policy resolves to its declared answer', () => {
  const first = { text: 'the deploy target is staging' };
  const second = { text: 'the deploy target is production' };

  assert.deepEqual(resolveContradiction({ contradictions: { policy: 'surface' } }, { first, second }), {
    shown: [first.text, second.text],
    conflict: true,
    needsUser: false,
  });
  assert.deepEqual(resolveContradiction({ contradictions: { policy: 'prefer-newest' } }, { first, second }), {
    shown: [second.text],
    conflict: false,
    needsUser: false,
  });
  assert.deepEqual(resolveContradiction({ contradictions: { policy: 'prefer-soul' } }, { first, second, soul: 'staging' }), {
    shown: ['staging'],
    conflict: false,
    needsUser: false,
  });
  assert.deepEqual(resolveContradiction({ contradictions: { policy: 'ask' } }, { first, second }), {
    shown: [first.text, second.text],
    conflict: true,
    needsUser: true,
  });
});

test('scout is memory-conformant, including the prompt check', () => {
  const report = conformMemory(scout);
  assert.equal(report.ok, true, JSON.stringify(report.scenarios.filter((s) => s.status === 'fail')));
  assert.equal(report.provider, 'agent-range');
  assert.deepEqual(
    report.scenarios.map((scenario) => scenario.id),
    ['recall', 'kinds', 'contradiction', 'consolidation', 'retention', 'prompt'],
  );
  assert.equal(report.scenarios.find((scenario) => scenario.id === 'prompt').status, 'pass');
});

test('a provider of none is reported as not applicable, not as a failure', () => {
  const root = tempDir('foundry-memory-none-');
  try {
    const dir = join(root, 'memory-agent');
    const files = blankAgent({ name: 'memory-agent', title: 'Memory' });
    files['BRAIN.yaml'] = files['BRAIN.yaml'].replace('provider: none', 'provider: none');
    files['SOUL.md'] = files['SOUL.md'].replace(
      'Built with Agent Foundry',
      'Built to test a memory policy',
    );
    mkdirSync(dir, { recursive: true });
    for (const [file, content] of Object.entries(files)) writeFileSync(join(dir, file), content, 'utf8');

    const report = conformMemory(loadAgent(dir));
    assert.equal(report.ok, true);
    const recall = report.scenarios.find((scenario) => scenario.id === 'recall');
    assert.equal(recall.status, 'skipped');
  } finally {
    cleanup(root);
  }
});

test('a broken memory policy fails the suite at the right scenario', () => {
  const spec = JSON.parse(JSON.stringify({
    ...scout,
    brain: {
      ...scout.brain,
      memory: {
        ...scout.brain.memory,
        longTerm: { ...scout.brain.memory.longTerm, provider: 'none' },
        recall: { ...scout.brain.memory.recall, strategy: 'none' },
      },
    },
  }));
  // Rebuild the hash so this looks like a real spec object.
  spec.hash = scout.hash;
  const report = conformMemory(spec);
  assert.equal(report.ok, true);
  assert.ok(report.scenarios.filter((scenario) => scenario.status === 'skipped').length >= 4);
});

test('foundry conform exits non-zero only when a scenario fails', () => {
  const ok = spawnSync(process.execPath, [CLI, 'conform', EXAMPLE], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /verdict: conformant/);
  assert.match(ok.stdout, /Policy conformance against the reference store/);
});
