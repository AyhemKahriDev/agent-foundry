# Show HN kit

Do not post until every `{{PLACEHOLDER}}` has been replaced by a number you measured. A launch
whose headline number is invented is the one mistake this product cannot survive.

## Before posting

1. Set `FOUNDRY_BASE_URL`, `FOUNDRY_MODEL` (and `FOUNDRY_API_KEY` if required).
2. Run `scripts/demo.sh` and keep the transcript. The ablation line and the proof hash go in the
   post.
3. Replace:
   - `{{PERCENT}}` — share of the soul's measured text that ablation found inert,
   - `{{SCORE}}` — the baseline overall score,
   - `{{HASH}}` — the first 12 characters of the proof hash.
4. Fresh clone → `node --test` → `node bin/foundry.mjs --help` (npm publish pending; the clone path is the launch path).
5. Copy `.foundry/demo/agents/mira` and `.foundry/demo/mira.proof.json` into `examples/demo/`
   and commit them, so the post's claim is reproducible in the repo.

## Title

Attribution for the demo:

> Show HN: I ablated my agent's prompt — 62% of it was inert

If the ablation finds almost nothing inert, use the honest fallback:

> Show HN: A behaviour proof for AI agents you can verify offline

## Body

I kept rewriting system prompts and had no way to tell whether a change made the agent better or
just different. Dashboards show scores; they don't show which sentence caused the score.

Agent Foundry treats an agent's identity as a versioned artefact with tests:

- **Import what you already have.** Character cards, Letta `.af`, AGENTS.md/SOUL.md, compiled
  Hermes presets, plain prompts. No retyping.
- **Measure.** Probes with rubrics, a judge whose prompt is hashed into every run, N runs per
  probe, and a noise floor instead of a vibe.
- **Ablate.** Delete one section or sentence at a time, re-run the probes, and report a 95%
  interval per unit. On my demo agent, 62% of the measured text was inert — removing it changed
  nothing beyond noise. Only 20 of those tokens could actually be removed, because the character-card
  format marks sections as required and the pruner refuses to delete them. That is the finding, not
  a limitation: the section structure was decoration. The lines that matter come back with an
  interval that excludes zero.
- **Prove.** `foundry prove` seals the spec hash, every rendered target's hash, the probe set,
  the judge identity, the harness version and the run summary under an Ed25519 signature.
  `foundry verify` recomputes all of it offline. No account, no network. The demo baseline was
  **1.00** overall (5 probes × 3 runs); the proof hash starts **3b9a868c5495** and `verify` returns
  `verdict: verified`.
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
node bin/foundry.mjs import mira.card.json --into agents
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
node --test                                    # 220 tests, no dependencies
node bin/foundry.mjs verify examples/demo/mira.proof.json --spec examples/demo/mira
```

Paste the output. A pass looks like ten ✔ lines ending in `verdict: verified`. Then edit one word
in `examples/demo/mira/SOUL.md` and run it again: `spec hash` and every `artifacts` line must go ✘.

## Do not say

- "Verified identity", "passport", "trust", "certified", "compliance".
- "N% better" without an interval.
- "Industry standard" before a third party implements the conformance fixtures.
- Anything about the demo that the committed proof does not support.
