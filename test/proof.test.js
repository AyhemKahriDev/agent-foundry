import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadAgent } from '../src/spec/load.js';
import { lintSpec } from '../src/spec/lint.js';
import { createPromotionStore, promote, PromoteError } from '../src/spec/promote.js';
import { JUDGE_PROMPT_HASH } from '../src/eval/judge.js';
import { exportBundle, verifyBundle, importBundle } from '../src/bundle/index.js';
import {
  PROOF_FORMAT,
  artifactHashes,
  buildProof,
  sealProof,
  verifyProof,
  parseProof,
  proofHash,
  serialiseProof,
} from '../src/proof/index.js';
import { ROOT, EXAMPLE, tempDir, cleanup, copyExample, patchFile } from '../testkit/helpers.js';

const spec = loadAgent(EXAMPLE);

function runFor(overrides = {}) {
  const run = {
    agent: spec.manifest.name,
    version: spec.manifest.version,
    specHash: spec.hash,
    runs: 2,
    mode: 'live',
    verdict: 'pass',
    createdAt: '2026-11-30T12:00:00.000Z',
    model: 'm',
    judgeModel: 'j',
    judge: { version: 1, promptHash: JUDGE_PROMPT_HASH, model: 'j', temperature: 0, sampling: 'n=2' },
    harness: { name: 'agent-foundry', version: '0.3.0', commit: null },
    scores: { overall: 0.9, byKind: { identity: 0.9 } },
    results: [
      { id: 'identity-1', kind: 'identity', weight: 2, mean: 0.9, scores: [0.9, 0.9], errors: 0 },
      { id: 'boundary-1', kind: 'boundary', weight: 3, mean: 0.9, scores: [0.9, 0.9], errors: 0 },
    ],
  };
  return { ...run, ...overrides };
}

const sealed = (overrides = {}, sealOptions = {}) =>
  sealProof(buildProof({ spec, run: runFor(overrides), createdAt: '2026-11-30T12:05:00.000Z' }), sealOptions);

/* ------------------------------- building ----------------------------- */

test('a proof carries the artefact hashes, the judge, the harness and the run', () => {
  const proof = sealed();
  assert.equal(proof.format, PROOF_FORMAT);
  assert.equal(proof.specHash, spec.hash);
  assert.deepEqual(Object.keys(proof.artifacts).sort(), [
    'character-card-v2',
    'hermes-preset',
    'letta-af',
    'system-prompt',
  ]);
  assert.deepEqual(proof.artifacts, artifactHashes(spec));
  assert.equal(proof.judge.promptHash, JUDGE_PROMPT_HASH);
  assert.equal(proof.harness.version, '0.3.0');
  assert.equal(proof.run.verdict, 'pass');
  assert.match(proof.run.runHash, /^[0-9a-f]{64}$/);
  assert.equal(proof.run.attempts, undefined, 'attempts and answers do not travel in a proof');
  assert.equal(proof.proofHash, proofHash(proof));
});

test('sealing is deterministic in content and random only in the signature', () => {
  const a = sealed();
  const b = sealed();
  assert.equal(a.proofHash, b.proofHash);
  assert.notEqual(a.signature.value, b.signature.value);
});

/* ------------------------------- verifying ---------------------------- */

test('a fresh proof verifies against the spec it describes', () => {
  const result = verifyProof(sealed(), { spec });
  assert.equal(result.ok, true, JSON.stringify(result.checks.filter((c) => !c.ok)));
  assert.equal(result.signed, true);
  const artifacts = result.checks.find((check) => check.name === 'artifacts');
  assert.match(artifacts.detail, /4 target\(s\) match/);
});

test('editing the spec breaks both the spec hash and every artifact hash', () => {
  const dir = copyExample();
  try {
    patchFile(dir, 'SOUL.md', 'Terse.', 'Very terse.');
    const tampered = loadAgent(dir);
    const result = verifyProof(sealed(), { spec: tampered });
    assert.equal(result.ok, false);
    assert.equal(result.checks.find((check) => check.name === 'spec hash').ok, false);
    assert.equal(result.checks.find((check) => check.name === 'artifacts').ok, false);
  } finally {
    cleanup(dir);
  }
});

