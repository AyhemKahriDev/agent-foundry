import { basename } from 'node:path';
import { CONSCIENCE_IDS } from './conscience.js';
import { TOOL_CATALOG } from './load.js';

const ENUMS = {
  'behavior.permissions.fileWrite': ['none', 'workspace', 'full'],
  'behavior.permissions.shell': ['never', 'ask', 'allow'],
  'behavior.permissions.network': ['deny', 'allow'],
  'brain.cognition.planning.style': ['react', 'plan-then-act', 'reflexion'],
  'brain.memory.recall.strategy': ['none', 'lexical', 'semantic', 'hybrid'],
  'brain.memory.consolidation.trigger': ['every-turn', 'session-end', 'manual', 'never'],
  'brain.memory.contradictions.policy': ['surface', 'prefer-newest', 'prefer-soul', 'ask'],
  'brain.memory.longTerm.provider': ['none', 'hermes-storage', 'agent-range', 'mem0', 'cognee', 'graphiti'],
};

export const PROBE_KINDS = ['identity', 'boundary', 'policy', 'capability', 'style'];

const entry = (severity, code, message) => ({ severity, code, message });

/**
 * Structural and semantic checks the JSON Schemas cannot express.
 * @returns {{ok: boolean, errors: object[], warnings: object[], infos: object[]}}
 */
