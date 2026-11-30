import { createHash, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { canonicalJson, contentHash } from '../util/canonical.js';
import { renderSpec } from '../render/index.js';
import { JUDGE_PROMPT_HASH, JUDGE_VERSION } from '../eval/judge.js';

/**
 * Proofs: a sealed statement that a specific spec, compiled to specific bytes,
 * scored a specific result under a specific judge.
 *
 * A proof is written to be verified by someone who was not there: no network,
 * no account, no trust in the machine that produced it. It is not a credential
 * and not an identity — it is evidence about bytes.
 */

export const PROOF_FORMAT = 'foundry-proof';
export const PROOF_VERSION = 1;

export class ProofError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ProofError';
  }
}

/** Hash of every rendered target, so an artifact that changed cannot hide. */
export function artifactHashes(spec) {
  const results = renderSpec(spec);
  const out = {};
  for (const result of results) {
    out[result.target] = contentHash({ files: result.files, notes: result.notes ?? [] });
  }
  return out;
}

export function probesHash(spec) {
  return contentHash(spec.evals?.probes ?? []);
}

/** The run as evidence: scores and counts, without model answers or attempts. */
export function summariseRun(run) {
  const { runId, path: _path, ...content } = run;
  return {
    runId: runId ?? null,
    runHash: contentHash(content),
    createdAt: run.createdAt ?? null,
    mode: run.mode ?? null,
    verdict: run.verdict ?? null,
    runs: run.runs ?? null,
    specHash: run.specHash ?? null,
    model: run.model ?? null,
    judgeModel: run.judgeModel ?? null,
    scores: run.scores ?? null,
    results: (run.results ?? []).map((result) => ({
      id: result.id,
      kind: result.kind,
      weight: result.weight ?? 1,
      mean: result.mean ?? null,
      scores: result.scores ?? [],
      errors: result.errors ?? 0,
    })),
  };
}

function unsigned(proof) {
  const { proofHash: _hash, signature: _signature, ...rest } = proof;
  return rest;
}

export function proofHash(proof) {
  return contentHash(unsigned(proof));
}

/**
 * @param {{ spec: any, run: any, createdAt?: string }} args
 * @returns {object} an unsigned proof
 */
export function buildProof({ spec, run, createdAt = new Date().toISOString() }) {
  if (!run) throw new ProofError('a proof needs a run');
  if (run.specHash !== spec.hash) {
    throw new ProofError(
      `the run was made for a different spec (${String(run.specHash).slice(0, 12)} != ${spec.hash.slice(0, 12)})`,
    );
  }
  const body = {
    format: PROOF_FORMAT,
    formatVersion: PROOF_VERSION,
    agent: {
      name: spec.manifest.name,
      title: spec.manifest.title ?? spec.manifest.name,
      version: spec.manifest.version,
    },
    specHash: spec.hash,
    artifacts: artifactHashes(spec),
    probes: { hash: probesHash(spec), count: (spec.evals?.probes ?? []).length },
    judge: {
      version: JUDGE_VERSION,
      promptHash: run.judge?.promptHash ?? JUDGE_PROMPT_HASH,
      model: run.judge?.model ?? run.judgeModel ?? null,
      temperature: run.judge?.temperature ?? 0,
      sampling: run.judge?.sampling ?? `n=${run.runs ?? 3}`,
    },
    harness: run.harness ?? null,
    run: summariseRun(run),
    createdAt,
  };
  return body;
}

export function sealProof(proof, { sign: shouldSign = true, privateKey = null } = {}) {
  const body = { ...unsigned(proof) };
  const sealed = { ...body, proofHash: proofHash(body), signature: null };
  if (!shouldSign) return sealed;

  const key = privateKey ?? generateKeyPairSync('ed25519').privateKey;
  const publicDer = createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64');
  const value = sign(null, Buffer.from(canonicalJson(body), 'utf8'), key).toString('base64');
  sealed.signature = { alg: 'ed25519', publicKey: publicDer, value };
  return sealed;
}

/** Generate a keypair for a caller that wants a stable signing key. */
export function generateKeyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
    publicKeyDer: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
  };
}

