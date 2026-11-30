import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { contentHash } from '../util/canonical.js';

/**
 * Run history on disk: one JSON file per run, named by the hash of its own
 * content, plus `latest.json` as a pointer.
 *
 * Why content-addressed: a run is evidence. A timestamped file can be edited in
 * place and every later comparison silently trusts the edit; a file whose name
 * is its hash makes that visible the moment it is read back.
 */
export function createRunStore({ root }) {
  const agentDir = (name) => join(root, name);

  const files = (name) => {
    const dir = agentDir(name);
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((file) => file.endsWith('.json') && file !== 'latest.json');
  };

  const read = (path) => {
    try {
      return JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      return null;
    }
  };

  /** Newest first, by the run's own createdAt rather than by filename. */
  const all = (name) => {
    const dir = agentDir(name);
    return files(name)
      .map((file) => read(join(dir, file)))
      .filter(Boolean)
      .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
  };

  return {
    root,

    save(run) {
      const dir = agentDir(run.agent);
      mkdirSync(dir, { recursive: true });
      // Hash the evidence, not the bookkeeping: the id must not depend on itself.
      const { runId: _runId, path: _path, ...content } = run;
      const id = contentHash(content).slice(0, 16);
      const path = join(dir, `${id}.json`);
      const payload = { ...run, runId: id };
      writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
      writeFileSync(join(dir, 'latest.json'), `${JSON.stringify({ runId: id }, null, 2)}\n`, 'utf8');
      return { id, path };
    },

    list(agent) {
      return all(agent)
        .slice(0, 50)
        .map((run) => ({
          runId: run.runId ?? null,
          createdAt: run.createdAt,
          verdict: run.verdict,
          overall: run.scores?.overall ?? null,
          specHash: run.specHash,
          runs: run.runs,
          mode: run.mode,
        }));
    },

    latest(agent) {
      const dir = agentDir(agent);
      const latestPath = join(dir, 'latest.json');
      if (existsSync(latestPath)) {
        const pointer = read(latestPath);
        // Legacy stores wrote the whole run into latest.json; follow either shape.
        if (pointer?.runId) {
          const run = read(join(dir, `${pointer.runId}.json`));
          if (run) return run;
        } else if (pointer?.mode) {
          return pointer;
        }
      }
      const [first] = all(agent);
      return first ?? null;
    },

    previous(agent) {
      const [, second] = all(agent);
      return second ?? null;
    },
  };
}
