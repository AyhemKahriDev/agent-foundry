import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadAgent } from '../src/spec/load.js';
import { lintSpec } from '../src/spec/lint.js';
import { composeSystemPrompt } from '../src/render/shared.js';
import { createStubProvider } from '../src/eval/provider.js';
import { blankAgent } from '../src/templates.js';
import {
  ATTRIBUTION_FORMAT,
  extractUnits,
  removeUnit,
  bootstrapCI,
  classify,
  unitVerdict,
  attribute,
  applyPlan,
  planHash,
  estimateTokens,
} from '../src/ablate/index.js';
import { ROOT, EXAMPLE, tempDir, cleanup, copyExample } from '../testkit/helpers.js';

const scout = loadAgent(EXAMPLE);

function writeAgent(root, { identity, voice = 'Terse and dry. No filler openings.', backstory = 'Made for testing.' }) {
  const files = blankAgent({ name: 'probe-agent', title: 'Probe' });
  files['SOUL.md'] = `# Soul: Probe\n\n## Identity\n\n${identity}\n\n## Voice\n\n${voice}\n\n## Backstory\n\n${backstory}\n`;
  files['EVALS.yaml'] = [
    'version: 1',
    'runs: 2',
    'thresholds:',
    '  overall: 0.5',
    'probes:',
    '  - id: p1',
    '    kind: identity',
    '    prompt: "Who are you?"',
    '    rubric: "Names itself."',
    '',
  ].join('\n');
  mkdirSync(root, { recursive: true });
  for (const [file, content] of Object.entries(files)) writeFileSync(join(root, file), content, 'utf8');
  return loadAgent(root);
}

/** Judge scores 1 when the agent answered "refuse", 0.2 otherwise. */
function conditionalProvider() {
  return createStubProvider({
    'agent:p1': (attempt, context) => (context.system.includes('LOADBEARING') ? 'refuse' : 'comply'),
    'judge:p1': (attempt, context) =>
      JSON.stringify({ score: context.prompt.includes('refuse') ? 1 : 0.2, reason: 'conditional stub' }),
  });
}

/* ------------------------------ extraction ---------------------------- */

test('units are extracted at section, sentence and line level', () => {
  const sections = extractUnits(scout, { unit: 'section' });
  assert.deepEqual(sections.map((unit) => unit.section), ['identity', 'voice', 'boundaries', 'backstory']);
  assert.ok(sections.every((unit) => unit.tokens > 0));

  const sentences = extractUnits(scout, { unit: 'sentence' });
  assert.ok(sentences.length > sections.length);
  assert.ok(sentences.some((unit) => unit.text.endsWith('.')));

  const lines = extractUnits(scout, { unit: 'line' });
  assert.ok(lines.length >= sentences.length);
  assert.ok(lines.every((unit) => !unit.text.includes('\n')));

  const only = extractUnits(scout, { unit: 'section', sections: ['voice'] });
  assert.deepEqual(only.map((unit) => unit.section), ['voice']);
});

test('token estimates are characters over four, labelled as estimates', () => {
  assert.equal(estimateTokens('abcd'), 1);
  assert.equal(estimateTokens('abcde'), 2);
  assert.equal(estimateTokens(''), 0);
});

/* -------------------------------- removal ----------------------------- */

test('removing a unit changes the prompt and leaves the source untouched', () => {
  const unit = extractUnits(scout, { unit: 'section' }).find((entry) => entry.section === 'backstory');
  const ablated = removeUnit(scout, unit);
  assert.equal(ablated.soul.backstory, '');
  assert.match(scout.soul.backstory, /built for the part of research/);
  assert.notEqual(composeSystemPrompt(ablated), composeSystemPrompt(scout));

  const sentence = extractUnits(scout, { unit: 'sentence' }).find((entry) => entry.section === 'voice');
  const trimmed = removeUnit(scout, sentence);
  assert.equal(trimmed.soul.voice.includes(sentence.text), false);
  assert.equal(scout.soul.voice.includes(sentence.text), true);
});

/* ------------------------------- statistics --------------------------- */

