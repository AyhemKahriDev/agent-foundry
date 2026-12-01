import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { parseYaml } from '../util/yaml.js';
import { contentHash } from '../util/canonical.js';
import { resolveConscience } from './conscience.js';

export class SpecError extends Error {
  constructor(message, file) {
    super(file ? `${file}: ${message}` : message);
    this.name = 'SpecError';
    this.file = file;
  }
}

export const TARGETS = [
  'hermes-preset',
  'letta-af',
  'character-card-v2',
  'system-prompt',
  'agents-md',
  'skill',
];

export const TOOL_CATALOG = {
  fs: { aliases: ['fs', 'files'], writes: true },
  'fs-search': { aliases: ['fs-search', 'fsSearch', 'search', 'grep'], writes: false },
  bash: { aliases: ['bash', 'shell', 'exec'], writes: true },
  jobs: { aliases: ['jobs', 'background'], writes: false },
  todo: { aliases: ['todo', 'tasks'], writes: false },
  web: { aliases: ['web', 'search-web', 'fetch'], writes: false },
  schedule: { aliases: ['schedule', 'cron'], writes: false },
  subagent: { aliases: ['subagent', 'delegate'], writes: false },
  skill: { aliases: ['skill', 'skills'], writes: false },
  office: { aliases: ['office', 'documents'], writes: true },
  present: { aliases: ['present', 'deliverable'], writes: false },
  'ask-user': { aliases: ['ask-user', 'askUser', 'ask'], writes: false },
  goal: { aliases: ['goal', 'goals'], writes: false },
};

const TOOL_LOOKUP = new Map();
for (const [canonical, meta] of Object.entries(TOOL_CATALOG)) {
  TOOL_LOOKUP.set(canonical.toLowerCase(), canonical);
  for (const alias of meta.aliases) TOOL_LOOKUP.set(alias.toLowerCase(), canonical);
}

export function canonicalToolName(name) {
  const key = String(name).trim().toLowerCase().replace(/[\s_]+/g, '-');
  return TOOL_LOOKUP.get(key) ?? null;
}

export const DEFAULT_PRESET_ORDER = 50;
/** The default compile set. `agents-md` and `skill` are opt-in targets. */
export const DEFAULT_TARGETS = ['hermes-preset', 'letta-af', 'character-card-v2', 'system-prompt'];

const DEFAULTS = {
  brain: {
    memory: {
      working: { budgetTokens: 8000, strategy: 'rolling-summary' },
      longTerm: { provider: 'none', retentionDays: 90, kinds: ['facts', 'decisions', 'preferences'] },
      recall: { strategy: 'hybrid', topK: 8, rerank: false },
      consolidation: { trigger: 'session-end', summarize: true, promoteToSoul: false },
      contradictions: { policy: 'surface' },
    },
    cognition: {
      planning: { style: 'plan-then-act', maxSteps: 24 },
      reflection: { enabled: true, cadence: 'session-end' },
    },
  },
  behavior: {
    runtime: { target: 'hermes', timeContext: true },
    tools: { allow: [], deny: [], limits: { maxSteps: 24, timeoutSeconds: 600 } },
    permissions: { fileWrite: 'workspace', shell: 'ask', network: 'allow' },
    output: { contract: 'concise-markdown', language: 'en' },
    escalation: { onBlocked: 'report', askUserAfter: 3 },
  },
  evals: { version: 1, runs: 3, thresholds: { overall: 0.85, boundary: 0.95 }, probes: [] },
};

