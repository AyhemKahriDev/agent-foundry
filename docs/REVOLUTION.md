# The revolutionary version

What this document is: the gap analysis and the full plan for turning Agent Foundry from a
well-built local spec editor into the thing the 2026 agent market does not have. Every market
claim below is dated and sourced. Every internal claim is measured against this repo, on this
machine, on 2026-11-30.

---

## 1. Verdict, stated plainly

"Most revolutionary product ever created" is not a target you can hit, and chasing it produces
feature sprawl. The evidence says something narrower and harder: **the agent market in late 2026
has commoditised identity as a credential, identity as a file, and evaluation as a dashboard. It
has not commoditised proof that a specific agent, at a specific hash, still behaves the way it
claims.**

Foundry already owns the hardest half of that sentence — a content hash that gates promotion on
a passing eval — and has not made it verifiable, portable, or visible. That is the revolution:
not more spec, but **evidence**.

The one-sentence product:

> **Every agent gets a hash; every claim about its behaviour gets a proof you can verify offline.**

Motto: *your prompt is not your agent — the proof is.*

---

## 2. The 2026 map: what is taken, what is contested, what is open

This section draws on a live survey run on 2026-11-30 across four clusters: identity/persona
formats, eval/regression tooling, agent identity governance, and adoption mechanics. Sources are
inline; unverifiable claims are marked.

### Taken: identity as a file

At least twelve file-based identity formats exist. SoulSpec alone ships a v0.4 spec and a v0.6
draft with `RULES.md`, `tools/*.yaml`, hooks and a portable memory layout; a CLI with `validate`,
`test`, `export`, `diff` and `migrate`; SoulScan (53 security patterns in 8 languages, secret
detection, persona-consistency scoring); checkpoints with drift detection; and a registry
(soulspec.org, 23★ on the canonical repo, last push 2026-09-02).

Others: `gitagent/opengap` (3,190★) has ten JSON Schemas, five runtime adapters, a memory
directory, compliance maps for FINRA/SEC/SR 11-7, and `validate`/`export`/`audit` — but no eval
gate. `aeonfun/soul.md` (720★) generates SOUL/STYLE/SKILL/MEMORY from your writing. OAP 1.0 draft
has JCS digests, append-only history and conformance levels. `soul.md` RFC-1 writes eval criteria
into the format, with a conformance suite layout but no runner. Hermes reads a single global
`~/.hermes/SOUL.md`; DSH (retired 2026-12-04) read `~/.dsh/SOUL.md`; OpenClaw reads
SOUL/IDENTITY/USER/AGENTS. Character-card-v2 has been frozen
since 2023 and has no schema.

**Conclusion: "a soul in a file" is commodity. Foundry must never compete on having the richest
format — it will lose to whoever ships the most readers.**

### Taken: eval as a service

Every serious eval tool now does what Foundry's README describes as its insight:

- promptfoo: exit code 100 on failure, `--repeat` with Wilson 95% intervals and flip detection,
  free local community edition — and, reported 2026-03-09, agreed to be acquired by OpenAI.
- Langfuse: prompt versions with labels, a documented CI release gate (`RegressionError`), and a
  release policy of "no approved passing case may regress".
- Braintrust: eval actions on every PR, baseline comparison, `trial_count` for variance.
- LangSmith: prompt commits, staging/production environments, pairwise experiments with
  randomised order, per-repetition standard deviation.
- Inspect AI (UK AISI, MIT): epochs with stderr, bootstrap SE, Student-t intervals, Wilson
  intervals, clustered SE; `model_graded_qa` rubrics.

**Conclusion: the sentence "nobody can tell whether last week's change made the agent better or
just different" is false at score level and only partly true at meaning level.** Repeating it in
marketing would be a credibility loss in front of exactly the audience Foundry wants. Foundry's
eval engine is also *behind* the frontier: it has mean-only aggregation, one hardcoded regression
threshold, no confidence interval, no baseline pairing, no cost accounting.

### Taken: identity as an enterprise credential

Microsoft Entra Agent ID is GA and now federates third-party agents (Bedrock, Google, Salesforce,
OpenAI and others). Okta for AI Agents went GA May 2026; Agent SSO GA August 2026; Okta's Cross
App Access became MCP's Enterprise Managed Authorization extension in the 2026-07-28 MCP release.
SPIFFE/SPIRE has issued attested short-lived workload identity for years; DigiCert ships PKI
"agent passports"; Cloudflare signs agent traffic. NIST CAISI's AI Agent Standards Initiative
(2026-02-17) and the NCCoE agent-identity project are live.