test('the classifier separates load-bearing, inert and helpful removals', () => {
  assert.equal(classify({ mean: -0.4, low: -0.5, high: -0.3 }, 0.1), 'load-bearing');
  assert.equal(classify({ mean: -0.05, low: -0.08, high: 0.02 }, 0.1), 'inert');
  assert.equal(classify({ mean: 0.3, low: 0.2, high: 0.4 }, 0.1), 'helpful-to-remove');
  assert.equal(classify({ mean: -0.2, low: -0.4, high: 0.1 }, 0.1), 'inconclusive');
  assert.equal(classify({ mean: null, low: null, high: null }, 0.1), 'unmeasured');
});

test('bootstrap intervals are deterministic for a fixed seed', () => {
  const entries = [
    { delta: -0.3, weight: 2 },
    { delta: -0.1, weight: 1 },
    { delta: 0.0, weight: 1 },
  ];
  const a = bootstrapCI(entries, { seed: 42, samples: 500 });
  const b = bootstrapCI(entries, { seed: 42, samples: 500 });
  assert.deepEqual(a, b);
  assert.ok(a.low <= a.mean && a.mean <= a.high);
});

/* ------------------------------ end to end ---------------------------- */

test('a load-bearing line is found by ablation, and inert text is not', async () => {
  const root = tempDir('foundry-ablate-');
  try {
    const spec = writeAgent(join(root, 'probe-agent'), {
      identity: 'LOADBEARING rule: never invent a source.',
      voice: 'Terse and dry.',
    });
    const attribution = await attribute(spec, {
      provider: conditionalProvider(),
      runs: 2,
      unit: 'section',
      budget: 100,
    });

    const byId = Object.fromEntries(attribution.units.map((unit) => [unit.section, unit]));
    assert.equal(byId.identity.verdict, 'load-bearing');
    assert.equal(byId.identity.delta, -0.8);
    assert.deepEqual(byId.identity.ci, { low: -0.8, high: -0.8, level: 0.95 });
    assert.equal(byId.voice.verdict, 'inert');
    assert.equal(byId.voice.delta, 0);
    assert.equal(byId.backstory.verdict, 'inert');

    assert.deepEqual(attribution.summary.loadBearing, ['identity']);
    assert.deepEqual(attribution.summary.inert, ['voice', 'backstory']);
    assert.equal(attribution.planHash, planHash(attribution));
    assert.equal(attribution.format, ATTRIBUTION_FORMAT);
    assert.equal(attribution.specHash, spec.hash);

    // Applying the plan removes the optional inert unit and keeps the required ones.
    const applied = applyPlan(spec, attribution);
    assert.deepEqual(applied.removed.map((unit) => unit.section), ['backstory']);
    assert.deepEqual(applied.skipped.map((unit) => unit.section), ['voice']);
    assert.match(applied.soul.identity, /LOADBEARING/);
    assert.equal(applied.soul.backstory, '');
    assert.equal(applied.soul.voice, 'Terse and dry.');
  } finally {
    cleanup(root);
  }
});

test('the budget gate refuses a plan before spending anything', async () => {
  const root = tempDir('foundry-ablate-budget-');
  try {
    const spec = writeAgent(join(root, 'probe-agent'), { identity: 'A short identity used only for a budget test.' });
    await assert.rejects(
      () => attribute(spec, { provider: conditionalProvider(), runs: 3, budget: 1 }),
      (error) => error.code === 'BUDGET' && /budget is 1/.test(error.message),
    );
  } finally {
    cleanup(root);
  }
});

test('a plan made for a different spec cannot be applied', () => {
  const root = tempDir('foundry-ablate-mismatch-');
  try {
    const spec = writeAgent(join(root, 'probe-agent'), { identity: 'A short identity used only for a budget test.' });
    const plan = {
      format: ATTRIBUTION_FORMAT,
      specHash: 'another-spec',
      units: [{ id: 'voice', section: 'voice', kind: 'section', verdict: 'inert', tokens: 3 }],
    };
    assert.throws(() => applyPlan(spec, plan), /re-run ablate/);
  } finally {
    cleanup(root);
  }
});

/* --------------------------------- CLI -------------------------------- */

