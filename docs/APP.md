# App architecture

One process, two halves: a JSON API over a folder of specs, and a static client that talks to it. No bundler, no framework, no database, no dependencies.

```
browser ──HTTP──▶ server/index.mjs ──▶ server/app.mjs (routing, auth)
                                          ├─▶ src/platform (accounts, sessions, workspaces)
                                          ├─▶ server/store.mjs ──▶ src/spec (load, lint, diff)
                                          │                    └─▶ src/render (4 targets)
                                          │                    └─▶ src/eval (runs, drift)
                                          └─▶ web/ (static files)
```

Each request resolves a session to a user, and that user to a store rooted at their own
workspace. Handlers never see another account's paths.

## Process model

| File | Responsibility |
|---|---|
| `server/index.mjs` | Flags (`--port`, `--host`, `--root`), listen, startup errors |
| `server/app.mjs` | Routing table, auth gate, JSON body parsing, static files, error mapping |
| `src/platform/` | Accounts, sessions, CSRF, rate limits, per-user workspace layout |
| `server/store.mjs` | The only thing that touches disk: list, read, write, create, render |
| `web/app.js` | Client: hash routing, state, rendering, keybindings |

The server binds `127.0.0.1` by default and has no telemetry, accounts or outbound calls.

## API

| Method | Path | Auth | Returns |
|---|---|---|---|
| `GET` | `/api/health` | — | `{ok, users, node}` |
| `GET` | `/api/auth/status` | — | `{setup, allowSignup, user, csrf}` |
| `POST` | `/api/auth/register` | — | `201` + session cookie (closed after the first account) |
| `POST` | `/api/auth/login` | — | `200` + session cookie, or `401` / `429` |
| `POST` | `/api/auth/logout` | session | clears the cookie |
| `GET` | `/api/account` | session | user, workspace paths, recent audit |
| `GET` | `/api/eval/config` | session | provider configuration |

Everything below requires a session and, for mutations, the CSRF header.

| Method | Path | Returns |
|---|---|---|
| `GET` | `/api/agents` | `{agents: [{name, title, version, hash, lint, probes, …}]}` |
| `POST` | `/api/agents` | `201` with the new agent, from `{name, title?, description?}` |
| `GET` | `/api/agents/:name` | Full agent: summary, path, `files` (contents), `messages` (lint) |
| `PUT` | `/api/agents/:name/files/:file` | Writes one spec file from `{content}`, returns the re-read agent |
| `POST` | `/api/agents/:name/render` | `{targets: [{target, files, notes}]}` from `{targets?}` |
| `GET` | `/api/agents/:name/render/:target` | The first file of that target as a download |
| `GET` | `/api/eval/config` | Whether a model is configured, and which (never the key) |
| `GET` | `/api/agents/:name/runs` | Run history, the latest run, and drift against the previous one |
| `POST` | `/api/agents/:name/eval` | Runs the probes from `{runs?, dryRun?}` and stores the result |
| `GET` | `/api/agents/:name/bundle` | The agent as a downloadable bundle file |
| `POST` | `/api/agents/import` | Imports `{bundle, as?, force?}`; `409` on a name clash, `422` on a bad bundle |
| `GET` | `/api/agents/:name/diff` | Changes since the last promotion, plus eval impact |
| `POST` | `/api/agents/:name/promote` | Records the current revision from `{message?, force?}`; `409` when blocked |
| `GET` | `/api/agents/:name/promotions` | Promotion history and the changelog |

Status codes: `400` invalid name/file/body, `401` no session, `403` CSRF or closed signup,
`404` unknown agent or route, `405` wrong method, `409` duplicate agent, `413` oversized body,
`422` spec that cannot be loaded (YAML or schema error), `429` too many login attempts.

## Accounts, sessions and tenancy

```
POST /api/auth/*  ──▶ src/platform ──▶ .data/platform.db   (users, sessions, audit, attempts)
                                        .data/users/<id>/   (agents, .foundry)
```

