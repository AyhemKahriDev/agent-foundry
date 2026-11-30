import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderHermesPreset } from './hermes-preset.js';
import { renderLettaAf } from './letta-af.js';
import { renderCharacterCard } from './character-card.js';
import { renderSystemPrompt } from './system-prompt.js';
import { renderAgentsMd } from './agents-md.js';
import { renderSkill } from './skill.js';

export const RENDERERS = {
  'hermes-preset': renderHermesPreset,
  'letta-af': renderLettaAf,
  'character-card-v2': renderCharacterCard,
  'system-prompt': renderSystemPrompt,
  'agents-md': renderAgentsMd,
  skill: renderSkill,
};

export const TARGET_LIST = Object.keys(RENDERERS);

/**
 * Render one target. Pure: returns filenames and contents, writes nothing.
 * Identical specs always produce identical bytes.
 */
export function renderTarget(spec, target) {
  const renderer = RENDERERS[target];
  if (!renderer) throw new Error(`unknown target "${target}"; expected ${TARGET_LIST.join(', ')}`);
  const result = renderer(spec);
  return { target, files: result.files ?? {}, notes: result.notes ?? [] };
}

export function renderSpec(spec, targets = spec.targets) {
  return targets.map((target) => renderTarget(spec, target));
}

/**
 * Write rendered targets to `<outDir>/<agent>/<target>/<file>`.
 * @returns {Array<{target: string, path: string, bytes: number}>}
 */
export function writeArtifacts(agentName, results, outDir) {
  const written = [];
  for (const result of results) {
    const dir = resolve(outDir, agentName, result.target);
    mkdirSync(dir, { recursive: true });
    for (const [filename, content] of Object.entries(result.files)) {
      const path = join(dir, filename);
      writeFileSync(path, content, 'utf8');
      written.push({ target: result.target, path, bytes: Buffer.byteLength(content, 'utf8') });
    }
  }
  return written;
}
