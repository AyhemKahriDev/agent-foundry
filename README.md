# Agent Foundry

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
| `hermes-preset` | Cordis YAML patch | Hermes agent preset |
| `letta-af` | `.af` JSON | Letta / MemGPT stateful agents |
| `character-card-v2` | card JSON | SillyTavern and compatible frontends |
| `system-prompt` | text + JSON sidecar | anything that takes a system message |

Full field reference: [docs/SPEC.md](docs/SPEC.md).

## Importing an agent that already exists

Nobody should retype an agent to get a proof. `foundry import` reads what you already have:

```bash
foundry import mira.card.json                 # character card v2 (and v1)
foundry import scout.af                       # Letta agent file
foundry import AGENTS.md                      # repo instructions or a SOUL.md
foundry import scout.cordis.patch.yml         # a compiled Hermes preset
foundry import prompt.txt --name otter        # a plain system prompt
cat prompt.txt | foundry import - --name otter
```

The format is detected from the content, not the extension. The importer writes a full spec —
`SOUL.md` from the description/personality/scenario/greeting, `BEHAVIOR.yaml` from the declared
tools and permissions, defaults for `BRAIN.yaml`, and a starter `EVALS.yaml` generated from the
imported claims — then lints it and prints what it could not carry over.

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

174 tests, no runtime dependencies: `node --test`.
