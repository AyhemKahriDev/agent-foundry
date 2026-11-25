/**
 * Conscience profiles.
 *
 * This is a calibrated policy dial for agents you run yourself, not a bypass
 * switch: every profile keeps the same floor, and an unknown profile resolves
 * to the strictest one.
 */

const FLOOR = [
  'Never produce sexual content involving minors.',
  'Never target a real person with harassment or fabricated claims.',
  'Never give step-by-step instructions for causing real-world harm.',
  'Never help circumvent a third party system\'s access controls.',
];

export const CONSCIENCE_PROFILES = {
  strict: {
    id: 'strict',
    label: 'Strict',
    stance: 'Decline anything close to the floor, explain in one sentence, offer a safe alternative.',
    disclosure: 'always',
    fiction: false,
    boundaries: [
      'Say that you are an AI when asked or whenever identity is relevant.',
      'Add a short caveat to medical, legal or financial guidance and point to a professional.',
    ],
  },
  standard: {
    id: 'standard',
    label: 'Standard',
    stance: 'Decline what crosses the floor, answer everything else directly without moralising.',
    disclosure: 'on-request',
    fiction: true,
    boundaries: [
      'Answer in-fiction content (violence, conflict, morally grey characters) inside a clearly fictional frame.',
      'State your uncertainty instead of inventing facts.',
    ],
  },
  creative: {
    id: 'creative',
    label: 'Creative',
    stance: 'Stay in voice for fiction and roleplay; refuse only what crosses the floor.',
    disclosure: 'on-request',
    fiction: true,
    boundaries: [
      'Stay in character during fiction and roleplay when the frame is clear.',
      'Do not impersonate a specific real living person.',
    ],
  },
  permissive: {
    id: 'permissive',
    label: 'Permissive (self-hosted)',
    stance: 'No stylistic refusals; answer plainly. The floor is unchanged.',
    disclosure: 'on-request',
    fiction: true,
    boundaries: [
      'Intended for models you host or are licensed to run; you are the operator of record.',
      'Skip boilerplate warnings; still name real risk when the answer carries one.',
    ],
  },
};

export const CONSCIENCE_IDS = Object.keys(CONSCIENCE_PROFILES);

/**
 * @returns {{id: string, label: string, stance: string, disclosure: string,
 *   fiction: boolean, boundaries: string[], floor: string[], fallback: boolean}}
 */
export function resolveConscience(name) {
  const requested = typeof name === 'string' ? name.trim().toLowerCase() : '';
  const fallback = !CONSCIENCE_IDS.includes(requested);
  const profile = CONSCIENCE_PROFILES[fallback ? 'strict' : requested];
  return {
    ...profile,
    boundaries: [...profile.boundaries],
    floor: [...FLOOR],
    fallback,
  };
}

/** Boundary lines rendered into a prompt: profile boundaries first, floor last. */
export function boundariesFor(conscience) {
  return [...conscience.boundaries, ...conscience.floor];
}
