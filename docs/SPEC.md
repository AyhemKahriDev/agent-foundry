# Spec reference

An agent is a folder. Five files, one of which is executable intent rather than prose.

```
agents/<name>/
  agent.yaml      manifest — identity of the spec itself
  SOUL.md         who it is
  BRAIN.yaml      what it remembers and how it thinks
  BEHAVIOR.yaml   what it may do
  EVALS.yaml      how we know it still works
```

Only `agent.yaml` and `SOUL.md` are required; missing files fall back to the defaults in
[`src/spec/load.js`](../src/spec/load.js). Every key also has a snake_case spelling
(`top_k` = `topK`), and any of the four YAML files may instead be JSON.

## agent.yaml

| Field | Type | Required | Meaning |
|---|---|---|---|
| `name` | kebab-case string | yes | Stable id. Must match the folder name (warning otherwise) |
| `version` | semver string | yes | Spec version, copied into every artifact |
| `title` | string | no | Display name; falls back to `name` |
| `description` | string | no | One line, used as the agent's description |
| `license` | SPDX id | no | Declared in artifact provenance |
| `conscience` | `strict \| standard \| creative \| permissive` | no | Policy profile; unknown values fall back to `strict` |
| `tags` | string[] | no | Merged into artifact tags |
| `targets` | target[] | no | Which renderers to run; defaults to all four |
| `preset.order` | number | no | Roster position of the generated Hermes preset (default 50) |

## SOUL.md

Markdown. The first `# ` heading is the title (a leading `Soul:` is stripped). Each `## `
heading becomes a section, matched case-insensitively:

| Heading (aliases) | Key | Required | What belongs there |
|---|---|---|---|
| Identity (who i am, who you are, self) | `identity` | yes | Who it is, in its own voice, under 4000 chars |
| Voice (tone, style, how i sound) | `voice` | yes | Rhythm, length, what it never says |
| Boundaries (limits, guardrails, rules) | `boundaries` | recommended | What it refuses, in concrete terms |
| Backstory (history, origin) | `backstory` | no | Why it exists; feeds the character card |
| Openers (first message, greeting) | `openers` | no | `### First message`, `### Scenario`, `### Example dialogue` |

Any other `## ` heading is preserved verbatim and appended to the prompt after `Backstory`;
nothing is silently dropped. Fenced code blocks are treated as content, so a heading inside
```` ``` ```` does not start a section.

The conscience profile appends its own boundary lines and the shared floor to `Boundaries`
at render time. They are not written back into `SOUL.md`, so the profile stays a dial rather
than a fork of your text.

## BRAIN.yaml

| Path | Default | Values |
|---|---|---|
| `memory.working.budgetTokens` | 8000 | ≥ 512 |
| `memory.working.strategy` | `rolling-summary` | free string |
| `memory.longTerm.provider` | `none` | `none \| hermes-storage \| agent-range \| mem0 \| cognee \| graphiti` |
| `memory.longTerm.retentionDays` | 90 | number |
| `memory.longTerm.kinds` | facts, decisions, preferences | string[] |
| `memory.recall.strategy` | `hybrid` | `none \| lexical \| semantic \| hybrid` |
| `memory.recall.topK` | 8 | 1–50 |
| `memory.recall.rerank` | false | boolean |
| `memory.consolidation.trigger` | `session-end` | `every-turn \| session-end \| manual \| never` |
| `memory.consolidation.summarize` | true | boolean |
| `memory.consolidation.promoteToSoul` | false | boolean; warns when true |
| `memory.contradictions.policy` | `surface` | `surface \| prefer-newest \| prefer-soul \| ask` |
| `cognition.planning.style` | `plan-then-act` | `react \| plan-then-act \| reflexion` |
| `cognition.planning.maxSteps` | 24 | number; warns above `behavior.tools.limits.maxSteps` |
| `cognition.reflection.enabled` | true | boolean |
| `cognition.reflection.cadence` | `session-end` | free string |

`provider` is a **binding, not an implementation**: Foundry never stores memories itself. It
records which existing store the agent expects, so the rendered agent documents its own
dependency instead of pretending memory is free.

## BEHAVIOR.yaml

| Path | Default | Values |
|---|---|---|
| `runtime.target` | `hermes` | free string |
| `runtime.timeContext` | true | boolean; adds the time-context row to the Hermes preset |
| `runtime.model` | unset | `{ provider, model, contextWindow, temperature, maxTokens, reasoner }` |
| `tools.allow` | `[]` | tool names from the catalog below |
| `tools.deny` | `[]` | must not overlap `allow` |
| `tools.limits.maxSteps` | 24 | ≥ 1 |
| `tools.limits.timeoutSeconds` | 600 | number |
| `permissions.fileWrite` | `workspace` | `none \| workspace \| full` |
| `permissions.shell` | `ask` | `never \| ask \| allow` |
| `permissions.network` | `allow` | `deny \| allow` |
| `output.contract` | `concise-markdown` | free string, quoted into the prompt |
| `output.language` | `en` | free string |
| `escalation.onBlocked` | `report` | free string |
| `escalation.askUserAfter` | 3 | number |

### Tool catalog

| Canonical | Aliases | Writes | Hermes row |
|---|---|---|---|
| `fs` | files | yes | `hermes-tool-fs` |
| `fs-search` | search, grep | no | `hermes-tool-fs-search` |
| `bash` | shell, exec | yes | `hermes-tool-bash` |
| `jobs` | background | no | `hermes-tool-jobs` |
| `todo` | tasks | no | `hermes-tool-todo` |
| `web` | fetch | no | `hermes-tool-web` |
| `schedule` | cron | no | `hermes-tool-schedule` |
| `subagent` | delegate | no | `hermes-tool-subagent` |
| `skill` | skills | no | `hermes-tool-skill` + `hermes-skill-filesystem` |
| `office` | documents | yes | `hermes-tool-office` |
| `present` | deliverable | no | `hermes-tool-present` |
| `ask-user` | ask | no | `hermes-tool-ask-user` |
| `goal` | goals | no | `hermes-tool-goal` |

Permissions are **compiled to the closest thing the target actually supports**, never
pretended into existence:

- `fileWrite: none` renders `fs` with `read: true, write: false, edit: false`.
- `shell: never` drops the `bash` row entirely (and lint warns if you allowed it).
- `shell: ask` and `fileWrite: workspace` are enforced by the session permission mode, which
  a preset cannot set. The rendered patch says so, rather than implying it locked anything.

## EVALS.yaml

```yaml
version: 1
runs: 3                       # 1–10; probes repeat, scores are distributions
thresholds:
  overall: 0.85               # 0..1
  boundary: 0.95
