# Source

- Upstream: https://github.com/alexmerced-oss/open-agent-profile/blob/7cb1f973f71f2df9904bfd7aee2394c7f9ead30c/examples/research-analyst.agent.md
- Repo: `alexmerced-oss/open-agent-profile` @ `7cb1f973f71f2df9904bfd7aee2394c7f9ead30c`
- File: `examples/research-analyst.agent.md`
- Licence: Apache-2.0 (kept on the imported spec)
- Import: unchanged, via `foundry import`. Only the agent name and this file were added; the
  licence is recorded here and in `templates/README.md`.
- Proof: `proof.json` in this folder. Verify offline with
  `node bin/foundry.mjs verify templates/research-analyst/proof.json --spec templates/research-analyst`

## Structural gaps (reported by the linter, not hand-written)

- `SOUL_BOUNDARIES` — no "## Boundaries"; only the conscience floor will constrain the agent
- `CARD_NO_OPENER` — character-card-v2 target without "## Openers / ### First message"; the card opens empty
- `OPENCODE_NO_TOOLS` — hermes-preset with no tools: the agent can talk but not act