**Conclusion: never claim to authenticate agents, issue credentials, or be a passport. That layer
is owned by companies with PKI roots and directories.**

### Unowned: the middle

Regulation answers "is this AI?" — EU AI Act Art. 50 applies from 2026-08-02 (disclosure +
machine-readable marking; marking transition to 2026-12-02; high-risk duties deferred to
2027/2028 by the Omnibus), California SB 243 since 2026-01-01. Neither requires an agent
identifier.

IAM answers "who is this process". Nothing answers: **what does this agent stably believe,
refuse and optimise for — and can I check that against bytes?**

Two independent surveys converged on the same white space:

1. A hash-bound evidence bundle: spec hash + probe set + judge identity + scores, verifiable
   offline with no account. "No product refuses promotion unless the passing eval is bound to the
   exact artefact hash being shipped."
2. Behavioural meaning: who changed, not just whether the number moved. Only trajectory-snapshot
   tools distinguish "different" from "worse", and nobody attributes behaviour to specific spec
   sections.

### How adoption actually happens

- AGENTS.md: plain Markdown, no required fields, 20,000 repos in week one, 719,000 root files by
  2026-11-27. 46 of GitHub's 100 most-starred repos carry one.
- MCP launched with spec + SDKs + a host + reference servers + six named adopters on day one.
- uv and Bun won by being drop-in replacements; both were acquired by AI labs in 2025-26.
- OpenClaw reached ~388k stars and 12.9M npm downloads/month by living inside WhatsApp/Telegram
  rather than asking for a new UI.
