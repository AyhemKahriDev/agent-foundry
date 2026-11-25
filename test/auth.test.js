import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { createPlatform, AuthError, MIN_PASSWORD_LENGTH } from '../src/platform/index.js';
import { DUMMY_HASH, hashPassword, verifyPassword } from '../src/platform/passwords.js';
import { bootServer } from '../testkit/server.js';
import { ROOT, tempDir, cleanup } from '../testkit/helpers.js';

const platformFor = (root, options = {}) =>
  createPlatform({ dataRoot: join(root, 'data'), seedDir: null, allowSignup: true, ...options });

/* ------------------------------ passwords ---------------------------- */

test('passwords hash with scrypt, verify, and never round-trip', () => {
  const hash = hashPassword('correct horse battery');
  assert.match(hash, /^scrypt\$16384\$8\$1\$/);
  assert.equal(hash.includes('correct horse'), false);
  assert.equal(verifyPassword('correct horse battery', hash), true);
  assert.equal(verifyPassword('correct horse batter', hash), false);
  assert.equal(verifyPassword('', hash), false);
  assert.equal(verifyPassword('x', 'not-a-hash'), false);
  assert.notEqual(hashPassword('a'), hashPassword('a'), 'salts must differ');
});

test('the dummy hash is real and rejects everything', () => {
  assert.match(DUMMY_HASH, /^scrypt\$/);
  assert.equal(verifyPassword('anything', DUMMY_HASH), false);
});

/* ------------------------------ platform ----------------------------- */

test('an account can be created, logged into and resolved', () => {
  const root = tempDir('foundry-plat-');
  try {
    const platform = platformFor(root);
    assert.equal(platform.countUsers(), 0);

    const created = platform.register({ email: 'A@Example.com', password: 'longenough1', name: 'Ada' });
    assert.equal(created.user.email, 'a@example.com');
    assert.equal(created.user.name, 'Ada');
    assert.equal(platform.countUsers(), 1);

    const resolved = platform.resolve(created.token);
    assert.equal(resolved.user.id, created.user.id);
    assert.equal(resolved.session.csrf, created.csrf);

    const session = platform.login({ email: 'a@example.com', password: 'longenough1' });
    assert.equal(session.user.id, created.user.id);
    assert.notEqual(session.csrf, created.csrf, 'each session gets its own csrf token');

    platform.logout(session.token);
    assert.equal(platform.resolve(session.token), null);
    assert.equal(platform.resolve(created.token).user.email, 'a@example.com');
    platform.close();
  } finally {
    cleanup(root);
  }
});

test('sign-in fails for the wrong password and unknown accounts', () => {
  const root = tempDir('foundry-plat-');
  try {
    const platform = platformFor(root);
    platform.register({ email: 'a@example.com', password: 'longenough1' });
    assert.throws(() => platform.login({ email: 'a@example.com', password: 'wrongpass' }), (error) => error.status === 401);
    assert.throws(() => platform.login({ email: 'nobody@example.com', password: 'longenough1' }), (error) => error.status === 401);
    platform.close();
  } finally {
    cleanup(root);
  }
});

test('validation rejects bad emails and short passwords', () => {
  const root = tempDir('foundry-plat-');
  try {
    const platform = platformFor(root);
    assert.throws(() => platform.register({ email: 'nope', password: 'longenough1' }), /valid email/);
    assert.throws(
      () => platform.register({ email: 'a@example.com', password: 'short' }),
      new RegExp(`at least ${MIN_PASSWORD_LENGTH}`),
    );
    assert.equal(platform.countUsers(), 0);
    platform.close();
  } finally {
    cleanup(root);
  }
});

test('registration closes after the first account unless signup is allowed', () => {
  const root = tempDir('foundry-plat-');
  try {
    const closed = createPlatform({ dataRoot: join(root, 'data'), seedDir: null });
    closed.register({ email: 'owner@example.com', password: 'longenough1' });
    assert.throws(() => closed.register({ email: 'two@example.com', password: 'longenough1' }), (e) => e.status === 403);
    closed.close();

    const open = createPlatform({ dataRoot: join(root, 'data2'), seedDir: null, allowSignup: true });
    open.register({ email: 'one@example.com', password: 'longenough1' });
    open.register({ email: 'two@example.com', password: 'longenough1' });
    assert.equal(open.countUsers(), 2);
    open.close();
  } finally {
    cleanup(root);
  }
});

test('ten failed logins lock the key for a while', () => {
  const root = tempDir('foundry-plat-');
  try {
    let clock = new Date('2026-01-01T00:00:00Z');
    const platform = platformFor(root, { now: () => clock });
    platform.register({ email: 'a@example.com', password: 'longenough1' });

    for (let attempt = 0; attempt < 10; attempt += 1) {
      assert.throws(() => platform.login({ email: 'a@example.com', password: 'wrongpass', key: '1.2.3.4' }), (e) => e.status === 401);
    }
    assert.throws(() => platform.login({ email: 'a@example.com', password: 'longenough1', key: '1.2.3.4' }), (e) => e.status === 429);
    // Another source address is unaffected.
    assert.equal(platform.login({ email: 'a@example.com', password: 'longenough1', key: '5.6.7.8' }).user.email, 'a@example.com');
    clock = new Date('2026-01-01T00:20:00Z');
    platform.close();
  } finally {
    cleanup(root);
  }
});

