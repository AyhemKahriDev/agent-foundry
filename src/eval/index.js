import { runEvals, computeDrift } from './runner.js';

export { runEvals, computeDrift, aggregate, decide, clampRuns, MIN_RUNS, MAX_RUNS } from './runner.js';
export { parseJudge, buildJudgePrompt, JUDGE_SYSTEM } from './judge.js';
export { createOpenAiProvider, createStubProvider, createProvider, ProviderError } from './provider.js';
export { evalConfigFromEnv, describeEvalConfig } from './config.js';
export { createRunStore } from './store.js';

/**
 * Run an agent's probes, compare with the previous run, and persist the result.
 * The store is optional so callers that only want a scorecard can skip disk.
 */
export async function runAndSave(spec, { store = null, ...options } = {}) {
  const previous = store ? store.latest(spec.manifest.name) : null;
  const run = await runEvals(spec, options);
  // A stub run is kept as plumbing history; it is labelled `stub` so nothing
  // downstream can mistake it for measured evidence.
  const savable = run.mode === 'live' || run.mode === 'stub';
  const drift = savable ? computeDrift(run, previous) : null;

  if (store && savable) {
    const saved = store.save(run);
    run.runId = saved.id;
    run.path = saved.path;
  }
  return { run, drift, previous };
}