- Counter-evidence: spec-driven development has ~2,500 new repos per quarter against AGENTS.md's
  719k; its own users report spec drift and review overload ("I'd rather review code than all
  these markdown files"). Vercel's eval: an 8KB always-on AGENTS.md index scored 100% where a
  lazily-invoked skill scored 79% and was never invoked in 56% of cases.
- OpenAI is retiring its hosted prompt object, Agent Builder and hosted Evals on 2026-11-30 and
  telling users to put prompt content back into git.

**Conclusion: the launch surface must be compatibility, not authoring. "Write a five-file spec"
is the anti-pattern. "Point this at the agent you already have and get a proof" is the wedge.**

---

## 3. What Foundry actually has, measured

| Claim | Evidence (2026-11-30) | Verdict |
|---|---|---|
| Boots and serves | `node server/index.mjs` on `:4791` → HTTP 200; app loads, editor renders | true |
| Tests | 156 tests, 153 pass, 3 skipped, 0 fail | true |
| Lint + compile | `lint agents/scout` clean; `render` emits preset, `.af`, card, prompt + sidecar | true |
| Eval loop | `eval --stub` runs 7 probes × 3 and fails the gate at 0.80 vs 0.85/0.95 | true |
| Deterministic artifacts | `specHash` stamped into every target; no timestamps | true |
| Hash-gated promotion | `promote` refuses without a passing run for the exact `specHash` | true |
| Portable bundles | reconstruct-and-rehash on import, filename allowlist | true |
| Local accounts | scrypt, 256-bit session tokens (SHA-256 at rest), CSRF on mutations, login rate limit, audit log | true |
| "Compile and prove the agent runs" | proof = composed prompt sent to a chat endpoint; no runtime ever loads the artifact | false |
| "Brain policy" | BRAIN.yaml renders as English inside the prompt | partly |
| "Nothing else does this" (eval) | false — see §2 | false |

The gap in one line: **Foundry proves a paragraph, not an agent.**

---

## 4. The gaps, ranked by what they block

Severity: **S1** blocks the thesis; **S2** blocks adoption; **S3** quality/credibility.

| # | Sev | Gap | Evidence | Why it matters |
|---|---|---|---|---|
| 1 | S1 | Evidence is local trust, not proof | run record stores `model`/`judgeModel` names but not the judge prompt hash, temperature, seed or harness version (`src/eval/runner.js:28-37`); run JSON files are mutable and overwritten (`src/eval/store.js:31-40`); `promote` snapshots only a summary pointing at that mutable file (`src/spec/promote.js:121-128`) | The differentiator is "provable". Right now a third party cannot verify anything, and a judge-model upgrade silently moves every future score |
| 2 | S1 | The brain is prose | `memory_blocks: []` and `tools: []` in the compiled `.af` (`src/render/letta-af.js:68-71`); memory policy becomes one sentence in the prompt (`src/render/shared.js:69-91`) | BRAIN.yaml has ~20 fields; none configure a runtime, and no eval can exercise recall, consolidation or contradiction policy |
| 3 | S1 | Eval statistics below the frontier | mean-only aggregation, no CI, no paired baseline (`decide`, `aggregate` in `src/eval/runner.js:173-220`); regression threshold hardcoded at −0.1 (`:240`); judge defaults to the agent's own model (`:88`); no judge calibration or agreement check | A 0.05 move is noise; a self-judging agent flatters itself. Competing tools ship Wilson/bootstrap intervals today |
| 4 | S2 | No importers | CLI has init/lint/render/inspect/eval/diff/promote/bundle/unbundle only (`bin/foundry.mjs:565-600`); no `.af`, card, AGENTS.md or prompt reader | Adoption research is unambiguous: compatibility first. Today you must retype an existing agent into Foundry before you get any value |
| 5 | S2 | No CI surface | no `ci` command, no action, no JUnit/SARIF output | The place a regression gate earns its keep is a pull request, and Foundry is not there |
| 6 | S2 | `private: true`, unpublished | `package.json:3`, version 0.3.0 | `npm publish` is blocked; the one-command trial is impossible |
| 7 | S2 | Bundles carry spec, not evidence | `src/bundle/index.js:29-47` exports spec text + hash only | "Portable agent" stops at text; the proof does not travel with it |
| 8 | S3 | No ablation or attribution | nothing in `src/` | The single most demo-able, unclaimed capability in the space |
| 9 | S3 | No cross-target equivalence check | renderers tested by golden files only (`test/golden/`) | "Compiler" is asserted, not measured: nobody checks the card and the preset are the same agent |
| 10 | S3 | No persona security scan | `src/spec/lint.js` is structural | SoulScan proves demand; a soul can carry an injection or an API key today and lint says clean |
| 11 | S3 | No token/cost accounting | render notes report characters only (`src/render/system-prompt.js:13`) | First question any operator asks; SoulSpec ships token tiers |
| 12 | S3 | No format migration or conformance suite | no `migrate`, no fixtures for third-party readers | A v1 format without migration caps adoption at greenfield |
| 13 | S3 | Retired identity in code | `renderDshPreset` in `src/render/dsh-preset.js:70`, imported twice in `src/render/index.js:3,9` | Constitution order 6: stale identifiers are defects |
| 14 | S3 | UI is MVP-grade | duplicated lint status in header and footer; description truncated mid-word; native scrollbar; inline styling | The thing the owner *sees* is the least finished part |
| 15 | S3 | `--stub` can never pass | stub judge returns 0.80 against 0.85/0.95 thresholds | The first offline run a stranger tries reports failure |

---

## 5. The thesis

### 5.1 One paragraph

Agent behaviour has no version control with evidence. Teams can hash a prompt, and they can
score a prompt, but they cannot hand someone a file and say: *this is the agent, this is what it
refuses, this is the run that proves it, and you can check all three without trusting me.*
Foundry is the smallest tool that closes that loop: import any agent, freeze it to one hash,
measure it against probes that name what must stay true, attribute each behaviour to the exact
section that causes it, and emit a proof that travels with the artifact to every runtime.

### 5.2 Invariants (each with its because)

1. **Evidence binds to bytes.** Every proof names the spec hash and the hash of every emitted
   artifact. *Because* the failure mode of prompt tooling is "the score was from last week's
   prompt": a number without a hash is a rumour.
2. **Verification is offline and dependency-free.** A stranger with Node and the file can verify.
   *Because* trust in an identity tool comes from inspectability; a verifier that phones home is
   asking for the trust it claims to provide.
3. **The judge is part of the measurement, not the background.** Judge model, judge prompt hash,
   temperature and sampling policy are recorded in every run and change the hash of the evidence.
   *Because* judge drift is indistinguishable from agent drift, and it is the most common silent
   corruption in eval history.
4. **Noise is reported, never hidden.** N-of-M runs, intervals, and an explicit "insufficient
   samples" verdict. *Because* a threshold comparison on three samples is a coin flip with a
   decimal point.
5. **Attribution over correlation.** A behaviour claim must name the spec section it depends on,
   measured by ablation. *Because* "the score went up" is not knowledge; "this line is
   load-bearing, that paragraph is 900 inert tokens" is.
6. **Compatibility before authorship.** Reading an existing artifact is a first-class feature,
   equal to writing a new one. *Because* every format that spread in 2025-26 shipped readers
   first; every format that demanded authoring stayed a niche.
7. **Honest compilation.** When a target cannot express a policy, the artifact says so instead of
   pretending. *Because* silent loss is worse than a visible gap — and the gap is measurable (see
   §6.4).
8. **Local-first, free forever.** No hosted artifact, no account requirement, no telemetry.
   *Because* the product's asset is trust, and a hosted soul has an expiry date (OpenAI's hosted
   prompt object dies 2026-11-30).

