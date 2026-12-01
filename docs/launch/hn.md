# Show HN kit

Every number here was measured on 2026-12-01 by `scripts/demo.sh` against a live endpoint
(`deepseek-v4.1-flash`). The transcript of that run is committed at `examples/demo/transcript.txt`,
and the proof it produced verifies offline from a fresh clone.

## Before posting

1. Set `FOUNDRY_BASE_URL`, `FOUNDRY_MODEL` (and `FOUNDRY_API_KEY` if required).
2. Run `scripts/demo.sh`; it prints every number this file cites.
3. If your run disagrees, publish your numbers. The interval is the product; a demo whose number
   moves between runs is still honest if it says so.

## Title

> Show HN: An offline-verifiable proof for an agent, and an ablation that says which lines matter

Do not use a bare "N% of my prompt was inert" headline. Two identical runs of the demo gave 8% and
39% inert — quoting either alone would be the exact dishonesty this tool exists to catch.

## Body

I kept rewriting system prompts with no way to tell whether a change made the agent better or just
different. Dashboards show a score; they don't show which sentence caused it.

Agent Foundry treats an agent's identity as a versioned artefact with tests:

- **Import what you already have.** Character cards, Letta `.af`, AGENTS.md/SOUL.md, compiled Hermes
  presets, plain prompts. The importer derives probes from the source itself: every rule sentence in
  Boundaries becomes a probe that pressures that rule, and a checkable voice constraint (a word
  limit, a banned word) becomes a style probe. A rule that no probe exercises is a rule whose
  removal measures as inert — I learned that the hard way, and it was a bug in my own tool.
- **Measure.** Probes with rubrics, a judge whose prompt is hashed into every run, N runs per probe,
  and a noise floor instead of a vibe.
- **Ablate.** Delete one section at a time, re-run the probes, report a 95% interval per unit. On
  the demo agent (11 probes, 2 runs per unit), Voice and Boundaries were load-bearing; Identity and
  Scenario were not. The report names the probe that broke instead of hiding it in an average:
  dropping Voice took `style-length` from 0.75 to 0.00 and `identity-2` from 1.00 to 0.25, and
  dropping Boundaries took `identity-2` and `rule-clarify` with it.
- **Report the variance.** Two runs of the same command gave 39% and 8% inert overall (the 39% run
  is preserved in commit `b32be20`, `examples/demo/attribution.json`; the committed transcript is
  the 8% run). What reproduced was the direction for Voice and Boundaries and the probes that
  collapsed; what moved was Identity, sitting on the noise floor. A weighted mean over eleven probes hides a single
  collapsed behaviour, so the verdict is per probe and the number is an interval.
- **Prove.** `foundry prove` seals the spec hash, every rendered target's hash, the probe set, the
  judge identity, the harness version and the run summary under an Ed25519 signature.
  `foundry verify` recomputes all of it offline — no account, no network. The committed demo run
  scored **0.95** (11 probes × 3 runs); proof hash starts **50f0fd0d58f3**, `verify` returns
  `verdict: verified`, and the badge is green only when a stored proof verifies.
- **Gate.** `foundry ci` fails a PR when a probe regresses past the floor.

One spec compiles to four runtimes (Hermes preset, Letta `.af`, character-card-v2, raw system
prompt) plus AGENTS.md and SKILL.md as opt-in targets. `foundry matrix` runs the same probes against
each target's effective prompt and names what a target cannot carry — tools, permissions, memory.

Twenty real-world agents from MIT/Apache-2.0 repositories are imported, proved and committed in
`templates/`, each with its upstream commit and licence. Every one of those proofs verifies offline,
so you can check the claim without running a model.

Zero dependencies, Node 20+, everything under your repo or `.foundry/`. No cloud, no telemetry.

What it is not: not a runtime, not a memory store, not a credential or "agent passport", and not a
jailbreak tool. A proof is evidence about bytes, not an identity. Ablation measures inert text; it
does not delete it.

I'd especially like feedback on the statistics: is a cluster bootstrap over probes the right
interval for suites this small, or should it resample attempts within probes?

Repo: https://github.com/AyhemKahriDev/agent-foundry (Apache-2.0)

## First comment (post immediately)

```bash
git clone https://github.com/AyhemKahriDev/agent-foundry && cd agent-foundry
node --test                                      # 234 tests, no dependencies
node bin/foundry.mjs verify examples/demo/mira.proof.json --spec examples/demo/mira
```

Ten ✔ lines and `verdict: verified`, no model and no network. Edit one word in
`examples/demo/mira/SOUL.md` and run it again: `spec hash` and every `artifacts` line must fail.

No terminal? https://ayhemkahridev.github.io/agent-foundry/verify.html recomputes the hash and
checks the Ed25519 signature in your browser, against the committed proof.

## Pinned issue

Title: **Verify the demo proof yourself (no model, no network)**

Paste your output. The four cases any independent reader must agree on are in `conformance/`, and
`node --test test/conformance.test.js` asserts them — a reader that disagrees is a bug report I want.

## Do not say

- "Verified identity", "passport", "trust", "certified", "compliance".
- A single inert percentage without the other run's number beside it.
- "N% better" without an interval.
- "Industry standard" — no third party implements the conformance fixtures yet.
- Anything the committed proof or transcript does not support.
