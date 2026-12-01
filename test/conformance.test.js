import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { verifyProof, parseProof } from '../src/proof/index.js';
import { loadAgent } from '../src/spec/load.js';
import { ROOT } from '../testkit/helpers.js';

const cases = JSON.parse(readFileSync(resolve(ROOT, 'conformance/cases.json'), 'utf8'));

for (const entry of cases.cases) {
  test(`conformance: ${entry.name}`, () => {
    const proof = parseProof(readFileSync(resolve(ROOT, entry.proof), 'utf8'));
    const spec = entry.spec ? loadAgent(resolve(ROOT, entry.spec)) : null;
    const result = verifyProof(proof, { spec });

    assert.equal(result.ok, entry.ok, `ok mismatch for ${entry.name}`);
    const failed = result.checks.filter((check) => !check.ok).map((check) => check.name).sort();
    assert.deepEqual(failed, [...entry.failedChecks].sort(), `failing checks changed for ${entry.name}`);
  });
}

test('conformance: every expected check name exists in the report', () => {
  const first = cases.cases[0];
  const proof = parseProof(readFileSync(resolve(ROOT, first.proof), 'utf8'));
  const spec = first.spec ? loadAgent(resolve(ROOT, first.spec)) : null;
  const names = new Set(verifyProof(proof, { spec }).checks.map((check) => check.name));
  for (const entry of cases.cases) {
    for (const name of entry.failedChecks) {
      assert.ok(names.has(name), `fixture mentions "${name}", which the verifier never reports`);
    }
  }
});
