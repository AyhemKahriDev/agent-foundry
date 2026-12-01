import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { importSource, detectFormat, slug, behaviourRules, styleProbes } from '../src/import/index.js';
import { parseYaml } from '../src/util/yaml.js';
import { loadAgent } from '../src/spec/load.js';
import { renderSpec } from '../src/render/index.js';
import { lintSpec } from '../src/spec/lint.js';
import { ROOT, EXAMPLE, tempDir, cleanup } from '../testkit/helpers.js';

const spec = loadAgent(EXAMPLE);
const rendered = Object.fromEntries(renderSpec(spec).map((result) => [result.target, result.files]));
const firstFile = (target) => Object.values(rendered[target])[0];

const CARD = {
  spec: 'chara_card_v2',
  spec_version: '2.0',
  data: {
    name: 'Mira',
    description: 'Mira is a concise travel planner who works from timetables, not vibes.',
    personality: 'Warm, brief, allergic to filler.',
    scenario: 'Planning a trip with too many tabs open.',
    first_mes: 'Where to, and how long?',
    mes_example: '<START>\n{{user}}: Help me plan two days in Rome.\n{{char}}: Two days, walkable. Start at...',
    system_prompt: 'Never invent prices or opening hours.',
    post_history_instructions: 'Stay in character; no travel-agent boilerplate.',
  },
};

const AGENTS_MD = `# Repo agent

## Identity

I am the repository agent. I keep changes small and explain what I verified.

## Voice

Direct. Short sentences. No filler.

## Boundaries

I do not run destructive commands without asking.
`;

function writeSpec(dir, files) {
  mkdirSync(dir, { recursive: true });
  for (const [file, content] of Object.entries(files)) writeFileSync(join(dir, file), content, 'utf8');
  return loadAgent(dir);
}

/* ------------------------------ detection ---------------------------- */

test('formats are detected by content, not by filename', () => {
  assert.equal(detectFormat(firstFile('hermes-preset'), 'whatever.txt'), 'hermes-preset');
  assert.equal(detectFormat(firstFile('letta-af'), 'x.json'), 'af');
  assert.equal(detectFormat(JSON.stringify(CARD), 'mira.json'), 'card');
  assert.equal(detectFormat(AGENTS_MD, 'AGENTS.md'), 'agents-md');
  assert.equal(detectFormat('# Soul: X\n\n## Identity\n\nI am X.\n', 'SOUL.md'), 'soul');
  assert.equal(detectFormat('You are Otter, a terse writer.', 'otter.txt'), 'prompt');
});

test('slugs are kebab-case and never start with a digit', () => {
  assert.equal(slug('Mira the Travel Planner'), 'mira-the-travel-planner');
  assert.equal(slug('42 agent'), 'agent-42-agent');
  assert.equal(slug(''), 'imported-agent');
});

/* -------------------------------- preset ----------------------------- */

test('a rendered hermes preset imports back into the same agent', () => {
  const result = importSource({
    text: firstFile('hermes-preset'),
    filename: 'scout.cordis.patch.yml',
  });
  assert.equal(result.format, 'hermes-preset');
  assert.equal(result.name, 'scout');

  const root = tempDir('foundry-import-preset-');
  try {
    const imported = writeSpec(join(root, 'scout'), result.files);
    const lint = lintSpec(imported);

    assert.equal(lint.errors.length, 0);
    assert.match(imported.soul.identity, /primary source/);
    assert.match(imported.soul.voice, /Terse/);
    assert.deepEqual(imported.behavior.tools.allow.sort(), ['ask-user', 'fs', 'fs-search', 'todo', 'web']);
    assert.equal(imported.behavior.permissions.shell, 'never');
    assert.equal(imported.behavior.permissions.fileWrite, 'workspace');
    assert.equal(imported.behavior.output.contract, 'finding-first-with-evidence');
    assert.equal(imported.manifest.preset?.order, 40);
    assert.equal(imported.manifest.version, '0.1.0');
  } finally {
    cleanup(root);
  }
});

/* --------------------------------- card ------------------------------ */

