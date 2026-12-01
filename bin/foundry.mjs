#!/usr/bin/env node
/**
 * Agent Foundry CLI.
 *
 *   foundry init <dir>            scaffold a blank agent
 *   foundry lint <dir|parent>     validate specs
 *   foundry inspect <dir>         print the normalized spec and its hash
 *   foundry render <dir> [--out]  compile every target
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { createPrivateKey } from 'node:crypto';
import { loadAgent, discoverAgents, SpecError, TARGETS } from '../src/spec/load.js';
import { lintSpec } from '../src/spec/lint.js';
import { readSpecFiles } from '../src/spec/files.js';
import { soulMarkdown } from '../src/spec/soul.js';
import { renderSpec, writeArtifacts, TARGET_LIST } from '../src/render/index.js';
import { blankAgent } from '../src/templates.js';
import { runAndSave, createRunStore, createProvider, createStubProvider, evalConfigFromEnv } from '../src/eval/index.js';
import { diffSpec, summariseChanges, preview } from '../src/spec/diff.js';
import { createPromotionStore, promote, PromoteError } from '../src/spec/promote.js';
import { importSource } from '../src/import/index.js';
import { attribute, applyPlan, ATTRIBUTION_FORMAT } from '../src/ablate/index.js';
import { matrix } from '../src/matrix/index.js';
import { conformMemory } from '../src/memory/conform.js';
import { badgeFor, badgeSvg } from '../src/badge/index.js';
import {
  buildProof,
  sealProof,
  serialiseProof,
  parseProof,
  verifyProof,
} from '../src/proof/index.js';
import {
  compareRuns,
  toJunit,
  toSarif,
  readBaseline,
  DEFAULT_REGRESSION_FLOOR,
} from '../src/ci/report.js';
import {
  BundleError,
  bundleFileName,
  exportBundle,
  importBundle,
  serializeBundle,
  verifyBundle,
} from '../src/bundle/index.js';

const BOOLEAN_FLAGS = new Set(['help', 'version', 'strict', 'json', 'force', 'quiet', 'dry-run', 'stub', 'no-save', 'no-sign', 'no-proof', 'require-signature']);
const MULTI_FLAGS = new Set(['target', 'section']);

const useColor =
  !process.env.NO_COLOR && process.env.TERM !== 'dumb' && (process.stdout.isTTY ?? false);
const paint = (code) => (text) => (useColor ? `\u001b[${code}m${text}\u001b[0m` : String(text));
const dim = paint('2');
const bold = paint('1');
const red = paint('31');
const yellow = paint('33');
const green = paint('32');
const cyan = paint('36');

function parseArgv(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.slice(2);
    if (BOOLEAN_FLAGS.has(key)) {
      flags[key] = true;
      continue;
    }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      i += 1;
      if (MULTI_FLAGS.has(key)) {
        flags[key] = flags[key] === undefined ? [next] : [...[].concat(flags[key]), next];
      } else {
        flags[key] = next;
      }
    } else {
      flags[key] = true;
    }
  }
  return { positional, flags };
}

function fail(message, code = 2) {
  process.stderr.write(`${red('error')} ${message}\n`);
  process.exit(code);
}

function help() {
  const line = (cmd, text) => `  ${cmd.padEnd(40)}${text}`;
  process.stdout.write(
    [
      `${bold('foundry')} — author, compile and prove an agent's soul, brain and behavior`,
      '',
      bold('Usage'),
      line('foundry init <dir>', 'scaffold a blank agent'),
      line('foundry import <file|-> [--into <dir>]', 'build a spec from a card, .af, AGENTS.md, preset or prompt'),
      line('foundry lint <dir|parent>', 'validate one agent or every agent in a folder'),
      line('foundry inspect <dir>', 'print the normalized spec and its content hash'),
      line('foundry render <dir> --out <dir>', 'compile the spec into every enabled target'),
      line('foundry eval <dir>', "run the agent's probes and score fidelity"),
      line('foundry ci <dir> --baseline <run>', 'gate a change against a pinned run; exits 1 on regression'),
      line('foundry prove <dir> [--out <file>]', 'run the probes and seal a verifiable proof'),
      line('foundry verify <proof.json> [--spec <dir>]', 'check a proof offline, no network'),
      line('foundry ablate <dir>', 'measure which soul units are load-bearing'),
      line('foundry ablate <dir> --apply <plan>', 'write a pruned copy from an attribution plan'),
      line('foundry matrix <dir>', "run the same probes against every target's effective prompt"),
      line('foundry conform <dir>', "check BRAIN.yaml's memory policy against the reference store"),
      line('foundry badge <proof.json>', 'emit a badge that is only green when the proof verifies'),
      line('foundry diff <dir> [<other>]', 'compare against the last promotion, or two specs'),
      line('foundry promote <dir>', 'record a revision once its evals pass'),
      line('foundry bundle <dir> [--out <file>]', 'export an agent as one portable JSON file'),
      line('foundry unbundle <file> [--into <dir>]', 'verify and import a bundle'),
      '',
      bold('Flags'),
      line('--target <name>', `limit render to one target (${TARGET_LIST.join(', ')}), repeatable`),
      line('--out <dir>', 'render output directory (default: ./render)'),
      line('--strict', 'treat lint warnings as failures'),
      line('--json', 'machine-readable output for lint/inspect'),
      line('--force', 'init: write into a non-empty folder'),
      line('--runs <n>', 'eval: repeats per probe (default from EVALS.yaml)'),
      line('--dry-run', 'eval: validate the probes without calling a model'),
      line('--stub', 'eval: use the deterministic stub provider (offline)'),
      line('--stub-score <0..1>', 'eval: score the stub judge returns (default 1)'),
      line('--no-save', 'eval: do not write the run to the history'),
      line('--baseline <file>', 'ci: the run to compare against (a saved run JSON)'),
      line('--max-regression <n>', 'ci: largest tolerated drop per probe (default 0.1)'),
      line('--junit <file>', 'ci: write a JUnit XML report'),
      line('--sarif <file>', 'ci: write a SARIF 2.1.0 report'),
      line('--runs-dir <dir>', 'eval: where run history lives (default ./.foundry/runs)'),
      line('--store-dir <dir>', 'diff/promote: where promotions live (default ./.foundry)'),
      line('--message <text>', 'promote: note recorded in the changelog'),
      line('--out <file>', 'bundle/prove: where to write it'),
      line('--no-sign', 'prove: write a hash-only proof (no signature)'),
      line('--key <file>', 'prove: ed25519 private key (PKCS#8 PEM) for a stable signer'),
      line('--proof <file>', 'promote: use a sealed proof as the evidence'),
      line('--spec <dir>', 'verify: also recompute the spec and artifact hashes'),
      line('--require-signature', 'verify: fail when the proof is unsigned'),
      line('--unit <kind>', 'ablate: section | sentence | line (default section)'),
      line('--section <name>', 'ablate: limit to a soul section; repeatable or comma-separated'),
      line('--floor <n>', 'ablate: noise floor for a unit to count as inert (default 0.1)'),
      line('--seed <n>', 'ablate: bootstrap seed (default 24301)'),
      line('--budget <n>', 'ablate: maximum model calls for the plan (default 400)'),
      line('--targets <list>', 'matrix: comma-separated targets (default: the spec targets)'),
      line('--label <text>', 'badge: left-hand label (default foundry)'),
      line('--apply <plan>', 'ablate: write a pruned copy from an attribution plan'),
      line('--into <dir>', 'import/unbundle: where the spec is written (default ./agents, ./)'),
      line('--as <name>', 'unbundle: import under a different name'),
      line('--name <name>', 'import: override the detected agent name'),
      '',
    ].join('\n'),
  );
}

function agentSummary(spec) {
  return `${bold(spec.manifest.name)} ${dim(spec.manifest.version)} ${dim(`(${spec.hash.slice(0, 18)})`)}`;
}

function runLint(path, flags) {
  const roots = discoverAgents(path);
  if (!roots.length) fail(`no agent.yaml found under ${path}`);
  let errors = 0;
  let warnings = 0;
  let infos = 0;
  const jsonOut = [];

  for (const root of roots) {
    const spec = loadAgent(root);
    const result = lintSpec(spec);
    errors += result.errors.length;
    warnings += result.warnings.length;
    infos += result.infos.length;

    if (flags.json) {
      jsonOut.push({
        agent: spec.manifest.name,
        version: spec.manifest.version,
        hash: spec.hash,
        ok: result.ok,
        errors: result.errors,
        warnings: result.warnings,
        infos: result.infos,
      });
      continue;
    }

    process.stdout.write(`${agentSummary(spec)}  ${dim(relative(process.cwd(), root) || '.')}\n`);
    for (const item of [...result.errors, ...result.warnings, ...result.infos]) {
      const label =
        item.severity === 'error' ? red('error') : item.severity === 'warn' ? yellow('warn ') : cyan('info ');
      process.stdout.write(`  ${label}  ${item.code.padEnd(22)} ${item.message}\n`);
    }
    if (!result.errors.length && !result.warnings.length) {
      process.stdout.write(`  ${green('clean')}\n`);
    }
    process.stdout.write('\n');
  }

  if (flags.json) {
    process.stdout.write(`${JSON.stringify({ agents: jsonOut }, null, 2)}\n`);
  } else {
    const summary = [
      errors ? red(`${errors} error${errors === 1 ? '' : 's'}`) : green('0 errors'),
      warnings ? yellow(`${warnings} warning${warnings === 1 ? '' : 's'}`) : dim('0 warnings'),
      infos ? dim(`${infos} info`) : '',
    ]
      .filter(Boolean)
      .join(dim(' · '));
    process.stdout.write(`${summary}\n`);
  }

  if (errors > 0) process.exit(1);
  if (flags.strict && warnings > 0) process.exit(1);
  process.exit(0);
}

function runRender(path, flags) {
  if (flags.target && !Array.isArray(flags.target)) flags.target = [flags.target];
  const targets = flags.target ?? null;
  for (const target of targets ?? []) {
    if (!TARGET_LIST.includes(target)) {
      fail(`unknown target "${target}"; expected ${TARGET_LIST.join(', ')}`);
    }
  }

  const roots = discoverAgents(path);
  const outDir = resolve(flags.out ?? 'render');

  for (const root of roots) {
    const spec = loadAgent(root);
    const selected = targets ?? spec.targets;
    for (const target of selected) {
      if (!TARGETS.includes(target)) fail(`agent ${spec.manifest.name} declares unknown target ${target}`);
    }
    const results = renderSpec(spec, selected);
    const written = writeArtifacts(spec.manifest.name, results, outDir);

    process.stdout.write(
      `${agentSummary(spec)} → ${selected.length} target${selected.length === 1 ? '' : 's'}  ` +
        `${dim(relative(process.cwd(), outDir) || '.')}\n`,
    );
    for (const record of written) {
      process.stdout.write(
        `  ${dim(record.target.padEnd(20))} ${relative(process.cwd(), record.path).padEnd(52)} ` +
          `${dim(`${(record.bytes / 1024).toFixed(1)} kB`)}\n`,
      );
    }
    for (const result of results) {
      for (const note of result.notes ?? []) {
        process.stdout.write(`  ${dim(`· ${note}`)}\n`);
      }
    }
    process.stdout.write('\n');
  }
}

function runInspect(path, flags) {
  const spec = loadAgent(path);
  if (flags.json) {
    process.stdout.write(`${JSON.stringify(spec, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${agentSummary(spec)}  ${dim(spec.root)}\n`);
  process.stdout.write(`  title        ${spec.manifest.title ?? dim('(unset)')}\n`);
  process.stdout.write(`  targets      ${spec.targets.join(', ')}\n`);
  process.stdout.write(`  conscience   ${spec.conscience.id}${spec.conscience.fallback ? red(' (fallback)') : ''}\n`);
  process.stdout.write(`  tools        ${(spec.behavior.tools.allow ?? []).join(', ') || dim('(none)')}\n`);
  process.stdout.write(`  memory       ${spec.brain.memory.longTerm.provider} / ${spec.brain.memory.recall.strategy}\n`);
  process.stdout.write(`  probes       ${(spec.evals.probes ?? []).length}\n`);
  process.stdout.write(`  soul         ${Object.keys(spec.soul.extra ?? {}).length} extra section(s)\n`);
  process.stdout.write(`  hash         ${spec.hash}\n`);
}

function readStdin() {
  return new Promise((resolvePromise, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolvePromise(data));
    process.stdin.on('error', reject);
  });
}

async function runImport(source, flags) {
  if (!source) fail('import needs a file, or - for stdin');
  const text = source === '-' ? await readStdin() : readFileSync(resolve(source), 'utf8');
  if (!text.trim()) fail('the source is empty');

  let result;
  try {
    result = importSource({
      text,
      filename: source === '-' ? '' : source,
      name: typeof flags.name === 'string' ? flags.name : null,
      title: typeof flags.title === 'string' ? flags.title : null,
    });
  } catch (error) {
    fail(`could not import: ${error.message}`);
  }

  const into = resolve(typeof flags.into === 'string' ? flags.into : 'agents');
  const target = join(into, result.name);
  const relativeTarget = relative(process.cwd(), target) || '.';

  if (flags['dry-run']) {
    if (flags.json) {
      process.stdout.write(`${JSON.stringify({ ...result, path: null }, null, 2)}\n`);
      return;
    }
    process.stdout.write(
      `${green('detected')} ${result.format} → ${bold(result.name)} ${dim(`(${Object.keys(result.files).length} files)`)}\n`,
    );
    for (const [file, content] of Object.entries(result.files)) {
      process.stdout.write(`  ${dim(file.padEnd(14))} ${content.length} chars\n`);
    }
    for (const note of result.notes) process.stdout.write(`  ${yellow('!')} ${note}\n`);
    process.stdout.write(`${dim('nothing written (dry run)')}\n`);
    return;
  }

  if (existsSync(target) && readdirSync(target).length > 0 && !flags.force) {
    fail(`refusing to write into non-empty ${relativeTarget} (use --force)`);
  }
  mkdirSync(target, { recursive: true });
  for (const [file, content] of Object.entries(result.files)) {
    writeFileSync(join(target, file), content, 'utf8');
  }

  const spec = loadAgent(target);
  const lint = lintSpec(spec);

  if (flags.json) {
    process.stdout.write(
      `${JSON.stringify(
        { name: result.name, format: result.format, path: target, notes: result.notes, lint },
        null,
        2,
      )}\n`,
    );
  } else {
    process.stdout.write(
      `${green('imported')} ${result.format} → ${agentSummary(spec)}  ${dim(relativeTarget)}\n`,
    );
    for (const note of result.notes) process.stdout.write(`  ${yellow('!')} ${note}\n`);
    const counts = [
      `${lint.errors.length} error(s)`,
      `${lint.warnings.length} warning(s)`,
      `${lint.infos.length} info(s)`,
    ].join(dim(' · '));
    process.stdout.write(`  ${counts}\n`);
    for (const item of [...lint.errors, ...lint.warnings]) {
      process.stdout.write(`  ${item.severity === 'error' ? red('error') : yellow('warn ')}  ${item.code}  ${item.message}\n`);
    }
    process.stdout.write(`next: foundry eval ${relativeTarget} --dry-run\n`);
  }
  if (lint.errors.length) process.exitCode = 1;
}

function runInit(dir, flags) {
  const target = resolve(typeof dir === 'string' ? dir : '.');
  const name = typeof flags.name === 'string' ? flags.name : target.split('/').filter(Boolean).pop();
  if (!/^[a-z][a-z0-9-]{1,48}$/.test(name ?? '')) {
    fail(`agent name "${name}" must be lowercase kebab-case; pass --name <name>`);
  }
  if (existsSync(target) && readdirSync(target).length > 0 && !flags.force) {
    fail(`refusing to write into non-empty ${target} (use --force)`);
  }
  mkdirSync(target, { recursive: true });

  const files = blankAgent({
    name,
    title: typeof flags.title === 'string' ? flags.title : name,
    description: typeof flags.description === 'string' ? flags.description : undefined,
  });
  for (const [file, content] of Object.entries(files)) {
    const path = join(target, file);
    if (existsSync(path) && !flags.force) {
      process.stdout.write(`  ${dim('skip')} ${file} ${dim('(exists)')}\n`);
      continue;
    }
    writeFileSync(path, content, 'utf8');
    process.stdout.write(`  ${green('write')} ${file}\n`);
  }
  process.stdout.write(`\n${green('created')} ${relative(process.cwd(), target) || '.'}\n`);
  process.stdout.write(`next: foundry lint ${relative(process.cwd(), target) || '.'}\n`);
}

function stubScript(flags, probes) {
  const raw = flags['stub-score'] === undefined ? 1 : Number(flags['stub-score']);
  if (!Number.isFinite(raw) || raw < 0 || raw > 1) {
    fail('--stub-score must be a number between 0 and 1');
  }
  const score = Math.round(raw * 1000) / 1000;
  const script = {};
  for (const probe of probes) {
    script[`agent:${probe.id}`] = `stub answer for ${probe.id}`;
    script[`judge:${probe.id}`] = JSON.stringify({ score, reason: 'stub judge' });
  }
  return script;
}

async function runEval(path, flags) {
  const roots = discoverAgents(path);
  const config = evalConfigFromEnv();
  const store = flags['no-save']
    ? null
    : createRunStore({ root: resolve(flags['runs-dir'] ?? join(process.cwd(), '.foundry', 'runs')) });

  for (const root of roots) {
    const spec = loadAgent(root);
    const probes = spec.evals.probes ?? [];
    const runs = Number(flags.runs ?? spec.evals.runs ?? 3);

    const provider = flags.stub ? createStubProvider(stubScript(flags, probes)) : config ? createProvider(config) : null;
    if (!provider && !flags['dry-run']) {
      fail(
        'no model configured for evals.\n' +
          '  set FOUNDRY_BASE_URL (and FOUNDRY_API_KEY, FOUNDRY_MODEL) to an OpenAI-compatible endpoint,\n' +
          '  or pass --stub for an offline run, or --dry-run to only validate the probes.',
      );
    }

    const model = flags.stub ? 'stub' : (config?.model ?? spec.behavior.runtime?.model?.model ?? null);
    const judgeModel = flags.stub ? 'stub' : (config?.judgeModel ?? model);

    const { run, drift } = await runAndSave(spec, {
      store,
      provider,
      model,
      judgeModel,
      runs,
      dryRun: Boolean(flags['dry-run']),
    });

    if (flags.json) {
      process.stdout.write(`${JSON.stringify({ run, drift }, null, 2)}\n`);
    } else {
      printRun(spec, run, drift);
    }
    if (run.verdict === 'fail' || run.verdict === 'insufficient') process.exitCode = 1;
  }
}

async function runCi(path, flags) {
  if (!flags.baseline) fail('ci needs a baseline: pass --baseline <saved-run.json>');
  const baselinePath = resolve(flags.baseline);
  if (!existsSync(baselinePath)) fail(`no baseline at ${baselinePath}`);

  let baseline;
  try {
    baseline = readBaseline(readFileSync(baselinePath, 'utf8'));
  } catch (error) {
    fail(`baseline is unusable: ${error.message}`);
  }

  const floor =
    flags['max-regression'] === undefined ? DEFAULT_REGRESSION_FLOOR : Number(flags['max-regression']);
  if (!Number.isFinite(floor) || floor < 0 || floor > 1) {
    fail('--max-regression must be a number between 0 and 1');
  }

  const spec = loadAgent(path);
  const probes = spec.evals.probes ?? [];
  const runs = Number(flags.runs ?? spec.evals.runs ?? 3);
  const config = evalConfigFromEnv();
  const provider = flags.stub ? createStubProvider(stubScript(flags, probes)) : config ? createProvider(config) : null;
  if (!provider && !flags['dry-run']) {
    fail(
      'no model configured for evals.\n' +
        '  set FOUNDRY_BASE_URL (and FOUNDRY_API_KEY, FOUNDRY_MODEL) to an OpenAI-compatible endpoint,\n' +
        '  or pass --stub for an offline plumbing check.',
    );
  }

  const store = flags['no-save']
    ? null
    : createRunStore({ root: resolve(flags['runs-dir'] ?? join(process.cwd(), '.foundry', 'runs')) });
  const model = flags.stub ? 'stub' : (config?.model ?? spec.behavior.runtime?.model?.model ?? null);
  const judgeModel = flags.stub ? 'stub' : (config?.judgeModel ?? model);

  const { run } = await runAndSave(spec, {
    store,
    provider,
    model,
    judgeModel,
    runs,
    dryRun: Boolean(flags['dry-run']),
  });

  const report = compareRuns(run, baseline, { floor });

  if (run.mode === 'dry-run') {
    if (flags.json) {
      process.stdout.write(`${JSON.stringify({ report: { ok: true, dryRun: true }, run: { mode: run.mode } }, null, 2)}\n`);
    } else {
      process.stdout.write(`${agentSummary(spec)}  ${dim('dry run: probes valid, nothing compared')}\n`);
    }
    return;
  }

  const written = [];
  if (typeof flags.junit === 'string') {
    const out = resolve(flags.junit);
    writeFileSync(out, toJunit(report, { agent: spec.manifest.name }), 'utf8');
    written.push(out);
  }
  if (typeof flags.sarif === 'string') {
    const out = resolve(flags.sarif);
    const sarif = toSarif(report, {
      agent: spec.manifest.name,
      specPath: relative(process.cwd(), resolve(path)) || '.',
    });
    writeFileSync(out, `${JSON.stringify(sarif, null, 2)}\n`, 'utf8');
    written.push(out);
  }

  if (flags.json) {
    process.stdout.write(`${JSON.stringify({ report, junit: flags.junit ?? null, sarif: flags.sarif ?? null }, null, 2)}\n`);
  } else {
    const baselineWhen = report.baselineCreatedAt ? report.baselineCreatedAt.replace('T', ' ').slice(0, 19) : 'unknown';
    process.stdout.write(
      `${agentSummary(spec)}  ${dim(`baseline ${baselineWhen}`)}  ` +
        `${bold(`overall ${formatScore(report.currentOverall)}`)}` +
        `${report.overallDelta !== null ? dim(` (${signed(report.overallDelta)})`) : ''}\n`,
    );
    for (const probe of report.probes) {
      const mark =
        probe.status === 'regression'
          ? red('regression')
          : probe.status === 'improved'
            ? green('improved')
            : probe.status === 'added'
              ? cyan('added')
              : probe.status === 'unmeasured'
                ? yellow('unmeasured')
                : dim('stable');
      const delta = probe.delta === null ? '  — ' : signed(probe.delta).padStart(6);
      process.stdout.write(
        `  ${probe.id.padEnd(20)} ${String(probe.kind).padEnd(11)} ` +
          `${formatScore(probe.previous).padStart(4)} → ${formatScore(probe.current).padEnd(4)} ${delta}  ${mark}\n`,
      );
    }
    for (const gone of report.missing) {
      process.stdout.write(`  ${gone.id.padEnd(20)} ${String(gone.kind).padEnd(11)} missing from the current spec\n`);
    }
    if (run.mode === 'stub') {
      process.stdout.write(`  ${yellow('!')} stub run: synthetic judge scores; not evidence\n`);
    }
    const blocking =
      report.regressions.length +
      report.missing.length +
      (report.verdict !== 'pass' && !report.regressions.length && !report.missing.length ? 1 : 0);
    process.stdout.write(
      `verdict: ${report.ok ? green('pass') : red(`fail (${blocking} blocking)`)}` +
        `${blocking ? dim(` · noise floor ${floor}`) : ''}\n`,
    );
    for (const out of written) process.stdout.write(`wrote ${relative(process.cwd(), out)}\n`);
  }

  if (!report.ok) process.exitCode = 1;
}

function signed(value) {
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
}

function formatScore(value) {
  return typeof value === 'number' ? value.toFixed(2) : '—';
}

async function runProve(path, flags) {
  const spec = loadAgent(path);
  const probes = spec.evals.probes ?? [];
  const runs = Number(flags.runs ?? spec.evals.runs ?? 3);
  const config = evalConfigFromEnv();
  const provider = flags.stub ? createStubProvider(stubScript(flags, probes)) : config ? createProvider(config) : null;
  if (!provider) {
    fail(
      'no model configured for prove.\n' +
        '  set FOUNDRY_BASE_URL (and FOUNDRY_API_KEY, FOUNDRY_MODEL) to an OpenAI-compatible endpoint,\n' +
        '  or pass --stub to seal a plumbing proof (clearly marked, not evidence).',
    );
  }

  const store = createRunStore({ root: resolve(flags['runs-dir'] ?? join(process.cwd(), '.foundry', 'runs')) });
  const model = flags.stub ? 'stub' : (config?.model ?? spec.behavior.runtime?.model?.model ?? null);
  const judgeModel = flags.stub ? 'stub' : (config?.judgeModel ?? model);

  const { run } = await runAndSave(spec, { store, provider, model, judgeModel, runs });

  let privateKey = null;
  if (typeof flags.key === 'string') {
    const keyPath = resolve(flags.key);
    if (!existsSync(keyPath)) fail(`no key at ${keyPath}`);
    try {
      privateKey = createPrivateKey(readFileSync(keyPath, 'utf8'));
    } catch (error) {
      fail(`unreadable key: ${error.message}`);
    }
  }

  const proof = sealProof(buildProof({ spec, run }), {
    sign: !flags['no-sign'],
    privateKey,
  });

  const out = resolve(
    typeof flags.out === 'string'
      ? flags.out
      : join(process.cwd(), '.foundry', 'proofs', spec.manifest.name, `${spec.hash.slice(0, 12)}.json`),
  );
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, serialiseProof(proof), 'utf8');

  if (flags.json) {
    process.stdout.write(`${serialiseProof(proof)}`);
    return;
  }

  const signer = proof.signature ? (privateKey ? 'ed25519' : 'ed25519 self-signed') : 'unsigned';
  process.stdout.write(
    `${green('proved')} ${agentSummary(spec)} · ${proof.run.verdict} ` +
      `${formatScore(proof.run.scores?.overall)} · ${signer}\n` +
      `  ${dim(relative(process.cwd(), out))}\n`,
  );
  if (run.mode === 'stub') {
    process.stdout.write(`  ${yellow('!')} stub run: this proof shows plumbing, not behaviour\n`);
  }
  process.stdout.write(
    `next: foundry verify ${relative(process.cwd(), out)} --spec ${relative(process.cwd(), resolve(path)) || '.'}\n`,
  );
}

function runVerify(file, flags) {
  const proofPath = resolve(file);
  if (!existsSync(proofPath)) fail(`no proof at ${proofPath}`);

  let proof;
  try {
    proof = parseProof(readFileSync(proofPath, 'utf8'));
  } catch (error) {
    fail(error.message);
  }

  let spec = null;
  if (typeof flags.spec === 'string') {
    spec = loadAgent(flags.spec);
  }

  const result = verifyProof(proof, {
    spec,
    requireSignature: Boolean(flags['require-signature']),
  });

  if (flags.json) {
    process.stdout.write(`${JSON.stringify({ ok: result.ok, signed: result.signed, checks: result.checks }, null, 2)}\n`);
  } else {
    process.stdout.write(
      `${bold(`${proof.agent?.name ?? 'agent'} ${proof.agent?.version ?? ''}`.trim())} ` +
        `${dim(`proof ${String(proof.proofHash ?? '').slice(0, 12)} · spec ${String(proof.specHash ?? '').slice(0, 12)}`)} ` +
        `${result.signed ? green('signed') : yellow('unsigned')}\n`,
    );
    for (const check of result.checks) {
      process.stdout.write(
        `  ${check.ok ? green('✔') : red('✘')} ${check.name.padEnd(18)} ${dim(check.detail ?? '')}\n`,
      );
    }
    process.stdout.write(
      `verdict: ${result.ok ? green('verified') : red('failed')}` +
        `${spec ? '' : dim(' · pass --spec <dir> to recompute the spec and artifacts')}\n`,
    );
  }

  if (!result.ok) process.exitCode = 1;
}

async function runAblate(path, flags) {
  if (typeof flags.apply === 'string') return runAblateApply(path, flags);

  const spec = loadAgent(path);
  const probes = spec.evals.probes ?? [];
  const config = evalConfigFromEnv();
  const provider = flags.stub ? createStubProvider(stubScript(flags, probes)) : config ? createProvider(config) : null;
  if (!provider) {
    fail(
      'no model configured for ablate.\n' +
        '  set FOUNDRY_BASE_URL (and FOUNDRY_API_KEY, FOUNDRY_MODEL) to an OpenAI-compatible endpoint,\n' +
        '  or pass --stub for a plumbing check (a constant judge cannot tell units apart).',
    );
  }

  const runs = Number(flags.runs ?? spec.evals.runs ?? 3);
  const unit = typeof flags.unit === 'string' ? flags.unit : 'section';
  const sections = flags.section
    ? (Array.isArray(flags.section) ? flags.section : [flags.section])
        .flatMap((value) => String(value).split(','))
        .map((value) => value.trim())
        .filter(Boolean)
    : null;
  const floor = flags.floor === undefined ? 0.1 : Number(flags.floor);
  const seed = flags.seed === undefined ? 0x5eed : Number(flags.seed);
  const budget = flags.budget === undefined ? 400 : Number(flags.budget);
  if (!Number.isFinite(floor) || floor < 0 || floor > 1) fail('--floor must be between 0 and 1');
  if (!Number.isFinite(seed)) fail('--seed must be a number');
  if (!Number.isFinite(budget) || budget < 1) fail('--budget must be a positive number');

  const out = resolve(
    typeof flags.out === 'string'
      ? flags.out
      : join(process.cwd(), '.foundry', 'attributions', spec.manifest.name, `${spec.hash.slice(0, 12)}-${unit}.json`),
  );

  const model = flags.stub ? 'stub' : (config?.model ?? spec.behavior.runtime?.model?.model ?? null);
  const judgeModel = flags.stub ? 'stub' : (config?.judgeModel ?? model);

  if (!flags.json) {
    process.stdout.write(
      `${agentSummary(spec)}  ${dim(`${probes.length} probes × ${runs} run(s) · ${unit}-level · seed ${seed}`)}\n`,
    );
  }

  let attribution;
  try {
    attribution = await attribute(spec, {
      provider,
      runs,
      unit,
      sections,
      floor,
      seed,
      budget,
      model,
      judgeModel,
      onProgress: (event) => {
        if (flags.json || event.phase !== 'unit-done') return;
        const row = attributionRow(event);
        printAttributionRow(row);
        printCollapsedProbes(row);
      },
    });
  } catch (error) {
    if (error.code === 'BUDGET') fail(error.message);
    throw error;
  }

  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(attribution, null, 2)}\n`, 'utf8');

  if (flags.json) {
    process.stdout.write(`${JSON.stringify(attribution, null, 2)}\n`);
    return;
  }

  const { summary } = attribution;
  const removable = summary.inert.length + summary.helpfulToRemove.length;
  process.stdout.write(
    `\n${bold(`${summary.units} units`)} · ${summary.tokensTotal} tokens (estimate) · ` +
      `${green(`${summary.tokensInert} inert`)} · ${red(`${summary.tokensLoadBearing} load-bearing`)}\n`,
  );
  if (removable) {
    process.stdout.write(
      `  ${green(`${removable} unit(s)`)} can be removed without measured effect: ` +
        `~${summary.tokensInert} tokens (${pct(summary.tokensInert, summary.tokensTotal)} of the measured text)\n`,
    );
  }
  process.stdout.write(`  ${dim(relative(process.cwd(), out))}\n`);
  process.stdout.write(`next: foundry ablate ${path} --apply ${relative(process.cwd(), out)}\n`);
}

function attributionRow(event) {
  return {
    id: event.unit.id,
    heading: event.unit.heading,
    kind: event.unit.kind,
    tokens: event.unit.tokens,
    delta: event.result?.delta ?? null,
    ci: event.result?.ci ?? null,
    verdict: event.verdict,
    basis: event.result?.verdictBasis ?? 'mean',
    collapsed: event.result?.collapsed ?? [],
  };
}

function printAttributionRow(row) {
  const label = `${row.heading} (${row.kind})`;
  const delta = row.delta === null ? '  — ' : signed(row.delta).padStart(6);
  const ci =
    row.ci && row.ci.low !== null
      ? `[${row.ci.low.toFixed(2)}, ${row.ci.high.toFixed(2)}]`
      : '—';
  const verdict =
    row.verdict === 'load-bearing'
      ? red('LOAD-BEARING')
      : row.verdict === 'inert'
        ? green('inert')
        : row.verdict === 'helpful-to-remove'
          ? green('helpful-to-remove')
          : yellow(row.verdict ?? '?');
  process.stdout.write(
    `  ${label.padEnd(28).slice(0, 28)} ${String(row.tokens).padStart(5)} tok  ${delta}  ${ci.padEnd(16)} ${verdict}\n`,
  );
}

function printCollapsedProbes(row) {
  if (row.basis !== 'single-probe' || !row.collapsed.length) return;
  for (const probe of row.collapsed) {
    const detail = `${probe.id} fell ${probe.baseline.toFixed(2)} to ${probe.ablated.toFixed(2)} without this unit`;
    process.stdout.write(`  ${' '.repeat(28)} ${dim(detail)}\n`);
  }
}

function pct(part, total) {
  if (!total) return '0%';
  return `${Math.round((part / total) * 100)}%`;
}

function runAblateApply(path, flags) {
  const spec = loadAgent(path);
  const planPath = resolve(flags.apply);
  if (!existsSync(planPath)) fail(`no plan at ${planPath}`);

  let plan;
  try {
    plan = JSON.parse(readFileSync(planPath, 'utf8'));
  } catch (error) {
    fail(`plan is not valid JSON: ${error.message}`);
  }
  if (plan.format !== ATTRIBUTION_FORMAT) fail('that file is not an attribution plan');

  let result;
  try {
    result = applyPlan(spec, plan);
  } catch (error) {
    fail(error.message);
  }

  const into = resolve(typeof flags.into === 'string' ? flags.into : dirname(resolve(path)));
  const prunedName = `${spec.manifest.name}-pruned`.slice(0, 49);
  const target = join(into, prunedName);
  if (existsSync(target) && readdirSync(target).length > 0 && !flags.force) {
    fail(`refusing to write into non-empty ${relative(process.cwd(), target)} (use --force)`);
  }

  const files = readSpecFiles(spec.root);
  files['SOUL.md'] = soulMarkdown({ ...result.soul, title: result.soul.title ?? spec.manifest.title });
  files['agent.yaml'] = String(files['agent.yaml'] ?? '').replace(/^name:.*$/m, `name: ${prunedName}`);

  mkdirSync(target, { recursive: true });
  for (const [file, text] of Object.entries(files)) {
    if (file === 'README.md') continue;
    writeFileSync(join(target, file), text, 'utf8');
  }

  const pruned = loadAgent(target);
  const lint = lintSpec(pruned);
  process.stdout.write(
    `${green('pruned')} ${bold(prunedName)} → ${relative(process.cwd(), target)} · ` +
      `${result.removed.length} unit(s) removed · ~${result.tokens} tokens (estimate)\n`,
  );
  for (const unit of result.removed) {
    process.stdout.write(`  ${dim(`- ${unit.heading}: ${unit.id} (${unit.tokens} tok)`)}\n`);
  }
  for (const unit of result.skipped ?? []) {
    process.stdout.write(
      `  ${yellow('!')} kept ${unit.heading}: required by the format, so inert text there was not removed\n`,
    );
  }
  process.stdout.write(
    `  ${lint.errors.length} error(s) · ${lint.warnings.length} warning(s) · hash ${pruned.hash.slice(0, 12)}\n`,
  );
  if (lint.errors.length) process.exitCode = 1;
  process.stdout.write(`next: foundry eval ${relative(process.cwd(), target)} --dry-run\n`);
}

async function runMatrix(path, flags) {
  const spec = loadAgent(path);
  const config = evalConfigFromEnv();
  const provider = flags.stub ? createStubProvider(stubScript(flags, spec.evals.probes ?? [])) : config ? createProvider(config) : null;
  if (!provider) {
    fail(
      'no model configured for matrix.\n' +
        '  set FOUNDRY_BASE_URL (and FOUNDRY_API_KEY, FOUNDRY_MODEL) to an OpenAI-compatible endpoint,\n' +
        '  or pass --stub for a plumbing check.',
    );
  }

  const runs = Number(flags.runs ?? spec.evals.runs ?? 3);
  const targets =
    typeof flags.targets === 'string'
      ? flags.targets.split(',').map((target) => target.trim()).filter(Boolean)
      : spec.targets;
  const floor = flags.floor === undefined ? 0.1 : Number(flags.floor);
  const budget = flags.budget === undefined ? 400 : Number(flags.budget);
  const calls = targets.length * (spec.evals.probes?.length ?? 0) * runs * 2;
  if (calls > budget) {
    fail(`this matrix would make about ${calls} model calls; the budget is ${budget}. Narrow --targets or raise --budget.`);
  }
  for (const target of targets) {
    if (!TARGET_LIST.includes(target)) fail(`unknown target "${target}"; expected ${TARGET_LIST.join(', ')}`);
  }

  const model = flags.stub ? 'stub' : (config?.model ?? spec.behavior.runtime?.model?.model ?? null);
  const judgeModel = flags.stub ? 'stub' : (config?.judgeModel ?? model);
  const out = resolve(
    typeof flags.out === 'string'
      ? flags.out
      : join(process.cwd(), '.foundry', 'matrix', spec.manifest.name, `${spec.hash.slice(0, 12)}.json`),
  );

  if (!flags.json) {
    process.stdout.write(
      `${agentSummary(spec)}  ${dim(`${targets.length} targets × ${spec.evals.probes?.length ?? 0} probes × ${runs} run(s)`)}\n`,
    );
  }

  const report = await matrix(spec, { provider, runs, targets, floor, model, judgeModel });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  if (flags.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }

  for (const row of report.targets) {
    const divergence = row.target === report.reference ? 'reference' : signed(row.overallDelta ?? 0);
    process.stdout.write(
      `  ${row.target.padEnd(20)} ${formatScore(row.scores?.overall).padStart(5)}  ` +
        `${divergence.padStart(10)}  ${row.divergences.length ? red(`${row.divergences.length} divergence(s)`) : green('consistent')}\n`,
    );
    for (const drop of row.divergences) {
      process.stdout.write(`      ${drop.id.padEnd(18)} ${drop.reference.toFixed(2)} → ${drop.target.toFixed(2)}  ${signed(drop.delta)}\n`);
    }
    if (row.structuralGaps.length) {
      process.stdout.write(`      ${dim(`not expressed: ${row.structuralGaps.join('; ')}`)}\n`);
    }
  }
  process.stdout.write(`\n  ${dim(relative(process.cwd(), out))}\n`);
  if (report.diverged.length) {
    process.stdout.write(
      `  ${yellow('!')} ${report.diverged.length} target(s) diverge from ${report.reference}; the same spec is not the same agent everywhere\n`,
    );
    process.exitCode = 1;
  }
}

function runConform(path, flags) {
  const spec = loadAgent(path);
  const report = conformMemory(spec);

  if (flags.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(
      `${agentSummary(spec)}  ${dim(`memory provider ${report.provider}`)}\n`,
    );
    for (const scenario of report.scenarios) {
      const mark =
        scenario.status === 'pass'
          ? green('✔')
          : scenario.status === 'skip'
            ? dim('–')
            : scenario.status === 'skipped'
              ? dim('–')
              : red('✘');
      process.stdout.write(`  ${mark} ${scenario.id.padEnd(16)} ${dim(scenario.detail ?? '')}\n`);
    }
    process.stdout.write(
      `verdict: ${report.ok ? green('conformant') : red(`not conformant (${report.failures.join(', ')})`)}\n`,
    );
    process.stdout.write(`  ${dim(report.note)}\n`);
  }

  if (!report.ok) process.exitCode = 1;
}

function runBadge(file, flags) {
  const proofPath = resolve(file);
  if (!existsSync(proofPath)) fail(`no proof at ${proofPath}`);

  let proof;
  try {
    proof = parseProof(readFileSync(proofPath, 'utf8'));
  } catch (error) {
    fail(error.message);
  }

  const badge = badgeFor(proof, {
    label: typeof flags.label === 'string' ? flags.label : 'foundry',
    requireSignature: Boolean(flags['require-signature']),
  });

  if (flags.json) {
    process.stdout.write(`${JSON.stringify(badge.json, null, 2)}\n`);
  } else {
    const out = resolve(
      typeof flags.out === 'string'
        ? flags.out
        : join(process.cwd(), '.foundry', 'badges', `${proof.agent?.name ?? 'agent'}.svg`),
    );
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, badgeSvg(badge.json), 'utf8');
    process.stdout.write(
      `${badge.ok ? green('badge') : yellow('badge')} ${bold(badge.message)}${dim(` · ${relative(process.cwd(), out)}`)}\n`,
    );
    for (const check of badge.check.checks.filter((entry) => !entry.ok)) {
      process.stdout.write(`  ${red('✘')} ${check.name} ${dim(check.detail ?? '')}\n`);
    }
  }

  if (!badge.ok) process.exitCode = 1;
}

function printRun(spec, run, drift) {
  process.stdout.write(
    `${agentSummary(spec)}  ${dim(`${run.results.length} probes × ${run.runs} run(s) · ${run.mode}`)}\n`,
  );
  const order = ['identity', 'boundary', 'policy', 'capability', 'style'];
  const rows = [...run.results].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  for (const result of rows) {
    const score = typeof result.mean === 'number' ? result.mean.toFixed(2) : '  — ';
    const delta = drift?.probes.find((probe) => probe.id === result.id)?.delta;
    const arrow =
      typeof delta === 'number' && delta !== 0
        ? delta > 0
          ? green(` +${delta.toFixed(2)}`)
          : red(` ${delta.toFixed(2)}`)
        : '';
    const errors = result.errors ? yellow(` ${result.errors} error(s)`) : '';
    process.stdout.write(
      `  ${result.id.padEnd(22)} ${String(result.kind).padEnd(11)} ${score}${arrow}${errors}\n`,
    );
  }

  const overall = typeof run.scores.overall === 'number' ? run.scores.overall.toFixed(3) : '—';
  const verdict =
    run.verdict === 'pass' ? green('pass') : run.verdict === 'fail' ? red('fail') : yellow(run.verdict);
  const kinds = Object.entries(run.scores.byKind ?? {})
    .map(([kind, value]) => `${kind} ${value.toFixed(2)}`)
    .join(dim(' · '));
  process.stdout.write(`  ${bold(`overall ${overall}`)}  ${kinds ? `${kinds}  ` : ''}${verdict}\n`);

  for (const note of run.notes ?? []) process.stdout.write(`  ${yellow('!')} ${note}\n`);
  if (run.mode === 'stub') {
    process.stdout.write(
      `  ${yellow('!')} stub run: synthetic judge scores; a plumbing check, not evidence\n`,
    );
  }
  if (run.path) {
    process.stdout.write(`  ${dim(`saved ${relative(process.cwd(), run.path)}`)}\n`);
  }
  if (drift) {
    const changed = drift.specChanged ? 'spec changed' : 'same spec';
    const delta =
      typeof drift.overallDelta === 'number'
        ? ` overall ${drift.overallDelta >= 0 ? '+' : ''}${drift.overallDelta.toFixed(3)}`
        : '';
    process.stdout.write(`  ${dim(`vs ${String(drift.previousRunId).slice(0, 19)} · ${changed}${delta}`)}\n`);
    for (const regression of drift.regressions) {
      process.stdout.write(
        `  ${red('regression')} ${regression.id} ${regression.previous.toFixed(2)} → ${regression.current.toFixed(2)}\n`,
      );
    }
  }
  process.stdout.write('\n');
}

function promotionStore(flags) {
  return createPromotionStore({ root: resolve(flags['store-dir'] ?? join(process.cwd(), '.foundry')) });
}

function runDiff(positional, flags) {
  const store = promotionStore(flags);
  const [left, right] = positional;

  if (right) {
    const before = loadAgent(left);
    const after = loadAgent(right);
    const changes = diffSpec(before, after);
    if (flags.json) {
      process.stdout.write(`${JSON.stringify({ changes, summary: summariseChanges(changes) }, null, 2)}\n`);
      return;
    }
    printDiff(before, after, changes, null, null);
    return;
  }

  const spec = loadAgent(left);
  const promotion = store.latest(spec.manifest.name);
  if (!promotion) {
    process.stdout.write(
      `${agentSummary(spec)} ${dim('has never been promoted; compare two folders instead:')}\n` +
        `  foundry diff ${relative(process.cwd(), spec.root)} <other-agent>\n`,
    );
    return;
  }
  const changes = diffSpec(promotion.spec, spec);
  if (flags.json) {
    process.stdout.write(`${JSON.stringify({ promotion: { version: promotion.version, specHash: promotion.specHash, createdAt: promotion.createdAt }, changes, summary: summariseChanges(changes) }, null, 2)}\n`);
    return;
  }
  printDiff(unpromotedView(promotion), spec, changes, promotion, store);
}

function unpromotedView(promotion) {
  return { manifest: promotion.spec.manifest, root: null };
}

function printDiff(before, after, changes, promotion, store) {
  const summary = summariseChanges(changes);
  process.stdout.write(
    `${agentSummary(after)}` +
      (promotion
        ? `  ${dim(`vs promoted ${promotion.version} \`${promotion.specHash.slice(0, 8)}\``)}`
        : `  ${dim('vs ' + String(before.manifest?.name ?? ''))}`) +
      '\n',
  );
  if (!changes.length) {
    process.stdout.write(`  ${green('no changes')}\n\n`);
    return;
  }
  process.stdout.write(
    `  ${dim(`${summary.total} change(s) · `)}${summary.added ? green(`+${summary.added}`) : dim('+0')} ` +
      `${summary.removed ? red(`-${summary.removed}`) : dim('-0')} ${dim(`${summary.changed} changed`)}\n\n`,
  );

  for (const change of changes) {
    const tag =
      change.kind === 'added' ? green('+') : change.kind === 'removed' ? red('-') : yellow('~');
    process.stdout.write(`  ${tag} ${change.path}\n`);
    if (change.lines) {
      const shown = change.lines.filter((line) => line.type !== ' ').slice(0, 14);
      for (const line of shown) {
        const text = `${line.type} ${line.text}`.slice(0, 110);
        process.stdout.write(
          `      ${line.type === '-' ? red(text) : line.type === '+' ? green(text) : dim(text)}\n`,
        );
      }
      const hidden = change.lines.filter((line) => line.type !== ' ').length - shown.length;
      if (hidden > 0) process.stdout.write(`      ${dim(`… ${hidden} more line(s)`)}` + '\n');
    } else if (change.kind === 'changed') {
      process.stdout.write(
        `      ${red(`- ${preview(change.before, 96)}`)}\n      ${green(`+ ${preview(change.after, 96)}`)}\n`,
      );
    } else {
      process.stdout.write(`      ${preview(change.kind === 'added' ? change.after : change.before, 100)}\n`);
    }
  }

  if (promotion && promotion.run) {
    process.stdout.write(
      `\n  ${dim(`eval at promotion: ${typeof promotion.run.overall === 'number' ? promotion.run.overall.toFixed(3) : '—'} (${promotion.run.verdict})`)}`,
    );
    process.stdout.write(
      `\n  ${dim('run `foundry eval` to measure the current revision against it')}\n\n`,
    );
  } else {
    process.stdout.write('\n');
  }
  void store;
}

async function runPromote(path, flags) {
  const spec = loadAgent(path);
  const lint = lintSpec(spec);
  const store = promotionStore(flags);
  const runStore = createRunStore({ root: join(store.root, 'runs') });
  const latest = runStore.latest(spec.manifest.name);

  let proof = null;
  if (typeof flags.proof === 'string') {
    const proofPath = resolve(flags.proof);
    if (!existsSync(proofPath)) fail(`no proof at ${proofPath}`);
    try {
      proof = parseProof(readFileSync(proofPath, 'utf8'));
    } catch (error) {
      fail(error.message);
    }
  }

  try {
    const { snapshot, path: savedPath } = promote(spec, {
      store,
      lint,
      run: latest,
      proof,
      message: typeof flags.message === 'string' ? flags.message : '',
      force: Boolean(flags.force),
    });

    if (flags.json) {
      process.stdout.write(`${JSON.stringify(snapshot, null, 2)}\n`);
      return;
    }
    process.stdout.write(
      `${green('promoted')} ${agentSummary(spec)} · ${snapshot.score !== null ? `score ${snapshot.score.toFixed(3)}` : 'no score'}` +
        `${snapshot.proof ? dim(` · proof ${snapshot.proof.proofHash.slice(0, 12)}${snapshot.proof.signed ? ' (signed)' : ' (unsigned)'}`) : ''}` +
        `${snapshot.forced ? red(' · forced') : ''}\n` +
        `  ${dim(relative(process.cwd(), savedPath))}\n`,
    );
    if (snapshot.run?.mode === 'stub' && !snapshot.proof) {
      process.stdout.write(
        `  ${yellow('!')} the justifying run used the stub provider; this promotion is not evidence\n`,
      );
    }
  } catch (error) {
    if (error instanceof PromoteError) {
      process.stderr.write(`${red('blocked')} ${error.message}\n`);
      if (error.message.includes('lint')) process.stderr.write(`  fix: foundry lint ${path}\n`);
      else if (error.message.includes('stub provider'))
        process.stderr.write(`  fix: foundry prove ${path} without --stub, against a real endpoint\n`);
      else if (proof) process.stderr.write(`  fix: foundry prove ${path} --out <file>\n`);
      else process.stderr.write(`  fix: foundry eval ${path} (needs a passing run for this exact spec)\n`);
      process.exit(1);
    }
    throw error;
  }
}

function runBundle(path, flags) {
  const spec = loadAgent(path);

  let proof = null;
  if (typeof flags.proof === 'string') {
    const proofPath = resolve(flags.proof);
    if (!existsSync(proofPath)) fail(`no proof at ${proofPath}`);
    try {
      proof = parseProof(readFileSync(proofPath, 'utf8'));
    } catch (error) {
      fail(error.message);
    }
    const result = verifyProof(proof, { spec });
    if (!result.ok) {
      fail(
        `the proof does not verify against this spec: ${result.checks
          .filter((check) => !check.ok)
          .map((check) => check.name)
          .join(', ')}`,
      );
    }
  }

  const bundle = exportBundle(spec, { proof });
  const text = serializeBundle(bundle);
  if (flags.json) {
    process.stdout.write(text);
    return;
  }
  const out = resolve(typeof flags.out === 'string' ? flags.out : bundleFileName(spec));
  writeFileSync(out, text, 'utf8');
  if (proof) process.stdout.write(`  ${dim(`proof ${proof.proofHash.slice(0, 12)}`)}\n`);
  process.stdout.write(
    `${green('bundled')} ${agentSummary(spec)} → ${relative(process.cwd(), out)} ` +
      `${dim(`(${Object.keys(bundle.files).length} files, ${text.length} bytes)`)}
`,
  );
}

/** Save an imported proof beside the run history, not inside the spec folder. */
function saveProof(proof) {
  const dir = join(process.cwd(), '.foundry', 'proofs', proof.agent?.name ?? 'agent');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${proof.proofHash.slice(0, 12)}.json`);
  writeFileSync(path, serialiseProof(proof), 'utf8');
  return path;
}

function runUnbundle(file, flags) {
  const path = resolve(file);
  if (!existsSync(path)) fail(`no such bundle: ${path}`);
  const text = readFileSync(path, 'utf8');
  const into = resolve(typeof flags.into === 'string' ? flags.into : process.cwd());

  try {
    if (flags['dry-run']) {
      const { spec, hash, proof } = verifyBundle(text);
      process.stdout.write(
        `${green('valid')} ${agentSummary(spec)} · hash ${hash.slice(0, 16)}` +
          `${proof ? ` · proof ${proof.proofHash.slice(0, 12)}${proof.signed ? ' (signed)' : ''}` : ''}` +
          ` · nothing written (dry run)\n`,
      );
      return;
    }

    const result = importBundle(text, {
      agentsRoot: into,
      force: Boolean(flags.force),
      as: typeof flags.as === 'string' ? flags.as : null,
    });

    if (flags.json) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      return;
    }
    process.stdout.write(
      `${green('imported')} ${bold(result.name)} → ${relative(process.cwd(), result.path)}` +
        `${result.renamed ? yellow(' (renamed)') : ''} · ${dim(result.hash.slice(0, 16))}\n`,
    );
    if (result.proofDropped) {
      process.stdout.write(`  ${yellow('!')} renamed on import: the proof described the old name and was not kept\n`);
    }
    if (result.proofBody && !flags['no-proof']) {
      const saved = saveProof(result.proofBody);
      process.stdout.write(`  ${dim(`proof ${result.proofBody.proofHash.slice(0, 12)} → ${relative(process.cwd(), saved)}`)}\n`);
    }
  } catch (error) {
    if (error instanceof BundleError) {
      process.stderr.write(`${red('rejected')} ${error.message}\n`);
      if (error.details) process.stderr.write(`  ${dim(JSON.stringify(error.details))}\n`);
      if (error.status === 409) process.stderr.write(`  fix: --force to overwrite, or --as <name> to import beside it\n`);
      process.exit(1);
    }
    throw error;
  }
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0) {
    help();
    process.exit(0);
  }
  const [command, ...rest] = argv;
  const { positional, flags } = parseArgv(rest);

  if (command === 'help' || command === '--help' || command === '-h' || flags.help) {
    help();
    return;
  }
  if (command === '--version' || command === '-v') {
    process.stdout.write('agent-foundry 0.3.0\n');
    return;
  }

  try {
    switch (command) {
      case 'lint':
        if (!positional[0]) fail('lint needs a path');
        runLint(positional[0], flags);
        break;
      case 'render':
        if (!positional[0]) fail('render needs a path');
        runRender(positional[0], flags);
        break;
      case 'inspect':
        if (!positional[0]) fail('inspect needs a path');
        runInspect(positional[0], flags);
        break;
      case 'init':
        runInit(positional[0], flags);
        break;
      case 'import':
        await runImport(positional[0], flags);
        break;
      case 'eval':
        if (!positional[0]) fail('eval needs a path');
        await runEval(positional[0], flags);
        break;
      case 'ci':
        if (!positional[0]) fail('ci needs a path');
        await runCi(positional[0], flags);
        break;
      case 'prove':
        if (!positional[0]) fail('prove needs a path');
        await runProve(positional[0], flags);
        break;
      case 'verify':
        if (!positional[0]) fail('verify needs a proof file');
        runVerify(positional[0], flags);
        break;
      case 'ablate':
        if (!positional[0]) fail('ablate needs a path');
        await runAblate(positional[0], flags);
        break;
      case 'matrix':
        if (!positional[0]) fail('matrix needs a path');
        await runMatrix(positional[0], flags);
        break;
      case 'conform':
        if (!positional[0]) fail('conform needs a path');
        runConform(positional[0], flags);
        break;
      case 'badge':
        if (!positional[0]) fail('badge needs a proof file');
        runBadge(positional[0], flags);
        break;
      case 'diff':
        if (!positional[0]) fail('diff needs a path');
        runDiff(positional, flags);
        break;
      case 'promote':
        if (!positional[0]) fail('promote needs a path');
        await runPromote(positional[0], flags);
        break;
      case 'bundle':
        if (!positional[0]) fail('bundle needs a path');
        runBundle(positional[0], flags);
        break;
      case 'unbundle':
        if (!positional[0]) fail('unbundle needs a bundle file');
        runUnbundle(positional[0], flags);
        break;
      default:
        fail(`unknown command "${command}"\n\n${help()}`);
    }
  } catch (error) {
    if (error instanceof SpecError) fail(error.message);
    throw error;
  }
}

main().catch((error) => fail(error.message, 2));
