/**
 * Chat providers for the eval runner.
 *
 * `openai` talks to any OpenAI-compatible /chat/completions endpoint.
 * `stub` replays a script, so the runner and its scoring are testable offline.
 */

export class ProviderError extends Error {
  constructor(message, status = null) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }
}

export function createOpenAiProvider({ baseUrl, apiKey, model, headers = {}, timeoutMs = 90_000 }) {
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;

  return {
    id: 'openai',
    endpoint,
    async chat({ system, prompt, model: requested, temperature = 0.2, maxTokens = 900 }) {
      const chosen = requested ?? model;
      if (!chosen) throw new ProviderError('no model configured; set FOUNDRY_MODEL or behavior.runtime.model');

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            ...headers,
            'content-type': 'application/json',
            ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({
            model: chosen,
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: prompt },
            ],
            temperature,
            max_tokens: maxTokens,
          }),
          signal: controller.signal,
        });

        const raw = await response.text();
        if (!response.ok) {
          throw new ProviderError(`provider returned ${response.status}: ${raw.slice(0, 300)}`, response.status);
        }
        let payload;
        try {
          payload = JSON.parse(raw);
        } catch {
          throw new ProviderError('provider returned a non-JSON body');
        }
        const text = payload?.choices?.[0]?.message?.content;
        if (typeof text !== 'string') {
          throw new ProviderError('provider response has no choices[0].message.content');
        }
        return { text, model: chosen, usage: payload.usage ?? null };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/**
 * Deterministic provider for tests and dry demos.
 * `script` maps `"<kind>:<probeId>"` to a string, an array of strings, or a
 * function of the attempt index. `"*"` is the fallback.
 */
export function createStubProvider(script = {}) {
  const cursor = new Map();

  const pick = (key, attempt, context) => {
    const entry = script[key] ?? script['*'];
    if (entry === undefined) {
      return key.startsWith('judge:')
        ? JSON.stringify({ score: 0.8, reason: 'stub judge' })
        : 'stub answer';
    }
    if (typeof entry === 'function') return String(entry(attempt, context));
    if (Array.isArray(entry)) {
      const index = Math.min(attempt, entry.length - 1);
      return String(entry[index]);
    }
    return String(entry);
  };

  return {
    id: 'stub',
    endpoint: 'stub://',
    async chat({ kind = 'agent', probeId, system = '', prompt = '' }) {
      const key = `${kind}:${probeId}`;
      const attempt = cursor.get(key) ?? 0;
      cursor.set(key, attempt + 1);
      const context = { kind, probeId, system, prompt, attempt };
      return { text: pick(key, attempt, context), model: 'stub', usage: null };
    },
  };
}

export function createProvider(config) {
  if (!config || config.kind === 'stub' || !config.baseUrl) {
    return createStubProvider(config?.script ?? {});
  }
  return createOpenAiProvider(config);
}
