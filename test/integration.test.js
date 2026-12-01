import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOOL_ROWS } from '../src/render/hermes-preset.js';
import { loadAgent } from '../src/spec/load.js';
import { renderTarget } from '../src/render/index.js';
import { EXAMPLE } from '../testkit/helpers.js';

/**
 * Optional integration check: the generated preset may only name Hermes packages
 * that are actually installed. Set OPENCODE_APP_PATH to the app root, or leave the
 * default for the desktop build. Skipped anywhere Hermes is not installed.
 */
const APP_PATH = process.env.OPENCODE_APP_PATH ?? '/opt/hermes-desktop-linux-bin/resources/app/hermes';
const PACKAGES = join(APP_PATH, 'node_modules');
const installed = existsSync(PACKAGES);

const skip = installed ? false : `Hermes packages not found at ${PACKAGES}`;

test('every Hermes row the preset can emit is a real package', { skip }, () => {
  for (const [tool, row] of Object.entries(TOOL_ROWS)) {
    assert.ok(existsSync(join(PACKAGES, row.name)), `tool "${tool}" maps to missing ${row.name}`);
  }
});

test('the rendered example preset only names installed packages', { skip }, () => {
  const { files } = renderTarget(loadAgent(EXAMPLE), 'hermes-preset');
  const text = files['scout.cordis.patch.yml'];
  const names = [...new Set([...text.matchAll(/"(opencode\/[a-z0-9-]+)"/g)].map((m) => m[1]))];
  assert.ok(names.length > 0);
  for (const name of names) {
    assert.ok(existsSync(join(PACKAGES, name)), `preset references missing package ${name}`);
  }
});

test('the persona row uses fields the installed persona package declares', { skip }, () => {
  const source = join(PACKAGES, 'opencode', 'hermes-persona', 'lib', 'index.js');
  const text = readFileSync(source, 'utf8');
  for (const field of ['prefix', 'suffix', 'complete', 'includeRuntimeContext']) {
    assert.ok(text.includes(field), `persona package no longer mentions "${field}"`);
  }
});
