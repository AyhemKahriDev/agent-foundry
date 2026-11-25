#!/usr/bin/env node
/**
 * Agent Foundry server: serves the JSON API and the static web client.
 *
 *   node server/index.mjs [--port 4719] [--host 127.0.0.1] [--root agents]
 *
 * Zero dependencies. Node 20 or newer.
 */
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mjs';

const PROJECT = fileURLToPath(new URL('..', import.meta.url));

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      flags.help = true;
      continue;
    }
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[key] = next;
      i += 1;
    } else {
      flags[key] = true;
    }
  }
  return flags;
}

function help() {
  process.stdout.write(
    [
      'agent-foundry — author, compile and prove agent souls, brains and behavior',
      '',
      'Usage',
      '  node server/index.mjs [options]',
      '',
      'Options',
      '  --port <n>     port to listen on (default 4719, or $FOUNDRY_PORT)',
      '  --host <addr>  interface to bind (default 127.0.0.1)',
      '  --data-dir <dir>  accounts and per-user workspaces (default ./.data)',
      '  --seed <dir>      agents copied into each new account (default ./agents)',
      '  --allow-signup    let anyone create an account (default: closed after the first)',
      '  --help            show this message',
      '',
    ].join('\n'),
  );
}

const flags = parseFlags(process.argv.slice(2));
if (flags.help) {
  help();
  process.exit(0);
}

const port = Number(flags.port ?? process.env.FOUNDRY_PORT ?? 4719);
const host = String(flags.host ?? '127.0.0.1');

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  process.stderr.write(`invalid port: ${flags.port}\n`);
  process.exit(2);
}

const dataRoot = resolve(typeof flags['data-dir'] === 'string' ? flags['data-dir'] : join(PROJECT, '.data'));
// New accounts start with a copy of the demo agents, so nobody sees an empty app.
const seedDir = resolve(typeof flags.seed === 'string' ? flags.seed : join(PROJECT, 'agents'));

const app = createApp({
  dataRoot,
  webRoot: join(PROJECT, 'web'),
  seedDir,
  allowSignup: Boolean(flags['allow-signup']),
});
const server = createServer((req, res) => {
  app(req, res).catch((error) => {
    process.stderr.write(`request failed: ${error?.stack ?? error}\n`);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'internal error' }));
  });
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    process.stderr.write(`port ${port} is already in use; pass --port <n>\n`);
    process.exit(1);
  }
  throw error;
});

server.listen(port, host, () => {
  const url = `http://${host}:${port}`;
  process.stdout.write(`agent-foundry listening on ${url}\n`);
  process.stdout.write(`data: ${dataRoot}\n`);
  process.stdout.write(`seed: ${seedDir}\n`);
});
