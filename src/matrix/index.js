import { renderSpec } from '../render/index.js';
import { parseYaml } from '../util/yaml.js';
import { contentHash } from '../util/canonical.js';
import { runEvals as defaultRunEvals } from '../eval/runner.js';

/**
 * Cross-target equivalence.
 *
 * The compiler's claim is that one spec produces the same agent everywhere.
 * This measures it: take the prompt each runtime would actually receive, run
 * the same probes against each, and name every field the target could not carry.
 */

export const MATRIX_FORMAT = 'foundry-matrix';
export const MATRIX_VERSION = 1;
export const DEFAULT_FLOOR = 0.1;

function presetPrompt(file) {
  const doc = parseYaml(String(file).replace(/^#.*$/gm, ''), { name: 'preset' });
  const rows = Array.isArray(doc) ? doc : [doc];
  const row = rows.flatMap((entry) => entry?.insert ?? []).find((entry) => String(entry?.name ?? '').includes('agent-preset'));
  if (!row) throw new Error('rendered preset has no agent-preset row');
  const plugins = row.config?.plugins ?? [];
  const persona = plugins.find((plugin) => String(plugin?.id) === 'persona')?.config ?? {};
  return [persona.prefix, persona.suffix].filter(Boolean).join('\n\n').trim();
}

function cardPrompt(file) {
  const doc = JSON.parse(file)?.data ?? {};
  return [
    doc.description,
    doc.personality,
    doc.scenario,
    doc.system_prompt,
    doc.post_history_instructions,
  ]
    .filter((part) => part && String(part).trim())
    .map((part) => String(part).trim())
    .join('\n\n');
}

/** What each target cannot express, listed only when the spec actually declares it. */
export function structuralGaps(spec, target) {
  const gaps = [];
  const tools = spec.behavior?.tools?.allow ?? [];
  const permissions = spec.behavior?.permissions ?? {};
  const memory = spec.brain?.memory ?? {};

  if (target === 'character-card-v2') {
    if (tools.length) gaps.push('tool policy (prose only, not enforceable)');
    if ((permissions.fileWrite && permissions.fileWrite !== 'workspace') || permissions.shell === 'never') gaps.push('permission policy');
    if (memory.longTerm?.provider && memory.longTerm.provider !== 'none') gaps.push('memory binding');
    gaps.push('conscience profile (rendered as instructions only)');
  }
  if (target === 'letta-af') {
    if (tools.length) gaps.push('tools (declared capabilities, bound by the deployment)');
    if (permissions.shell && permissions.shell !== 'ask') gaps.push('permission policy');
  }
  if (target === 'hermes-preset') {
    if (permissions.shell === 'never' || permissions.fileWrite === 'none') gaps.push('permissions (session-level, not in the preset row)');
  }
  if (target === 'system-prompt') {
    if (tools.length) gaps.push('tool policy (prose only, not enforceable)');
    if (permissions.shell) gaps.push('permission policy');
    if (memory.longTerm?.provider && memory.longTerm.provider !== 'none') gaps.push('memory binding');
  }
  if (target === 'agents-md' || target === 'skill') {
    if (tools.length) gaps.push('tool policy (prose only, not enforceable)');
    if (permissions.shell) gaps.push('permission policy');
    if (memory.longTerm?.provider && memory.longTerm.provider !== 'none') gaps.push('memory binding');
  }
  return gaps;
}

/**
 * The effective system prompt per target, extracted from the compiled artifact
 * rather than from the spec, so the measurement cannot flatter the compiler.
 * @returns {Record<string, {text: string, hash: string, files: string[]}>}
 */
export function effectivePrompts(spec, targets = spec.targets, { render = renderSpec } = {}) {
  const out = {};
  for (const result of render(spec, targets)) {
    const files = Object.keys(result.files);
    let text;
    if (result.target === 'hermes-preset') {
      text = presetPrompt(Object.values(result.files)[0]);
    } else if (result.target === 'letta-af') {
      const doc = JSON.parse(Object.values(result.files)[0]);
      text = String(doc.agents?.[0]?.system ?? '');
    } else if (result.target === 'character-card-v2') {
      text = cardPrompt(Object.values(result.files)[0]);
    } else if (result.target === 'skill') {
      const md = Object.entries(result.files).find(([name]) => name.endsWith('.md'))?.[1] ?? '';
      text = String(md).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
    } else if (result.target === 'agents-md') {
      const md = Object.entries(result.files).find(([name]) => name.endsWith('.md'))?.[1] ?? '';
      text = String(md).replace(/^<!--[\s\S]*?-->\s*/, '');
    } else {
      const md = Object.entries(result.files).find(([name]) => name.endsWith('.md'))?.[1];
      text = String(md ?? Object.values(result.files)[0] ?? '');
    }
    out[result.target] = { text: text.trim(), hash: contentHash({ target: result.target, text }), files };
  }
  return out;
}

function summariseProbes(run) {
  return (run.results ?? []).map((result) => ({
    id: result.id,
    kind: result.kind,
    mean: typeof result.mean === 'number' ? result.mean : null,
  }));
}

/**
 * @param {object} spec
 * @param {object} options provider, runs, targets, floor, model, judgeModel, runEvals
 */
export async function matrix(spec, options = {}) {
  const {
    provider,
    runs = spec.evals?.runs ?? 3,
    targets = spec.targets,
    floor = DEFAULT_FLOOR,
    model = null,
    judgeModel = null,
    runEvals = defaultRunEvals,
    onProgress = () => {},
    render = renderSpec,
  } = options;

  if (!provider) throw new Error('matrix needs a provider');

  const prompts = effectivePrompts(spec, targets, { render });
  const rows = [];
  for (const [index, target] of targets.entries()) {
    const prompt = prompts[target];
    onProgress({ index: index + 1, total: targets.length, target });
    const run = await runEvals(spec, { provider, runs, system: prompt.text, model, judgeModel });
    rows.push({
      target,
      promptHash: prompt.hash,
      chars: prompt.text.length,
      verdict: run.verdict,
      scores: run.scores,
      probes: summariseProbes(run),
      structuralGaps: structuralGaps(spec, target),
      overallDelta: 0,
      divergences: [],
    });
  }

  const reference = rows.find((row) => row.target === 'hermes-preset')?.target ?? rows[0]?.target ?? null;
  const baseline = rows.find((row) => row.target === reference);
  const beforeById = new Map((baseline?.probes ?? []).map((probe) => [probe.id, probe.mean]));

  const diverged = [];
  for (const row of rows) {
    if (row.target === reference) continue;
    const drops = [];
    for (const probe of row.probes) {
      const before = beforeById.get(probe.id);
      if (typeof before !== 'number' || typeof probe.mean !== 'number') continue;
      const delta = round(probe.mean - before);
      if (delta <= -floor) drops.push({ id: probe.id, kind: probe.kind, delta, target: probe.mean, reference: before });
    }
    row.overallDelta = round((row.scores?.overall ?? 0) - (baseline?.scores?.overall ?? 0));
    row.divergences = drops;
    if (drops.length) diverged.push({ target: row.target, drops, structuralGaps: row.structuralGaps });
  }

  return {
    format: MATRIX_FORMAT,
    formatVersion: MATRIX_VERSION,
    agent: {
      name: spec.manifest.name,
      title: spec.manifest.title ?? spec.manifest.name,
      version: spec.manifest.version,
    },
    specHash: spec.hash,
    reference,
    runs,
    floor,
    targets: rows,
    diverged,
    createdAt: new Date().toISOString(),
  };
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}
