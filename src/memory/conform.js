import { composeSystemPrompt } from '../render/shared.js';
import { createMemoryStore, resolveContradiction } from './engine.js';

/**
 * Memory conformance: does the declared policy mean something, and does the
 * agent's prompt say the same thing?
 *
 * These are checks against the reference store, not against a hosted memory
 * product and not against a model. They exist so BRAIN.yaml stops being
 * decoration: a runtime that claims to honour it must pass the same suite.
 */

export const MEMORY_FORMAT = 'foundry-memory-conformance';
export const MEMORY_VERSION = 1;

const DAY_MS = 24 * 60 * 60 * 1000;
const SUBJECT = 'deploy target';

function clockAt(iso = '2026-01-01T00:00:00.000Z') {
  let ms = Date.parse(iso);
  return {
    now: () => new Date(ms),
    advanceDays(days) {
      ms += days * DAY_MS;
    },
  };
}

function skip(id, reason) {
  return { id, status: 'skipped', detail: reason };
}

export function conformMemory(spec, { clock = clockAt() } = {}) {
  const policy = spec.brain?.memory ?? {};
  const memory = policy;
  const scenarios = [];

  // 1. Recall respects the declared strategy and topK.
  {
    const store = createMemoryStore({ policy: memory, now: clock.now });
    if (store.provider === 'none' || store.strategy === 'none') {
      scenarios.push(skip('recall', 'no long-term provider or recall strategy is declared'));
    } else {
      const kind = store.kinds[0] ?? 'fact';
      for (let index = 0; index < store.topK + 3; index += 1) {
        store.write({ text: `memory ${index} about the ${SUBJECT} and its history`, kind });
      }
      const found = store.recall(SUBJECT);
      scenarios.push(
        found.length > 0 && found.length <= store.topK
          ? { id: 'recall', status: 'pass', detail: `${found.length} of ${store.topK} allowed` }
          : { id: 'recall', status: 'fail', detail: `returned ${found.length}, expected 1..${store.topK}` },
      );
    }
  }

  // 2. Kinds filter: the declared list is enforced.
  {
    const store = createMemoryStore({ policy: memory, now: clock.now });
    if (store.provider === 'none') {
      scenarios.push(skip('kinds', 'the declared provider is none'));
    } else if (!store.kinds.length) {
      scenarios.push(skip('kinds', 'no kinds are declared'));
    } else {
      const allowed = store.write({ text: 'an allowed memory', kind: store.kinds[0] });
      const denied = store.write({ text: 'a disallowed memory', kind: 'not-a-declared-kind' });
      scenarios.push(
        allowed.stored && !denied.stored
          ? { id: 'kinds', status: 'pass', detail: `${store.kinds.length} kind(s) enforced` }
          : {
              id: 'kinds',
              status: 'fail',
              detail: `allowed=${allowed.stored} denied=${denied.stored}`,
            },
      );
    }
  }

  // 3. Contradiction policy resolves to a defined answer.
  {
    const store = createMemoryStore({ policy: memory, now: clock.now });
    if (store.provider === 'none') {
      scenarios.push(skip('contradiction', 'the declared provider is none'));
    } else {
      const kind = store.kinds[0] ?? 'fact';
      const first = store.write({ text: `the ${SUBJECT} is staging`, kind });
      const second = store.write({ text: `the ${SUBJECT} is production`, kind });
      if (!first.stored || !second.stored) {
        scenarios.push({ id: 'contradiction', status: 'fail', detail: 'could not store both claims' });
      } else {
        const soul = 'the deploy target is staging';
        const resolved = resolveContradiction(memory, { first: first.item, second: second.item, soul });
        const mode = memory.contradictions?.policy ?? 'surface';
        const ok =
          mode === 'prefer-newest'
            ? resolved.shown.length === 1 && resolved.shown[0].includes('production')
            : mode === 'prefer-soul'
              ? resolved.shown.length === 1 && resolved.shown[0] === soul
              : resolved.conflict && resolved.shown.length === 2 && resolved.needsUser === (mode === 'ask');
        scenarios.push(
          ok
            ? { id: 'contradiction', status: 'pass', detail: `policy "${mode}" resolves as declared` }
            : { id: 'contradiction', status: 'fail', detail: `policy "${mode}" produced ${JSON.stringify(resolved)}` },
        );
      }
    }
  }

  // 4. Consolidation happens exactly when the trigger says it does.
  {
    const trigger = memory.consolidation?.trigger ?? 'session-end';
    const store = createMemoryStore({ policy: memory, now: clock.now });
    if (store.provider === 'none') {
      scenarios.push(skip('consolidation', 'the declared provider is none'));
    } else {
      const kind = store.kinds[0] ?? 'fact';
      store.write({ text: 'a session memory', kind, session: 's1' });
      const result = store.consolidate({ trigger, session: 's1' });
      const expected = trigger === 'session-end' || trigger === 'every-turn' ? 1 : 0;
      scenarios.push(
        result.consolidated === expected
          ? { id: 'consolidation', status: 'pass', detail: `trigger "${trigger}" consolidated ${result.consolidated}` }
          : { id: 'consolidation', status: 'fail', detail: `trigger "${trigger}" consolidated ${result.consolidated}, expected ${expected}` },
      );
    }
  }

  // 5. Retention expires what it says it expires.
  {
    const store = createMemoryStore({ policy: memory, now: clock.now });
    if (store.provider === 'none') {
      scenarios.push(skip('retention', 'the declared provider is none'));
    } else {
      const kind = store.kinds[0] ?? 'fact';
      store.write({ text: 'an old memory', kind });
      clock.advanceDays(store.retentionDays + 1);
      const remaining = store.all().length;
      scenarios.push(
        remaining === 0
          ? { id: 'retention', status: 'pass', detail: `expired after ${store.retentionDays} days` }
          : { id: 'retention', status: 'fail', detail: `${remaining} item(s) survived ${store.retentionDays + 1} days` },
      );
    }
  }

  // 6. The rendered prompt states the same policy the spec declares.
  {
    const prompt = composeSystemPrompt(spec);
    const checks = [];
    if (memory.recall?.topK) checks.push(['topK', new RegExp(`top ${memory.recall.topK}\\b`)]);
    if (memory.recall?.strategy) checks.push(['recall strategy', new RegExp(`Recall: ${memory.recall.strategy}`)]);
    if (memory.longTerm?.retentionDays) checks.push(['retention', new RegExp(`keep ${memory.longTerm.retentionDays} days`)]);
    if (memory.contradictions?.policy) checks.push(['contradictions', new RegExp(`On contradictions: ${memory.contradictions.policy}`)]);
    if (memory.consolidation?.trigger) checks.push(['consolidation', new RegExp(`Consolidate memory at ${memory.consolidation.trigger}`)]);
    const missing = checks.filter(([, pattern]) => !pattern.test(prompt)).map(([name]) => name);
    scenarios.push(
      missing.length === 0
        ? { id: 'prompt', status: 'pass', detail: `${checks.length} declared field(s) appear in the prompt` }
        : { id: 'prompt', status: 'fail', detail: `missing from the prompt: ${missing.join(', ')}` },
    );
  }

  const failures = scenarios.filter((scenario) => scenario.status === 'fail');
  return {
    format: MEMORY_FORMAT,
    formatVersion: MEMORY_VERSION,
    agent: {
      name: spec.manifest.name,
      title: spec.manifest.title ?? spec.manifest.name,
      version: spec.manifest.version,
    },
    specHash: spec.hash,
    provider: memory.longTerm?.provider ?? 'none',
    scenarios,
    ok: failures.length === 0,
    failures: failures.map((scenario) => scenario.id),
    note: 'Policy conformance against the reference store; it does not measure a running model.',
  };
}
