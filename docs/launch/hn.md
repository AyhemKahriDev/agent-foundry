# Show HN kit

Every number below was measured on 2026-12-01 by `scripts/demo.sh` against a live endpoint
(`deepseek-v4.1-flash`), and the transcript is committed at `examples/demo/transcript.txt`. If you
re-run it and get different numbers, the new numbers win — nothing here is asserted without a run
behind it.

## Before posting

1. Set `FOUNDRY_BASE_URL`, `FOUNDRY_MODEL` (and `FOUNDRY_API_KEY` if required).
2. Run `scripts/demo.sh` and keep the transcript.
3. The measured values in this file are: overall **0.976** (11 probes × 3 runs), ablation **39%**
   of the measured text inert, proof hash **a7b4bc7ca7c2**.
4. Fresh clone → `node --test` → `node bin/foundry.mjs --help` before posting (npm publish is still
   pending, so the clone path is the launch path).
5. The demo agent and its proof live in `examples/demo/` and are committed.

## Title

> Show HN: I ablated my agent's prompt — 39% of it was inert

## Body

I kept rewriting system prompts and had no way to tell whether a change made the agent better or
just different. Dashboards show scores; they don't show which sentence caused the score.

Agent Foundry treats an agent's identity as a versioned artefact with tests:

- **Import what you already have.** Character cards, Letta `.af`, AGENTS.md/SOUL.md, compiled
  Hermes presets, plain prompts. No retyping. The importer derives probes from the source: every
  rule sentence in Boundaries becomes a probe that pressures that rule, and a checkable voice
  constraint becomes a style probe.
- **Measure.** Probes with rubrics, a judge whose prompt is hashed into every run, N runs per
  probe, and a noise floor instead of a vibe.
- **Ablate.** Delete one section or sentence at a time, re-run the probes, and report a 95%
  interval per unit. On my demo agent, 93 of 237 measured tokens (39%) were inert — removing them
  changed nothing beyond noise. Two sections were load-bearing, and the report names the probe that
  broke: dropping Voice took a style probe from 1.00 to 0.00, and dropping Boundaries took an
  identity probe from 1.00 to 0.50. A weighted mean would have called Voice flat; a single probe
  collapsing is the part a reader can check, so it decides the verdict.
- **Prove.** `foundry prove` seals the spec hash, every rendered target's hash, the probe set,
  the judge identity, the harness version and the run summary under an Ed25519 signature.
  `foundry verify` recomputes all of it offline. No account, no network. The demo run scored
  **0.976** overall (11 probes × 3 runs); the proof hash starts **a7b4bc7ca7c2** and `verify`
  returns `verdict: verified`.
- **Gate.** `foundry ci` fails a PR when a probe regresses past the floor; `foundry badge` is
  green only when a stored proof verifies.

One spec compiles to four runtimes (Hermes preset, Letta `.af`, character-card-v2, raw system
prompt) plus AGENTS.md and SKILL.md as opt-in targets. `foundry matrix` runs the same probes
against each target's effective prompt and names what a target cannot carry — tools, permissions,
memory bindings.

Zero dependencies, Node 20+, everything under your repo or `.foundry/`. No cloud, no telemetry.

What it is not: not a runtime, not a memory store, not a credential or "agent passport", and not a
jailbreak tool. A proof is evidence about bytes, not an identity.


I'd especially like feedback on the ablation statistics: is a cluster bootstrap over probes the
right interval for suites this small, or should it resample attempts within probes?

Repo: https://github.com/AyhemKahriDev/agent-foundry (Apache-2.0)

## First comment (post immediately)

The three commands from the video:

```
git clone https://github.com/AyhemKahriDev/agent-foundry && cd agent-foundry
node bin/foundry.mjs import examples/mira.card.json --into agents
node bin/foundry.mjs ablate agents/mira --unit sentence --runs 3
```

If someone sends you a proof, you do not have to trust them or run a model:

```
foundry verify their.proof.json --spec their-agent/
```

No terminal? Drop the file at https://ayhemkahridev.github.io/agent-foundry/verify.html — it recomputes the hash and checks the Ed25519 signature in the browser.

It recomputes the spec hash, every artifact hash, the probe set and the judge prompt hash, then
checks the signature. Exit 0 means the file is internally consistent and describes those exact
bytes; it does not mean the agent is good, and the badge says "verified", never "trusted".

The demo agent and its proof from the video are committed at `examples/demo/` — try to break them.

## Pinned issue

Title: **Verify the demo proof yourself (no model, no network)**

```bash
git clone https://github.com/AyhemKahriDev/agent-foundry
cd agent-foundry
node --test                                    # 234 tests, no dependencies
node bin/foundry.mjs verify examples/demo/mira.proof.json --spec examples/demo/mira
```

Paste the output. A pass looks like ten ✔ lines ending in `verdict: verified`. Then edit one word
in `examples/demo/mira/SOUL.md` and run it again: `spec hash` and every `artifacts` line must go ✘.
The four cases a third-party reader must agree on are in `conformance/` — `node --test
test/conformance.test.js` asserts them.

## Do not say

- "Verified identity", "passport", "trust", "certified", "compliance".
- "N% better" without an interval.
- "Industry standard" before a third party implements the conformance fixtures.
- Anything about the demo that the committed proof does not support.