| Concern | Implementation |
|---|---|
| Password | scrypt (N=16384, r=8, p=1), per-user salt, parameters stored with the hash in `scrypt$N$r$p$salt$hash` |
| Session | 32 random bytes, base64url, 7-day expiry; only `sha256(token)` is stored |
| Cookie | `foundry_session`, `HttpOnly`, `SameSite=Lax`, `Path=/` |
| CSRF | random per session, returned by `/api/auth/status`, required as `x-foundry-csrf` on any mutation |
| Signup | closed once an account exists, unless the server was started with `--allow-signup` |
| Rate limit | 10 failed logins per email+address per 15 minutes, counted in SQLite |
| Audit | `users`/`sessions`/`audit`/`attempts` tables; every spec write, eval and promotion is recorded |

Design notes:

- **Identity in SQLite, specs on disk.** Specs are source artefacts: people diff them, grep them
  and commit them. Run history and accounts are records: they belong in a table.
- **One store per user.** `storeFor(userId)` is memoised, and its root comes from the session,
  never from the request body. Path traversal has nowhere to land.
- **First account owns the instance.** No default credentials, no seeded admin, no way to
  register before the owner exists — the same shape as a self-hosted tool that expects one team.

## Store contract

`createStore({agentsRoot})` returns five methods. Swapping the filesystem for a database means implementing these five and nothing else:

| Method | Contract |
|---|---|
| `list()` | Summaries; a broken agent appears as `{name, broken: true}` rather than failing the list |
| `read(name)` | Everything the editor needs, including file contents and lint messages |
| `writeFile(name, file, content)` | Atomic (`tmp` + `rename`), allowlisted filenames, re-reads after write |
| `create({name, title, description})` | Scaffolds from `blankAgent` and refuses existing names |
| `render(name, targets)` | Pure compile; never writes to the agents root |

The render path is read-only by design: compiling an agent cannot mutate a spec.

## Eval pipeline

```
spec.evals.probes ──▶ agent chat ──▶ answer ──▶ judge chat ──▶ {"score": 0..1}
                        │                                        │
                        └────────── × runs per probe ────────────┘
                                                                 │
                          weighted mean per probe ──▶ kind means ──▶ thresholds
                                                                 │
                                            compare with previous run ──▶ drift
```

| File | Responsibility |
|---|---|
| `src/eval/runner.js` | Runs probes, scores, aggregates, decides pass/fail, computes drift. Pure: writes nothing |
| `src/eval/judge.js` | Judge system prompt, judge prompt construction, tolerant JSON parsing |
| `src/eval/provider.js` | OpenAI-compatible provider and a deterministic stub, behind one `chat()` call |
| `src/eval/store.js` | Run history on disk: one JSON per run, plus `latest.json` |
| `src/eval/config.js` | Environment → provider config; the API key never leaves the server |

Design notes worth keeping:

- **The runner is pure.** It returns a run object; persisting is `runAndSave`'s job. That is what
  makes the whole pipeline testable offline, with the stub provider, at full speed.
- **An unparsable judge is an error, not a zero.** A judge that returns prose is a broken judge;
  averaging it in as `0.0` would silently make agents look worse over time.
- **A threshold for a kind with no probes fails.** Silence is not a pass.
- **Drift is a comparison, not a status.** The store keeps history so the caller can see both
  sides; `computeDrift` reports per-probe deltas and the regressions at `-0.1` or worse.

## Promotion

```
lint clean ─┐
            ├─▶ promote ─▶ .foundry/snapshots/<agent>/<version>__<hash8>.json
passing run ┘                 └─▶ .foundry/changelog/<agent>.md
                                       │
                          diff (current vs latest snapshot) ─▶ changes + eval impact
```

A promotion stores the *comparable* spec (manifest, soul, brain, behavior, evals, targets,
conscience id) and the run that justified it. It is gated twice: lint errors block it, and a
promotion requires a passing run whose `specHash` equals the current one — so "promote" can
never mean "ship something nobody measured". `force` exists for bootstrapping and is recorded
as `forced: true` in the snapshot.

Rollback is a re-promote: check out the older spec, run the eval, promote again. The snapshot
history stays linear and readable, and the changelog is the audit trail.

## Bundles

```
agents/scout/ ──export──▶ scout-0.1.0.bundle.json ──verify──▶ reconstruct ──▶ specHash match ──▶ write
```

