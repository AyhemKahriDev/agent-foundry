import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadAgent } from '../src/spec/load.js';
import { lintSpec } from '../src/spec/lint.js';
import {
  BUNDLE_FORMAT,
  BUNDLE_VERSION,
  BundleError,
  bundleFileName,
  exportBundle,
  importBundle,
  parseBundle,
  renameManifest,
  serializeBundle,
  verifyBundle,
} from '../src/bundle/index.js';
import { ROOT, EXAMPLE, tempDir, cleanup } from '../testkit/helpers.js';

const spec = loadAgent(EXAMPLE);
const text = serializeBundle(exportBundle(spec));

const withFiles = (patch) => {
  const bundle = JSON.parse(text);
  patch(bundle);
  return JSON.stringify(bundle);
};

/* -------------------------------- export ----------------------------- */

test('a bundle carries the spec files, its identity and its hash', () => {
  const bundle = exportBundle(spec);
  assert.equal(bundle.format, BUNDLE_FORMAT);
  assert.equal(bundle.formatVersion, BUNDLE_VERSION);
  assert.equal(bundle.specHash, spec.hash);
  assert.equal(bundle.agent.name, 'scout');
  assert.equal(bundle.agent.version, '0.1.0');
  assert.deepEqual(Object.keys(bundle.files).sort(), [
    'BEHAVIOR.yaml',
    'BRAIN.yaml',
    'EVALS.yaml',
    'SOUL.md',
    'agent.yaml',
  ]);
  assert.equal(bundleFileName(spec), 'scout-0.1.0.bundle.json');
});

test('a bundle verifies against its own contents', () => {
  const verified = verifyBundle(text);
  assert.equal(verified.hash, spec.hash);
  assert.equal(verified.spec.manifest.name, 'scout');
  assert.equal(verified.spec.soul.title, 'Scout');
});

/* ------------------------------ integrity ---------------------------- */

test('a tampered soul is rejected with both hashes', () => {
  const tampered = withFiles((bundle) => {
    bundle.files['SOUL.md'] += '\n## Extra\n\nA line nobody agreed to.\n';
  });
  assert.throws(
    () => verifyBundle(tampered),
    (error) => error instanceof BundleError && /hash does not match/.test(error.message) && error.details.expected === spec.hash,
  );
});

test('a forged hash is rejected', () => {
  const forged = withFiles((bundle) => {
    bundle.specHash = 'f'.repeat(64);
  });
  assert.throws(() => verifyBundle(forged), /hash does not match/);
});

test('a bundle missing a required file is rejected', () => {
  const noSoul = withFiles((bundle) => {
    delete bundle.files['SOUL.md'];
  });
  assert.throws(() => parseBundle(noSoul), /missing SOUL\.md/);
});

test('a bundle that cannot load as a spec is rejected', () => {
  const broken = withFiles((bundle) => {
    bundle.files['agent.yaml'] = 'name: scout\nversion: not-semver-but-loadable\n';
    bundle.files['SOUL.md'] = 'no headings at all\n';
  });
  assert.throws(() => verifyBundle(broken), /does not load/);
});

test('hostile filenames never reach the disk', () => {
  const escape = withFiles((bundle) => {
    bundle.files['../escape.md'] = 'x';
  });
  assert.throws(() => parseBundle(escape), /unexpected file/);

  const absolute = withFiles((bundle) => {
    bundle.files['/etc/passwd'] = 'x';
  });
  assert.throws(() => parseBundle(absolute), /unexpected file/);

  const binary = withFiles((bundle) => {
    bundle.files['SOUL.md'] = { not: 'text' };
  });
  assert.throws(() => parseBundle(binary), /is not text/);
});

test('malformed bundles fail with a specific reason', () => {
  assert.throws(() => parseBundle('{'), /not valid JSON/);
  assert.throws(() => parseBundle('[]'), /must be a JSON object/);
  assert.throws(() => parseBundle(JSON.stringify({ format: 'other' })), /not an agent bundle/);
  assert.throws(
    () => parseBundle(JSON.stringify({ ...JSON.parse(text), formatVersion: 99 })),
    /unsupported bundle version/,
  );
  assert.throws(
    () => parseBundle(JSON.stringify({ ...JSON.parse(text), agent: { name: 'Bad Name' } })),
    /no valid agent name/,
  );
});

/* ------------------------------- import ------------------------------ */

