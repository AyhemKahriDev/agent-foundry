import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Run history on disk: one JSON file per run, plus `latest.json` for quick reads.
 * Kept outside the spec folder so a spec stays a spec.
 */
export function createRunStore({ root }) {
  const agentDir = (name) => join(root, name);

  const files = (name) => {
    const dir = agentDir(name);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((file) => file.endsWith('.json') && file !== 'latest.json')
      .sort()
      .reverse();
  };

  const read = (path) => {
    try {
      return JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      return null;
    }
  };

  return {
    root,

    save(run) {
      const dir = agentDir(run.agent);
      mkdirSync(dir, { recursive: true });
      const id = runIdFor(run.createdAt);
      const path = join(dir, `${id}.json`);
      const payload = { ...run, runId: id };
      writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
      writeFileSync(join(dir, 'latest.json'), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
      return { id, path };
    },

    list(agent) {
      const dir = agentDir(agent);
      return files(agent)
        .slice(0, 50)
        .map((file) => {
          const run = read(join(dir, file));
          if (!run) return null;
          return {
            runId: run.runId ?? file.replace(/\.json$/, ''),
            createdAt: run.createdAt,
            verdict: run.verdict,
            overall: run.scores?.overall ?? null,
            specHash: run.specHash,
            runs: run.runs,
            mode: run.mode,
          };
        })
        .filter(Boolean);
    },

    latest(agent) {
      const dir = agentDir(agent);
      const latestPath = join(dir, 'latest.json');
      if (existsSync(latestPath)) {
        const run = read(latestPath);
        if (run) return run;
      }
      const [first] = files(agent);
      return first ? read(join(dir, first)) : null;
    },

    previous(agent) {
      const dir = agentDir(agent);
      const [, second] = files(agent);
      return second ? read(join(dir, second)) : null;
    },
  };
}

function runIdFor(createdAt) {
  const stamp = createdAt ?? new Date().toISOString();
  return stamp.replace(/[:.]/g, '-');
}