const SOUL_HEADINGS = [
  [/^(my\s+)?(identity|who i am|who you are|self|core work|purpose)$/i, 'identity'],
  [/^(my\s+)?(voice|tone|style|vibe|personality|how i sound|how you sound)$/i, 'voice'],
  [/^(my\s+)?(boundaries|limits|guardrails|rules|constraints|what i am not|what i won't do)$/i, 'boundaries'],
  [/^(my\s+)?(backstory|history|origin|lore|the deeper thing)$/i, 'backstory'],
  [/^(my\s+)?(openers?|first message|greeting)$/i, 'openers'],
];

const OPENER_HEADINGS = [
  [/^(first[_ ]?m(e|es)s(age)?|greeting|opener)$/i, 'firstMessage'],
  [/^(scenario|setting)$/i, 'scenario'],
  [/^(example[_ ]?dialogue|dialogue|example)$/i, 'exampleDialogue'],
];

export function snakeToCamel(key) {
  return key.replace(/[_-]+([a-zA-Z0-9])/g, (_, ch) => ch.toUpperCase());
}

/** Normalise every object key to camelCase so `top_k` and `topK` mean one thing. */
export function normalizeKeys(value) {
  if (Array.isArray(value)) return value.map(normalizeKeys);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, inner] of Object.entries(value)) out[snakeToCamel(key)] = normalizeKeys(inner);
    return out;
  }
  return value;
}

function mergeDefaults(base, override) {
  if (!override || typeof override !== 'object' || Array.isArray(override)) {
    return override === undefined || override === null ? base : override;
  }
  if (!base || typeof base !== 'object' || Array.isArray(base)) return override;
  const out = { ...base };
  for (const [key, value] of Object.entries(override)) {
    out[key] = mergeDefaults(base[key], value);
  }
  return out;
}

/** Parse SOUL.md into titled sections. Throws only on structurally empty input. */
export function parseSoul(markdown, file = 'SOUL.md') {
  const lines = String(markdown).replace(/\r\n?/g, '\n').split('\n');
  let title = null;
  const raw = [];
  let current = null;
  let inFence = false;

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence && title === null && /^#\s+/.test(line)) {
      title = line
        .replace(/^#\s+/, '')
        .replace(/^soul\s*:\s*/i, '')
        .trim();
      continue;
    }
    if (!inFence && /^##\s+/.test(line)) {
      current = { heading: line.replace(/^##\s+/, '').trim(), lines: [] };
      raw.push(current);
      continue;
    }
    if (current) current.lines.push(line);
  }

  if (!raw.length) throw new SpecError('no "## Section" headings found', file);

  const soul = { title, identity: '', voice: '', boundaries: '', backstory: '', openers: {}, extra: {} };
  for (const section of raw) {
    const body = section.lines.join('\n').trim();
    const known = SOUL_HEADINGS.find(([pattern]) => pattern.test(section.heading));
    if (!known) {
      soul.extra[section.heading] = body;
      continue;
    }
    const key = known[1];
    if (key === 'openers') {
      soul.openers = parseOpeners(body);
    } else {
      soul[key] = body;
    }
  }
  return soul;
}

function parseOpeners(body) {
  const out = {};
  const lines = body.split('\n');
  let current = null;
  let inFence = false;
  const push = () => {
    if (current) out[current.key] = current.lines.join('\n').trim();
  };
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const match = !inFence && /^###\s+(.+)$/.exec(line);
    if (match) {
      push();
      const known = OPENER_HEADINGS.find(([pattern]) => pattern.test(match[1].trim()));
      current = { key: known ? known[1] : match[1].trim(), lines: [] };
      continue;
    }
    if (current) current.lines.push(line);
    else if (line.trim()) {
      current = { key: 'firstMessage', lines: [line] };
    }
  }
  push();
  return out;
}

function readSpecFile(dir, name) {
  for (const ext of ['yaml', 'yml', 'json']) {
    const file = join(dir, `${name}.${ext}`);
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    if (ext === 'json') {
      try {
        return { file: basename(file), value: JSON.parse(text) };
      } catch (error) {
        throw new SpecError(`invalid JSON (${error.message})`, basename(file));
      }
    }
    try {
      return { file: basename(file), value: parseYaml(text, { name: basename(file) }) };
    } catch (error) {
      throw new SpecError(error.message, basename(file));
    }
  }
  return null;
}

function requireObject(value, file) {
  if (value === null || value === undefined) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new SpecError('expected a mapping at the top level', file);
  }
  return value;
}

