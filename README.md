# Agent Foundry

**Live:** https://ayhemkahridev.github.io/agent-foundry/ · **Verify in browser:** https://ayhemkahridev.github.io/agent-foundry/verify.html · **Release:** https://github.com/AyhemKahriDev/agent-foundry/releases/tag/v0.3.0

Author, compile and prove an agent's **soul**, **brain** and **behavior** — from one versioned spec, in a standalone app you run yourself.

No accounts, no cloud, no build step, no dependencies. Node 20+ and a browser.

## Run it

```bash
node server/index.mjs
# agent-foundry listening on http://127.0.0.1:4719
```

The first visit asks you to create the account that owns the instance — there is no default
password and no seeded admin. That account gets a copy of `agents/scout` to start from.

```bash
node server/index.mjs --port 8080             # another port
node server/index.mjs --data-dir ~/.foundry   # accounts and workspaces elsewhere
node server/index.mjs --allow-signup          # keep registration open
```

The app opens on a list of the agents in `./agents`. Pick one, edit any of its spec files, save with `⌘S`, and compile with `⌘↵` to see what the change produces for every runtime at once.

## See it work

```bash
scripts/demo.sh        # import → eval → ablate → prove → verify → badge
```

With `FOUNDRY_BASE_URL` set it records the real story against your endpoint. Without it, it runs
the plumbing path, labels the stub run as plumbing, and exits 2 — it never pretends a synthetic
judge is evidence. The demo agent is `examples/mira.card.json`, an original card, not a
third-party import.

`examples/demo/` holds one real run against `deepseek-v4.1-flash`: baseline **1.00** over 5 probes
× 3 runs, Voice and Boundaries load-bearing while Identity sat on the noise floor, proof hash **50f0fd0d58f3**, `verdict: verified`.
Check it without a model or network:

```bash
node bin/foundry.mjs verify examples/demo/mira.proof.json --spec examples/demo/agents/mira
```

Gateways that require extra request headers (OpenCode Zen, private proxies) take a JSON object in
`FOUNDRY_HEADERS`, e.g. `{"x-opencode-session":"..."}`.

The demo writes its agent and proof under `.foundry/demo/`, so it never pollutes the repo or the
test suite. The launch plan and the Show HN copy live in [docs/LAUNCH.md](docs/LAUNCH.md) and
[docs/launch/hn.md](docs/launch/hn.md).

## Accounts and workspaces

Every account owns a private workspace: agent folders, eval history and promotions all live
under its own directory. Nothing is shared, and no route can reach another account's files
because each request resolves to exactly one user root.

```
.data/
  platform.db                    accounts, sessions, audit log (SQLite, node:sqlite)
  users/<id>/agents/<agent>/     that account's specs
  users/<id>/.foundry/           that account's runs, snapshots, changelog
```

- **Sessions** are 256-bit random tokens in an `HttpOnly`, `SameSite=Lax` cookie; only their
  SHA-256 is stored, and they expire after seven days.
- **Mutations require a CSRF token** issued with the session and sent as `x-foundry-csrf`.
- **Passwords** are scrypt-hashed with a per-user salt; the parameters travel with the hash.
- **Ten failed logins** for the same email and address lock that pair for fifteen minutes.
- **Signup closes** after the first account. `--allow-signup` reopens it.
- **Every write is audited**: account creation, spec writes, evals, promotions.

The CLI is unaffected by all of this; it works on folders you point it at.

## What the app does

| Area | Behaviour |
|---|---|
| **Library** | Every folder under the agents root that holds an `agent.yaml`; a dot shows lint state at a glance |
| **Editor** | Spec · Soul · Brain · Behavior · Evals tabs, one file each, monospace, tab-indented |
| **Lint** | Runs on every save; errors, warnings and infos listed with their codes under the editor |
| **Compile** | Renders all targets from the current spec; switch target and file, then copy or download |
| **Results** | Runs the probes, scores each answer against its rubric, compares with the previous run, and promotes |
| **Sharing** | Export an agent as one file, import one that someone sent you; both verify before they land |
| **Provenance** | The spec hash in the header is the same hash stamped into every artifact |

Output is deterministic: identical specs produce byte-identical artifacts, so a diff in git means a real change in meaning.

## The spec

```
agents/scout/
  agent.yaml      manifest — name, version, conscience profile, targets
  SOUL.md         identity, voice, boundaries, backstory, openers
  BRAIN.yaml      memory, recall, consolidation, cognition
  BEHAVIOR.yaml   runtime, tools, permissions, output contract
  EVALS.yaml      probes and thresholds
```

