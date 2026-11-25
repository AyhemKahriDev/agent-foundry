import { createServer } from 'node:http';
import { join } from 'node:path';
import { createApp } from '../server/app.mjs';
import { ROOT, tempDir } from './helpers.js';

/**
 * Boots the real HTTP app on an ephemeral port against a temporary data root,
 * registers an account, and remembers its cookie and CSRF token, so tests can
 * talk to the app the way the browser does.
 */
export async function bootServer(options = {}) {
  const { auth = true, ...appOptions } = options;
  const root = tempDir('foundry-srv-');
  const handler = createApp({
    dataRoot: join(root, 'data'),
    webRoot: join(ROOT, 'web'),
    seedDir: null,
    allowSignup: true,
    ...appOptions,
  });

  const server = createServer((req, res) => {
    handler(req, res).catch(() => {
      res.writeHead(500).end();
    });
  });
  await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  let cookie = null;
  let csrf = null;

  const raw = async (path, init = {}) => {
    const method = String(init.method ?? 'GET').toUpperCase();
    const headers = { 'content-type': 'application/json', ...(init.headers ?? {}) };
    if (cookie) headers.cookie = cookie;
    if (csrf && method !== 'GET' && method !== 'HEAD') headers['x-foundry-csrf'] = csrf;
    return fetch(`${base}${path}`, { ...init, headers });
  };

  const call = async (path, init = {}) => {
    const response = await raw(path, init);
    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    return { status: response.status, body, headers: response.headers };
  };

  const register = async ({
    email = 'tester@example.com',
    password = 'correct horse battery',
    name = 'Tester',
  } = {}) => {
    const response = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, name }),
    });
    const body = await response.json();
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    csrf = body.csrf ?? null;
    return { status: response.status, body };
  };

  const login = async ({ email = 'tester@example.com', password = 'correct horse battery' } = {}) => {
    const response = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const body = await response.json();
    const setCookie = response.headers.get('set-cookie');
    cookie = setCookie ? setCookie.split(';')[0] : null;
    csrf = body.csrf ?? null;
    return { status: response.status, body };
  };

  const app = {
    root,
    base,
    call,
    raw,
    register,
    login,
    handler,
    get cookie() {
      return cookie;
    },
    get csrf() {
      return csrf;
    },
    setCsrf(value) {
      csrf = value;
    },
    clearSession() {
      cookie = null;
      csrf = null;
    },
    close: async () => {
      await new Promise((resolvePromise) => server.close(resolvePromise));
      handler.close();
    },
  };

  if (auth) await register();
  return app;
}
