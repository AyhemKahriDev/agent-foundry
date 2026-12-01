# Conformance fixtures

A proof is only useful if a second implementation can read it and reach the same verdict. These
fixtures are the contract: four proofs, the expected verdict, and the exact set of checks that must
fail. If your reader disagrees on any case, one of us is wrong — and the fixture says which.

## What a reader must do

1. Read the proof as JSON. `format` must be `foundry-proof` and `formatVersion` `v1`.
2. Recompute the **proof hash**: remove `proofHash` and `signature`, canonicalise the rest
   (JSON Canonicalisation Scheme, RFC 8785: sorted keys, no insignificant whitespace, UTF-8),
   SHA-256, hex. It must equal `proofHash`.
3. Recompute the **judge prompt hash** over the judge identity block and compare it with the value
   recorded in `judge.promptHash`.
4. When a spec directory is supplied, recompute each rendered artifact's hash and the **spec hash**
   (the same canonical hash over the normalised spec) and compare them with `artifacts[]` and
   `specHash`.
5. Recompute the **run hash** from the recorded run summary.
6. Verify the **Ed25519 signature** over the canonicalised payload (everything except `signature`)
   with the embedded public key.

A reader that skips a step cannot report the check as passing; the fixtures expect the failing set,
not a subset of it.

## Cases

| Case | Proof | Spec | Expectation |
|---|---|---|---|
| `valid` | `examples/demo/mira.proof.json` | `examples/demo/mira` | ok, no failing checks |
| `tampered-score` | `conformance/proofs/tampered-score.json` | `examples/demo/mira` | fails `proof hash`, `signature` |
| `tampered-signature` | `conformance/proofs/tampered-signature.json` | `examples/demo/mira` | fails `signature` only |
| `wrong-spec` | `examples/demo/mira.proof.json` | `agents/scout` | fails `spec hash`, `artifacts`, `probes` |

Machine-readable: [`cases.json`](cases.json). Our own suite asserts these expectations in
`test/conformance.test.js`, so the fixtures cannot drift from the verifier without a red test.

## Run the reference implementation

```bash
node bin/foundry.mjs verify examples/demo/mira.proof.json --spec examples/demo/mira --json
node --test test/conformance.test.js
```

The check names are part of the contract. Details, ordering and human wording are not.