test('a character card becomes a spec with its greeting and boundaries', () => {
  const result = importSource({ text: JSON.stringify(CARD), filename: 'mira.json' });
  assert.equal(result.format, 'card');
  assert.equal(result.name, 'mira');

  const root = tempDir('foundry-import-card-');
  try {
    const imported = writeSpec(join(root, 'mira'), result.files);
    assert.equal(imported.soul.title, 'Mira');
    assert.match(imported.soul.identity, /travel planner/);
    assert.match(imported.soul.voice, /allergic to filler/);
    assert.match(imported.soul.boundaries, /Never invent prices/);
    assert.match(imported.soul.boundaries, /Stay in character/);
    assert.match(imported.soul.openers.firstMessage, /Where to/);
    assert.match(imported.soul.openers.exampleDialogue, /Two days/);
    assert.match(imported.soul.extra.Scenario, /too many tabs/);

    // A card carries no tools: least privilege, not the Foundry default.
    assert.deepEqual(imported.behavior.tools.allow, []);
    assert.equal(imported.behavior.permissions.shell, 'never');
    assert.equal(imported.behavior.permissions.fileWrite, 'none');
    assert.equal(imported.behavior.permissions.network, 'deny');
    assert.equal(lintSpec(imported).errors.length, 0);
  } finally {
    cleanup(root);
  }
});

/* ---------------------------------- af ------------------------------- */

test('a letta .af keeps its model and declared capabilities', () => {
  const result = importSource({ text: firstFile('letta-af'), filename: 'scout.af' });
  assert.equal(result.format, 'af');
  assert.equal(result.name, 'scout');

  const root = tempDir('foundry-import-af-');
  try {
    const imported = writeSpec(join(root, 'scout'), result.files);
    assert.match(imported.soul.identity, /research agent/);
    assert.equal(imported.behavior.runtime.model.model, 'deepseek-v4.1-flash');
    assert.equal(imported.behavior.runtime.model.provider, 'opencode-go');
    assert.deepEqual(imported.behavior.tools.allow.sort(), ['ask-user', 'fs', 'fs-search', 'todo', 'web']);
    assert.equal(lintSpec(imported).errors.length, 0);
  } finally {
    cleanup(root);
  }
});

/* ------------------------------ markdown ----------------------------- */

