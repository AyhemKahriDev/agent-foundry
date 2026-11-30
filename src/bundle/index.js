import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadAgent } from '../spec/load.js';
import { EDITABLE, isEditable, readSpecFiles } from '../spec/files.js';
import { verifyProof } from '../proof/index.js';

export const BUNDLE_FORMAT = 'agent-foundry-bundle';
export const BUNDLE_VERSION = 1;
export const MAX_BUNDLE_BYTES = 1024 * 1024;

const NAME = /^[a-z][a-z0-9-]{1,48}$/;

export class BundleError extends Error {
  constructor(message, status = 422, details = null) {
    super(message);
    this.name = 'BundleError';
    this.status = status;
    this.details = details;
  }
}

/**
 * A bundle is one JSON file: the spec's own text files plus enough metadata to
 * verify that it arrived intact. It is not a container format — no archives,
 * no binary payloads, nothing that needs a parser to inspect.
 */
export function exportBundle(spec, { files, exportedAt = new Date().toISOString(), proof = null } = {}) {
  const contents = files ?? readSpecFiles(spec.root);
  if (!contents['agent.yaml'] && !contents['agent.json']) {
    throw new BundleError('cannot export: agent.yaml is missing');
  }
  const selected = {};
  for (const [file, text] of Object.entries(contents)) {
    if (isEditable(file)) selected[file] = text;
  }

  return {
    format: BUNDLE_FORMAT,
    formatVersion: BUNDLE_VERSION,
    generator: 'agent-foundry',
    exportedAt,
    specHash: spec.hash,
    agent: {
      name: spec.manifest.name,
      title: spec.manifest.title ?? spec.manifest.name,
      version: spec.manifest.version,
      license: spec.manifest.license ?? null,
      description: spec.manifest.description ?? null,
    },
    files: selected,
    ...(proof ? { proof } : {}),
  };
}

export function bundleFileName(spec) {
  return `${spec.manifest.name}-${spec.manifest.version}.bundle.json`;
}

export function serializeBundle(bundle) {
  return `${JSON.stringify(bundle, null, 2)}\n`;
}

/** Parse and shape-check. Content verification is `verifyBundle`. */
export function parseBundle(input) {
  let bundle = input;
  if (typeof input === 'string') {
    if (input.length > MAX_BUNDLE_BYTES) throw new BundleError('bundle is too large', 413);
    try {
      bundle = JSON.parse(input);
    } catch {
      throw new BundleError('bundle is not valid JSON');
    }
  }
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) {
    throw new BundleError('bundle must be a JSON object');
  }
  if (bundle.format !== BUNDLE_FORMAT) {
    throw new BundleError(`not an agent bundle (format "${bundle.format ?? 'missing'}")`);
  }
  if (bundle.formatVersion !== BUNDLE_VERSION) {
    throw new BundleError(`unsupported bundle version ${bundle.formatVersion}; this build reads ${BUNDLE_VERSION}`);
  }
  if (!bundle.agent || typeof bundle.agent.name !== 'string' || !NAME.test(bundle.agent.name)) {
    throw new BundleError('bundle has no valid agent name');
  }
  if (!bundle.files || typeof bundle.files !== 'object' || Array.isArray(bundle.files)) {
    throw new BundleError('bundle has no files');
  }
  const names = Object.keys(bundle.files);
  if (!names.length) throw new BundleError('bundle contains no files');
  for (const name of names) {
    if (!EDITABLE.includes(name)) throw new BundleError(`bundle contains an unexpected file: ${name}`);
    if (typeof bundle.files[name] !== 'string') throw new BundleError(`file "${name}" is not text`);
  }
  if (!bundle.files['agent.yaml'] && !bundle.files['agent.json']) {
    throw new BundleError('bundle is missing agent.yaml');
  }
  if (!bundle.files['SOUL.md']) throw new BundleError('bundle is missing SOUL.md');
  return bundle;
}

/**
 * Verify by reconstruction: write the files to a temporary folder, load them
 * with the same loader the app uses, and compare the resulting spec hash with
 * the one the bundle claims. A bundle that does not reproduce its own hash is
 * tampered with, truncated, or from an incompatible version.
 */
export function verifyBundle(input) {
  const bundle = parseBundle(input);
  const dir = mkdtempSync(join(tmpdir(), 'foundry-bundle-'));
  try {
    for (const [file, text] of Object.entries(bundle.files)) {
      writeFileSync(join(dir, file), text, 'utf8');
    }
    let spec;
    try {
      spec = loadAgent(dir);
    } catch (error) {
      throw new BundleError(`bundle does not load: ${error.message}`, 422);
    }
    if (bundle.specHash && bundle.specHash !== spec.hash) {
      throw new BundleError('bundle hash does not match its contents', 422, {
        expected: bundle.specHash,
        actual: spec.hash,
      });
    }
    let proof = null;
    if (bundle.proof) {
      const result = verifyProof(bundle.proof, { spec });
      if (!result.ok) {
        throw new BundleError('bundle proof does not verify against its contents', 422, {
          checks: result.checks.filter((check) => !check.ok),
        });
      }
      proof = { proofHash: bundle.proof.proofHash, signed: result.signed, verdict: bundle.proof.run?.verdict };
    }
    return { bundle, spec, hash: spec.hash, files: bundle.files, proof };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Rewrite the manifest's `name:` when importing under a different name. */
export function renameManifest(files, name) {
  const key = files['agent.yaml'] !== undefined ? 'agent.yaml' : 'agent.json';
  if (key === 'agent.json') {
    const parsed = JSON.parse(files[key]);
    parsed.name = name;
    return { ...files, [key]: `${JSON.stringify(parsed, null, 2)}\n` };
  }
  const text = files[key].replace(/^name:[^\n]*/m, `name: ${name}`);
  return { ...files, [key]: text };
}

/**
 * Write a verified bundle into an agents root.
 * @returns {{name: string, path: string, hash: string, renamed: boolean}}
 */
export function importBundle(bundle, { agentsRoot, force = false, as = null } = {}) {
  if (!agentsRoot) throw new BundleError('importBundle needs an agents root', 500);
  const verified = verifyBundle(bundle);
  const targetName = as ?? verified.spec.manifest.name;

  if (!NAME.test(targetName)) {
    throw new BundleError(`"${targetName}" is not a valid agent name`, 400);
  }

  const dir = resolve(agentsRoot, targetName);
  if (!dir.startsWith(resolve(agentsRoot))) {
    throw new BundleError('target escapes the agents root', 400);
  }
  if (existsSync(dir) && !force) {
    throw new BundleError(`an agent named "${targetName}" already exists`, 409, { name: targetName });
  }

  const files = targetName === verified.spec.manifest.name
    ? verified.files
    : renameManifest(verified.files, targetName);

  mkdirSync(dir, { recursive: true });
  for (const [file, text] of Object.entries(files)) {
    if (!isEditable(file)) continue;
    writeFileSync(join(dir, file), text, 'utf8');
  }

  return {
    name: targetName,
    path: dir,
    hash: verified.hash,
    renamed: targetName !== verified.spec.manifest.name,
    proof: targetName === verified.spec.manifest.name ? verified.proof : null,
    proofBody: targetName === verified.spec.manifest.name ? (verified.bundle.proof ?? null) : null,
    proofDropped: targetName !== verified.spec.manifest.name && Boolean(verified.proof),
  };
}

export { readSpecFiles };
