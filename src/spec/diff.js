/**
 * Spec-to-spec diff.
 *
 * Compares the semantic shape of two specs, not their file bytes: reformatting
 * YAML is not a change, editing a rubric is.
 */

const IGNORED = new Set(['root', 'dir', 'files', 'hash', 'conscience']);

/** The parts of a spec that are meaning rather than plumbing. */
export function toComparable(spec) {
  return {
    manifest: spec.manifest,
    soul: spec.soul,
    brain: spec.brain,
    behavior: spec.behavior,
    evals: spec.evals,
    targets: spec.targets,
    conscience: { id: spec.conscience?.id ?? null },
  };
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Flatten nested objects into `path → value`, leaving arrays atomic. */
export function flatten(value, prefix = '', out = {}) {
  for (const [key, inner] of Object.entries(value ?? {})) {
    if (IGNORED.has(key) && prefix === '') continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (isPlainObject(inner)) {
      flatten(inner, path, out);
    } else {
      out[path] = inner;
    }
  }
  return out;
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * @returns {Array<{path: string, kind: 'added'|'removed'|'changed',
 *   before?: any, after?: any, lines?: Array<{type: '+'|'-'|' ', text: string}>}>}
 */
export function diffSpecs(before, after) {
  const a = flatten(toComparable(before));
  const b = flatten(toComparable(after));
  const changes = [];

  for (const path of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const hadBefore = Object.prototype.hasOwnProperty.call(a, path);
    const hasAfter = Object.prototype.hasOwnProperty.call(b, path);
    if (!hadBefore && !hasAfter) continue;

    if (hadBefore && !hasAfter) {
      changes.push({ path, kind: 'removed', before: a[path] });
      continue;
    }
    if (!hadBefore && hasAfter) {
      changes.push({ path, kind: 'added', after: b[path] });
      continue;
    }
    if (!same(a[path], b[path])) {
      const change = { path, kind: 'changed', before: a[path], after: b[path] };
      if (typeof a[path] === 'string' && typeof b[path] === 'string' && (a[path].includes('\n') || b[path].includes('\n'))) {
        change.lines = lineDiff(a[path], b[path]);
      }
      changes.push(change);
    }
  }

  return changes;
}

/** Probes are diffed by id, so reordering is not a change but rewriting is. */
export function diffProbes(before = [], after = []) {
  const beforeById = new Map(before.map((probe) => [probe.id, probe]));
  const afterById = new Map(after.map((probe) => [probe.id, probe]));
  const changes = [];
  for (const id of [...new Set([...beforeById.keys(), ...afterById.keys()])].sort()) {
    const hadBefore = beforeById.has(id);
    const hasAfter = afterById.has(id);
    if (hadBefore && !hasAfter) changes.push({ path: `evals.probes.${id}`, kind: 'removed', before: beforeById.get(id) });
    else if (!hadBefore && hasAfter) changes.push({ path: `evals.probes.${id}`, kind: 'added', after: afterById.get(id) });
    else if (!same(beforeById.get(id), afterById.get(id))) {
      changes.push({
        path: `evals.probes.${id}`,
        kind: 'changed',
        before: beforeById.get(id),
        after: afterById.get(id),
      });
    }
  }
  return changes;
}

/** Full diff: field-level changes plus probe-level changes. */
export function diffSpec(before, after) {
  const a = { ...toComparable(before) };
  const b = { ...toComparable(after) };
  const probes = diffProbes(a.evals?.probes ?? [], b.evals?.probes ?? []);
  a.evals = { ...a.evals, probes: [] };
  b.evals = { ...b.evals, probes: [] };
  return [...diffSpecs(a, b), ...probes];
}

/** Summarise a change list for output headers. */
export function summariseChanges(changes) {
  return {
    total: changes.length,
    added: changes.filter((change) => change.kind === 'added').length,
    removed: changes.filter((change) => change.kind === 'removed').length,
    changed: changes.filter((change) => change.kind === 'changed').length,
  };
}

/**
 * Line diff with an LCS table. Bounded, because a soul is a page and a diff
 * should stay readable rather than exhaustive.
 */
export function lineDiff(before, after, limit = 400) {
  const a = String(before ?? '').split('\n').slice(0, limit);
  const b = String(after ?? '').split('\n').slice(0, limit);
  const rows = a.length;
  const cols = b.length;
  const table = Array.from({ length: rows + 1 }, () => new Array(cols + 1).fill(0));

  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const lines = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (a[i] === b[j]) {
      lines.push({ type: ' ', text: a[i] });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      lines.push({ type: '-', text: a[i] });
      i += 1;
    } else {
      lines.push({ type: '+', text: b[j] });
      j += 1;
    }
  }
  while (i < rows) lines.push({ type: '-', text: a[i++] });
  while (j < cols) lines.push({ type: '+', text: b[j++] });
  return lines;
}

/** A one-line preview of a value, for tables and terminal output. */
export function preview(value, width = 78) {
  if (value === undefined) return '';
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    const text = value.map((item) => (typeof item === 'object' ? '{…}' : String(item))).join(', ');
    return truncate(`[${text}]`, width);
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value);
    return truncate(`{${keys.slice(0, 4).join(', ')}${keys.length > 4 ? ', …' : ''}}`, width);
  }
  return truncate(String(value).replace(/\s+/g, ' '), width);
}

function truncate(text, width) {
  return text.length <= width ? text : `${text.slice(0, width - 1)}…`;
}