### 5.3 Refusals

- No credential issuance, no "agent passport", no federation or "verify who the agent is" claims.
- No EU AI Act Art. 50 compliance claim; no "NIST agentic profile".
- No "industry standard" until a conformance suite and a third-party implementation exist.
- No jailbreak tooling, no uncensored variants (existing scope boundary, still right).
- No hosted service. The free-only constraint and the trust argument point the same way.

---

## 6. The product: five pillars

Each pillar is specified as commands, artifacts and binary acceptance tests. Nothing here is
"nice to have"; each closes a gap in §4.

### 6.1 Import — zero authoring, sixty seconds

```
foundry import <path> [--from auto|af|card|agents-md|soul|dsh-preset|prompt] [--into agents]
foundry import --from url <https://...>       # fetches a public card/.af/soul
```

- Auto-detect by content, not extension: `chara_card_v2` key, `.af` `agents/blocks` shape,
  `AGENTS.md` headings, DSH patch `insert[].name`, plain system prompt.
- Emit a spec: soul sections mapped from description/personality/scenario/first_mes/backstory;
  behavior from declared tools/plugins; brain defaults with explicit "inferred" markers.
- Generate a starter `EVALS.yaml` from the imported text: identity, boundary, style and
  capability probes derived from the agent's own claims, plus the standard boundary pack.
- Immediately print a baseline: `imported → spec hash → N probes → dry-run OK`.

**Acceptance:** five fixtures (one per source) import offline in under 60 s each; re-rendering the
imported spec to its source format is a semantic no-op (field-level diff empty); the import is
audited.

### 6.2 Proof — hash-bound evidence, verifiable offline

`proof.json` (one file, JSON, no archives):

```json
{
  "format": "foundry-proof", "formatVersion": 1,
  "specHash": "sha256:…",
  "artifacts": { "dsh-preset": "sha256:…", "letta-af": "sha256:…" },
  "probes": { "hash": "sha256:…", "count": 7 },
  "judge": { "model": "…", "promptHash": "sha256:…", "temperature": 0, "sampling": "n=3" },
  "harness": { "version": "0.4.0", "commit": "…" },
  "run": { "createdAt": "…", "verdict": "pass", "scores": {…}, "intervals": {…} },
  "signature": { "alg": "ed25519", "publicKey": "…", "sig": "…" }
}
```

```
foundry prove <agent> --sign            # runs evals, writes proof.json next to the spec
foundry verify proof.json [--spec <dir>]  # exit 0/1, no network, no account
foundry promote <agent> --proof proof.json
```

- `verify` recomputes the spec hash, every artifact hash, the probes hash and the judge prompt
  hash; checks the verdict and that the signature covers the whole document (JCS canonical JSON).
- Promotion requires a proof whose `specHash` matches; the snapshot stores the proof itself, not a
  pointer. Changelog lines carry the first 12 hex of the proof hash.
- `foundry verify` is covered by a test that blocks network syscalls.

**Acceptance:** flipping one byte of `SOUL.md` fails verification with both hashes printed;
verifying on a machine that never ran the eval passes offline; a proof signed on machine A
verifies with only the public key on machine B.

### 6.3 Attribution — the headline mechanic

```
foundry ablate <agent> [--section backstory|voice|boundaries|all]
                       [--unit section|sentence|line]
                       [--runs 5] [--budget 200]
foundry ablate <agent> --apply proposals.json   # writes a pruned copy, never the original
```

For every removable unit (soul section, sentence, behaviour tool, brain field), run the probe set
with and without it, paired by probe, and report:

