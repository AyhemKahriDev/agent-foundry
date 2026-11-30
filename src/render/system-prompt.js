import { splitPrompt, soulSections, composeSystemPrompt, provenance } from './shared.js';

/**
 * Compile to a plain system prompt plus a JSON sidecar. This is the target that
 * works with anything: a raw API call, a local model server, or another
 * harness that only accepts a system message.
 */
export function renderSystemPrompt(spec) {
  const { prefix, suffix } = splitPrompt(spec);
  const text = composeSystemPrompt(spec);
  const sections = soulSections(spec).map(([heading, body]) => ({
    heading,
    characters: String(body).length,
  }));

  const sidecar = {
    ...provenance(spec, 'system-prompt'),
    name: spec.manifest.title ?? spec.manifest.name,
    description: spec.manifest.description ?? null,
    systemPrompt: {
      characters: text.length,
      sections,
      hash: null,
    },
    prefix,
    suffix,
    conscience: {
      id: spec.conscience.id,
      stance: spec.conscience.stance,
      disclosure: spec.conscience.disclosure,
      floor: spec.conscience.floor,
    },
    tools: spec.behavior.tools.allow ?? [],
    permissions: spec.behavior.permissions ?? {},
    memory: spec.brain.memory,
    model: spec.behavior.runtime?.model ?? null,
  };
  sidecar.systemPrompt.hash = spec.hash;

  return {
    files: {
      [`${spec.manifest.name}.system.md`]: text,
      [`${spec.manifest.name}.system.json`]: `${JSON.stringify(sidecar, null, 2)}\n`,
    },
    notes: [`${text.length} characters, ${sections.length} soul sections`],
  };
}