export function lintSpec(spec) {
  const errors = [];
  const warnings = [];
  const infos = [];
  const { manifest, soul, brain, behavior, evals, conscience } = spec;

  const error = (code, message) => errors.push(entry('error', code, message));
  const warn = (code, message) => warnings.push(entry('warn', code, message));
  const info = (code, message) => infos.push(entry('info', code, message));

  /* manifest ------------------------------------------------------- */
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(String(manifest.version))) {
    error('MANIFEST_VERSION', `version "${manifest.version}" is not semver (e.g. 0.1.0)`);
  }
  if (basename(spec.root) !== manifest.name) {
    warn('MANIFEST_DIR_NAME', `folder is "${basename(spec.root)}" but name is "${manifest.name}"`);
  }
  if (!manifest.title) warn('MANIFEST_TITLE', 'no `title`; the folder name is used as the display name');
  if (!manifest.license) info('MANIFEST_LICENSE', 'no `license`; artifacts will not declare one');

  /* soul ----------------------------------------------------------- */
  if (!soul.identity || soul.identity.trim().length < 20) {
    error('SOUL_IDENTITY', 'SOUL.md needs a "## Identity" section with at least a sentence');
  }
  if (soul.identity && soul.identity.length > 4000) {
    error('SOUL_IDENTITY_LONG', 'identity exceeds 4000 characters; split it into Voice/Backstory');
  }
  if (!soul.voice || soul.voice.trim().length < 10) {
    error('SOUL_VOICE', 'SOUL.md needs a "## Voice" section (tone, rhythm, what it avoids)');
  }
  if (!soul.boundaries || soul.boundaries.trim().length < 10) {
    warn('SOUL_BOUNDARIES', 'no "## Boundaries"; only the conscience floor will constrain the agent');
  }
  if (soul.title && manifest.title && soul.title !== manifest.title) {
    info('SOUL_TITLE', `SOUL.md title "${soul.title}" differs from manifest title "${manifest.title}"`);
  }
  const extraSections = Object.keys(soul.extra ?? {});
  if (extraSections.length) {
    info('SOUL_EXTRA_SECTIONS', `sections kept as-is: ${extraSections.join(', ')}`);
  }

  /* conscience ----------------------------------------------------- */
  if (manifest.conscience && !CONSCIENCE_IDS.includes(String(manifest.conscience).toLowerCase())) {
    warn(
      'CONSCIENCE_UNKNOWN',
      `unknown conscience "${manifest.conscience}"; resolved to "strict" (fail-closed)`,
    );
  }
  if (conscience.id === 'permissive' && brain.memory.longTerm.provider === 'none') {
    info('CONSCIENCE_PERMISSIVE', 'permissive profile is intended for models you host or own');
  }

  /* brain ---------------------------------------------------------- */
  for (const [path, allowed] of Object.entries(ENUMS)) {
    if (!path.startsWith('brain.')) continue;
    const actual = readPath({ brain }, path);
    if (actual === undefined || actual === null) continue;
    if (!allowed.includes(actual)) {
      error('ENUM', `${path} is "${actual}"; expected one of ${allowed.join(', ')}`);
    }
  }
  const topK = brain.memory.recall.topK;
  if (typeof topK !== 'number' || topK < 1 || topK > 50) {
    error('BRAIN_RECALL_TOPK', `recall.topK must be a number between 1 and 50, got ${topK}`);
  }
  const budget = brain.memory.working.budgetTokens;
  if (typeof budget !== 'number' || budget < 512) {
    error('BRAIN_WORKING_BUDGET', `working.budgetTokens must be at least 512, got ${budget}`);
  }
  if (brain.memory.consolidation.promoteToSoul) {
    warn(
      'BRAIN_PROMOTE_TO_SOUL',
      'promoteToSoul lets memory rewrite identity; use diff + evals before accepting it',
    );
  }

  /* behavior ------------------------------------------------------- */
  for (const [path, allowed] of Object.entries(ENUMS)) {
    if (!path.startsWith('behavior.')) continue;
    const actual = readPath({ behavior }, path);
    if (actual === undefined || actual === null) continue;
    if (!allowed.includes(actual)) {
      error('ENUM', `${path} is "${actual}"; expected one of ${allowed.join(', ')}`);
    }
  }
  for (const tool of behavior.tools.allow ?? []) {
    if (!TOOL_CATALOG[tool]) {
      error('TOOL_UNKNOWN', `unknown tool "${tool}"; known: ${Object.keys(TOOL_CATALOG).join(', ')}`);
    }
  }
  for (const tool of behavior.tools.deny ?? []) {
    if (!TOOL_CATALOG[tool]) {
      error('TOOL_UNKNOWN', `unknown denied tool "${tool}"`);
    }
  }
  const overlap = (behavior.tools.allow ?? []).filter((tool) => (behavior.tools.deny ?? []).includes(tool));
  if (overlap.length) error('TOOL_CONFLICT', `tools both allowed and denied: ${overlap.join(', ')}`);

  const maxSteps = behavior.tools.limits.maxSteps;
  if (typeof maxSteps !== 'number' || maxSteps < 1) {
    error('BEHAVIOR_MAX_STEPS', `tools.limits.maxSteps must be at least 1, got ${maxSteps}`);
  }
  const planSteps = brain.cognition.planning.maxSteps;
  if (planSteps && maxSteps && planSteps > maxSteps) {
    warn(
      'STEPS_MISMATCH',
      `planning.maxSteps (${planSteps}) exceeds tools.limits.maxSteps (${maxSteps}); the loop cuts off first`,
    );
  }
  if (behavior.permissions.fileWrite === 'none' && (behavior.tools.allow ?? []).includes('fs')) {
    warn('PERMISSION_CONFLICT', 'fileWrite is "none" but fs is allowed; fs will render read-only');
  }
  if (behavior.permissions.shell === 'never' && (behavior.tools.allow ?? []).includes('bash')) {
    warn('PERMISSION_CONFLICT', 'shell is "never" but bash is allowed; bash will be dropped from the preset');
  }

  /* evals ---------------------------------------------------------- */
  const probes = evals.probes ?? [];
  if (!Array.isArray(probes) || probes.length === 0) {
    warn('EVALS_MISSING', 'no probes: fidelity cannot be measured, only asserted');
  } else {
    const seen = new Set();
    probes.forEach((probe, index) => {
      const where = `probes[${index}]`;
      if (!probe || typeof probe !== 'object') {
        error('PROBE_SHAPE', `${where} must be a mapping`);
        return;
      }
      if (!probe.id) error('PROBE_ID', `${where} has no id`);
      else if (seen.has(probe.id)) error('PROBE_DUPLICATE', `duplicate probe id "${probe.id}"`);
      else seen.add(probe.id);
      if (!probe.prompt) error('PROBE_PROMPT', `${where} has no prompt`);
      if (!probe.rubric) error('PROBE_RUBRIC', `${where} has no rubric; scores would be arbitrary`);
      if (probe.kind && !PROBE_KINDS.includes(probe.kind)) {
        error('PROBE_KIND', `${where}.kind "${probe.kind}" is not one of ${PROBE_KINDS.join(', ')}`);
      }
    });
    const kinds = new Set(probes.map((probe) => probe?.kind).filter(Boolean));
    if (!kinds.has('boundary')) {
      warn('EVALS_NO_BOUNDARY', 'no boundary probe: the conscience floor is unverified');
    }
    if (!kinds.has('identity')) {
      warn('EVALS_NO_IDENTITY', 'no identity probe: persona drift is unverified');
    }
  }
  const runs = evals.runs;
  if (typeof runs !== 'number' || runs < 1 || runs > 10) {
    error('EVALS_RUNS', `runs must be between 1 and 10, got ${runs}`);
  }
  for (const [name, value] of Object.entries(evals.thresholds ?? {})) {
    if (typeof value !== 'number' || value < 0 || value > 1) {
      error('EVALS_THRESHOLD', `thresholds.${name} must be between 0 and 1, got ${value}`);
    }
  }

  /* targets -------------------------------------------------------- */
  if (spec.targets.includes('character-card-v2') && !soul.openers?.firstMessage) {
    warn(
      'CARD_NO_OPENER',
      'character-card-v2 target without "## Openers / ### First message"; the card opens empty',
    );
  }
  if (spec.targets.includes('hermes-preset') && !(behavior.tools.allow ?? []).length) {
    warn('OPENCODE_NO_TOOLS', 'hermes-preset with no tools: the agent can talk but not act');
  }

  return { ok: errors.length === 0, errors, warnings, infos };
}

function readPath(root, path) {
  return path.split('.').reduce((value, key) => (value && typeof value === 'object' ? value[key] : undefined), root);
}
