import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { loadAgent } from '../src/spec/load.js';
import { lintSpec } from '../src/spec/lint.js';
import { renderSpec } from '../src/render/index.js';
import { blankAgent } from '../src/templates.js';
import { isEditable, readSpecFiles } from '../src/spec/files.js';
import {
  BundleError,
  bundleFileName,
  exportBundle,
  importBundle as importBundleInto,
} from '../src/bundle/index.js';
import {
  runAndSave,
  createRunStore,
  createProvider,
  evalConfigFromEnv,
  describeEvalConfig,
  computeDrift,
} from '../src/eval/index.js';
import { diffSpec, summariseChanges } from '../src/spec/diff.js';
import { createPromotionStore, promote as promoteSpec, PromoteError } from '../src/spec/promote.js';

export const NAME_PATTERN = /^[a-z][a-z0-9-]{1,48}$/;

export class ApiError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function assertName(name) {
  if (!NAME_PATTERN.test(String(name ?? ''))) {
    throw new ApiError(400, `invalid agent name "${name}"`);
  }
}

/**
 * Filesystem store for agent specs. Everything the app reads or writes goes
 * through here, so a future database-backed store is a drop-in replacement.
 */
export function createStore({ agentsRoot, stateRoot, providerFactory = defaultProvider }) {
  const root = resolve(agentsRoot);
  mkdirSync(root, { recursive: true });
  const state = resolve(stateRoot);
  const runs = createRunStore({ root: join(state, 'runs') });
  const promotions = createPromotionStore({ root: state });

  const agentDir = (name) => {
    assertName(name);
    const dir = resolve(root, name);
    if (!dir.startsWith(root + sep)) throw new ApiError(400, 'path escapes the agents root');
    return dir;
  };

  const exists = (name) => {
    try {
      const dir = agentDir(name);
      return statSync(dir).isDirectory() && existsSync(join(dir, 'agent.yaml'));
    } catch {
      return false;
    }
  };

  function summarise(name) {
    const dir = agentDir(name);
    const spec = loadAgent(dir);
    const lint = lintSpec(spec);
    return {
      name: spec.manifest.name,
      title: spec.manifest.title ?? spec.manifest.name,
      version: spec.manifest.version,
      description: spec.manifest.description ?? '',
      hash: spec.hash,
      conscience: spec.conscience.id,
      targets: spec.targets,
      tools: spec.behavior.tools.allow ?? [],
      probes: (spec.evals.probes ?? []).length,
      lint: {
        ok: lint.ok,
        errors: lint.errors.length,
        warnings: lint.warnings.length,
        infos: lint.infos.length,
      },
    };
  }

  return {
    root,

    list() {
      const names = readdirSync(root)
        .filter((entry) => {
          try {
            return statSync(join(root, entry)).isDirectory() && existsSync(join(root, entry, 'agent.yaml'));
          } catch {
            return false;
          }
        })
        .sort();
      const agents = [];
      for (const name of names) {
        try {
          agents.push(summarise(name));
        } catch (error) {
          agents.push({ name, broken: true, message: error.message });
        }
      }
      return agents;
    },

    read(name) {
      if (!exists(name)) throw new ApiError(404, `no agent "${name}"`);
      const dir = agentDir(name);
      const spec = loadAgent(dir);
      const lint = lintSpec(spec);
      return {
        ...summarise(name),
        path: dir,
        files: readSpecFiles(dir),
        messages: {
          errors: lint.errors,
          warnings: lint.warnings,
          infos: lint.infos,
        },
      };
    },

    writeFile(name, file, content) {
      if (!exists(name)) throw new ApiError(404, `no agent "${name}"`);
      if (!isEditable(file)) throw new ApiError(400, `"${file}" is not part of an agent spec`);
      if (typeof content !== 'string') throw new ApiError(400, 'content must be a string');
      if (content.length > 512 * 1024) throw new ApiError(413, 'file is larger than 512 kB');

      const dir = agentDir(name);
      const path = join(dir, file);
      const tmp = join(dir, `.${file}.tmp`);
      writeFileSync(tmp, content, 'utf8');
      renameSync(tmp, path);
      try {
        unlinkSync(tmp);
      } catch {
        // rename already moved it
      }

      return { file, agent: this.read(name) };
    },

    create({ name, title, description }) {
      if (!NAME_PATTERN.test(String(name ?? ''))) {
        throw new ApiError(400, 'name must be lowercase kebab-case, 2-49 characters');
      }
      if (exists(name)) throw new ApiError(409, `agent "${name}" already exists`);
      const dir = agentDir(name);
      mkdirSync(dir, { recursive: true });
      const files = blankAgent({ name, title: title || name, description });
      for (const [file, content] of Object.entries(files)) {
        writeFileSync(join(dir, file), content, 'utf8');
      }
      return this.read(name);
    },

    render(name, targets) {
      if (!exists(name)) throw new ApiError(404, `no agent "${name}"`);
      const spec = loadAgent(agentDir(name));
      const selected = targets?.length ? targets : spec.targets;
      const results = renderSpec(spec, selected);
      return {
        name: spec.manifest.name,
        hash: spec.hash,
        targets: results.map((result) => ({
          target: result.target,
          files: result.files,
          notes: result.notes ?? [],
        })),
      };
    },

    evalConfig() {
      return describeEvalConfig(evalConfigFromEnv());
    },

    runs(name) {
      if (!exists(name)) throw new ApiError(404, `no agent "${name}"`);
      const latest = runs.latest(name);
      const previous = runs.previous(name);
      return {
        agent: name,
        runs: runs.list(name),
        latest,
        previous,
        drift: latest && previous ? computeDrift(latest, previous) : null,
      };
    },

    promotions(name) {
      if (!exists(name)) throw new ApiError(404, `no agent "${name}"`);
      return { agent: name, promotions: promotions.list(name), changelog: promotions.changelog(name) };
    },

    diff(name) {
      if (!exists(name)) throw new ApiError(404, `no agent "${name}"`);
      const spec = loadAgent(agentDir(name));
      const promotion = promotions.latest(name);
      const latestRun = runs.latest(name);
      const evalImpact = {
        current: latestRun?.scores?.overall ?? null,
        currentVerdict: latestRun?.verdict ?? null,
        currentHash: latestRun?.specHash ?? null,
        atPromotion: promotion?.run?.overall ?? null,
        delta:
          typeof latestRun?.scores?.overall === 'number' && typeof promotion?.run?.overall === 'number'
            ? Math.round((latestRun.scores.overall - promotion.run.overall) * 1000) / 1000
            : null,
      };

      if (!promotion) {
        return {
          agent: name,
          promoted: false,
          upToDate: false,
          promotion: null,
          changes: [],
          summary: summariseChanges([]),
          evalImpact,
        };
      }

      const changes = diffSpec(promotion.spec, spec);
      return {
        agent: name,
        promoted: true,
        upToDate: promotion.specHash === spec.hash,
        promotion: {
          version: promotion.version,
          specHash: promotion.specHash,
          createdAt: promotion.createdAt,
          score: promotion.score ?? null,
          message: promotion.message ?? '',
        },
        changes,
        summary: summariseChanges(changes),
        evalImpact,
      };
    },

    promote(name, { message = '', force = false } = {}) {
      if (!exists(name)) throw new ApiError(404, `no agent "${name}"`);
      const spec = loadAgent(agentDir(name));
      const lint = lintSpec(spec);
      try {
        const result = promoteSpec(spec, {
          store: promotions,
          lint,
          run: runs.latest(name),
          message,
          force,
        });
        return { promoted: true, path: result.path, snapshot: result.snapshot };
      } catch (error) {
        if (error instanceof PromoteError) throw new ApiError(409, error.message, error.details);
        throw error;
      }
    },

    exportBundle(name) {
      if (!exists(name)) throw new ApiError(404, `no agent "${name}"`);
      const spec = loadAgent(agentDir(name));
      const bundle = exportBundle(spec);
      return { bundle, filename: bundleFileName(spec) };
    },

    importBundle(input, { force = false, as = null } = {}) {
      try {
        const result = importBundleInto(input, { agentsRoot: root, force, as });
        return { ...result, agent: this.read(result.name) };
      } catch (error) {
        if (error instanceof BundleError) throw new ApiError(error.status, error.message, error.details);
        throw error;
      }
    },

    async evaluate(name, { dryRun = false, runs: requestedRuns, provider } = {}) {
      if (!exists(name)) throw new ApiError(404, `no agent "${name}"`);
      const spec = loadAgent(agentDir(name));
      const chosen = provider ?? providerFactory();
      if (!chosen && !dryRun) {
        throw new ApiError(
          409,
          'no model configured: set FOUNDRY_BASE_URL (and FOUNDRY_API_KEY, FOUNDRY_MODEL), or run a dry run',
        );
      }
      const config = evalConfigFromEnv();
      const { run, drift } = await runAndSave(spec, {
        store: runs,
        provider: chosen,
        model: config?.model ?? spec.behavior.runtime?.model?.model ?? null,
        judgeModel: config?.judgeModel ?? config?.model ?? null,
        runs: requestedRuns,
        dryRun,
      });
      return { run, drift };
    },
  };
}

function defaultProvider() {
  const config = evalConfigFromEnv();
  return config ? createProvider(config) : null;
}
