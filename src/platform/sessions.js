import { createHash, randomBytes } from 'node:crypto';

export const COOKIE_NAME = 'foundry_session';

/** 256 bits of entropy, URL-safe, so it never needs escaping in a header. */
export function createSessionToken() {
  return randomBytes(32).toString('base64url');
}

export function createCsrfToken() {
  return randomBytes(18).toString('base64url');
}

/** Only the hash is stored, so a database leak does not leak live sessions. */
export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name) out[name] = decodeURIComponent(value);
  }
  return out;
}

export function sessionCookie(token, maxAgeSeconds) {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function bearerToken(req) {
  const header = req.headers['authorization'];
  if (typeof header === 'string' && header.startsWith('Bearer ')) return header.slice(7).trim();
  return null;
}

export function requestToken(req) {
  return parseCookies(req.headers.cookie)[COOKIE_NAME] ?? bearerToken(req) ?? null;
}
