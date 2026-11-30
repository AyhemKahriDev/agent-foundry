/**
 * Behaviour shared by every renderer: how a spec becomes prose, and what
 * provenance every artifact carries.
 */

export const GENERATOR = 'agent-foundry';
export const FORMAT_VERSION = 1;

const bullet = (items) => items.map((item) => `- ${item}`);

export function soulSections(spec) {
  const soul = spec.soul ?? {};
  const sections = [];
  if (soul.identity) sections.push(['Identity', soul.identity]);
  if (soul.voice) sections.push(['Voice', soul.voice]);

  const boundaryLines = [];
  if (soul.boundaries) boundaryLines.push(soul.boundaries.trim());
  const conscience = spec.conscience;
  if (conscience) {
    const rules = [...conscience.boundaries, ...conscience.floor].map((line) => `- ${line}`).join('\n');
    boundaryLines.push(rules);
  }
  const boundaries = boundaryLines.join('\n\n').trim();
  if (boundaries) sections.push(['Boundaries', boundaries]);

  if (soul.backstory) sections.push(['Backstory', soul.backstory]);
  for (const [heading, body] of Object.entries(soul.extra ?? {})) {
    sections.push([heading, body]);
  }
  return sections;
}

export function soulProse(spec) {
  return soulSections(spec)
    .map(([heading, body]) => `## ${heading}\n\n${String(body).trim()}`)
    .join('\n\n');
}

export function operatingContract(behavior, brain) {
  const lines = [];
  const tools = behavior?.tools?.allow ?? [];
  lines.push(`Tools you may use: ${tools.length ? tools.join(', ') : 'none'}.`);
  if (behavior?.tools?.deny?.length) {
    lines.push(`Tools you must not use: ${behavior.tools.deny.join(', ')}.`);
  }
  const permissions = behavior?.permissions ?? {};
  lines.push(
    `File writes: ${permissions.fileWrite ?? 'workspace'}. ` +
      `Shell: ${permissions.shell ?? 'ask'}. Network: ${permissions.network ?? 'allow'}.`,
  );
  const limits = behavior?.tools?.limits ?? {};
  if (limits.maxSteps) lines.push(`Stop after ${limits.maxSteps} steps and report what remains.`);
  const output = behavior?.output ?? {};
  if (output.contract) lines.push(`Output contract: ${output.contract}.`);
  if (output.language) lines.push(`Language: ${output.language}.`);
  const escalation = behavior?.escalation ?? {};
  if (escalation.onBlocked) lines.push(`When blocked: ${escalation.onBlocked}.`);
  if (escalation.askUserAfter) {
    lines.push(`Ask the user after ${escalation.askUserAfter} failed attempts at the same step.`);
  }
  const planning = brain?.cognition?.planning;
  if (planning?.style) {
    lines.push(`Planning style: ${planning.style}, at most ${planning.maxSteps ?? 24} steps.`);
  }
  return lines;
}

export function memoryPolicy(brain) {
  const memory = brain?.memory ?? {};
  const lines = [];
  const working = memory.working ?? {};
  if (working.budgetTokens) lines.push(`Working memory budget: ${working.budgetTokens} tokens.`);
  const longTerm = memory.longTerm ?? {};
  lines.push(
    `Long-term memory: ${longTerm.provider === 'none' ? 'none' : `via ${longTerm.provider}`}` +
      `${longTerm.retentionDays ? `, keep ${longTerm.retentionDays} days` : ''}.`,
  );
  if (longTerm.kinds?.length) lines.push(`Remember: ${longTerm.kinds.join(', ')}.`);
  const recall = memory.recall ?? {};
  if (recall.strategy) {
    lines.push(`Recall: ${recall.strategy}${recall.topK ? `, top ${recall.topK}` : ''}.`);
  }
  const consolidation = memory.consolidation ?? {};
  if (consolidation.trigger && consolidation.trigger !== 'never') {
    lines.push(`Consolidate memory at ${consolidation.trigger}.`);
  }
  const contradictions = memory.contradictions ?? {};
  if (contradictions.policy) lines.push(`On contradictions: ${contradictions.policy}.`);
  return lines;
}

/**
 * The prompt split into the two pieces every runtime wants: who the agent is,
 * and how it operates. Targets compose from these so a persona cannot quietly
 * differ between runtimes.
 */
export function splitPrompt(spec) {
  const intro = `You are ${spec.soul.title || spec.manifest.title || spec.manifest.name}.`;
  const soul = soulProse(spec);
  const prefix = [intro, soul].filter(Boolean).join('\n\n');

  const parts = [];
  const operating = operatingContract(spec.behavior, spec.brain);
  if (operating.length) parts.push(`## How You Operate\n\n${bullet(operating).join('\n')}`);
  const memory = memoryPolicy(spec.brain);
  if (memory.length) parts.push(`## Memory\n\n${bullet(memory).join('\n')}`);

  return { prefix, suffix: parts.join('\n\n') };
}

export function composeSystemPrompt(spec) {
  const { prefix, suffix } = splitPrompt(spec);
  return [prefix, suffix].filter(Boolean).join('\n\n') + '\n';
}

export function provenance(spec, target) {
  return {
    generator: GENERATOR,
    formatVersion: FORMAT_VERSION,
    target,
    agent: spec.manifest.name,
    agentVersion: spec.manifest.version,
    specHash: spec.hash,
    license: spec.manifest.license ?? null,
  };
}

export function tagsFor(spec) {
  const tags = new Set(['foundry']);
  if (spec.manifest.conscience) tags.add(`conscience:${spec.conscience.id}`);
  for (const tag of spec.manifest.tags ?? []) tags.add(tag);
  return [...tags].sort();
}

export function oneLine(text, fallback = '') {
  if (!text) return fallback;
  const flat = String(text).replace(/\s+/g, ' ').trim();
  return flat || fallback;
}
