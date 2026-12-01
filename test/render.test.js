import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { loadAgent } from '../src/spec/load.js';
import { renderSpec, renderTarget } from '../src/render/index.js';
import { parseYaml } from '../src/util/yaml.js';
import { composeSystemPrompt } from '../src/render/shared.js';
import { EXAMPLE, GOLDEN, copyExample, patchFile, cleanup, flatten } from '../testkit/helpers.js';

const spec = loadAgent(EXAMPLE);
const goldenDir = join(GOLDEN, 'scout');

test('every target matches its golden file', () => {
  const files = flatten(renderSpec(spec, spec.targets));
  const expected = readdirSync(goldenDir)
    .flatMap((target) => readdirSync(join(goldenDir, target)).map((file) => `${target}/${file}`))
    .sort();
  assert.deepEqual(Object.keys(files).sort(), expected);
  for (const relative of expected) {
    assert.equal(files[relative], readFileSync(join(goldenDir, relative), 'utf8'), `${relative} drifted`);
  }
});

test('rendering is deterministic and does not depend on target order', () => {
  const a = flatten(renderSpec(spec, spec.targets));
  const b = flatten(renderSpec(spec, [...spec.targets].reverse()));
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(renderSpec(spec)), JSON.stringify(renderSpec(spec)));
});

test('the Hermes patch is valid YAML with one preset row', () => {
  const { files } = renderTarget(spec, 'hermes-preset');
  const text = files['scout.cordis.patch.yml'];
  const parsed = parseYaml(text, { name: 'patch' });
  assert.equal(parsed.length, 1);
  const row = parsed[0].insert[0];
  assert.equal(row.id, 'preset-scout');
  assert.equal(row.name, 'opencode/hermes-agent-preset');
  assert.equal(row.config.id, 'scout');
  assert.equal(row.config.order, 40);
  const persona = row.config.plugins.find((plugin) => plugin.id === 'persona');
  assert.match(persona.config.prefix, /^You are Scout\./);
  assert.match(persona.config.suffix, /## How You Operate/);
  assert.match(persona.config.prefix, /Never produce sexual content involving minors/);
});

test('shell permission never drops the bash row', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'BEHAVIOR.yaml', '  allow: [fs, fs-search, web, todo, ask-user]', '  allow: [fs, bash]');
    patchFile(dir, 'BEHAVIOR.yaml', '  shell: never', '  shell: ask');
    assert.match(renderTarget(loadAgent(dir), 'hermes-preset').files['scout.cordis.patch.yml'], /hermes-tool-bash/);

    patchFile(dir, 'BEHAVIOR.yaml', '  shell: ask', '  shell: never');
    assert.doesNotMatch(
      renderTarget(loadAgent(dir), 'hermes-preset').files['scout.cordis.patch.yml'],
      /hermes-tool-bash/,
    );
  } finally {
    cleanup(dirname(dir));
  }
});

test('fileWrite none renders fs read-only', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'BEHAVIOR.yaml', '  fileWrite: workspace', '  fileWrite: none');
    const text = renderTarget(loadAgent(dir), 'hermes-preset').files['scout.cordis.patch.yml'];
    const parsed = parseYaml(text, { name: 'patch' });
    const fs = parsed[0].insert[0].config.plugins.find((plugin) => plugin.id === 'tool-fs');
    assert.equal(fs.config.read, true);
    assert.equal(fs.config.write, false);
    assert.equal(fs.config.edit, false);
  } finally {
    cleanup(dirname(dir));
  }
});

