# Source

- Upstream: https://github.com/letta-ai/letta/blob/8816d3a8516893bfdc0fa14bfb1235226012e295/AGENTS.md
- Repo: `letta-ai/letta` @ `8816d3a8516893bfdc0fa14bfb1235226012e295`
- File: `AGENTS.md`
- Licence: Apache-2.0 (kept on the imported spec)
- Import: unchanged, via `foundry import`. Only the agent name and this file were added; the
  licence is recorded here and in `templates/README.md`.
- Proof: `proof.json` in this folder. Verify offline with
  `node bin/foundry.mjs verify templates/letta-repo-agent/proof.json --spec templates/letta-repo-agent`

## Structural gaps (reported by the linter, not hand-written)

- `SOUL_BOUNDARIES` — no "## Boundaries"; only the conscience floor will constrain the agent
- `CARD_NO_OPENER` — character-card-v2 target without "## Openers / ### First message"; the card opens empty
- `OPENCODE_NO_TOOLS` — hermes-preset with no tools: the agent can talk but not act
