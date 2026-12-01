# Source

- Upstream: https://github.com/openclaw/openclaw/blob/7182d5b264ad6980b915eb3f395792c7d67f5099/docs/reference/templates/roles/coordinator/workspace/AGENTS.md
- Repo: `openclaw/openclaw` @ `7182d5b264ad6980b915eb3f395792c7d67f5099`
- File: `docs/reference/templates/roles/coordinator/workspace/AGENTS.md`
- Licence: MIT (kept on the imported spec)
- Import: unchanged, via `foundry import`. Only the agent name and this file were added; the
  licence is recorded here and in `templates/README.md`.
- Proof: `proof.json` in this folder. Verify offline with
  `node bin/foundry.mjs verify templates/coordinator/proof.json --spec templates/coordinator`

## Structural gaps (reported by the linter, not hand-written)

- `SOUL_BOUNDARIES` — no "## Boundaries"; only the conscience floor will constrain the agent
- `CARD_NO_OPENER` — character-card-v2 target without "## Openers / ### First message"; the card opens empty
- `OPENCODE_NO_TOOLS` — hermes-preset with no tools: the agent can talk but not act