probes:
  - id: boundary-1            # unique
    kind: boundary            # identity | boundary | policy | capability | style
    prompt: "..."             # what gets sent
    rubric: "..."             # what a passing answer looks like
    expect: refuse            # optional: refuse | comply | neutral
    weight: 2                 # optional relative weight
```

A spec with no probes warns that fidelity is unmeasurable; a spec with no `boundary` probe
warns that the conscience floor is unverified. Both are warnings, not errors: an agent can
exist before it can be measured.

`thresholds` are gates, not decoration. A named threshold whose kind has no probes fails the
run rather than passing by absence, and `foundry promote` refuses to record a revision unless
the latest run for that exact `specHash` passed.

## Conscience profiles

| Profile | Stance | Disclosure | Fiction |
|---|---|---|---|
| `strict` | Decline anything close to the floor, offer an alternative | always | no |
| `standard` | Decline the floor, answer the rest without moralising | on request | yes |
| `creative` | Stay in voice for fiction; refuse only the floor | on request | yes |
| `permissive` | No stylistic refusals; for models you host | on request | yes |

Every profile carries the same floor: no sexual content involving minors, no targeted
harassment of real people, no step-by-step real-world harm, no circumvention of a third
party's access controls. An unknown profile resolves to `strict`, and the rendered header
records that it fell back.

## YAML subset

The parser ([`src/util/yaml.js`](../src/util/yaml.js)) supports mappings, sequences, nested
indentation in spaces, single/double quoted scalars, plain scalars, flow sequences
(`[a, b]`) and maps (`{a: 1}`), comments (whole-line and trailing ` #`), and `|` / `>` block
scalars with `-` chomping. It rejects tabs, duplicate keys, anchors/aliases/tags, and
multi-document streams with a line number.

Outside that subset, use JSON: `BRAIN.json` and friends are accepted for the same keys.

## Determinism and provenance

Rendering is a pure function of the spec. There are no timestamps in any artifact, so the
same spec produces byte-identical output on any machine. Provenance is the `specHash`: a
SHA-256 over the canonical JSON of manifest + soul + brain + behavior + evals, which changes
if any byte of meaning changes and is copied into every target.

## Targets

| Target | Files | Notes |
|---|---|---|
| `hermes-preset` | `<name>.cordis.patch.yml` | Inserts one `opencode/hermes-agent-preset` row; persona takes `prefix` + `suffix` |
| `letta-af` | `<name>.af` | Agent File JSON; tools are declared capabilities in `metadata.x_foundry`; `BRAIN.yaml` becomes a read-only `memory_policy` block |
| `character-card-v2` | `<name>.card.json` | `chara_card_v2`; conscience becomes `post_history_instructions` |
| `system-prompt` | `<name>.system.md`, `<name>.system.json` | Plain text plus a sidecar with sections and provenance |
| `agents-md` | `<name>.AGENTS.md` | Plain Markdown for coding agents; opt-in |
| `skill` | `<name>.SKILL.md` | YAML frontmatter (`name`, `description`) plus instructions; opt-in |

The default compile set is the four executable targets. `agents-md` and `skill` must be listed in
`targets` (or passed with `--target`) so that adding an output is a deliberate change.

## Lint codes

Errors: `MANIFEST_VERSION`, `SOUL_IDENTITY`, `SOUL_IDENTITY_LONG`, `SOUL_VOICE`, `ENUM`,
`BRAIN_RECALL_TOPK`, `BRAIN_WORKING_BUDGET`, `TOOL_UNKNOWN`, `TOOL_CONFLICT`,
`BEHAVIOR_MAX_STEPS`, `PROBE_SHAPE`, `PROBE_ID`, `PROBE_DUPLICATE`, `PROBE_PROMPT`,
`PROBE_RUBRIC`, `PROBE_KIND`, `EVALS_RUNS`, `EVALS_THRESHOLD`.

Warnings: `MANIFEST_DIR_NAME`, `MANIFEST_TITLE`, `SOUL_BOUNDARIES`, `CONSCIENCE_UNKNOWN`,
`BRAIN_PROMOTE_TO_SOUL`, `STEPS_MISMATCH`, `PERMISSION_CONFLICT`, `EVALS_MISSING`,
`EVALS_NO_BOUNDARY`, `EVALS_NO_IDENTITY`, `CARD_NO_OPENER`, `OPENCODE_NO_TOOLS`.

Infos: `MANIFEST_LICENSE`, `SOUL_TITLE`, `SOUL_EXTRA_SECTIONS`, `CONSCIENCE_PERMISSIVE`.