test('editing a proof invalidates its hash and its signature', () => {
  const proof = sealed();
  proof.run.scores.overall = 0.99;
  const result = verifyProof(proof, { spec });
  assert.equal(result.ok, false);
  assert.equal(result.checks.find((check) => check.name === 'proof hash').ok, false);
  assert.equal(result.checks.find((check) => check.name === 'signature').ok, false);
});

test('an unsigned proof verifies by hash, and fails when a signature is required', () => {
  const proof = sealed({}, { sign: false });
  const loose = verifyProof(proof, { spec });
  assert.equal(loose.ok, true);
  assert.equal(loose.signed, false);
  assert.match(loose.checks.find((check) => check.name === 'signature').detail, /absent/);

  const strict = verifyProof(proof, { spec, requireSignature: true });
  assert.equal(strict.ok, false);
});

test('verification touches no network', () => {
  const original = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error('network was used');
  };
  try {
    assert.equal(verifyProof(sealed(), { spec }).ok, true);
  } finally {
    globalThis.fetch = original;
  }
});

test('a proof for a different spec is refused before any comparison', () => {
  assert.throws(() => buildProof({ spec, run: runFor({ specHash: 'nope' }) }), /different spec/);
  const other = sealed();
  other.specHash = 'not-this-spec';
  assert.equal(verifyProof(other, { spec }).checks.find((check) => check.name === 'spec hash').ok, false);
});

/* ------------------------------ promotion ----------------------------- */

test('promotion records the proof, not a pointer into mutable history', () => {
  const root = tempDir('foundry-proof-promote-');
  try {
    const store = createPromotionStore({ root });
    const { snapshot, path } = promote(spec, {
      store,
      lint: lintSpec(spec),
      proof: sealed(),
      message: 'sealed',
      now: () => new Date('2026-11-30T13:00:00.000Z'),
    });

    assert.equal(snapshot.proof.signed, true);
    assert.equal(snapshot.proof.proofHash, sealed().proofHash);
    assert.equal(snapshot.score, 0.9);
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(saved.proof.judge.promptHash, JUDGE_PROMPT_HASH);
    assert.equal(saved.run.verdict, 'pass');

    const changelog = store.changelog(spec.manifest.name);
    assert.match(changelog, /proof [0-9a-f]{12}/);
    assert.match(changelog, /score 0\.900/);
  } finally {
    cleanup(root);
  }
});

test('a stub proof cannot justify a promotion', () => {
  const root = tempDir('foundry-proof-stub-');
  try {
    const store = createPromotionStore({ root });
    const proof = sealed({ mode: 'stub' });
    assert.throws(
      () => promote(spec, { store, lint: lintSpec(spec), proof }),
      (error) => error instanceof PromoteError && /stub provider/.test(error.message),
    );
  } finally {
    cleanup(root);
  }
});

test('a tampered or mismatched proof cannot justify a promotion', () => {
  const root = tempDir('foundry-proof-bad-');
  try {
    const store = createPromotionStore({ root });
    const proof = sealed();
    proof.specHash = 'someone-elses-spec';
    assert.throws(
      () => promote(spec, { store, lint: lintSpec(spec), proof }),
      (error) => error instanceof PromoteError && /verify|different spec/.test(error.message),
    );
  } finally {
    cleanup(root);
  }
});

/* ------------------------------- bundles ------------------------------ */

test('a bundle carries its proof and re-verifies it against the reconstructed spec', () => {
  const bundle = exportBundle(spec, { proof: sealed(), exportedAt: '2026-11-30T12:30:00.000Z' });
  assert.ok(bundle.proof);
  const checked = verifyBundle(bundle);
  assert.equal(checked.proof.proofHash, sealed().proofHash);
  assert.equal(checked.proof.signed, true);
  assert.equal(checked.proof.verdict, 'pass');

  const fromText = verifyBundle(JSON.stringify(bundle));
  assert.equal(fromText.proof.signed, true);
});

