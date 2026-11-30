import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadAgent } from '../src/spec/load.js';
import { JUDGE_PROMPT_HASH } from '../src/eval/judge.js';
import { buildProof, sealProof, serialiseProof } from '../src/proof/index.js';
import { badgeFor, badgeSvg } from '../src/badge/index.js';
import { ROOT, EXAMPLE, tempDir, cleanup } from '../testkit/helpers.js';

const spec = loadAgent(EXAMPLE);
const CLI = join(ROOT, 'bin', 'foundry.mjs');

function proofFor(overrides = {}) {
  const run = {
    agent: 'scout',
    specHash: spec.hash,
    runs: 2,
    mode: 'live',
    verdict: 'pass',
    createdAt: '2026-11-30T12:00:00.000Z',
    judge: { version: 1, promptHash: JUDGE_PROMPT_HASH, model: 'j', temperature: 0, sampling: 'n=2' },
    harness: { name: 'agent-foundry', version: '0.4.0', commit: null },
    scores: { overall: 0.9 },
    results: [{ id: 'p1', kind: 'identity', mean: 0.9, scores: [0.9, 0.9], errors: 0 }],
    ...overrides,
  };
  return sealProof(buildProof({ spec, run, createdAt: '2026-11-30T12:05:00.000Z' }));
}

test('a verified passing proof produces a green badge', () => {
  const badge = badgeFor(proofFor());
  assert.equal(badge.ok, true);
  assert.equal(badge.verified, true);
  assert.equal(badge.json.schemaVersion, 1);
  assert.equal(badge.json.label, 'foundry');
  assert.equal(badge.json.message, 'verified 0.90');
  assert.equal(badge.json.color, 'brightgreen');
});

test('a stub proof never produces a verified badge', () => {
  const badge = badgeFor(proofFor({ mode: 'stub' }));
  assert.equal(badge.ok, false);
  assert.equal(badge.json.message, 'stub');
  assert.equal(badge.json.color, 'grey');
});

test('a tampered proof is unverified', () => {
  const proof = proofFor();
  proof.run.scores.overall = 0.1;
  const badge = badgeFor(proof);
  assert.equal(badge.ok, false);
  assert.equal(badge.json.message, 'unverified');
  assert.equal(badge.json.color, 'red');
});

test('a failing verdict is red even when the proof is intact', () => {
  const badge = badgeFor(proofFor({ verdict: 'fail', scores: { overall: 0.4 } }));
  assert.equal(badge.ok, false);
  assert.equal(badge.json.message, 'failed 0.40');
  assert.equal(badge.json.color, 'red');
});

test('the SVG is deterministic and escapes its text', () => {
  const json = { schemaVersion: 1, label: 'a<b', message: 'verified 0.90', color: 'brightgreen' };
  const a = badgeSvg(json);
  const b = badgeSvg(json);
  assert.equal(a, b);
  assert.match(a, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(a, /a&lt;b/);
  assert.match(a, /verified 0\.90/);
  assert.match(a, /#4c1/);
});

test('foundry badge writes the file and exits according to the proof', () => {
  const root = tempDir('foundry-badge-');
  try {
    const livePath = join(root, 'live.proof.json');
    writeFileSync(livePath, serialiseProof(proofFor()), 'utf8');
    const svgPath = join(root, 'badge.svg');

    const ok = spawnSync(process.execPath, [CLI, 'badge', livePath, '--out', svgPath], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /verified 0\.90/);
    assert.ok(existsSync(svgPath));
    assert.match(readFileSync(svgPath, 'utf8'), /verified 0\.90/);

    const json = spawnSync(process.execPath, [CLI, 'badge', livePath, '--json'], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(json.status, 0);
    assert.equal(JSON.parse(json.stdout).color, 'brightgreen');

    const stubPath = join(root, 'stub.proof.json');
    writeFileSync(stubPath, serialiseProof(proofFor({ mode: 'stub' })), 'utf8');
    const stub = spawnSync(process.execPath, [CLI, 'badge', stubPath, '--out', join(root, 'stub.svg')], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(stub.status, 1);
    assert.match(stub.stdout, /stub/);
  } finally {
    cleanup(root);
  }
});

void mkdtempSync;
void tmpdir;