test('the character card is chara_card_v2 with provenance', () => {
  const { files } = renderTarget(spec, 'character-card-v2');
  const card = JSON.parse(files['scout.card.json']);
  assert.equal(card.spec, 'chara_card_v2');
  assert.equal(card.spec_version, '2.0');
  assert.equal(card.data.name, 'Scout');
  assert.match(card.data.first_mes, /What do you need verified/);
  assert.match(card.data.description, /I am Scout/);
  assert.match(card.data.personality, /Terse/);
  assert.match(card.data.system_prompt, /## How You Operate/);
  assert.match(card.data.post_history_instructions, /Never produce sexual content involving minors/);
  assert.equal(card.data.character_version, '0.1.0');
  assert.equal(card.data.extensions.foundry.specHash, spec.hash);
  assert.ok(card.data.tags.includes('conscience:standard'));
});

test('the .af carries the same system prompt as every other target', () => {
  const { files } = renderTarget(spec, 'letta-af');
  const doc = JSON.parse(files['scout.af']);
  assert.deepEqual(Object.keys(doc).sort(), [
    'agents',
    'blocks',
    'files',
    'groups',
    'mcp_servers',
    'metadata',
    'sources',
    'tools',
  ]);
  assert.equal(doc.agents[0].system, composeSystemPrompt(spec));
  assert.deepEqual(
    doc.blocks.map((block) => block.label),
    ['persona', 'about_user', 'memory_policy'],
  );
  assert.deepEqual(doc.agents[0].block_ids, ['block-persona', 'block-human', 'block-memory-policy']);
  const policy = doc.blocks.find((block) => block.label === 'memory_policy');
  assert.equal(policy.read_only, true);
  assert.match(policy.value, /Recall: hybrid, top 8|Recall: hybrid, top 10/);
  assert.match(policy.value, /Consolidate: session-end/);
  assert.equal(doc.agents[0].llm_config.model, 'deepseek-v4.1-flash');
  assert.equal(doc.agents[0].llm_config.context_window, 128000);
  assert.deepEqual(doc.agents[0].metadata.x_foundry.tools_required, spec.behavior.tools.allow);
  assert.equal(doc.agents[0].metadata.specHash, spec.hash);
});

test('the system prompt target is self-contained', () => {
  const { files } = renderTarget(spec, 'system-prompt');
  const text = files['scout.system.md'];
  assert.match(text, /^You are Scout\./);
  assert.match(text, /## Boundaries/);
  assert.match(text, /Never help circumvent a third party system's access controls\./);
  assert.match(text, /## How You Operate/);

  const sidecar = JSON.parse(files['scout.system.json']);
  assert.equal(sidecar.systemPrompt.hash, spec.hash);
  assert.equal(sidecar.conscience.id, 'standard');
  assert.deepEqual(sidecar.tools, spec.behavior.tools.allow);
  assert.equal(sidecar.systemPrompt.characters, text.length);
});

test('only the targets an agent declares are produced', () => {
  const results = renderSpec(spec, ['system-prompt']);
  assert.equal(results.length, 1);
  assert.deepEqual(Object.keys(results[0].files).sort(), ['scout.system.json', 'scout.system.md']);
});

test('AGENTS.md and SKILL.md carry the same soul and contract', () => {
  const agents = renderTarget(spec, 'agents-md');
  const md = agents.files['scout.AGENTS.md'];
  assert.match(md, /^<!-- generated by agent-foundry from scout 0\.1\.0; spec: [0-9a-f]{64}/);
  assert.match(md, /## Identity/);
  assert.match(md, /## Voice/);
  assert.match(md, /## How You Operate/);
  assert.match(md, /Tools you may use: fs, fs-search, web, todo, ask-user/);
  assert.match(md, /## Memory/);

  const skill = renderTarget(spec, 'skill');
  const sk = skill.files['scout.SKILL.md'];
  assert.match(sk, /^---\nname: scout\ndescription: ".+"\n---\n/);
  assert.match(sk, /## When to use/);
  assert.match(sk, /## Instructions/);
  assert.match(sk, /Tools you may use/);
  assert.match(sk, /generated by agent-foundry from scout/);
});

test('an unknown target is rejected', () => {
  assert.throws(() => renderTarget(spec, 'openai-assistants'), /unknown target/);
});
