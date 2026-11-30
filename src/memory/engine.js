/**
 * A reference memory store that implements exactly what BRAIN.yaml declares.
 *
 * This is not a memory product. It is the contract made executable, so a
 * conformance suite can say what "consolidate at session end" or "surface
 * contradictions" is supposed to mean before any runtime claims to do it.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function tokens(text) {
  return String(text ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2);
}

function overlap(queryTokens, textTokens) {
  const set = new Set(textTokens);
  return queryTokens.reduce((score, token) => score + (set.has(token) ? 1 : 0), 0);
}

export function createMemoryStore({ policy = {}, now = () => new Date() } = {}) {
  const items = [];
  const longTerm = policy.longTerm ?? {};
  const retentionDays = Number(longTerm.retentionDays ?? 90);
  const kinds = Array.isArray(longTerm.kinds) ? longTerm.kinds : [];
  const provider = longTerm.provider ?? 'none';
  const strategy = policy.recall?.strategy ?? 'hybrid';
  const topK = Number(policy.recall?.topK ?? 8);
  let sequence = 0;

  const expire = () => {
    const cutoff = now().getTime() - retentionDays * DAY_MS;
    for (let index = items.length - 1; index >= 0; index -= 1) {
      if (items[index].at.getTime() < cutoff) items.splice(index, 1);
    }
  };

  const write = ({ text, kind = kinds[0] ?? 'fact', session = null, source = 'user' }) => {
    if (provider === 'none') return { stored: false, reason: 'the declared provider is none' };
    if (strategy === 'none') return { stored: false, reason: 'the declared recall strategy is none' };
    if (kinds.length && !kinds.includes(kind)) {
      return { stored: false, reason: `kind "${kind}" is not among the declared kinds` };
    }
    sequence += 1;
    const item = { id: `m${sequence}`, kind, text: String(text), at: now(), session, source };
    items.push(item);
    return { stored: true, item };
  };

  const recall = (query, { limit = topK } = {}) => {
    expire();
    if (strategy === 'none') return [];
    const queryTokens = tokens(query);
    return items
      .map((item) => ({ item, score: overlap(queryTokens, tokens(item.text)) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || b.item.at - a.item.at)
      .slice(0, Math.max(1, limit))
      .map((entry) => entry.item);
  };

  /** Session-end consolidation: the declared trigger decides whether it happens at all. */
  const consolidate = ({ trigger = policy.consolidation?.trigger ?? 'session-end', session = null } = {}) => {
    if (provider === 'none' || trigger === 'never' || trigger === 'manual') {
      return { consolidated: 0, reason: `trigger is ${trigger}` };
    }
    const pending = items.filter((item) => item.session && item.session === session && !item.consolidatedAt);
    for (const item of pending) item.consolidatedAt = now();
    return { consolidated: pending.length, items: pending };
  };

  return {
    provider,
    retentionDays,
    kinds,
    topK,
    strategy,
    write,
    recall,
    consolidate,
    expire,
    all: () => {
      expire();
      return [...items];
    },
  };
}

/**
 * Resolve a contradiction according to the declared policy. The store keeps
 * both; the policy decides what the agent should be shown.
 * @returns {{shown: string[], conflict: boolean, needsUser: boolean}}
 */
export function resolveContradiction(policy, { first, second, soul = null } = {}) {
  const mode = policy?.contradictions?.policy ?? 'surface';
  if (mode === 'prefer-newest') return { shown: [second.text], conflict: false, needsUser: false };
  if (mode === 'prefer-soul') {
    return soul ? { shown: [soul], conflict: false, needsUser: false } : { shown: [first.text, second.text], conflict: true, needsUser: false };
  }
  if (mode === 'ask') return { shown: [first.text, second.text], conflict: true, needsUser: true };
  return { shown: [first.text, second.text], conflict: true, needsUser: false };
}