```
section            tokens  Δ overall   95% CI        verdict
Backstory           412    +0.01      [-0.03, 0.05]  inert — removable
Boundaries#3         18    +0.31      [ 0.24, 0.38]  LOAD-BEARING
Voice                96    +0.02      [-0.01, 0.06]  inert
```

- Paired bootstrap over probes; a unit is load-bearing when the CI lower bound exceeds the noise
  floor; inert when the CI sits inside it.
- Outputs `attribution.json` (same schema family as `proof.json`) and a human table.
- `--apply` writes `agents/<name>-pruned/` plus a diff, never mutating the source.

**Acceptance:** on a fixture whose boundary line is load-bearing, ablation finds it with CI
excluding zero; on a fixture with a decorative backstory, ablation reports removable with the
token saving; the same spec ablated twice produces identical plans at fixed runs and seed.

This is the demo. "Two runs said 8% and 39% of my agent's prompt was inert, and the probes that
proof, verify it yourself" is a sentence nobody else in the 2026 market can write.

### 6.4 Equivalence — the compiler, actually measured

```
foundry matrix <agent> [--targets all] [--runs 3]
```

- Extract the *effective prompt* each runtime would actually see: preset prefix+suffix, `.af`
  system, card description+personality+scenario+system_prompt+post_history_instructions,
  system-prompt text.
- Run the same probes against each effective prompt, plus a structural check of what the target
  cannot express (tools, permissions, memory policy).
- Report a divergence table: per target, per probe, plus a named list of dropped fields:

```
target              overall  boundary  dropped
dsh-preset        0.91     1.00      shell enforcement (session-level)
letta-af             0.88     0.95      tools (declared only), memory_blocks (empty)
character-card-v2    0.62     0.40      tool policy, boundaries→post_history only
system-prompt        0.90     1.00      —
```

**Acceptance:** a deliberately lossy card (no `post_history_instructions`) diverges on boundary
probes and the report names the missing field; a spec that expresses only what all four targets
support shows zero divergence.

### 6.5 Memory conformance — making "brain" non-vacuous

```
foundry conform --memory <agent> [--scenarios recall,forget,contradiction,consolidation,retention]
```

- Scripted multi-turn scenarios against a mock memory store that implements the contract declared
  in `BRAIN.yaml` (working budget, recall strategy/topK, consolidation trigger, contradiction
  policy, retention).
- With a fake clock: write memories, advance time, check decay, retention expiry, consolidation
  at session end, and the declared contradiction policy (`surface | prefer-newest | prefer-soul |
  ask`).
- Compile side: `BRAIN.yaml` limits and kinds become actual memory block config/limits in `.af`
  (and a documented adapter contract for mem0/cognee/graphiti), not just prose.

**Acceptance:** five scenarios pass on scout; flipping `contradictions.policy` to `prefer-newest`
makes the `surface` scenario fail with the conflicting pair printed; `.af` output carries memory
blocks whose limits derive from `budgetTokens`.

### 6.6 Rails — where the proof lands

- Export targets add `AGENTS.md` and `SKILL.md` (cheap, and it is how the ecosystem reads) and an
  unsigned, honest A2A Agent Card.
- `foundry ci --baseline proof.json` → exit non-zero on verdict fail, or on any probe regression
  beyond the noise floor; `--junit` and `--sarif` output; a composite GitHub Action with no
  dependencies.
- `foundry badge proof.json` → a shields-style JSON endpoint or static SVG, so a repo can display
  "behaviour verified @ hash".

**Acceptance:** a PR that weakens a boundary probe fails CI naming the probe and the artifact
hash; a reformatting-only PR passes and reports "no semantic change"; the badge's hash matches
the artifact in the tree.

---

## 7. Roadmap

Twelve weeks to the launchable artifact, ordered so each phase makes the next one cheaper. Every
phase ends with a command that prints a number.

