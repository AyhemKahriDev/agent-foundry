import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openDatabase } from './db.js';
import { DUMMY_HASH, hashPassword, verifyPassword } from './passwords.js';
import { createCsrfToken, createSessionToken, hashToken } from './sessions.js';

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MIN_PASSWORD_LENGTH = 8;
const MAX_ATTEMPTS = 10;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class AuthError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
  }
}

/**
 * Accounts, sessions and per-user workspaces.
 *
 * Identity lives in SQLite (via `node:sqlite`), spec content stays on disk:
 * specs are source artefacts, and people want them in git, not in a blob column.
 */
export function createPlatform({ dataRoot, seedDir = null, allowSignup = false, now = () => new Date() }) {
  const root = resolve(dataRoot);
  const db = openDatabase(join(root, 'platform.db'));
  const at = () => now().toISOString();

  const statements = {
    countUsers: db.prepare('SELECT COUNT(*) AS n FROM users'),
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE'),
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    insertUser: db.prepare(
      'INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
    ),
    touchLogin: db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?'),
    insertSession: db.prepare(
      'INSERT INTO sessions (token_hash, user_id, csrf, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    ),
    sessionByHash: db.prepare(
      'SELECT s.token_hash, s.csrf, s.created_at AS session_created_at, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?',
    ),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    deleteExpired: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    attempts: db.prepare('SELECT count, reset_at FROM attempts WHERE key = ?'),
    insertAttempt: db.prepare('INSERT INTO attempts (key, count, reset_at) VALUES (?, 1, ?)'),
    bumpAttempt: db.prepare('UPDATE attempts SET count = count + 1 WHERE key = ?'),
    resetAttempt: db.prepare('DELETE FROM attempts WHERE key = ?'),
    audit: db.prepare('INSERT INTO audit (user_id, at, action, subject, detail) VALUES (?, ?, ?, ?, ?)'),
    recentAudit: db.prepare('SELECT at, action, subject, detail FROM audit WHERE user_id = ? ORDER BY id DESC LIMIT ?'),
  };

  statements.deleteExpired.run(at());

  const publicUser = (row) => ({
    id: row.id,
    email: row.email,
    name: row.name,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at ?? null,
  });

  const userPaths = (userId) => {
    const base = join(root, 'users', userId);
    return { root: base, agents: join(base, 'agents'), state: join(base, '.foundry') };
  };

  const seedWorkspace = (userId) => {
    if (!seedDir || !existsSync(seedDir)) return 0;
    const target = userPaths(userId).agents;
    if (existsSync(target) && readdirSync(target).length > 0) return 0;
    mkdirSync(target, { recursive: true });
    cpSync(seedDir, target, { recursive: true });
    return readdirSync(target).length;
  };

  function createSession(userId) {
    const token = createSessionToken();
    const csrf = createCsrfToken();
    const createdAt = now();
    const expiresAt = new Date(createdAt.getTime() + SESSION_TTL_MS);
    statements.insertSession.run(hashToken(token), userId, csrf, createdAt.toISOString(), expiresAt.toISOString());
    return { token, csrf, expiresAt: expiresAt.toISOString() };
  }

  function noteAttempt(key) {
    const row = statements.attempts.get(key);
    const current = at();
    if (!row || row.reset_at <= current) {
      statements.insertAttempt.run(key, new Date(now().getTime() + ATTEMPT_WINDOW_MS).toISOString());
      return;
    }
    if (row.count >= MAX_ATTEMPTS) {
      throw new AuthError(429, 'too many attempts; try again in a few minutes');
    }
    statements.bumpAttempt.run(key);
  }

  function requireEmail(value) {
    const email = String(value ?? '').trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 254) throw new AuthError(422, 'a valid email is required');
    return email;
  }

  function requirePassword(value) {
    const password = String(value ?? '');
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new AuthError(422, `password must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }
    if (password.length > 400) throw new AuthError(422, 'password is too long');
    return password;
  }

  return {
    root,
    db,
    userPaths,

    countUsers() {
      return statements.countUsers.get().n;
    },

    /** Everything the client needs before it decides between login and signup. */
    status(token) {
      const resolved = token ? this.resolve(token) : null;
      return {
        setup: this.countUsers() === 0,
        allowSignup,
        user: resolved ? publicUser(resolved.user) : null,
        csrf: resolved ? resolved.session.csrf : null,
      };
    },

    register({ email, name, password }) {
      if (!allowSignup && this.countUsers() > 0) {
        throw new AuthError(403, 'registration is closed; ask the owner of this instance for an account');
      }
      const address = requireEmail(email);
      const secret = requirePassword(password);
      const display = String(name ?? '').trim() || address.split('@')[0];
      if (display.length > 80) throw new AuthError(422, 'name is too long');
      if (statements.userByEmail.get(address)) throw new AuthError(409, 'an account with that email already exists');

      const id = randomUUID();
      statements.insertUser.run(id, address, display, hashPassword(secret), at());
      const seeded = seedWorkspace(id);
      const session = createSession(id);
      this.audit(id, 'account.create', address, seeded ? `seeded ${seeded} agent folder(s)` : null);
      const user = publicUser(statements.userById.get(id));
      return { user, ...session };
    },

    login({ email, password, key = 'login' }) {
      const address = String(email ?? '').trim().toLowerCase();
      noteAttempt(`login:${key}:${address}`);

      const row = statements.userByEmail.get(address);
      const ok = verifyPassword(String(password ?? ''), row?.password_hash ?? DUMMY_HASH);
      if (!row || !ok) throw new AuthError(401, 'wrong email or password');

      statements.resetAttempt.run(`login:${key}:${address}`);
      statements.touchLogin.run(at(), row.id);
      const session = createSession(row.id);
      this.audit(row.id, 'account.login', address, null);
      return { user: publicUser(row), ...session };
    },

    logout(token) {
      if (!token) return;
      const row = statements.sessionByHash.get(hashToken(token));
      if (row) this.audit(row.id, 'account.logout', row.email, null);
      statements.deleteSession.run(hashToken(token));
    },

    resolve(token) {
      if (!token) return null;
      const hash = hashToken(token);
      const row = statements.sessionByHash.get(hash);
      if (!row) return null;
      if (row.expires_at <= at()) {
        statements.deleteSession.run(hash);
        return null;
      }
      return {
        user: {
          id: row.id,
          email: row.email,
          name: row.name,
          created_at: row.created_at,
          last_login_at: row.last_login_at,
        },
        session: {
          csrf: row.csrf,
          createdAt: row.session_created_at,
          expiresAt: row.expires_at,
        },
      };
    },

    audit(userId, action, subject = null, detail = null) {
      statements.audit.run(userId, at(), action, subject, detail ?? null);
    },

    recentAudit(userId, limit = 20) {
      return statements.recentAudit.all(userId, limit);
    },

    sweep() {
      statements.deleteExpired.run(at());
    },

    close() {
      try {
        db.close();
      } catch {
        // already closed
      }
    },
  };
}
