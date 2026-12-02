import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOOL_ROWS } from '../src/render/dsh-preset.js';
import { loadAgent } from '../src/spec/load.js';
import { renderTarget } from '../src/render/index.js';
import { EXAMPLE } from '../testkit/helpers.js';

/**
 * Optional integration check: the generated preset may only name DSH packages
 * that are actually installed. Set DSH_APP_PATH to the app root, or leave the
 * default for the desktop build. Skipped anywhere DSH is not installed.
 */
const APP_PATH = process.env.DSH_APP_PATH ?? '/opt/dsh-desktop-linux-bin/resources/app/dsh';
const PACKAGES = join(APP_PATH, 'node_modules');
const installed = existsSync(PACKAGES);

const skip = installed ? false : `DSH packages not found at ${PACKAGES}`;

test('every DSH row the preset can emit is a real package', { skip }, () => {
  for (const [tool, row] of Object.entries(TOOL_ROWS)) {
    assert.ok(existsSync(join(PACKAGES, row.name)), `tool "${tool}" maps to missing ${row.name}`);
  }
});

test('the rendered example preset only names installed packages', { skip }, () => {
  const { files } = renderTarget(loadAgent(EXAMPLE), 'dsh-preset');
  const text = files['scout.cordis.patch.yml'];
  const names = [...new Set([...text.matchAll(/"(@deepseek-ai\/[a-z0-9-]+)"/g)].map((m) => m[1]))];
  assert.ok(names.length > 0);
  for (const name of names) {
    assert.ok(existsSync(join(PACKAGES, name)), `preset references missing package ${name}`);
  }
});

test('the persona row uses fields the installed persona package declares', { skip }, () => {
  const source = join(PACKAGES, '@deepseek-ai', 'dsh-persona', 'lib', 'index.js');
  const text = readFileSync(source, 'utf8');
  for (const field of ['prefix', 'suffix', 'complete', 'includeRuntimeContext']) {
    assert.ok(text.includes(field), `persona package no longer mentions "${field}"`);
  }
});