test('each account gets its own workspace, seeded on creation', () => {
  const root = tempDir('foundry-plat-');
  try {
    const seed = join(root, 'seed');
    mkdirSync(join(seed, 'starter'), { recursive: true });
    copyFileSync(join(ROOT, 'agents', 'scout', 'agent.yaml'), join(seed, 'starter', 'agent.yaml'));

    const platform = createPlatform({ dataRoot: join(root, 'data'), seedDir: seed, allowSignup: true });
    const one = platform.register({ email: 'one@example.com', password: 'longenough1' });
    const two = platform.register({ email: 'two@example.com', password: 'longenough1' });

    const paths = platform.userPaths(one.user.id);
    assert.equal(existsSync(join(paths.agents, 'starter', 'agent.yaml')), true);
    assert.notEqual(platform.userPaths(one.user.id).agents, platform.userPaths(two.user.id).agents);
    platform.close();
  } finally {
    cleanup(root);
  }
});

test('passwords are stored hashed, and sessions as hashes', () => {
  const root = tempDir('foundry-plat-');
  try {
    const platform = platformFor(root);
    const created = platform.register({ email: 'a@example.com', password: 'longenough1' });
    platform.close();

    const db = new DatabaseSync(join(root, 'data', 'platform.db'));
    const user = db.prepare('SELECT password_hash FROM users').get();
    assert.match(user.password_hash, /^scrypt\$/);
    assert.equal(user.password_hash.includes('longenough1'), false);

    const session = db.prepare('SELECT token_hash FROM sessions').get();
    assert.notEqual(session.token_hash, created.token);
    assert.match(session.token_hash, /^[0-9a-f]{64}$/);
    db.close();
  } finally {
    cleanup(root);
  }
});

/* -------------------------------- HTTP ------------------------------- */

test('the API is closed until a session exists', async () => {
  const app = await bootServer({ auth: false });
  try {
    const status = await app.call('/api/auth/status');
    assert.equal(status.body.setup, true);
    assert.equal(status.body.user, null);

    const list = await app.call('/api/agents');
    assert.equal(list.status, 401);

    const created = await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'nope' }) });
    assert.equal(created.status, 401);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('registering signs you in and the cookie opens the API', async () => {
  const app = await bootServer({ auth: false });
  try {
    const registered = await app.register({ email: 'owner@example.com' });
    assert.equal(registered.status, 201);
    assert.equal(registered.body.user.email, 'owner@example.com');
    assert.match(app.cookie, /^foundry_session=/);

    const status = await app.call('/api/auth/status');
    assert.equal(status.body.setup, false);
    assert.equal(status.body.user.email, 'owner@example.com');

    const list = await app.call('/api/agents');
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.agents, []);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('mutations need the CSRF header', async () => {
  const app = await bootServer();
  try {
    const good = app.csrf;
    app.setCsrf('wrong');
    const rejected = await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'nope' }) });
    assert.equal(rejected.status, 403);
    assert.match(rejected.body.error, /csrf/);

    app.setCsrf(null);
    const missing = await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'nope' }) });
    assert.equal(missing.status, 403);

    app.setCsrf(good);
    const ok = await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'fine', title: 'Fine' }) });
    assert.equal(ok.status, 201);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('logout ends the session and the cookie stops working', async () => {
  const app = await bootServer();
  try {
    assert.equal((await app.call('/api/agents')).status, 200);
    const out = await app.call('/api/auth/logout', { method: 'POST' });
    assert.equal(out.status, 200);
    assert.match(out.headers.get('set-cookie') ?? '', /Max-Age=0/);
    assert.equal((await app.call('/api/agents')).status, 401);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('accounts cannot see each other\'s agents', async () => {
  const app = await bootServer();
  try {
    await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'private', title: 'Private' }) });

    const second = await app.raw('/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'other@example.com', password: 'another password', name: 'Other' }),
    });
    const otherBody = await second.json();
    const otherCookie = (second.headers.get('set-cookie') ?? '').split(';')[0];

    const asOther = await fetch(`${app.base}/api/agents`, { headers: { cookie: otherCookie } });
    const otherList = await asOther.json();
    assert.deepEqual(otherList.agents, [], 'the second account must start empty');

    const asOwner = await app.call('/api/agents');
    assert.equal(asOwner.body.agents.length, 1);
    assert.equal(otherBody.user.email, 'other@example.com');
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('a login session works from a fresh cookie', async () => {
  const app = await bootServer();
  try {
    await app.call('/api/auth/logout', { method: 'POST' });
    app.clearSession();

    const denied = await app.call('/api/agents');
    assert.equal(denied.status, 401);

    const loggedIn = await app.login({ email: 'tester@example.com' });
    assert.equal(loggedIn.status, 200);
    const allowed = await app.call('/api/agents');
    assert.equal(allowed.status, 200);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('the account endpoint reports the workspace and recent actions', async () => {
  const app = await bootServer();
  try {
    await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'audited', title: 'Audited' }) });
    const account = await app.call('/api/account');
    assert.equal(account.status, 200);
    assert.equal(account.body.user.email, 'tester@example.com');
    assert.match(account.body.workspace.agents, /agents$/);
    assert.ok(account.body.audit.some((entry) => entry.action === 'agent.create'));
    assert.ok(account.body.audit.some((entry) => entry.action === 'account.create'));
  } finally {
    await app.close();
    cleanup(app.root);
  }
});