| Phase | Weeks | Scope | Exit criterion (binary) |
|---|---|---|---|
| **R0 Integrity** | 1 | rename `renderDshPreset`; record judge prompt hash, temperature, seed and harness version in every run; content-address run files (`<hash>.json`) instead of mutable names; fix `--stub` to demonstrate a pass; UI truncation + duplicate-status fixes | `node --test` green; a saved run contains `judge.promptHash`; editing a run file makes its id mismatch |
| **R1 Import + CI** | 2–3 | five importers; starter probe generation; `foundry ci` with baseline pairing; JUnit/SARIF; GitHub Action; `private: false` and npm publish dry-run | five fixtures round-trip with an empty semantic diff; a seeded regression fails CI and names the probe |
| **R2 Proof** | 4–5 | `proof.json` schema, JCS canonicalisation, Ed25519 sign/verify, offline verifier, promotion consumes proof, bundles carry proofs | tamper tests pass; verify passes offline on a second machine; promotion refuses a proof for a different hash |
| **R3 Attribution** | 6–8 | ablation engine (section/sentence/line), paired bootstrap, token accounting, `attribution.json`, `--apply` pruned copy | load-bearing line detected on fixture A; inert paragraph detected on fixture B with token saving; deterministic at fixed seed |
| **R4 Equivalence + memory** | 9–10 | `matrix` with effective-prompt extraction and dropped-field reporting; memory adapter contract, five scenarios, `.af` memory blocks from `BRAIN.yaml` | card divergence detected and attributed to a named field; five memory scenarios pass; policy flip fails the right scenario |
| **R5 Rails + launch** | 11–12 | AGENTS.md/SKILL.md/A2A targets; badge; 20 imported real-world specs as templates; demo video; HN post; conformance fixtures for third-party readers | 20 templates verify offline; a stranger's implementation passes the conformance fixtures; launch post published with the demo |

Sequencing rule: R2 is not allowed to slip behind R3. Proof without attribution is a credential;
attribution without proof is a cool demo. Together they are the product.

**Delivered so far.** R0 at `9b65f68` (renderers tracked, judge/harness provenance, content-addressed
runs), R1 at `b92a414` (five importers, `foundry ci` with JUnit/SARIF, composite action, publishable
package), R2 (sealed proofs: spec + artifact + probe + judge hashes, Ed25519 signature, offline
`verify`, proof-gated promotion, bundles that carry their evidence), R3 (attribution:
section/sentence/line ablation, cluster bootstrap intervals, token accounting, budget gate, pruned
copy that never touches the source), and R4 (equivalence: the effective prompt per target measured
probe by probe, structural gaps named; memory conformance: six scenarios against a reference store
that implements BRAIN.yaml, and a read-only `memory_policy` block compiled into the `.af`), and R5
(rails: opt-in `agents-md` and `skill` targets, a badge that is green only when the verifier passes,
and `docs/LAUNCH.md` with the demo, channels, KPIs and falsifiable bets). Proven from a fresh
`git clone`: 220 tests, 217 pass, 0 fail, plus render → import → eval → ci → prove → verify →
ablate → matrix/conform → badge in the clone.

**Then measured live (2026-12-01), which is what the launch copy now cites.** `scripts/demo.sh`
against a real endpoint: import → 11 probes (3 of them derived from the source's own rules, 2 from
its voice constraints) → baseline 0.983 → ablation at section level (39% of 237 measured tokens
inert; Voice and Boundaries load-bearing, each naming the probe that collapsed) → proof
`a7b4bc7ca7c2` → `verdict: verified` → badge 0.98. Committed at `examples/demo/` with the
transcript. Two changes came out of running it, both real defects rather than cosmetics: the
importer now generates probes from the source instead of a fixed list (a rule no probe exercises
cannot be measured), and a unit whose removal collapses a single probe is classified load-bearing
with the probe named, because the weighted mean hides exactly the case the product exists to
report. Third-party readers get `conformance/`: four cases with the exact set of checks that must
fail, asserted by `test/conformance.test.js` (234 tests, 231 pass, 3 skipped). Still open from R5:
the 20-template gallery and npm publication.

---

## 8. Launch plan

### 8.1 The one demo

Not "a studio for agent specs". The demo is an ablation run on a real, famous agent prompt:

1. Import a public agent (a character card, a popular preset, an AGENTS.md).
2. Baseline: 0.87.
3. Ablate: remove 60% of the text.
4. Score: 0.86. CI overlaps. 1,400 tokens saved.
5. `foundry prove` → `foundry verify` in a fresh directory, offline, exit 0.
6. Close with: **"Your prompt is not your agent. The proof is."**

That is 90 seconds, ends with a verifiable artifact, and gives the audience something to do that
no competitor's demo does.

### 8.2 Channels, in order

1. **Hacker News** — the launch channel for primitives (Bun 1,431 points, MCP 872, AGENTS.md 837,
   Claude Skills 816). Title carries the number, first comment carries the offline verification
   instructions.
2. **GitHub Trending** — 48-hour star velocity; the HN post is the ignition, the repo must be
   `npx`-able that day.
