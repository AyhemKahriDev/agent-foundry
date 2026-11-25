import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The files that make up an agent spec. Everything that reads or writes a spec
 * folder goes through this list, so "what is part of a spec" has one answer.
 */
export const EDITABLE = [
  'agent.yaml',
  'agent.yml',
  'agent.json',
  'SOUL.md',
  'BRAIN.yaml',
  'BRAIN.yml',
  'BRAIN.json',
  'BEHAVIOR.yaml',
  'BEHAVIOR.yml',
  'BEHAVIOR.json',
  'EVALS.yaml',
  'EVALS.yml',
  'EVALS.json',
  'README.md',
];

/** The canonical names a new file gets written under. */
export const CANONICAL = {
  manifest: 'agent.yaml',
  soul: 'SOUL.md',
  brain: 'BRAIN.yaml',
  behavior: 'BEHAVIOR.yaml',
  evals: 'EVALS.yaml',
};

const EDITABLE_SET = new Set(EDITABLE);

export function isEditable(file) {
  return EDITABLE_SET.has(file);
}

/** Read every spec file that exists, as `filename → contents`. */
export function readSpecFiles(dir) {
  const files = {};
  for (const file of EDITABLE) {
    const path = join(dir, file);
    if (!existsSync(path)) continue;
    try {
      files[file] = readFileSync(path, 'utf8');
    } catch {
      // Unreadable files are the linter's problem, not the reader's.
    }
  }
  return files;
}