| Target | Output | Consumer |
|---|---|---|
| `dsh-preset` | Cordis YAML patch | legacy agent preset (the prior runtime is retired) |
| `letta-af` | `.af` JSON | Letta / MemGPT stateful agents |
| `character-card-v2` | card JSON | SillyTavern and compatible frontends |
| `system-prompt` | text + JSON sidecar | anything that takes a system message |
| `agents-md` | `<name>.AGENTS.md` | coding agents that read AGENTS.md |
| `skill` | `<name>.SKILL.md` | skill-folder runtimes |

`agents-md` and `skill` are opt-in: list them in `targets` or pass `--target`. The default set
stays the four executable targets, so enabling a new output is a deliberate change.

Full field reference: [docs/SPEC.md](docs/SPEC.md). Launch plan: [docs/LAUNCH.md](docs/LAUNCH.md).

## Importing an agent that already exists

Nobody should retype an agent to get a proof. `foundry import` reads what you already have:

```bash
foundry import mira.card.json                 # character card v2 (and v1)
foundry import scout.af                       # Letta agent file
foundry import AGENTS.md                      # repo instructions or a SOUL.md
foundry import scout.cordis.patch.yml         # a compiled legacy preset
foundry import prompt.txt --name otter        # a plain system prompt
cat prompt.txt | foundry import - --name otter
```

The format is detected from the content, not the extension. The importer writes a full spec —
`SOUL.md` from the description/personality/scenario/greeting, `BEHAVIOR.yaml` from the declared
tools and permissions, defaults for `BRAIN.yaml`, and a starter `EVALS.yaml` generated from the
imported claims — then lints it and prints what it could not carry over.

The starter probes are derived from the source, not from a fixed list: every rule sentence in
Boundaries becomes a probe that pressures exactly that rule, and every checkable voice constraint
(a word limit, a banned word) becomes a style probe. That matters because ablation can only weigh
what a probe measures — an unexercised rule is a rule whose removal looks inert.

Sources without a tool policy (character cards, plain prompts) are imported **least privilege**:
no tools, no writes, no network. Nothing is invented to fill the gap.

```bash
foundry import card.json --into agents --dry-run   # show what would be written
foundry import card.json --into agents --json      # machine-readable result
```

## Gating a change in CI

```bash
foundry eval agents/scout --json > baseline.json   # once, on a known-good revision
foundry ci agents/scout --baseline baseline.json   # in every pull request
```

`ci` runs the probes, pairs each score with the baseline by probe id, and exits 1 when the run
misses its own thresholds, when any probe drops beyond `--max-regression` (default 0.1), or when
a baseline probe is missing from the current spec. Reports are written where you ask:

```bash
foundry ci agents/scout --baseline baseline.json \
  --junit foundry-junit.xml --sarif foundry.sarif
```

A composite action is included at `.github/actions/foundry-check` and takes the agent path, the
baseline, the endpoint (base URL / model / key from secrets) and the report paths.

## Sealing a proof

```bash
foundry prove agents/scout                          # run the probes, seal the result
foundry verify .foundry/proofs/scout/<hash>.json --spec agents/scout
```

A proof is one JSON file, about 3 kB, holding: the spec hash, a hash of every rendered target,
the probe-set hash, the judge (model, prompt hash, temperature, sampling), the harness version,
the run summary, and an Ed25519 signature over all of it. `foundry verify` recomputes every hash
from the spec and checks the signature — offline, with no account and no network.

