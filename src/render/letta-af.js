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

/**
 * Compile to Letta Agent File (.af): portable stateful-agent JSON.
 *
 * Tools are emitted as required capabilities rather than inline Python source,
 * so the file stays declarative and binds to whatever tool registry the target
 * Letta deployment actually has.
 */
export function renderLettaAf(spec) {
  const name = spec.manifest.name;
  const title = spec.manifest.title ?? name;
  const blocks = [
    {
      id: 'block-persona',
      label: 'persona',
      description: 'Who this agent is, in its own words.',
      value: soulProse(spec),
      limit: 20000,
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
