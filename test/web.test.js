import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../testkit/helpers.js';

const CLIENT = join(ROOT, 'web', 'app.js');
const source = readFileSync(CLIENT, 'utf8');

test('the web client parses as a module', () => {
  const result = spawnSync(process.execPath, ['--check', CLIENT], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('every data-action in the markup has a handler', () => {
  const declared = new Set([...source.matchAll(/data-action="([a-z-]+)"/g)].map((match) => match[1]));
  assert.ok(declared.size >= 8);
  for (const action of declared) {
    assert.match(source, new RegExp(`case '${action}':`), `no case for "${action}"`);
  }
});

test('untrusted content never reaches an HTML sink directly', () => {
  // The three sinks that carry spec or API text are assigned as text, not markup.
  assert.match(source, /code\.textContent = target\?\.files\?/);
  assert.match(source, /toastEl\.textContent = message/);
  assert.match(source, /editor\.value = textFor\(file\)/);
});

test('the client has no dependency on a build step or bundler', () => {
  assert.doesNotMatch(source, /\bimport .* from '(?!\.)/, 'imports must stay relative and browser-resolvable');
  assert.doesNotMatch(source, /require\(/);
});

/* Boots the real client against a stub DOM and a stubbed API, so template and
   state bugs surface without a browser. */

function makeDom() {
  const appElement = { innerHTML: '', addEventListener() {} };
  const toastElement = { textContent: '', className: '', hidden: true };
  const document = {
    getElementById: (id) => (id === 'app' ? appElement : id === 'toast' ? toastElement : null),
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener() {},
    createElement: () => ({ addEventListener() {}, appendChild() {}, querySelector: () => null }),
    body: { appendChild() {} },
  };
  const location = { hash: '' };
  const history = { replaceState() {} };
  return { appElement, document, location, history };
}

const SPEC = {
  name: 'scout',
  title: 'Scout',
  version: '0.1.0',
  description: 'A research scout.',
  hash: 'a'.repeat(64),
  conscience: 'standard',
  targets: ['hermes-preset', 'letta-af', 'character-card-v2', 'system-prompt'],
  tools: ['fs'],
  probes: 7,
  lint: { ok: true, errors: 0, warnings: 0, infos: 0 },
  path: '/tmp/agents/scout',
  files: { 'agent.yaml': 'name: scout\n', 'SOUL.md': '# Soul: Scout\n' },
  messages: { errors: [], warnings: [], infos: [] },
};

test('the client boots and renders the workspace against the API', async () => {
  const dom = makeDom();
  globalThis.document = dom.document;
  globalThis.window = { addEventListener() {} };
  globalThis.location = dom.location;
  globalThis.history = dom.history;
  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard: { writeText: async () => {} } },
    configurable: true,
  });
  globalThis.fetch = async (url) => {
    const target = String(url);
    const body = target.endsWith('/api/auth/status')
      ? { setup: false, allowSignup: false, user: { id: 'u1', email: 'a@b.test', name: 'A' }, csrf: 'csrf-token' }
      : target.endsWith('/api/account')
        ? { user: { id: 'u1', email: 'a@b.test' }, audit: [], workspace: { agents: '/tmp/agents' } }
        : target.endsWith('/api/health')
          ? { ok: true, users: 1, node: 'v24' }
          : target.endsWith('/api/agents')
            ? { agents: [SPEC] }
            : SPEC;
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };

  await import(`../web/app.js?smoke=${Date.now()}`);
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 30));

  const html = dom.appElement.innerHTML;
  assert.match(html, /Agent Foundry/);
  assert.match(html, /Scout/);
  assert.match(html, /data-action="save"/);
  assert.match(html, /data-tab="soul"/);
  assert.match(html, /\/tmp\/agents/);
  assert.doesNotMatch(html, /undefined/);
});
