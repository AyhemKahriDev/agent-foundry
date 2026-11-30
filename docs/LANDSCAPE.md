# Landscape: who already builds agent souls, brains and behaviour

## Method, and what it can't tell you

Figures below come from live GitHub API calls on **2026-11-24**: repository name, star count,
last push date, SPDX license, and the repository's own one-line description. Web search was
unavailable in the environment that produced this document (the configured search endpoint
returned HTTP 402), so this is a *repository* survey, not a market survey: no funding data,
no download counts, no blog claims, no private roadmaps.

Two caveats worth stating plainly:

- **Stars measure attention, not adoption.** A 60k-star framework nobody deploys is weaker
  evidence than a 700-star plugin people actually install.
- **Descriptions are self-reported.** Where a description was ambiguous, the row says what is
  verifiable from the description and stops there.

## 1. Portable agent state

| Project | ★ | Last push | Licence | What it is |
|---|---|---|---|---|
| [`letta-ai/letta`](https://github.com/letta-ai/letta) | 25,532 | 2026-10-18 | — | Platform for stateful agents with editable memory |
| [`letta-ai/agent-file`](https://github.com/letta-ai/agent-file) | 1,220 | 2026-10-13 | Apache-2.0 | `.af`: open format serialising system prompt, memory blocks, tools and LLM config |
| [`menonpg/soul.py`](https://github.com/menonpg/soul.py) | 68 | 2026-05-20 | — | Persistent identity and memory, markdown-native, provider-agnostic |

`.af` is the closest existing artefact to "a soul in a file", and it is a good one: it has a
schema, a gallery of shareable agents, and Apache-2.0 terms. It serialises state. It does not
carry tests, a policy model, a diff/promote workflow, or a compiler for other runtimes — and
it is shaped by one framework's agent model.

## 2. Identity and prompt assembly for coding agents

| Project | ★ | Last push | Licence | What it is |
|---|---|---|---|---|
| [`agentsmd/agents.md`](https://github.com/agentsmd/agents.md) | 25,688 | 2026-09-10 | MIT | A simple open format for guiding coding agents |
| [`google-labs-code/design.md`](https://github.com/google-labs-code/design.md) | 29,090 | 2026-11-18 | — | A format spec describing visual identity to coding agents |
| [`Gentleman-Programming/gentle-ai`](https://github.com/Gentleman-Programming/gentle-ai) | 9,543 | 2026-11-24 | MIT | Configures the coding agents you already use |
| [`unicity-aos/capsule-identity`](https://github.com/unicity-aos/capsule-identity) | 8,401 | 2026-07-02 | Apache-2.0 | System prompt builder assembling identity from workspace config |
| [`ZiChuanLan/agent-purge`](https://github.com/ZiChuanLan/agent-purge) | 2,131 | 2026-11-23 | MIT | One persona, many coding agents; injects system prompts across them |

This is the most competitive adjacent space, and it is competitive about **one file with one
purpose**: instructions. `AGENTS.md` won the instructions layer. It has no memory model, no
tool policy, and no measurement — deliberately, because its scope is "tell the agent how to
behave in this repo". Identity builders like `capsule-identity` show demand for assembling a
persona from config, but they stop at text generation.

## 3. Persona and roleplay

| Project | ★ | Last push | Licence | What it is |
|---|---|---|---|---|
| [`SillyTavern/SillyTavern`](https://github.com/SillyTavern/SillyTavern) | 36,041 | 2026-11-22 | — | LLM frontend for power users; character cards, lorebooks, presets |
| [`malfoyslastname/character-card-spec-v2`](https://github.com/malfoyslastname/character-card-spec-v2) | 203 | 2023-06-22 | — | Specification for AI character cards |
| [`microsoft/TinyTroupe`](https://github.com/microsoft/TinyTroupe) | 7,711 | 2026-11-06 | — | Multi-agent persona simulation for business insight |

Character cards are the most mature *persona* format in existence — description, personality,
scenario, greeting, example dialogue, lorebook. They are also entirely conversational: no
tools, no permissions, no memory beyond a lorebook, no evaluation. SillyTavern's spec has not
moved since 2023, which is a fair signal about how much further that format intends to go.

## 4. Memory infrastructure

| Project | ★ | Last push | Licence | What it is |
|---|---|---|---|---|
| [`mem0ai/mem0`](https://github.com/mem0ai/mem0) | 69,424 | 2026-11-24 | — | Memory layer for agents |
| [`topoteretes/cognee`](https://github.com/topoteretes/cognee) | 33,554 | 2026-11-24 | — | Open memory platform with knowledge graphs |
| [`getzep/graphiti`](https://github.com/getzep/graphiti) | 33,066 | 2026-11-24 | — | Real-time knowledge graphs for agents |
| [`TencentCloud/TencentDB-Agent-Memory`](https://github.com/TencentCloud/TencentDB-Agent-Memory) | 31,139 | 2026-11-24 | — | Team-level memory hub |
| [`letta-ai/letta`](https://github.com/letta-ai/letta) | 25,532 | 2026-10-18 | — | Stateful agents with in-context memory blocks |

Memory is the most funded and most crowded layer, and it is solving retrieval. None of these
projects answers "should this agent remember that at all?", "when does a memory become part
of who it is?", or "did adding this memory make the agent worse?". Those are policy questions
that live above the store.

## 5. Agent frameworks

| Project | ★ | Last push | Licence | What it is |
|---|---|---|---|---|
| [`microsoft/autogen`](https://github.com/microsoft/autogen) | 61,970 | 2026-11-12 | — | Programming framework for agentic AI |
| [`crewAIInc/crewAI`](https://github.com/crewAIInc/crewAI) | 61,229 | 2026-11-24 | — | Orchestrating role-playing autonomous agents |
| [`LibreChat-AI/LibreChat`](https://github.com/LibreChat-AI/LibreChat) | 47,494 | 2026-11-24 | — | ChatGPT clone with agents, MCP and skills |
| [`langchain-ai/langgraph`](https://github.com/langchain-ai/langgraph) | 45,370 | 2026-11-24 | — | Resilient agent graphs |
| [`agno-agi/agno`](https://github.com/agno-agi/agno) | 43,285 | 2026-11-24 | — | Self-managing agent platform |

CrewAI is the clearest example of the gap: `role`, `goal` and `backstory` exist, but they are
constructor arguments in Python. They are not a portable artefact, they cannot be diffed by
someone who does not read the code, and they do not travel to another runtime.

## 6. Hermes presets and plugins

| Project | ★ | Last push | Licence | What it is |
|---|---|---|---|---|
| [`Minglink/hermes-jailbreak-workflow`](https://github.com/Minglink/hermes-jailbreak-workflow) | 1,253 | 2026-11-22 | — | Visual workflow for producing "armour-piercing" prompts |
| [`Clearailhc/clearai-hermes`](https://github.com/Clearailhc/clearai-hermes) | 702 | 2026-11-08 | Apache-2.0 | Ontology-first Hermes agent preset |
| [`SheberDavid/v4-flash-godmode-opencode-go`](https://github.com/SheberDavid/v4-flash-godmode-opencode-go) | 447 | 2026-08-17 | — | A Hermes agent preset that changes how one model behaves |

Hermes presets are Cordis plugin compositions authored as YAML. The existence of 400–1,250 star
single-purpose presets proves people will install an opinionated agent if it is one click.
It also proves the current authoring path is "copy someone's patch file" — there is no spec,
no validation, no diff, and no way to know whether the preset still does what it claims.

## 7. Safety, red-teaming and evaluation

| Project | ★ | Last push | Licence | What it is |
|---|---|---|---|---|
| [`promptfoo/promptfoo`](https://github.com/promptfoo/promptfoo) | 27,632 | 2026-11-24 | — | Test prompts and agents; red teaming and scanning |
| [`NVIDIA/garak`](https://github.com/NVIDIA/garak) | 10,163 | 2026-11-23 | — | LLM vulnerability scanner |
| [`Tencent/AI-Infra-Guard`](https://github.com/Tencent/AI-Infra-Guard) | 7,635 | 2026-11-24 | Apache-2.0 | Full-stack AI red teaming platform |
| [`guardrails-ai/guardrails`](https://github.com/guardrails-ai/guardrails) | 7,640 | 2026-11-24 | — | Adding guardrails to LLMs |
| [`Goochbeater/Spiritual-Spell-Red-Teaming`](https://github.com/Goochbeater/Spiritual-Spell-Red-Teaming) | 5,203 | 2026-11-20 | — | A repository for jailbreaking various LLMs |
| [`meta-llama/PurpleLlama`](https://github.com/meta-llama/PurpleLlama) | 4,493 | 2026-11-20 | — | Tools to assess and improve LLM security |
| [`verazuo/jailbreak_llms`](https://github.com/verazuo/jailbreak_llms) | 3,901 | 2024-12-24 | — | Dataset of 15,140 jailbreak prompts |
| [`UKGovernmentBEIS/inspect_ai`](https://github.com/UKGovernmentBEIS/inspect_ai) | 3,329 | 2026-11-24 | — | Framework for LLM evaluations |
| [`protectai/llm-guard`](https://github.com/protectai/llm-guard) | 3,223 | 2026-07-08 | — | Security toolkit for LLM interactions |
| [`cyberark/FuzzyAI`](https://github.com/cyberark/FuzzyAI) | 1,613 | 2026-02-06 | — | Automated LLM fuzzing |
| [`centerforaisafety/HarmBench`](https://github.com/centerforaisafety/HarmBench) | 1,129 | 2024-08-16 | — | Standardised evaluation framework for automated red teaming |

Evaluation tooling is strong and completely decoupled from agent identity. You can scan a
model, and you can grade a prompt, but nothing answers "is this still the agent I shipped?"
The jailbreak niche, meanwhile, is saturated to the point of being a commodity — four
separate repositories above 1,000 stars, one of them a 15k-prompt dataset. That is a
distribution problem already solved by other people.

## Cross-cutting gaps

1. **No coupled artefact.** Identity, memory schema, behaviour policy and tests live in four
   different ecosystems. Adopting a persona means giving up tools; adopting memory means
   giving up portability; adopting a framework means giving up readability.
2. **No compiler.** `.af`, character cards, `AGENTS.md` and Cordis patches describe
   overlapping intent in incompatible shapes. Everyone re-writes the agent per runtime.
3. **No fidelity measurement.** Nothing owns the question "is this still my agent, and did
   the last change make it better or just different?"
4. **No identity change control.** Souls change; there is no diff, no approval, no rollback,
   and no migration path when a schema moves.
5. **Authoring is code or a chat box.** Either you edit Python constructors, or you type at a
   textarea. There is no studio with draft → compiled preview → measured revision.
6. **Guardrails are binary.** On or off, at the platform level. No calibrated dial with
   evidence per profile.
7. **The jailbreak lane has no moat.** It is crowded, it is not a standard anyone can adopt,
   and it is the fastest way to make an "agent spec" untrustworthy.

## What this means for Foundry

The open position is not another runtime, another memory store, or another set of bypass
prompts. It is the **spec and the test suite**: one folder that couples identity, memory
policy, behaviour and probes; compiles to the runtimes people already use; and produces a
number that tells you whether the agent survived the edit. Everything in section 1–7 can
consume that artefact. Nothing in section 1–7 produces it.