| Part | Meaning |
|---|---|
| `format` / `formatVersion` | `agent-foundry-bundle` / `1`; a mismatch is refused, never guessed |
| `specHash` | the hash the files must reproduce |
| `agent` | name, title, version, licence, description — for display and conflict messages |
| `files` | the spec's text files only, keys restricted to the spec allowlist |

Verification is by **reconstruction**, not by trusting a checksum: the files are written to a
temporary directory, loaded by `src/spec/load.js`, and the resulting hash compared with the
bundle's claim. That catches edits, truncation and loader-incompatible bundles in one step, and
it means the bundle cannot smuggle in fields the format does not model.

Import refuses to overwrite an existing agent (`409`). `as` imports beside it and rewrites the
manifest's `name:`, so the copy lints clean on arrival. `force` overwrites. Nothing is written
until verification passes.

## Renderer contract

A renderer is `(spec) => { files: {filename: string}, notes?: string[] }`. It is pure and deterministic, and `src/render/index.js` collects the results. Adding a runtime means adding one file and one entry in `RENDERERS`; the prompt composition in `src/render/shared.js` is shared so a persona cannot drift between targets.

## Security posture

What is in place:

- Binds `127.0.0.1` by default; every `/api` route except the auth endpoints needs a session.
- Passwords are scrypt-hashed; sessions are stored as hashes; cookies are `HttpOnly` and `SameSite=Lax`.
- Mutations require a per-session CSRF token; failed logins are rate limited.
- Agents are scoped to the session's own workspace; names are validated and every resolved path
  is re-checked against that workspace root.
- Writes are restricted to a fixed allowlist of spec filenames; anything else is `400`.
- Request bodies are capped at 1 MB, spec files at 512 kB.
- Static serving resolves against the web root and refuses to escape it.
- The client renders spec text through `textContent`/`textarea.value`, and API text through `esc()`.

What is still missing before this should face the public internet:

1. **TLS** — terminate it in front (Caddy, nginx) or set `Secure` on the cookie; the app speaks plain HTTP.
2. **Session revocation UI** and an account recovery path; today a forgotten password means deleting a row.
3. **Per-user render limits** — eval runs call out to a model and cost money; there is no quota.
4. **Backups** — `.data/` holds the only copy of accounts; specs are yours, but the database is not in git.
5. **Multi-process safety** — the session cache is per process; SQLite is configured for WAL and a busy timeout, but the app assumes one process.

## Seams for the platform phase

The design keeps four things separate so the hosted version is a shell, not a rewrite:

| Seam | Today | Platform |
|---|---|---|
| Identity | none | accounts, sessions, per-user or per-team agent roots |
| Storage | filesystem | same five-method store over Postgres/S3 |
| Compute | in-process render | queued jobs for render and evals, with progress events |
| Sharing | none | spec bundles → a registry with import by hash |

The hash is the join key for all of it: artifacts, evals, and shares all reference `specHash`, so "which version of this agent produced this output" is answerable without a version table.

## Testing

`node --test` runs 156 checks across these layers:

| File | Covers |
|---|---|
| `test/yaml.test.js` | Parser/emitter round-trip, subset limits, error line numbers |
| `test/spec.test.js` | Loading, defaults, soul parsing, hashing, conscience fallback |
| `test/lint.test.js` | Every error and warning code, plus a clean scaffold |
| `test/render.test.js` | Golden files, determinism, target semantics, permission compilation |
| `test/schema.test.js` | JSON Schemas stay in sync with the code's enums |
| `test/server.test.js` | Real HTTP app on an ephemeral port: CRUD, boundary, status codes |
| `test/auth.test.js` | Password hashing, sessions, CSRF, rate limits, signup policy, tenancy isolation |
| `test/web.test.js` | Client parses, every action is handled, sinks are text not markup |
| `test/eval.test.js` | Judge parsing, aggregation, thresholds, drift, run store, CLI eval paths |
| `test/diff.test.js` | Semantic diff, probe matching by id, line diffs, previews |
| `test/promote.test.js` | Promotion gates, snapshots, changelog, the full eval→promote→diff loop |
| `test/bundle.test.js` | Export shape, tamper detection, hostile filenames, conflicts, rename, CLI |
| `test/integration.test.js` | Emitted Hermes packages exist in the installed checkout (skipped off-machine) |
