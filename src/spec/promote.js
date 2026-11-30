import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { toComparable } from './diff.js';
import { validateProofForPromotion, ProofError } from '../proof/index.js';

/**
 * Promotion: the moment a spec revision is declared good.
 *
 * A promotion stores the comparable spec, the eval run that justified it, and a
 * changelog line. Snapshots live outside the agent folder, so a spec folder stays
 * a spec folder.
 */
export function createPromotionStore({ root }) {
  const snapshots = (agent) => join(root, 'snapshots', agent);
  const changelogPath = (agent) => join(root, 'changelog', `${agent}.md`);

  const readJson = (path) => {
    try {
      return JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      return null;
    }
  };

  const list = (agent) => {
    const dir = snapshots(agent);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((file) => file.endsWith('.json'))
      .sort()
      .reverse()
      .map((file) => readJson(join(dir, file)))
      .filter(Boolean);
  };

  return {
    root,

    list,

    latest(agent) {
      return list(agent)[0] ?? null;
    },

    save(agent, snapshot) {
      const dir = snapshots(agent);
      mkdirSync(dir, { recursive: true });
      const name = `${snapshot.version}__${snapshot.specHash.slice(0, 8)}.json`;
      const path = join(dir, name);
      writeFileSync(path, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
      return path;
    },

    appendChangelog(agent, entry) {
      const dir = join(root, 'changelog');
      mkdirSync(dir, { recursive: true });
      const path = changelogPath(agent);
      const previous = existsSync(path) ? readFileSync(path, 'utf8') : `# ${agent} changelog\n\n`;
      const score = entry.score !== null && entry.score !== undefined ? ` · score ${entry.score}` : '';
      const proof = entry.proofHash ? ` · proof ${entry.proofHash.slice(0, 12)}` : '';
      const line = `- ${entry.at} **${entry.version}** \`${entry.specHash.slice(0, 8)}\`${score}${proof}${entry.message ? ` — ${entry.message}` : ''}\n`;
      writeFileSync(path, previous + line, 'utf8');
      return path;
    },

    changelog(agent) {
      const path = changelogPath(agent);
      return existsSync(path) ? readFileSync(path, 'utf8') : '';
    },
  };
}

export class PromoteError extends Error {
  constructor(message, details = null) {
    super(message);
    this.name = 'PromoteError';
    this.details = details;
  }
}

/**
 * Record a promotion.
 *
 * Blocked unless the spec passes its limits: no lint errors by default, and the
 * current spec hash must have a passing eval run. `force` is an explicit override,
 * not a default, because a promotion without evidence is just a rename.
 */
export function promote(spec, options = {}) {
  const {
    store,
    run = null,
    proof = null,
    message = '',
    force = false,
    lint = null,
    now = () => new Date(),
  } = options;

  if (!store) throw new PromoteError('promote needs a promotion store');

  const errors = lint?.errors ?? [];
  if (errors.length && !force) {
    throw new PromoteError(
      `cannot promote: ${errors.length} lint error(s)`,
      errors.map((error) => error.code),
    );
  }

  let proofHash = null;
  let signed = false;
  if (proof) {
    try {
      validateProofForPromotion(proof, { spec, force });
    } catch (error) {
      if (error instanceof ProofError) throw new PromoteError(`cannot promote: ${error.message}`);
      throw error;
    }
    proofHash = proof.proofHash;
    signed = Boolean(proof.signature);
  } else if (!force && (!run || run.specHash !== spec.hash || run.verdict !== 'pass')) {
    throw new PromoteError(
      'cannot promote: this exact spec has no passing eval run',
      run ? { runSpecHash: run.specHash, specHash: spec.hash, verdict: run.verdict } : null,
    );
  }

  const at = now().toISOString();
  const evidence = proof
    ? {
        runId: proof.run?.runId ?? null,
        verdict: proof.run?.verdict ?? null,
        mode: proof.run?.mode ?? null,
        overall: proof.run?.scores?.overall ?? null,
        createdAt: proof.run?.createdAt ?? null,
      }
    : run
      ? {
          runId: run.runId ?? null,
          verdict: run.verdict,
          mode: run.mode ?? null,
          overall: run.scores?.overall ?? null,
          createdAt: run.createdAt ?? null,
        }
      : null;

  const snapshot = {
    agent: spec.manifest.name,
    version: spec.manifest.version,
    specHash: spec.hash,
    createdAt: at,
    message,
    forced: Boolean(force),
    run: evidence,
    proof: proof
      ? {
          proofHash,
          signed,
          judge: proof.judge ?? null,
          harness: proof.harness ?? null,
          runHash: proof.run?.runHash ?? null,
        }
      : null,
    score: evidence?.overall ?? null,
    spec: toComparable(spec),
  };

  const path = store.save(spec.manifest.name, snapshot);
  store.appendChangelog(spec.manifest.name, {
    at,
    version: spec.manifest.version,
    specHash: spec.hash,
    message,
    score: typeof snapshot.score === 'number' ? snapshot.score.toFixed(3) : null,
    proofHash,
  });

  return { snapshot, path };
}
