import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { ApiError, createStore } from './store.mjs';
import { AuthError, createPlatform, SESSION_TTL_MS } from '../src/platform/index.js';
import { serializeBundle } from '../src/bundle/index.js';
import { clearSessionCookie, requestToken, sessionCookie } from '../src/platform/sessions.js';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

const BODY_LIMIT = 1024 * 1024;
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function readBody(req) {
  return new Promise((resolvePromise, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        reject(new ApiError(413, 'request body is too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolvePromise({});
      try {
        resolvePromise(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new ApiError(400, 'body is not valid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload, headers = {}) {
  const body = `${JSON.stringify(payload, null, 2)}\n`;
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function sendText(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'content-type': type,
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

/**
 * HTTP app: JSON API, accounts, and the static client.
 *
 * Request flow for anything under /api other than the auth endpoints:
 *   token → session → user → that user's store → handler.
 * Mutations additionally require the CSRF header that matches the session.
 */
export function createApp({ dataRoot, webRoot, providerFactory, seedDir = null, allowSignup = false }) {
  const platform = createPlatform({ dataRoot, seedDir, allowSignup });
  const web = resolve(webRoot);
  const stores = new Map();
  const name = '([a-z][a-z0-9-]{1,48})';

  const storeFor = (userId) => {
    if (!stores.has(userId)) {
      const paths = platform.userPaths(userId);
      mkdirSync(paths.agents, { recursive: true });
      stores.set(
        userId,
        createStore({ agentsRoot: paths.agents, stateRoot: paths.state, providerFactory }),
      );
    }
    return stores.get(userId);
  };

  const routes = [
    {
      method: 'GET',
      pattern: /^\/api\/health$/,
      public: true,
      handler: () => ({ ok: true, users: platform.countUsers(), node: process.version }),
    },
    {
      method: 'GET',
      pattern: /^\/api\/auth\/status$/,
      public: true,
      handler: (req, params, ctx) => ctx.platform.status(ctx.token),
    },
    {
      method: 'POST',
      pattern: /^\/api\/auth\/register$/,
      public: true,
      handler: async (req, params, ctx) => {
        const body = await readBody(req);
        const result = ctx.platform.register(body);
        return {
          status: 201,
          body: { user: result.user, csrf: result.csrf },
          headers: { 'set-cookie': sessionCookie(result.token, SESSION_TTL_MS / 1000) },
        };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/auth\/login$/,
      public: true,
      handler: async (req, params, ctx) => {
        const body = await readBody(req);
        const result = ctx.platform.login({ ...body, key: ctx.ip });
        return {
          body: { user: result.user, csrf: result.csrf },
          headers: { 'set-cookie': sessionCookie(result.token, SESSION_TTL_MS / 1000) },
        };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/auth\/logout$/,
      handler: (req, params, ctx) => {
        ctx.platform.logout(ctx.token);
        return { body: { ok: true }, headers: { 'set-cookie': clearSessionCookie() } };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/account$/,
      handler: (req, params, ctx) => ({
        user: {
          id: ctx.user.id,
          email: ctx.user.email,
          name: ctx.user.name,
          createdAt: ctx.user.created_at,
          lastLoginAt: ctx.user.last_login_at ?? null,
        },
        audit: ctx.platform.recentAudit(ctx.user.id, 20),
        workspace: ctx.platform.userPaths(ctx.user.id),
      }),
    },
    { method: 'GET', pattern: /^\/api\/eval\/config$/, handler: (req, params, ctx) => ctx.store.evalConfig() },
    { method: 'GET', pattern: /^\/api\/agents$/, handler: (req, params, ctx) => ({ agents: ctx.store.list() }) },
    {
      method: 'POST',
      pattern: /^\/api\/agents$/,
      handler: async (req, params, ctx) => {
        const body = await readBody(req);
        const agent = ctx.store.create(body);
        ctx.platform.audit(ctx.user.id, 'agent.create', agent.name, null);
        return { status: 201, body: agent };
      },
    },
    { method: 'GET', pattern: new RegExp(`^/api/agents/${name}$`), handler: (req, params, ctx) => ctx.store.read(params[0]) },
    {
      method: 'PUT',
      pattern: new RegExp(`^/api/agents/${name}/files/([A-Za-z0-9._-]+)$`),
      handler: async (req, params, ctx) => {
        const body = await readBody(req);
        const result = ctx.store.writeFile(params[0], params[1], body.content);
        ctx.platform.audit(ctx.user.id, 'spec.write', `${params[0]}/${params[1]}`, result.agent.hash.slice(0, 12));
        return { file: result.file, agent: result.agent };
      },
    },
    {
      method: 'POST',
      pattern: new RegExp(`^/api/agents/${name}/render$`),
      handler: async (req, params, ctx) => {
        const body = await readBody(req);
        return ctx.store.render(params[0], Array.isArray(body.targets) ? body.targets : undefined);
      },
    },
    {
      method: 'GET',
      pattern: new RegExp(`^/api/agents/${name}/render/([a-z-]+)$`),
      handler: (req, params, ctx) => {
        const rendered = ctx.store.render(params[0], [params[1]]);
        const target = rendered.targets[0];
        const first = Object.entries(target.files)[0];
        return { status: 200, text: first[1], filename: first[0] };
      },
    },
    {
      method: 'GET',
      pattern: new RegExp(`^/api/agents/${name}/bundle$`),
      handler: (req, params, ctx) => {
        const { bundle, filename } = ctx.store.exportBundle(params[0]);
        ctx.platform.audit(ctx.user.id, 'bundle.export', params[0], bundle.specHash.slice(0, 12));
        return { status: 200, text: serializeBundle(bundle), filename };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/agents\/import$/,
      handler: async (req, params, ctx) => {
        const body = await readBody(req);
        const result = ctx.store.importBundle(body.bundle ?? body, {
          force: Boolean(body.force),
          as: typeof body.as === 'string' ? body.as : null,
        });
        ctx.platform.audit(ctx.user.id, 'bundle.import', result.name, result.hash.slice(0, 12));
        return { status: 201, body: result };
      },
    },
    { method: 'GET', pattern: new RegExp(`^/api/agents/${name}/runs$`), handler: (req, params, ctx) => ctx.store.runs(params[0]) },
    { method: 'GET', pattern: new RegExp(`^/api/agents/${name}/diff$`), handler: (req, params, ctx) => ctx.store.diff(params[0]) },
    { method: 'GET', pattern: new RegExp(`^/api/agents/${name}/promotions$`), handler: (req, params, ctx) => ctx.store.promotions(params[0]) },
    {
      method: 'POST',
      pattern: new RegExp(`^/api/agents/${name}/eval$`),
      handler: async (req, params, ctx) => {
        const body = await readBody(req);
        const result = await ctx.store.evaluate(params[0], { dryRun: Boolean(body.dryRun), runs: body.runs });
        ctx.platform.audit(ctx.user.id, 'eval', params[0], `${result.run.mode}:${result.run.verdict}`);
        return result;
      },
    },
    {
      method: 'POST',
      pattern: new RegExp(`^/api/agents/${name}/promote$`),
      handler: async (req, params, ctx) => {
        const body = await readBody(req);
        const result = ctx.store.promote(params[0], { message: body.message ?? '', force: Boolean(body.force) });
        ctx.platform.audit(ctx.user.id, 'promote', params[0], result.snapshot?.specHash?.slice(0, 12) ?? null);
        return result;
      },
    },
  ];

  async function handleApi(req, res, pathname) {
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    let matched = null;
    let params = [];
    let pathMatched = false;

    for (const route of routes) {
      const match = route.pattern.exec(pathname);
      if (!match) continue;
      pathMatched = true;
      if (route.method !== method) continue;
      matched = route;
      params = match.slice(1);
      break;
    }

    if (!matched) {
      sendJson(res, pathMatched ? 405 : 404, {
        error: pathMatched ? `${method} is not allowed here` : `no route for ${pathname}`,
      });
      return;
    }

    const token = requestToken(req);
    const ctx = {
      platform,
      token,
      user: null,
      session: null,
      store: null,
      ip: req.socket?.remoteAddress ?? 'local',
    };

    try {
      if (!matched.public) {
        const resolved = platform.resolve(token);
        if (!resolved) {
          sendJson(res, 401, { error: 'unauthenticated' });
          return;
        }
        ctx.user = resolved.user;
        ctx.session = resolved.session;
        if (MUTATING.has(method) && req.headers['x-foundry-csrf'] !== resolved.session.csrf) {
          sendJson(res, 403, { error: 'missing or invalid csrf token' });
          return;
        }
        ctx.store = storeFor(resolved.user.id);
      }

      const result = await matched.handler(req, params, ctx);

      if (result && typeof result === 'object' && 'text' in result) {
        res.setHeader('content-disposition', `attachment; filename="${result.filename}"`);
        sendText(res, result.status ?? 200, result.text);
      } else if (result && typeof result === 'object' && 'status' in result && 'body' in result) {
        sendJson(res, result.status, result.body, result.headers ?? {});
      } else {
        sendJson(res, 200, result ?? { ok: true }, result?.headers ?? {});
      }
    } catch (error) {
      if (error instanceof AuthError) {
        sendJson(res, error.status, { error: error.message });
      } else if (error instanceof ApiError) {
        sendJson(res, error.status, { error: error.message, details: error.details });
      } else if (error?.name === 'SpecError' || error?.name === 'YamlError') {
        sendJson(res, 422, { error: error.message });
      } else {
        sendJson(res, 500, { error: error.message ?? 'internal error' });
      }
    }
  }

  function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendText(res, 405, 'method not allowed\n');
      return;
    }
    const relative = pathname === '/' ? '/index.html' : pathname;
    const path = resolve(join(web, `.${relative}`));
    if (path !== web && !path.startsWith(web + sep)) {
      sendText(res, 403, 'forbidden\n');
      return;
    }
    if (!existsSync(path) || !statSync(path).isFile()) {
      sendText(res, 404, 'not found\n');
      return;
    }
    const type = CONTENT_TYPES[extname(path)] ?? 'application/octet-stream';
    const size = statSync(path).size;
    res.writeHead(200, {
      'content-type': type,
      'content-length': size,
      'cache-control': 'no-cache',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(path).pipe(res);
  }

  const app = async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      sendText(res, 400, 'bad request\n');
      return;
    }
    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname);
      return;
    }
    serveStatic(req, res, pathname);
  };

  app.platform = platform;
  app.close = () => platform.close();
  return app;
}