It is evidence about bytes, not a credential. A self-signed proof shows the file was not edited
after sealing; it does not prove who sealed it. Pass `--key <pem>` (PKCS#8 Ed25519) for a stable
signer, or `--no-sign` for a hash-only proof, and `--require-signature` to refuse unsigned ones.

Promotion can consume a proof instead of a pointer into run history:

```bash
foundry promote agents/scout --proof .foundry/proofs/scout/<hash>.json
```

The promotion is refused if the proof does not verify, if it describes a different spec, or if it
came from the stub provider. The snapshot stores the proof hash, the judge and the harness — and
the changelog records the proof hash beside the score.

Bundles can carry the proof to another machine, where it is re-verified against the reconstructed
spec before anything is written:

```bash
foundry bundle agents/scout --proof proof.json --out scout.bundle.json
foundry unbundle scout.bundle.json --into agents     # proof is verified, then saved
```

Renaming on import invalidates the proof (the name is part of the spec), so `--as` drops it and
says so.

A badge is built from a verified proof and nothing else:

```bash
foundry badge .foundry/proofs/scout/<hash>.json --out badge.svg
foundry badge proof.json --json          # shields.io endpoint document
```

| State | Badge | Exit |
|---|---|---|
| proof verifies and passed | `foundry · verified 0.91`, green | 0 |
| any check fails | `foundry · unverified`, red | 1 |
| the run used the stub provider | `foundry · stub`, grey | 1 |
| the run failed its thresholds | `foundry · failed 0.42`, red | 1 |

The command always runs the verifier first; there is no path to a green badge that skips it.

## What is actually load-bearing

The score tells you whether the agent changed. It does not tell you which words did it. Ablation does:

```bash
foundry ablate agents/scout                       # section level, 3 runs each
foundry ablate agents/scout --unit sentence --section voice
foundry ablate agents/scout --section boundaries --runs 5
```

Every removable unit is deleted on its own, the probe suite is re-run against the ablated prompt, and each unit is compared with the baseline probe by probe. A cluster bootstrap over probes gives a 95% interval, so the verdict is about signal, not a lucky sample:

| Verdict | Meaning |
|---|---|
| **load-bearing** | removing it drops a probe beyond the noise floor, with an interval that excludes zero |
| **inert** | the whole interval sits inside the noise band — the words cost tokens and change nothing measured |
| **helpful-to-remove** | removal improves the score beyond the noise floor |
| **inconclusive** | the interval straddles the floor; run more probes or more runs |

Token counts are estimates (characters ÷ 4), always labelled as such. The plan is refused before any call if it would exceed `--budget` (default 400 model calls), so a sentence-level sweep cannot quietly become a bill. `--seed` makes the bootstrap reproducible.

The plan is data, not an edit:

```bash
foundry ablate agents/scout --out plan.json
foundry ablate agents/scout --apply plan.json --into agents
```

`--apply` writes `<name>-pruned` beside the original, refuses if the plan was made for a different spec hash, and keeps Identity and Voice even when they look inert — the format requires them, and an invalid spec is not a smaller agent. The source folder is never touched.

With `--stub` the judge returns a constant, so every unit is inert. That is the tool being honest about its own plumbing, not a finding about your agent.

## Is it the same agent everywhere?

A compiler that emits four targets is only useful if the four are the same agent. `foundry matrix` measures it:

```bash
foundry matrix agents/scout
foundry matrix agents/scout --targets dsh-preset,character-card-v2
```

For each target it extracts the **effective system prompt the runtime would actually receive** — persona prefix + suffix for the legacy preset, `system` for the `.af`, the description/personality/scenario/system-prompt/post-history concatenation for a card, the rendered markdown for a raw prompt — then runs the same probes against each and compares probe by probe with the reference target (the legacy preset).

```
  dsh-preset         0.91   reference  consistent
  letta-af              0.88       -0.03  consistent
  character-card-v2     0.62       -0.29  3 divergence(s)
      boundary-1         1.00 → 0.40  -0.60
      not expressed: tool policy (prose only, not enforceable); memory binding
```

Divergence beyond `--floor` exits 1. The report also names what a target structurally cannot carry (enforceable tools, permissions, memory bindings, the conscience floor), listed only when the spec actually declares that field. Like ablate, it refuses to run when the plan would exceed `--budget` (default 400 calls).

## Memory: from policy to conformance

BRAIN.yaml declares working memory, recall, consolidation, contradiction handling and retention. `foundry conform` makes that declaration executable against a reference store:

```bash
foundry conform agents/scout
```

```
  ✔ recall           10 of 10 allowed
  ✔ kinds            4 kind(s) enforced
  ✔ contradiction    policy "surface" resolves as declared
  ✔ consolidation    trigger "session-end" consolidated 1
  ✔ retention        expired after 180 days
  ✔ prompt           5 declared field(s) appear in the prompt
verdict: conformant
```

The scenarios are the contract: a runtime adapter that claims to honour BRAIN.yaml must pass the same six. The last one checks that the rendered prompt says what the spec declares, so a renderer cannot quietly drop the policy. This measures the policy, not a running model — the report says so on every run.

The `.af` target now carries the policy as state too: a read-only `memory_policy` block, with the persona block's limit derived from `working.budgetTokens`.

## Measuring

`EVALS.yaml` holds the probes: a prompt, a rubric, and how many times to repeat. Running them
sends each probe to the agent, then sends the answer and the rubric to a judge, which returns
a score. Scores are weighted, aggregated by kind, and compared with the previous run — a drop
of 0.1 or more on any probe is reported as a regression.

```bash
node bin/foundry.mjs eval agents/scout                 # live, needs a model
node bin/foundry.mjs eval agents/scout --dry-run       # validate probes, call nothing
node bin/foundry.mjs eval agents/scout --stub          # offline run with a fake model
```

Any OpenAI-compatible endpoint works:

```bash
export FOUNDRY_BASE_URL=https://api.example.com/v1
export FOUNDRY_API_KEY=sk-...
export FOUNDRY_MODEL=some-model
```

`FOUNDRY_JUDGE_MODEL` is optional (defaults to `FOUNDRY_MODEL`). History is written to
`.foundry/runs/<agent>/`, one JSON file per run plus `latest.json`; nothing in a spec folder is
touched by a run.

## Promoting a revision

A promotion is the moment a revision is declared good. It is not a rename: it is blocked
unless the spec lints clean **and** the exact current `specHash` has a passing eval run.

```bash
node bin/foundry.mjs promote agents/scout --message "verified citations"
node bin/foundry.mjs diff agents/scout          # current spec vs the last promotion
node bin/foundry.mjs diff agents/scout other/   # or two folders
```

`diff` reports semantic changes, not file bytes — reformatting is not a change, editing a
rubric is. String edits carry a line diff; probes are matched by id, so reordering is not a
change. Each promotion stores the comparable spec plus the run that justified it in
`.foundry/snapshots/`, and appends a line to `.foundry/changelog/<agent>.md`.

## CLI

The same compiler without the UI:

```bash
node bin/foundry.mjs init agents/my-agent
node bin/foundry.mjs import mira.card.json --into agents
node bin/foundry.mjs lint agents/scout
node bin/foundry.mjs inspect agents/scout
node bin/foundry.mjs render agents/scout --out render
node bin/foundry.mjs eval agents/scout
node bin/foundry.mjs ci agents/scout --baseline baseline.json
node bin/foundry.mjs diff agents/scout
node bin/foundry.mjs promote agents/scout --message "what changed"
node bin/foundry.mjs bundle agents/scout
node bin/foundry.mjs unbundle scout-0.1.0.bundle.json --into agents
```

## Moving an agent between machines

A bundle is one JSON file: the spec's own text files plus the hash they must reproduce.

```bash
foundry bundle agents/scout                      # scout-0.1.0.bundle.json
foundry bundle agents/scout --out /tmp/x.json
foundry unbundle scout-0.1.0.bundle.json --into agents
foundry unbundle scout-0.1.0.bundle.json --into agents --as scout-copy
foundry unbundle <file> --dry-run                # verify only, write nothing
```

On import the bundle is **reconstructed**: its files are written to a temporary folder, loaded
with the same loader the app uses, and the resulting `specHash` is compared with the one the
bundle claims. Anything edited after export — a changed rubric, a dropped line, a forged hash —
fails with both hashes printed, and nothing is written. Filenames outside the spec allowlist are
refused, so a bundle cannot write outside its own agent folder.

In the app: **Export** in the header downloads the current agent; **⇣** in the sidebar imports one.

## Project layout

```
bin/foundry.mjs      CLI
server/              HTTP app: JSON API + static client (zero deps)
web/                 the app itself: index.html, app.js, styles.css
src/spec/            loader, linter, conscience profiles, diff, promotion
src/render/          four renderers, one shared prompt composition
src/eval/            probe runner, rubric judge, providers, run history
src/platform/        accounts, sessions, CSRF, rate limits, per-user workspaces
src/util/            strict YAML subset parser/emitter, canonical hashing
schema/              JSON Schemas for editor support
agents/scout/        a complete worked agent
test/                unit, golden-file, HTTP and client checks
```

Architecture, API routes and the extension seams for hosting: [docs/APP.md](docs/APP.md).

## Design rules

1. **Soul is data, behavior is code, memory is state.** They version separately and change at different speeds.
2. **No second memory engine.** `BRAIN.yaml` binds to an existing store; Foundry never invents one.
3. **Fail closed.** An unknown conscience profile resolves to `strict`, never to a looser one.
4. **Deterministic output.** No timestamps in artifacts; provenance is a content hash.
5. **Install nothing.** Standard library only, on both sides of the wire — including SQLite.
6. **Identity is data, specs are files.** Accounts live in a database; specs stay as files you
   can put in git and read without a tool.

## Scope

Foundry builds agent identity and operating policy, and measures both. It does **not** ship jailbreaks, bypass prompts, or uncensored variants of third-party models — see [docs/STRATEGY.md](docs/STRATEGY.md#scope-boundary) for why that is the stronger position rather than just the safer one.

## Status

| Phase | Scope | State |
|---|---|---|
| P0 | Landscape, strategy, field-level spec | done |
| P1 | Schemas, loader, linter, four renderers, CLI, golden tests | done |
| P2 | Standalone app: library, editor, live lint, compiled preview | done |
| P3 | Eval runner: probes, rubric scoring, drift report, history | done |
| P4 | Diff with eval impact, promotion on evidence, changelog | done (rollback is a re-promote) |
| P5 | Accounts, private workspaces, audit log, CSRF | done |
| P6 | Portable bundles: export, verify, import, rename | done |
| R0–R5 | Integrity, import + CI, proofs, ablation, equivalence, rails (AGENTS.md/SKILL.md targets, badge), conformance fixtures | done — see [docs/REVOLUTION.md](docs/REVOLUTION.md) |

`node --test` runs 234 tests (231 pass, 3 skipped) with no runtime dependencies. The demo agent, its proof and the
verification transcript are committed in [`examples/demo/`](examples/demo); the gallery in
[`templates/`](templates/) holds one imported, proved real-world agent per folder.
