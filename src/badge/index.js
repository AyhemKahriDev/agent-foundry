import { verifyProof } from '../proof/index.js';

/**
 * A badge is a claim, so it is built from a verified proof and nothing else.
 *
 * There is no "verified" path that skips the verifier: a tampered proof, a
 * failing run or a stub run produce a badge that says so, and the command exits
 * non-zero.
 */

export const BADGE_VERSION = 1;

const COLORS = {
  brightgreen: '#4c1',
  red: '#e05d44',
  grey: '#9f9f9f',
  blue: '#007ec6',
};

function scoreOf(proof) {
  const score = proof?.run?.scores?.overall;
  return typeof score === 'number' ? score.toFixed(2) : null;
}

export function badgeFor(proof, { label = 'foundry', requireSignature = false } = {}) {
  const check = verifyProof(proof, { requireSignature });
  const score = scoreOf(proof);

  let message;
  let color;
  if (!check.ok) {
    message = 'unverified';
    color = 'red';
  } else if (proof.run?.mode === 'stub') {
    message = 'stub';
    color = 'grey';
  } else if (proof.run?.verdict === 'pass') {
    message = score ? `verified ${score}` : 'verified';
    color = 'brightgreen';
  } else {
    message = score ? `failed ${score}` : 'failed';
    color = 'red';
  }

  const ok = check.ok && proof.run?.verdict === 'pass' && proof.run?.mode !== 'stub';
  return {
    ok,
    verified: check.ok,
    message,
    json: { schemaVersion: 1, label, message, color },
    check,
  };
}

const xmlEscape = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/** Shields-style flat SVG. Deterministic: no timestamp, no random id. */
export function badgeSvg(json) {
  const label = String(json.label ?? 'foundry');
  const message = String(json.message ?? '');
  const color = COLORS[json.color] ?? COLORS.grey;
  const unit = 6.6;
  const labelWidth = Math.round(label.length * unit + 12);
  const messageWidth = Math.round(message.length * unit + 12);
  const width = labelWidth + messageWidth;
  const height = 20;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" role="img" aria-label="${xmlEscape(`${label}: ${message}`)}">`,
    `  <title>${xmlEscape(`${label}: ${message}`)}</title>`,
    `  <rect width="${width}" height="${height}" rx="3" fill="#555"/>`,
    `  <rect x="${labelWidth}" width="${messageWidth}" height="${height}" rx="3" fill="${color}"/>`,
    `  <rect x="${labelWidth}" width="4" height="${height}" fill="${color}"/>`,
    `  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">`,
    `    <text x="${labelWidth / 2}" y="14">${xmlEscape(label)}</text>`,
    `    <text x="${labelWidth + messageWidth / 2}" y="14">${xmlEscape(message)}</text>`,
    '  </g>',
    '</svg>',
    '',
  ].join('\n');
}