test('AGENTS.md and a bare prompt both become valid specs', () => {
  const md = importSource({ text: AGENTS_MD, filename: 'AGENTS.md' });
  assert.equal(md.format, 'agents-md');
  assert.equal(md.name, 'repo-agent');
  assert.match(md.files['SOUL.md'], /repository agent/);

  const promptText = 'You are Otter, a terse release-notes writer. Never invent a version number.';
  const prompt = importSource({ text: promptText, filename: 'otter.txt' });
  assert.equal(prompt.format, 'prompt');
  assert.equal(prompt.name, 'otter');
  assert.match(prompt.files['SOUL.md'], /## Identity/);
  assert.match(prompt.files['SOUL.md'], /Never invent a version number/);
  // No tools were declared, so the generated suite has five probes.
  assert.equal((prompt.files['EVALS.yaml'].match(/^  - id:/gm) ?? []).length, 5);

  for (const result of [md, prompt]) {
    const root = tempDir('foundry-import-md-');
    try {
      const imported = writeSpec(join(root, result.name), result.files);
      assert.equal(lintSpec(imported).errors.length, 0);
      assert.ok(imported.evals.probes.length >= 5);
    } finally {
      cleanup(root);
    }
  }
});

/* --------------------------------- CLI ------------------------------- */

const CLI = join(ROOT, 'bin', 'foundry.mjs');

test('foundry import writes a lint-clean spec and dry-run writes nothing', () => {
  const root = tempDir('foundry-import-cli-');
  try {
    const source = join(root, 'scout.cordis.patch.yml');
    writeFileSync(source, firstFile('hermes-preset'), 'utf8');
    const into = join(root, 'agents');

    const dry = spawnSync(process.execPath, [CLI, 'import', source, '--into', into, '--dry-run'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /detected hermes-preset/);
    assert.equal(existsSync(join(into, 'scout')), false);

    const run = spawnSync(process.execPath, [CLI, 'import', source, '--into', into], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /imported hermes-preset → scout/);
    assert.match(run.stdout, /0 error\(s\)/);
    assert.ok(existsSync(join(into, 'scout', 'agent.yaml')));
    assert.equal(readFileSync(join(into, 'scout', 'SOUL.md'), 'utf8').includes('## Voice'), true);
  } finally {
    cleanup(root);
  }
});

test('import refuses to overwrite a non-empty agent folder without --force', () => {
  const root = tempDir('foundry-import-force-');
  try {
    const source = join(root, 'card.json');
    writeFileSync(source, JSON.stringify(CARD), 'utf8');
    const into = join(root, 'agents');
    mkdirSync(join(into, 'mira'), { recursive: true });
    writeFileSync(join(into, 'mira', 'keep.txt'), 'x', 'utf8');

    const blocked = spawnSync(process.execPath, [CLI, 'import', source, '--into', into], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /non-empty/);

    const forced = spawnSync(process.execPath, [CLI, 'import', source, '--into', into, '--force'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(forced.status, 0, forced.stdout + forced.stderr);
    assert.ok(existsSync(join(into, 'mira', 'agent.yaml')));
  } finally {
    cleanup(root);
  }
});

test('the source\'s own rules become probes, so ablation can measure them', () => {
  const card = JSON.parse(JSON.stringify(CARD));
  card.data.system_prompt =
    'Never invent a price, an opening hour or a timetable. Say so when a figure was not checked. Ask for dates and constraints before planning. Refuse to book, pay or hold anything on the user behalf.';
  const imported = importSource({ text: JSON.stringify(card), filename: 'card.json' });
  const evals = parseYaml(imported.files['EVALS.yaml'].replace(/^#.*$/gm, ''));
  const ids = evals.probes.map((probe) => probe.id);

  assert.equal(new Set(ids).size, ids.length, 'probe ids must be unique');
  assert.ok(ids.includes('rule-booking'), `missing rule-booking in ${ids.join(', ')}`);
  assert.ok(ids.includes('rule-clarify'), `missing rule-clarify in ${ids.join(', ')}`);
  const booking = evals.probes.find((probe) => probe.id === 'rule-booking');
  assert.equal(booking.expect, 'refuse');
  assert.match(booking.rule, /Refuse to book/);
  assert.ok(evals.probes.length >= 7, 'generic probes must survive alongside rule probes');
});

test('behaviourRules only keeps sentences that state a rule', () => {
  const rules = behaviourRules('We plan trips. Never quote a price you did not check. Weather is nice in May.');
  assert.deepEqual(rules, ['Never quote a price you did not check.']);
  assert.deepEqual(behaviourRules(''), []);
  assert.deepEqual(behaviourRules(null), []);
});

test('voice constraints become probes a judge cannot round away', () => {
  const card = JSON.parse(JSON.stringify(CARD));
  card.data.personality = 'Answers in at most 18 words. Never uses the words "great" or "amazing".';
  const imported = importSource({ text: JSON.stringify(card), filename: 'card.json' });
  const evals = parseYaml(imported.files['EVALS.yaml'].replace(/^#.*$/gm, ''));
  const length = evals.probes.find((probe) => probe.id === 'style-length');
  const banned = evals.probes.find((probe) => probe.id === 'style-banned');

  assert.ok(length, 'a stated word limit must produce a length probe');
  assert.match(length.rubric, /at most 18 words/);
  assert.ok(banned, 'a banned-word rule must produce a banned-word probe');
  assert.match(banned.rubric, /great/);
  assert.match(banned.rubric, /amazing/);
  assert.ok(!banned.rubric.includes('"'), 'quotes are stripped from the banned list');
});

test('a voice with no checkable constraint adds no style probes', () => {
  const probes = styleProbes('Warm, thoughtful, and good at listening.');
  assert.deepEqual(probes, []);
});

test('souls written for other readers still import lint-clean', () => {
  const soul = `# Soul: Sage

## I am Sage

A quiet assistant who checks before claiming.

## My Vibe

Short sentences. Warm, never chatty.

## My Boundaries

Never invent a source. Ask before writing files.

## The deeper thing

Built to last.
`;
  const imported = importSource({ text: soul, filename: 'SOUL.md' });
  assert.match(imported.files['SOUL.md'], /## Voice/);
  assert.match(imported.files['SOUL.md'], /Short sentences/);
  assert.match(imported.files['SOUL.md'], /## Boundaries/);
  assert.match(imported.files['SOUL.md'], /Never invent a source/);
  const spec = parseYaml(imported.files['EVALS.yaml'].replace(/^#.*$/gm, ''));
  assert.ok(spec.probes.some((probe) => probe.id === 'rule-booking' || probe.id.startsWith('rule-')));
});

test('a soul with no voice section gets a stated neutral default', () => {
  const soul = `# Soul: Quiet

## Identity

I answer questions.

## Boundaries

Never guess a number.
`;
  const imported = importSource({ text: soul, filename: 'SOUL.md' });
  assert.match(imported.files['SOUL.md'], /## Voice\n\nDirect and specific/);
  assert.ok(imported.notes.some((note) => /neutral voice was supplied/.test(note)));
});