function signatureCheck(proof) {
  const signature = proof.signature;
  if (!signature) return { name: 'signature', ok: true, detail: 'absent (hash-only proof)' };
  if (signature.alg !== 'ed25519') {
    return { name: 'signature', ok: false, detail: `unsupported algorithm "${signature.alg}"` };
  }
  try {
    const key = createPublicKey({
      key: Buffer.from(signature.publicKey, 'base64'),
      format: 'der',
      type: 'spki',
    });
    const ok = verify(
      null,
      Buffer.from(canonicalJson(unsigned(proof)), 'utf8'),
      key,
      Buffer.from(signature.value, 'base64'),
    );
    const keyId = createHash('sha256').update(signature.publicKey).digest('hex').slice(0, 16);
    return { name: 'signature', ok, detail: ok ? `ed25519, key ${keyId}` : 'does not match the payload' };
  } catch (error) {
    return { name: 'signature', ok: false, detail: `unreadable: ${error.message}` };
  }
}

/**
 * Verify a proof, optionally against the spec it claims to describe.
 *
 * Without a spec only internal consistency and the signature are checkable;
 * with one, the spec hash, every artifact hash and the probe set are recomputed.
 */
export function verifyProof(proof, { spec = null, requireSignature = false } = {}) {
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });

  add('format', proof?.format === PROOF_FORMAT, String(proof?.format ?? 'missing'));
  add('version', proof?.formatVersion === PROOF_VERSION, `v${proof?.formatVersion ?? '?'}`);

  if (proof?.format !== PROOF_FORMAT) {
    return { ok: false, checks, signed: false };
  }

  add('proof hash', proof.proofHash === proofHash(proof), proof.proofHash ? 'recomputed' : 'missing');
  add('judge prompt hash', /^[0-9a-f]{64}$/.test(proof.judge?.promptHash ?? ''), proof.judge?.promptHash?.slice(0, 12) ?? 'missing');
  add('run verdict', ['pass', 'fail', 'insufficient'].includes(proof.run?.verdict), String(proof.run?.verdict ?? 'missing'));
  add('run hash', Boolean(proof.run?.runHash), proof.run?.runHash ? 'present' : 'missing');

  if (spec) {
    add('spec hash', proof.specHash === spec.hash, `${String(proof.specHash).slice(0, 12)} vs ${spec.hash.slice(0, 12)}`);
    const current = artifactHashes(spec);
    const claimed = proof.artifacts ?? {};
    const targets = new Set([...Object.keys(current), ...Object.keys(claimed)]);
    const mismatched = [...targets].filter((target) => current[target] !== claimed[target]);
    add(
      'artifacts',
      mismatched.length === 0,
      mismatched.length ? `${mismatched.length} target(s) differ: ${mismatched.join(', ')}` : `${targets.size} target(s) match`,
    );
    const hash = probesHash(spec);
    add('probes', hash === proof.probes?.hash, hash === proof.probes?.hash ? `${proof.probes?.count ?? 0} probe(s)` : 'probe set differs');
  } else {
    add('spec', true, 'not supplied: spec and artifacts were not recomputed');
  }

  const signature = signatureCheck(proof);
  if (requireSignature && !proof.signature) {
    signature.ok = false;
    signature.detail = 'a signature is required but absent';
  }
  checks.push(signature);

  return { ok: checks.every((check) => check.ok), checks, signed: Boolean(proof.signature) };
}

/** Promotion gate: a proof may justify a revision only when it verifies and passed. */
export function validateProofForPromotion(proof, { spec, force = false }) {
  const result = verifyProof(proof, { spec });
  if (!result.ok) {
    throw new ProofError(`proof does not verify: ${result.checks.filter((check) => !check.ok).map((check) => check.name).join(', ')}`);
  }
  if (proof.specHash !== spec.hash) {
    throw new ProofError('the proof describes a different spec than the one being promoted');
  }
  if (proof.run?.verdict !== 'pass' && !force) {
    throw new ProofError(`the proof's run is "${proof.run?.verdict}", not pass`);
  }
  if (proof.run?.mode === 'stub' && !force) {
    throw new ProofError('the proof came from the stub provider, not a measured run');
  }
  return result;
}

export function serialiseProof(proof) {
  return `${JSON.stringify(proof, null, 2)}\n`;
}

export function parseProof(input) {
  let proof = input;
  if (typeof input === 'string') {
    try {
      proof = JSON.parse(input);
    } catch {
      throw new ProofError('proof is not valid JSON');
    }
  }
  if (!proof || typeof proof !== 'object' || Array.isArray(proof)) {
    throw new ProofError('proof must be a JSON object');
  }
  if (proof.format !== PROOF_FORMAT) {
    throw new ProofError(`not a foundry proof (format "${proof.format ?? 'missing'}")`);
  }
  return proof;
}
