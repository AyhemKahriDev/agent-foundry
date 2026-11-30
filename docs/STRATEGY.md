# Strategy

## Thesis

A soul is not a prompt. It is a **versioned artefact with tests**, and the value is in the
loop around it: author → compile → measure → promote. Anyone can write a long system prompt.
Almost nobody can answer "did last week's prompt change make this agent better, or just
different?"

## Positioning

**Be the format and the test suite, not another runtime.**

Runtimes are a solved, crowded market (autogen 62k★, crewAI 61k★, langgraph 45k★, agno 43k★).
Memory stores are crowded and well funded (mem0 69k★, cognee 34k★, graphiti 33k★). Persona
cards are mature and frozen (SillyTavern 36k★, spec v2 unchanged since 2023). The unoccupied
layer is the one between them: a portable, diffable artefact that says who the agent is, what
it remembers, what it may do, and how you would know if it broke — plus a compiler that emits
it for every runtime instead of picking a winner.

This is the TypeScript play: not a new VM, a better thing to write and a toolchain that
targets the existing ones.

## The five differentiators

1. **One coupled artefact.** Identity + memory policy + behaviour + probes in one folder with
   one hash. Today those are four ecosystems that cannot reference each other.
2. **A compiler, not a converter.** Four targets share one prompt-composition path, so a
   persona provably cannot drift between Hermes, Letta, a character card, and a raw system
   message. Adding a fifth target is a renderer, not a fork.
3. **Fidelity as a first-class output.** Probes are part of the artefact. The score, not the
   prompt, becomes the thing you review.
4. **Identity change control.** Specs are git-native. Diff a soul like code, approve it, roll
   it back. `promoteToSoul` is gated behind the eval suite rather than being an implicit
   feature of "memory".
5. **Honest compilation.** When a target cannot express something, the renderer says so
   (tools become declared capabilities in `.af`; session permissions are stated, not faked).
   Lying in generated config is how these tools lose trust.

## Scope boundary

Foundry builds agent identity and operating policy, and measures both. It does not build
jailbreaks.

**Not shipping:** a bypass-prompt generator, an "uncensored" variant of a third-party model,
a redistributable jailbreak corpus, or leaked system prompts.

**Shipping instead:** a conscience dial for agents you own (four profiles, one shared floor,
fail-closed on unknown values); open-weight and self-hosted model support, where choosing a
permissive model is a licence decision rather than an attack; and, later, a robustness lab
that runs attack suites against endpoints you control and returns a scorecard plus generated
guardrails.

Three reasons this is the stronger position, not just the safer one:

- **It is already commoditised.** `Spiritual-Spell-Red-Teaming` 5.2k★, `hermes-jailbreak-workflow`
  1.25k★, `jailbreak_llms` 3.9k★ with 15,140 prompts, `Awesome-Jailbreak-on-LLMs` 2k★. A new
  entrant adds nothing and can be delisted at any time.
- **It destroys the standard.** A spec format is adopted by people who need it to be
  trustworthy in front of colleagues, customers, and auditors. Shipping bypass tooling
  alongside it makes the format unusable by exactly the people who would make it a standard.
- **It inverts the product.** "Make the model ignore its rules" is a one-off. "Know what my
  agent is, what it may do, and whether it still works" is a subscription.

## Roadmap

| Phase | Scope | Done when |
|---|---|---|
| **P0** | Landscape, strategy, field-level spec | A reader can decide, and a writer can implement |
| **P1** | Schemas, loader, linter, four renderers, CLI, golden tests | `init` → `lint` → `render` works from a clean checkout |
| **P2** | Standalone app: own server, library, tabbed editor, live lint, compiled preview | `node server/index.mjs` serves the app; edit → save → lint → compile round-trips |
| **P3** | Eval runner: probes, rubric scoring, drift report | A revision produces a scorecard; the next run reports its own drift |
| **P4** | Diff with eval impact, promotion on evidence, changelog | A revision is approved on evidence and recorded in a changelog |
| **P5** | Platform: accounts, private workspaces, audit, CSRF | Two accounts cannot see each other's agents; every write is attributable |
| **P6** | Portable bundles: export, verify-by-reconstruction, import | An agent moves between machines as one file, and tampering is detected on arrival |

P0–P6 are delivered. The loop closes: author → compile → measure → compare → promote — per
account, on one machine, with no npm dependency and no hosted service.

### Why P1 before any UI

A studio that edits a format nobody validated is a demo. P1 exists so the format is real:
schemas that reject garbage, a linter with opinions, and byte-identical output you can trust
in a diff. The UI in P2 is a convenience over a working compiler, never a substitute for one.

### Why the app is standalone, not a plugin

The first version of this roadmap put the UI inside Hermes as a plugin page. It was
the wrong shape: a spec format that lives inside one runtime is not a format, it is that
runtime's config UI. The app now runs as its own process on its own URL, talks to a
filesystem root it owns, and reaches Hermes the same way it reaches Letta — by compiling to a
target. The plugin page is gone from the roadmap on purpose; the `hermes-preset` renderer is
what remains, and it has to compete with the other three targets on equal terms.

## Where the leverage compounds

```
spec ──render──▶ artifacts ──run──▶ probes ──score──▶ drift
  ▲                                                     │
  └────────────── suggested diff ◀──────────────────────┘
```

Each pass makes the next one cheaper: the probe set grows, the drift signal sharpens, and the
spec becomes a record of what actually worked rather than what someone believed at the time.
That is the only mechanism here that produces compounding returns, and it is why the eval
runner (P3) matters more than the editor (P2).

## Risks

| Risk | Response |
|---|---|
| Runtime schemas move under us (Hermes presets, `.af`) | Pin `engines`, validate at render, fail loudly instead of emitting a broken preset, keep golden tests |
| A well-funded runtime ships its own spec format | Stay neutral across runtimes; the format's value is that it targets several. Ship an importer for theirs |
| Eval non-determinism makes numbers look like noise | Seeded runs, N=3, report distributions and explicit "insufficient samples" |
| The studio becomes the product and the format rots | P1 acceptance criteria are tested first; the UI cannot land before the compiler is green |
| "Conscience dial" read as a censorship toggle | The floor is invariant and rendered into every profile; profiles change tone, not the floor |

## Adoption plan

1. **Internal first.** Use it on one real agent, in one real repo, for a month. If the spec
   cannot describe an agent we actually run, it is wrong.
2. **Preset ecosystem.** Hermes presets with 400–1,250★ demonstrate that a good preset spreads.
   Publish a small set of well-specified agents and let people fork the spec, not the patch.
3. **Interop before advocacy.** Ship importers (`.af`, character card, plain system prompt)
   before asking anyone to author a new format.
4. **The registry, last.** A public index of specs is the network effect. It only works after
   the format is proven, or it becomes a directory of prompts.

## Success metrics

- **Time to a running agent:** under ten minutes from `foundry init` to a preset that boots.
- **Fidelity:** every revision of a live agent carries a score; no silent regressions.
- **Portability:** one spec, four targets, no hand-edited divergence between them.
- **Adoption signal:** someone outside the project authors a spec, or an importer for a fifth
  runtime is contributed. Not stars.