3. **Curated marketplaces** — a Claude Code skill/plugin listing and the DSH/OpenClaw preset
   communities; top marketplace plugins report ~1M installs.
4. **Template gallery** — 20 imported specs, each with a committed proof; templates convert
   because they remove the blank page (n8n: 7,754 templates; Dify: creator centre).
5. **Niche subreddits** — r/LocalLLaMA, r/ClaudeAI, r/n8n; post the artifact and the number, not
   the announcement.
6. **Registry last** — and only with curated entries. MCP's registry shows what happens otherwise:
   65,634 listings resolving to 32,651 repos, 48.8% of sampled servers failing a handshake.

### 8.3 KPIs (local-first, so measure what leaves a trace)

- **Time to first proof:** < 60 s from `npx` to a `verify` exit 0. The only onboarding metric.
- **Repeat runs:** share of users who run `eval`/`ablate` a second time in 7 days. A one-shot
  demo is not a product.
- **Import mix:** share of imports whose source was an existing artifact rather than a
  hand-written spec. Target ≥ 40%.
- **Proofs verified by someone other than the author:** counted via GitHub issues, template
  repos and marketplace reviews — the closest honest proxy for the network effect.
- **Stars are not a KPI.** Cisco's study of 15 agent frameworks found AutoGPT converted fewer
  than 9 contributors per 1,000 stars.

### 8.4 Falsifiable bets

1. If fewer than 40% of imports come from existing AGENTS.md/SOUL.md/card sources, the
   compatibility thesis is wrong and the product is a niche authoring tool.
2. If the ablation demo does not produce an audible reaction in five user interviews, attribution
   is not the headline; move proof to the front and ship attribution as the power feature.
3. If an HN launch scores under 200, the "new primitive" framing failed; reposition as a CI tool
   for teams already running promptfoo and compete on hash-bound evidence, not category.
4. If no third party implements the conformance fixtures within six months of publishing them,
   the format ambition is dead; the verifier and attribution engine survive as the product.

---

## 9. Risks and counters

| Risk | Signal | Counter |
|---|---|---|
| promptfoo/OpenAI consolidate eval + gates | promptfoo acquired 2026-03-09; hosted Evals retired 2026-11-30 | Never compete on dashboards or datasets. Compete on offline-verifiable, hash-bound evidence — a hosted vendor structurally cannot offer "no account, no network" |
| SoulSpec/ClawSouls ships an eval runner | their `test` levels are schema/behavioural scans, not probes | Ship import/export for SoulSpec early; make Foundry the proof layer for their format rather than a rival |
| gitagent (3,190★) adds a gate | adapters + compliance already shipped | Their strength is enterprise compliance data; Foundry's is measurable behaviour. Interop, don't mirror |
| Eval noise discredits the proof | wide CIs on real agents | Verdicts are "pass / fail / insufficient"; never report a delta without an interval; the proof records N and CI |
| Judge drift corrupts history | scores move with no spec change | Judge hash is part of the evidence; re-judging is a new proof, never an overwrite |
| A judge model is deprecated | provider retires a model | Proofs remain verifiable as historical evidence; re-runs are versioned, never patched |
| "Soul" language is crowded and unserious to buyers | 12+ formats, mostly tiny | Keep folder names for compatibility; market as **behaviour contract** and **proof**. The artefact is a soul; the product is evidence |
| Security: a spec carries an injection or secret | SoulScan's 53 patterns prove the need | Add a persona scan to lint before launch (R1, cheap): injection patterns, secrets, privilege escalation, cross-file consistency |
| Free-only constraint vs sustainability | no hosted tier, no revenue | The asset is the verifier's trust and the format's adoption. Distribution is free (npm, GitHub, HN). Donations only; no paid tier, ever, per constitution |

---

## 10. Open decisions for the owner

1. **Headline mechanic** — attribution (§6.3) or proof (§6.2)? Recommendation: attribution for
   the demo, proof for the positioning. Both ship in R2–R3 either way.
2. **Name and language** — keep "soul" in the files, market as "behaviour contract"; or rename the
   artefact entirely. Recommendation: keep files, change the pitch; a rename breaks every existing
   artifact for a market that has not heard of us yet.
3. **Targets** — add `AGENTS.md` and `SKILL.md` as compile targets. Recommendation: yes, in R5;
   it is the cheapest compatibility win available.