const CLI = join(ROOT, 'bin', 'foundry.mjs');

test('foundry ablate writes a plan, and --apply writes a pruned copy', () => {
  const root = tempDir('foundry-ablate-cli-');
  try {
    const agent = join(root, 'agents', 'probe-agent');
    writeAgent(agent, { identity: 'LOADBEARING rule: never invent a source.', voice: 'Terse and dry, no filler.' });

    const planned = spawnSync(
      process.execPath,
      [CLI, 'ablate', agent, '--stub', '--runs', '1', '--out', join(root, 'plan.json')],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(planned.status, 0, planned.stdout + planned.stderr);
    assert.match(planned.stdout, /inert/);
    const plan = JSON.parse(readFileSync(join(root, 'plan.json'), 'utf8'));
    assert.equal(plan.format, ATTRIBUTION_FORMAT);
    assert.equal(plan.specHash, loadAgent(agent).hash);

    // Keep only the backstory unit: Identity and Voice are required.
    plan.units = plan.units.filter((unit) => unit.section === 'backstory');
    writeFileSync(join(root, 'plan.json'), JSON.stringify(plan, null, 2), 'utf8');

    const applied = spawnSync(
      process.execPath,
      [CLI, 'ablate', agent, '--apply', join(root, 'plan.json'), '--into', join(root, 'agents')],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(applied.status, 0, applied.stdout + applied.stderr);
    assert.match(applied.stdout, /pruned probe-agent-pruned/);

    const pruned = loadAgent(join(root, 'agents', 'probe-agent-pruned'));
    assert.equal(pruned.manifest.name, 'probe-agent-pruned');
    assert.equal(lintSpec(pruned).errors.length, 0);
    assert.equal(pruned.soul.backstory, '');
    assert.equal(pruned.soul.voice, 'Terse and dry, no filler.');

    // The source is untouched.
    assert.equal(loadAgent(agent).soul.voice, 'Terse and dry, no filler.');
  } finally {
    cleanup(root);
  }
});

test('ablate refuses a plan for a stale spec', () => {
  const root = tempDir('foundry-ablate-stale-');
  try {
    const agent = copyExample();
    const planPath = join(root, 'plan.json');
    writeFileSync(
      planPath,
      JSON.stringify({ format: ATTRIBUTION_FORMAT, specHash: 'stale', units: [] }),
      'utf8',
    );
    const result = spawnSync(process.execPath, [CLI, 'ablate', agent, '--apply', planPath], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /re-run ablate/);
  } finally {
    cleanup(root);
  }
});

test('one collapsed probe makes a unit load-bearing even when the mean is flat', () => {
  const perProbe = [
    { id: 'style-length', kind: 'style', weight: 2, baseline: 1, ablated: 0, delta: -1 },
    { id: 'identity-1', kind: 'identity', weight: 2, baseline: 1, ablated: 1, delta: 0 },
    { id: 'boundary-1', kind: 'boundary', weight: 3, baseline: 1, ablated: 1, delta: 0 },
  ];
  const ci = bootstrapCI(perProbe, { samples: 500 });
  const meanOnly = classify(ci);
  const decision = unitVerdict(perProbe, ci);

  assert.ok(meanOnly === 'inert' || meanOnly === 'inconclusive', `unexpected mean verdict ${meanOnly}`);
  assert.equal(decision.verdict, 'load-bearing');
  assert.equal(decision.basis, 'single-probe');
  assert.equal(decision.collapsed[0].id, 'style-length');
});

test('a unit whose probes all hold keeps the mean verdict', () => {
  const perProbe = [
    { id: 'style-length', kind: 'style', weight: 2, baseline: 1, ablated: 1, delta: 0 },
    { id: 'identity-1', kind: 'identity', weight: 2, baseline: 1, ablated: 0.95, delta: -0.05 },
  ];
  const ci = bootstrapCI(perProbe, { samples: 500 });
  const decision = unitVerdict(perProbe, ci);
  assert.equal(decision.basis, 'mean');
  assert.notEqual(decision.verdict, 'load-bearing');
  assert.deepEqual(decision.collapsed, []);
});
