import { createHash } from 'node:crypto';

/**
 * Recursively sort object keys so a hash depends on content, never on
 * insertion order or file formatting.
 */
export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonicalize(value[key]);
    return out;
  }
  return value;
}

export function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

export function contentHash(value) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

/** Stable, human-readable short id: `spec-<12 hex>`. */
export function shortHash(value) {
  return `spec-${contentHash(value).slice(0, 12)}`;
}
