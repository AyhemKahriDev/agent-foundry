import { mkdtempSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const EXAMPLE = join(ROOT, 'agents', 'scout');
export const GOLDEN = join(ROOT, 'test', 'golden');

export function tempDir(prefix = 'foundry-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

/** Copy agents/scout somewhere writable so a test can break one file. */
export function copyExample(name = 'scout') {
  const dir = join(tempDir(), name);
  cpSync(EXAMPLE, dir, { recursive: true });
  return dir;
}

export function patchFile(dir, file, from, to, options = {}) {
  const path = join(dir, file);
  const before = readFileSync(path, 'utf8');
  if (!before.includes(from)) throw new Error(`patch anchor not found in ${file}: ${from}`);
  const after = options.all ? before.split(from).join(to) : before.replace(from, to);
  writeFileSync(path, after, 'utf8');
}

export function cleanup(dir) {
  if (dir) rmSync(dir, { recursive: true, force: true });
}

/** Flatten render results into `target/filename` → content. */
export function flatten(results) {
  const out = {};
  for (const result of results) {
    for (const [filename, content] of Object.entries(result.files)) {
      out[`${result.target}/${filename}`] = content;
    }
  }
  return out;
}