test('importing writes a spec that loads and lints clean', () => {
  const root = tempDir('foundry-bundle-');
  try {
    const result = importBundle(text, { agentsRoot: root });
    assert.equal(result.name, 'scout');
    assert.equal(result.renamed, false);
    assert.equal(result.hash, spec.hash);
    assert.ok(existsSync(join(root, 'scout', 'SOUL.md')));

    const imported = loadAgent(join(root, 'scout'));
    assert.equal(imported.hash, spec.hash);
    assert.deepEqual(lintSpec(imported).errors, []);
  } finally {
    cleanup(root);
  }
});

test('an existing agent is not overwritten without --force', () => {
  const root = tempDir('foundry-bundle-');
  try {
    importBundle(text, { agentsRoot: root });
    assert.throws(
      () => importBundle(text, { agentsRoot: root }),
      (error) => error instanceof BundleError && error.status === 409,
    );
    const forced = importBundle(text, { agentsRoot: root, force: true });
    assert.equal(forced.name, 'scout');
  } finally {
    cleanup(root);
  }
});

test('importing under another name rewrites the manifest', () => {
  const root = tempDir('foundry-bundle-');
  try {
    const result = importBundle(text, { agentsRoot: root, as: 'scout-clone' });
    assert.equal(result.name, 'scout-clone');
    assert.equal(result.renamed, true);
    assert.equal(result.hash, spec.hash, 'the bundle hash is the one it verified');

    const imported = loadAgent(join(root, 'scout-clone'));
    assert.equal(imported.manifest.name, 'scout-clone');
    assert.deepEqual(lintSpec(imported).errors, []);
    assert.deepEqual(lintSpec(imported).warnings, []);
  } finally {
    cleanup(root);
  }
});

test('a bad target name is refused before anything is written', () => {
  const root = tempDir('foundry-bundle-');
  try {
    assert.throws(() => importBundle(text, { agentsRoot: root, as: '../evil' }), /not a valid agent name/);
    assert.equal(existsSync(join(root, 'evil')), false);
  } finally {
    cleanup(root);
  }
});

test('renameManifest handles a JSON manifest too', () => {
  const files = { 'agent.json': JSON.stringify({ name: 'old', version: '1.0.0' }) };
  const renamed = renameManifest(files, 'fresh');
  assert.equal(JSON.parse(renamed['agent.json']).name, 'fresh');
});

/* --------------------------------- CLI ------------------------------- */

const CLI = join(ROOT, 'bin', 'foundry.mjs');
const runCli = (args, cwd = ROOT) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });

test('the CLI exports, verifies and imports a bundle', () => {
  const root = tempDir('foundry-cli-bundle-');
  try {
    const file = join(root, 'scout.bundle.json');
    const bundled = runCli(['bundle', 'agents/scout', '--out', file]);
    assert.equal(bundled.status, 0, bundled.stderr);
    assert.ok(existsSync(file));
    assert.match(readFileSync(file, 'utf8'), /agent-foundry-bundle/);

    const dry = runCli(['unbundle', file, '--dry-run']);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /valid/);

    const agentsRoot = join(root, 'agents');
    const imported = runCli(['unbundle', file, '--into', agentsRoot]);
    assert.equal(imported.status, 0, imported.stderr);
    assert.ok(existsSync(join(agentsRoot, 'scout', 'agent.yaml')));

    const again = runCli(['unbundle', file, '--into', agentsRoot]);
    assert.equal(again.status, 1);
    assert.match(again.stderr, /already exists/);

    const renamed = runCli(['unbundle', file, '--into', agentsRoot, '--as', 'scout-two']);
    assert.equal(renamed.status, 0, renamed.stderr);
    assert.equal(loadAgent(join(agentsRoot, 'scout-two')).manifest.name, 'scout-two');
  } finally {
    cleanup(root);
  }
});

test('the CLI rejects a bundle that was edited after export', () => {
  const root = tempDir('foundry-cli-bundle-');
  try {
    const file = join(root, 'bad.bundle.json');
    const bundle = JSON.parse(text);
    bundle.files['EVALS.yaml'] = bundle.files['EVALS.yaml'].replace('runs: 3', 'runs: 1');
    writeFileSync(file, JSON.stringify(bundle), 'utf8');

    const result = runCli(['unbundle', file, '--into', join(root, 'agents')]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /hash does not match/);
  } finally {
    cleanup(root);
  }
});