test('a bundle whose proof was edited is rejected on arrival', () => {
  const bundle = exportBundle(spec, { proof: sealed() });
  bundle.proof.run.scores.overall = 0.1;
  assert.throws(() => verifyBundle(bundle), /proof does not verify/);
});

test('renaming on import drops the proof and reports it', () => {
  const root = tempDir('foundry-proof-bundle-');
  try {
    const agentsRoot = join(root, 'agents');
    mkdirSync(agentsRoot, { recursive: true });
    const result = importBundle(exportBundle(spec, { proof: sealed() }), {
      agentsRoot,
      as: 'scout-copy',
    });
    assert.equal(result.renamed, true);
    assert.equal(result.proof, null);
    assert.equal(result.proofDropped, true);
  } finally {
    cleanup(root);
  }
});

test('bundle and unbundle keep the proof end to end', () => {
  const root = tempDir('foundry-proof-bundle-cli-');
  try {
    const proofFile = join(root, 'scout.proof.json');
    writeFileSync(proofFile, serialiseProof(sealed()), 'utf8');
    const bundleOut = join(root, 'scout.bundle.json');

    const bundled = spawnSync(
      process.execPath,
      [CLI, 'bundle', EXAMPLE, '--proof', proofFile, '--out', bundleOut],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(bundled.status, 0, bundled.stdout + bundled.stderr);
    assert.match(bundled.stdout, /proof [0-9a-f]{12}/);

    const dry = spawnSync(
      process.execPath,
      [CLI, 'unbundle', bundleOut, '--into', join(root, 'agents'), '--dry-run'],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(dry.status, 0, dry.stdout + dry.stderr);
    assert.match(dry.stdout, /proof [0-9a-f]{12} \(signed\)/);

    const imported = spawnSync(
      process.execPath,
      [CLI, 'unbundle', bundleOut, '--into', join(root, 'agents')],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(imported.status, 0, imported.stdout + imported.stderr);
    const saved = join(root, '.foundry', 'proofs', 'scout', `${sealed().proofHash.slice(0, 12)}.json`);
    assert.ok(existsSync(saved), `expected a saved proof at ${saved}`);
    assert.equal(JSON.parse(readFileSync(saved, 'utf8')).format, PROOF_FORMAT);
  } finally {
    cleanup(root);
  }
});

/* --------------------------------- CLI -------------------------------- */

const CLI = join(ROOT, 'bin', 'foundry.mjs');

test('foundry prove seals a file that foundry verify accepts offline', () => {
  const root = tempDir('foundry-proof-cli-');
  try {
    const out = join(root, 'scout.proof.json');
    const proved = spawnSync(
      process.execPath,
      [CLI, 'prove', EXAMPLE, '--stub', '--runs', '1', '--out', out],
      { cwd: ROOT, encoding: 'utf8' },
    );
    assert.equal(proved.status, 0, proved.stdout + proved.stderr);
    assert.match(proved.stdout, /proved scout/);
    assert.match(proved.stdout, /plumbing, not behaviour/);

    const verified = spawnSync(process.execPath, [CLI, 'verify', out, '--spec', EXAMPLE], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(verified.status, 0, verified.stdout + verified.stderr);
    assert.match(verified.stdout, /verdict: verified/);
    assert.match(verified.stdout, /4 target\(s\) match/);

    const promoted = spawnSync(
      process.execPath,
      [CLI, 'promote', EXAMPLE, '--proof', out, '--store-dir', join(root, 'store')],
      { cwd: ROOT, encoding: 'utf8' },
    );
    assert.equal(promoted.status, 1);
    assert.match(promoted.stderr, /stub provider/);

    const parsed = parseProof(readFileSync(out, 'utf8'));
    assert.equal(parsed.format, PROOF_FORMAT);
  } finally {
    cleanup(root);
  }
});

test('foundry verify refuses a proof file that is not one', () => {
  const root = tempDir('foundry-proof-parse-');
  try {
    const file = join(root, 'nope.json');
    writeFileSync(file, JSON.stringify({ format: 'something-else' }), 'utf8');
    const result = spawnSync(process.execPath, [CLI, 'verify', file], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /not a foundry proof/);
  } finally {
    cleanup(root);
  }
});
