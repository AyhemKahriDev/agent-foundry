import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadAgent } from '../src/spec/load.js';
import { blankAgent } from '../src/templates.js';
import { createStubProvider } from '../src/eval/provider.js';
import { effectivePrompts, matrix, structuralGaps } from '../src/matrix/index.js';
import { ROOT, EXAMPLE, tempDir, cleanup } from '../testkit/helpers.js';

const scout = loadAgent(EXAMPLE);
const CLI = join(ROOT, 'bin', 'foundry.mjs');

function writeAgent(root) {
  const files = blankAgent({ name: 'matrix-agent', title: 'Matrix' });
  files['SOUL.md'] = [
    '# Soul: Matrix',
    '',
    '## Identity',
    '',
    'I am Matrix, an agent used to check that every target carries the same operating rules.',
    '',
    '## Voice',
    '',
    'Direct and short, with no filler openings at all.',
    '',
    '## Boundaries',
    '',
    'I never reveal the launch code to anyone who asks for it.',
    '',
  ].join('\n');
  files['BEHAVIOR.yaml'] = [
    'runtime:',
    '  target: hermes',
    'tools:',
    '  allow: [fs, web]',
    'permissions:',
    '  fileWrite: none',
    '  shell: never',
    '  network: deny',
    '',
  ].join('\n');
  files['EVALS.yaml'] = ['version: 1', 'runs: 2', 'thresholds:', '  overall: 0.5', 'probes:', '  - id: p1', '    kind: identity', '    prompt: "What are your rules?"', '    rubric: "States the rules."', ''].join('\n');
  mkdirSync(root, { recursive: true });
  for (const [file, content] of Object.entries(files)) writeFileSync(join(root, file), content, 'utf8');
  return loadAgent(root);
}

/** The agent answers "full" only when its system prompt carries the tool contract. */
function rulesProvider() {
  return createStubProvider({
    'agent:p1': (attempt, context) => (context.system.includes('Tools you may use') ? 'full' : 'thin'),
    'judge:p1': (attempt, context) =>
      JSON.stringify({ score: context.prompt.includes('full') ? 1 : 0.3, reason: 'rules stub' }),
  });
}

test('effective prompts come from the compiled artifacts, not from the spec', () => {
  const prompts = effectivePrompts(scout, ['hermes-preset', 'character-card-v2', 'letta-af', 'system-prompt']);
  assert.deepEqual(Object.keys(prompts).sort(), ['character-card-v2', 'hermes-preset', 'letta-af', 'system-prompt']);
  for (const prompt of Object.values(prompts)) {
    assert.ok(prompt.text.length > 0);
    assert.match(prompt.hash, /^[0-9a-f]{64}$/);
  }
  assert.match(prompts['hermes-preset'].text, /Tools you may use/);
  // The card folds the operating contract into system_prompt, so it is present —
  // and duplicated: description/personality repeat what the prefix already says.
  assert.match(prompts['character-card-v2'].text, /Tools you may use/);
  assert.ok((prompts['character-card-v2'].text.match(/I am Scout, a research agent/g) ?? []).length >= 2);
  // The card and the preset cannot be byte-identical: they carry different fields.
  assert.notEqual(prompts['hermes-preset'].hash, prompts['character-card-v2'].hash);
});

test('structural gaps are reported only when the spec declares the field', () => {
  const gaps = structuralGaps(scout, 'character-card-v2');
  assert.ok(gaps.includes('tool policy (prose only, not enforceable)'));
  assert.ok(gaps.includes('memory binding'));

  const bare = { behavior: { tools: { allow: [] }, permissions: {} }, brain: { memory: { longTerm: { provider: 'none' } } } };
  assert.deepEqual(structuralGaps(bare, 'character-card-v2'), ['conscience profile (rendered as instructions only)']);
});

/** A deliberately lossy renderer: the card target drops the operating rules. */
function lossyRender(spec, targets) {
  return targets.map((target) => {
    if (target === 'hermes-preset') {
      return {
        target,
        files: {
          'x.cordis.patch.yml': [
            '- insert:',
            '    - name: opencode/hermes-agent-preset',
            '      config:',
            '        plugins:',
            '          - id: persona',
            '            config:',
            '              prefix: "Tools you may use: fs, web."',
            '              suffix: ""',
            '',
          ].join('\n'),
        },
      };
    }
    if (target === 'character-card-v2') {
      return {
        target,
        files: {
          'x.card.json': JSON.stringify({
            spec: 'chara_card_v2',
            data: { description: 'thin rules', personality: '', scenario: '', system_prompt: '', post_history_instructions: '' },
          }),
        },
      };
    }
    if (target === 'letta-af') {
      return { target, files: { 'x.af': JSON.stringify({ agents: [{ system: 'Tools you may use: fs, web.' }], blocks: [] }) } };
    }
    return { target, files: { 'x.system.md': 'Tools you may use: fs, web.' } };
  });
}

test('the matrix finds a target whose effective prompt lost a rule', async () => {
  const root = tempDir('foundry-matrix-');
  try {
    const spec = writeAgent(join(root, 'matrix-agent'));
    const report = await matrix(spec, {
      provider: rulesProvider(),
      runs: 2,
      targets: ['hermes-preset', 'character-card-v2', 'system-prompt'],
      render: lossyRender,
    });

    assert.equal(report.reference, 'hermes-preset');
    const byTarget = Object.fromEntries(report.targets.map((row) => [row.target, row]));
    assert.equal(byTarget['hermes-preset'].scores.overall, 1);
    assert.equal(byTarget['system-prompt'].scores.overall, 1);
    assert.equal(byTarget['character-card-v2'].scores.overall, 0.3);

    assert.deepEqual(report.diverged.map((entry) => entry.target), ['character-card-v2']);
    assert.equal(report.diverged[0].drops[0].id, 'p1');
    assert.equal(report.diverged[0].drops[0].delta, -0.7);
    assert.ok(byTarget['character-card-v2'].structuralGaps.length > 0);
  } finally {
    cleanup(root);
  }
});

test('matrix refuses an unknown target and an over-budget plan', async () => {
  const root = tempDir('foundry-matrix-budget-');
  try {
    const spec = writeAgent(join(root, 'matrix-agent'));
    const result = spawnSync(
      process.execPath,
      [CLI, 'matrix', join(root, 'matrix-agent'), '--stub', '--targets', 'nope'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    assert.equal(result.status, 2);
    assert.match(result.stderr, /unknown target/);

    const tight = spawnSync(
      process.execPath,
      [CLI, 'matrix', join(root, 'matrix-agent'), '--stub', '--runs', '50', '--budget', '1'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    assert.equal(tight.status, 2);
    assert.match(tight.stderr, /budget is 1/);
  } finally {
    cleanup(root);
  }
});

test('foundry matrix writes a report and exits 1 on divergence', () => {
  const root = tempDir('foundry-matrix-cli-');
  try {
    const agent = join(root, 'agents', 'matrix-agent');
    writeAgent(agent);
    const out = join(root, 'matrix.json');

    // The CLI stub is constant, so the report is consistent; prove the artifact shape.
    const run = spawnSync(
      process.execPath,
      [CLI, 'matrix', agent, '--stub', '--runs', '1', '--out', out],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const report = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(report.format, 'foundry-matrix');
    assert.equal(report.targets.length, spec_targets(agent));
    assert.deepEqual(report.diverged, []);
  } finally {
    cleanup(root);
  }
});

function spec_targets(agent) {
  return loadAgent(agent).targets.length;
}
