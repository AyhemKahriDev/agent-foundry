import { composeSystemPrompt, soulProse, provenance, oneLine, tagsFor } from './shared.js';

const HUMAN_BLOCK = [
  'Facts and context about the user.',
  '',
  'Name: [unknown]',
  'Role/Work: [unknown]',
  'Current projects: [unknown]',
  'Expertise level: [unknown]',
  'Preferences: [unknown]',
  '',
  'Updated as I learn. I do not ask for information that is already here.',
].join('\n');

function llmConfig(model) {
  if (!model) return null;
  const provider = typeof model === 'string' ? null : model.provider;
  const name = typeof model === 'string' ? model : model.model;
  if (!name) return null;
  return {
    model: name,
    display_name: null,
    model_endpoint_type: provider ?? null,
    provider_name: provider ?? null,
    context_window: typeof model === 'object' ? (model.contextWindow ?? 0) : 0,
    temperature: typeof model === 'object' ? (model.temperature ?? 1.0) : 1.0,
    max_tokens: typeof model === 'object' ? (model.maxTokens ?? 8192) : 8192,
    enable_reasoner: typeof model === 'object' ? (model.reasoner ?? true) : true,
  };
}

function policyBlockValue(memory) {
  const lines = [];
  if (memory.working?.budgetTokens) lines.push(`Working memory: ${memory.working.budgetTokens} tokens.`);
  if (memory.longTerm?.provider) {
    lines.push(
      `Long-term: ${memory.longTerm.provider === 'none' ? 'none' : `via ${memory.longTerm.provider}`}` +
        `${memory.longTerm.retentionDays ? `, ${memory.longTerm.retentionDays} days` : ''}.`,
    );
  }
  if (memory.longTerm?.kinds?.length) lines.push(`Remember: ${memory.longTerm.kinds.join(', ')}.`);
  if (memory.recall?.strategy) lines.push(`Recall: ${memory.recall.strategy}, top ${memory.recall.topK ?? 8}.`);
  if (memory.consolidation?.trigger) lines.push(`Consolidate: ${memory.consolidation.trigger}.`);
  if (memory.contradictions?.policy) lines.push(`Contradictions: ${memory.contradictions.policy}.`);
  return lines.join('\n');
}

/**
 * Compile to Letta Agent File (.af): portable stateful-agent JSON.
 *
 * Tools are emitted as required capabilities rather than inline Python source,
 * so the file stays declarative and binds to whatever tool registry the target
 * Letta deployment actually has. BRAIN.yaml becomes a read-only memory block,
 * not a sentence inside the prompt.
 */
export function renderLettaAf(spec) {
  const name = spec.manifest.name;
  const title = spec.manifest.title ?? name;
  const memory = spec.brain?.memory ?? {};
  const personaLimit = Math.min(20000, Math.max(2000, Number(memory.working?.budgetTokens ?? 8000) * 4));
  const blocks = [
    {
      id: 'block-persona',
      label: 'persona',
      description: 'Who this agent is, in its own words.',
      value: soulProse(spec),
      limit: personaLimit,
      read_only: false,
      metadata: {},
    },
    {
      id: 'block-human',
      label: 'about_user',
      description: 'Durable facts about the user.',
      value: HUMAN_BLOCK,
      limit: 20000,
      read_only: false,
      metadata: {},
    },
    {
      id: 'block-memory-policy',
      label: 'memory_policy',
      description: 'How this agent remembers, as declared in BRAIN.yaml.',
      value: policyBlockValue(memory),
      limit: 2000,
      read_only: true,
      metadata: { source: 'BRAIN.yaml' },
    },
  ];

  const agent = {
    id: `agent-${name}`,
    name: title,
    description: oneLine(spec.manifest.description, title),
    system: composeSystemPrompt(spec),
    memory_blocks: [],
    block_ids: blocks.map((block) => block.id),
    tool_ids: [],
    tools: [],
    tool_rules: [],
    tags: tagsFor(spec),
    include_base_tools: true,
    llm_config: llmConfig(spec.behavior.runtime?.model),
    metadata: {
      ...provenance(spec, 'letta-af'),
      x_foundry: {
        tools_required: spec.behavior.tools.allow ?? [],
        conscience: spec.conscience.id,
        memory: spec.brain.memory,
        note: 'Tool declarations are capabilities; bind them to this deployment\'s tool registry.',
      },
    },
  };

  const document = {
    agents: [agent],
    blocks,
    sources: [],
    tools: [],
    groups: [],
    files: [],
    mcp_servers: [],
    metadata: {
      ...provenance(spec, 'letta-af'),
      format: 'agent-file',
    },
  };

  return {
    files: { [`${name}.af`]: `${JSON.stringify(document, null, 2)}\n` },
    notes: ['tools are declared in metadata.x_foundry.tools_required, not as inline source'],
  };
}