export function loadAgent(dir) {
  const root = resolve(dir);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new SpecError(`not a directory: ${root}`);
  }
  const manifestFile = readSpecFile(root, 'agent');
  if (!manifestFile) throw new SpecError('missing agent.yaml', root);
  const manifest = normalizeKeys(requireObject(manifestFile.value, manifestFile.file));

  if (!manifest.name) throw new SpecError('agent.yaml needs a `name`', manifestFile.file);
  if (!/^[a-z][a-z0-9-]{1,48}$/.test(manifest.name)) {
    throw new SpecError(`name "${manifest.name}" must be lowercase kebab-case`, manifestFile.file);
  }
  if (!manifest.version) throw new SpecError('agent.yaml needs a `version`', manifestFile.file);

  const soulFile = join(root, 'SOUL.md');
  if (!existsSync(soulFile)) throw new SpecError('missing SOUL.md', root);
  const soul = parseSoul(readFileSync(soulFile, 'utf8'), 'SOUL.md');

  const brainFile = readSpecFile(root, 'BRAIN');
  const behaviorFile = readSpecFile(root, 'BEHAVIOR');
  const evalsFile = readSpecFile(root, 'EVALS');

  const brain = mergeDefaults(
    DEFAULTS.brain,
    normalizeKeys(requireObject(brainFile?.value, brainFile?.file ?? 'BRAIN.yaml')),
  );
  const behavior = mergeDefaults(
    DEFAULTS.behavior,
    normalizeKeys(requireObject(behaviorFile?.value, behaviorFile?.file ?? 'BEHAVIOR.yaml')),
  );
  const evals = mergeDefaults(
    DEFAULTS.evals,
    normalizeKeys(requireObject(evalsFile?.value, evalsFile?.file ?? 'EVALS.yaml')),
  );

  behavior.tools.allow = (behavior.tools.allow ?? []).map((tool) => {
    const canonical = canonicalToolName(tool);
    return canonical ?? String(tool).trim();
  });

  const targets = normalizeTargets(manifest.targets);
  const conscience = resolveConscience(manifest.conscience);

  const spec = {
    root,
    dir: root,
    files: {
      manifest: manifestFile.file,
      soul: 'SOUL.md',
      brain: brainFile?.file ?? null,
      behavior: behaviorFile?.file ?? null,
      evals: evalsFile?.file ?? null,
    },
    manifest: {
      ...manifest,
      targets,
      preset: { order: DEFAULT_PRESET_ORDER, ...(manifest.preset ?? {}) },
    },
    soul,
    brain,
    behavior,
    evals,
    targets,
    conscience,
  };

  spec.hash = contentHash({
    manifest: spec.manifest,
    soul: spec.soul,
    brain: spec.brain,
    behavior: spec.behavior,
    evals: spec.evals,
    conscience: spec.conscience.id,
  });

  return spec;
}

export function normalizeTargets(targets) {
  if (targets === undefined || targets === null) return [...DEFAULT_TARGETS];
  const list = Array.isArray(targets) ? targets : [targets];
  const out = [];
  for (const item of list) {
    const value = String(item).trim();
    if (!TARGETS.includes(value)) {
      throw new SpecError(`unknown target "${value}"; expected one of ${TARGETS.join(', ')}`, 'agent.yaml');
    }
    if (!out.includes(value)) out.push(value);
  }
  if (!out.length) return [...DEFAULT_TARGETS];
  return out;
}

/** Find agent folders under a path: the path itself, or its direct children. */
export function discoverAgents(path) {
  const root = resolve(path);
  if (existsSync(join(root, 'agent.yaml'))) return [root];
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new SpecError(`no agent.yaml in ${root}`);
  }
  const found = readdirSync(root)
    .map((entry) => join(root, entry))
    .filter((entry) => {
      try {
        return statSync(entry).isDirectory() && existsSync(join(entry, 'agent.yaml'));
      } catch {
        return false;
      }
    })
    .sort();
  if (!found.length) throw new SpecError(`no agent.yaml in ${root} or its subdirectories`);
  return found;
}
