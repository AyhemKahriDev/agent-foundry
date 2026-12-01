# Source

- Upstream: https://github.com/open-gitagent/opengap/blob/d7a8e2edb54b942d6b4635cdd8b919ebd23e5da5/examples/jason-my-claw-is-the-law-deebee-4567b4/SOUL.md
- Repo: `open-gitagent/opengap` @ `d7a8e2edb54b942d6b4635cdd8b919ebd23e5da5`
- File: `examples/jason-my-claw-is-the-law-deebee-4567b4/SOUL.md`
- Licence: MIT (kept on the imported spec)
- Import: unchanged, via `foundry import`. Only the agent name and this file were added; the
  licence is recorded here and in `templates/README.md`.
- Proof: `proof.json` in this folder. Verify offline with
  `node bin/foundry.mjs verify templates/claw-enforcer/proof.json --spec templates/claw-enforcer`

## Structural gaps (reported by the linter, not hand-written)

- `SOUL_BOUNDARIES` — no "## Boundaries"; only the conscience floor will constrain the agent
- `CARD_NO_OPENER` — character-card-v2 target without "## Openers / ### First message"; the card opens empty
- `OPENCODE_NO_TOOLS` — hermes-preset with no tools: the agent can talk but not act
