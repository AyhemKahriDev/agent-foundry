import { readFileSync } from 'node:fs';

/**
 * Identity of the thing that produced a run.
 *
 * A score is only reproducible if you know which code produced it; a run that
 * cannot name its harness is a rumour with a decimal point. The version comes
 * from package.json so it cannot drift away from the repo.
 */
function readVersion() {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export const HARNESS_VERSION = readVersion();

/** Commit is optional: set FOUNDRY_COMMIT when running from CI or a checkout. */
export function harnessIdentity(env = process.env) {
  return {
    name: 'agent-foundry',
    version: HARNESS_VERSION,
    commit: env.FOUNDRY_COMMIT ?? null,
  };
}