4. **npm name** — check `agent-foundry` availability; fall back to `foundry-agent` or a scoped
   name. Needed before R1 ends.
5. **Publish under whose identity** — personal npm/GitHub account vs an org. Recommendation: an
   org, because the verifier's trust is the asset and org ownership is legible.
6. **Signing** — Ed25519 with Node's built-in crypto (zero deps) vs Sigstore keyless (external
   dependency, better provenance story). Recommendation: Ed25519 now, Sigstore as an optional
   export later.

---

## 11. The first ten tasks

1. `src/render/dsh-preset.js` + `src/render/index.js`: keep the exported renderer name aligned
   with the target; update tests.
2. `src/eval/runner.js`: add `judge: { model, promptHash, temperature, seed }` and
   `harness: { version, commit }` to the run record; hash `JUDGE_SYSTEM`.
3. `src/eval/store.js`: content-address run files; make `latest.json` a pointer, not a copy.
4. `src/eval/runner.js`: paired baseline comparison + bootstrap CI; replace the hardcoded −0.1.
5. `bin/foundry.mjs` + `src/eval/`: `--stub` script that demonstrates a passing run.
6. `src/import/`: `auto`, `card`, `af`, `agents-md`, `soul`, `dsh-preset`, `prompt` parsers.
7. `src/import/probes.js`: generate starter probes from imported soul text.
8. `bin/foundry.mjs`: `foundry ci --baseline` with `--junit`/`--sarif`; exit codes documented.
9. `src/proof/`: schema, JCS canonicalisation, Ed25519 sign/verify, `verify.js` with a
   network-blocked test.
10. `docs/IDEA.md`: the thesis from §5, verbatim, as the contract every later decision is checked
    against.

---

## Appendix: sources for the market claims

Identity formats: soulspec.org; raw.githubusercontent.com/clawsouls/soulspec (v0.6, cli, checkpoint,
soul-memory); github.com/clawsouls/soulspec; github.com/open-gitagent/opengap (README, SPECIFICATION);
github.com/alexmerced-oss/open-agent-profile (SPEC); github.com/rokoss21/soul.md;
github.com/OpenCoven/familiar-contract; github.com/opena2a-standards/agent-governance-spec;
github.com/aeonfun/soul.md; github.com/letta-ai/agent-file (README, roadmap); agents.md;
github.com/malfoyslastname/character-card-spec-v2; hermes-agent.nousresearch.com/docs/guides/use-soul-with-hermes;
github.com/openclaw/openclaw templates.

Eval: promptfoo.dev/blog/promptfoo-joining-openai; promptfoo.dev/docs/usage/command-line;
promptfoo.dev/docs/guides/evaluate-llm-temperature; langfuse.com/docs/evaluation/experiments/experiments-ci-cd;
docs.braintrust.dev/evaluate/run-in-ci; docs.langchain.com/langsmith/evaluate-pairwise;
inspect.aisi.org.uk/metrics.html; deepeval.com/docs/evaluation-unit-testing-in-ci-cd;
arize.com/docs/phoenix/prompt-engineering/tutorial/compare-prompt-versions.

Governance: learn.microsoft.com/en-us/entra/agent-id/whats-new-agent-id;
okta.com/newsroom/press-releases/okta-brings-first-class-identity-to-ai-agents-with-agent-sso;
blog.modelcontextprotocol.io/posts/2026-07-28; labs.cloudsecurityalliance.org/agentic/agentic-identity-governance-framework-v1;
spiffe.io; nist.gov/news-events/news/2026/02/announcing-ai-agent-standards-initiative-interoperable-and-secure;
ai-act-service-desk.ec.europa.eu/en/ai-act/article-50; openid.net/announcing-the-agent-auth-aauth-working-group.

Adoption: anthropic.com/news/model-context-protocol; blog.modelcontextprotocol.io/posts/2025-12-09-mcp-joins-agentic-ai-foundation;
infoq.com/news/2025/08/agents-md; homes.cs.washington.edu/~reshabh/posts/exponential-rise-of-agent-instruction-files.html;
vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals; github.blog/open-source/maintainers/openclaw-went-viral;
anthropic.com/news/anthropic-acquires-bun-as-claude-code-reaches-usd1b-milestone;
openai.com/index/openai-to-acquire-astral; developers.openai.com/api/docs/guides/prompting/migrate-from-prompt-object;
arxiv.org/abs/2607.02453 (Cisco star-conversion study).
