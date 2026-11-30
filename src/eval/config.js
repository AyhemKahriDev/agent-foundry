/**
 * Where the eval runner gets a model.
 *
 * Standalone by design: any OpenAI-compatible endpoint works (DeepSeek, LocalAI,
 * llama.cpp, Ollama, a gateway). Nothing here knows about Hermes.
 */
export function evalConfigFromEnv(env = process.env) {
  const baseUrl = (env.FOUNDRY_BASE_URL ?? '').replace(/\/+$/, '');
  if (!baseUrl) return null;
  const model = env.FOUNDRY_MODEL ?? null;
  return {
    baseUrl,
    apiKey: env.FOUNDRY_API_KEY ?? '',
    model,
    judgeModel: env.FOUNDRY_JUDGE_MODEL ?? model,
  };
}

export function describeEvalConfig(config) {
  if (!config) {
    return {
      configured: false,
      hint: 'set FOUNDRY_BASE_URL (and FOUNDRY_API_KEY) to an OpenAI-compatible endpoint',
    };
  }
  return {
    configured: true,
    baseUrl: config.baseUrl,
    model: config.model ?? '(from the agent spec)',
    judgeModel: config.judgeModel ?? config.model ?? '(from the agent spec)',
  };
}
