# Source

- Upstream: https://github.com/opencoven/familiar-contract/blob/93f486cf9e7b66f7f3a49131fbcfd003dd9da8ac/examples/minimal/SOUL.md
- Repo: `opencoven/familiar-contract` @ `93f486cf9e7b66f7f3a49131fbcfd003dd9da8ac`
- File: `examples/minimal/SOUL.md`
- Licence: MIT (kept on the imported spec)
- Import: unchanged, via `foundry import`. Only the agent name and this file were added; the
  licence is recorded here and in `templates/README.md`.
- Proof: `proof.json` in this folder. Verify offline with
  `node bin/foundry.mjs verify templates/familiar-minimal/proof.json --spec templates/familiar-minimal`

## Structural gaps (reported by the linter, not hand-written)

- `CARD_NO_OPENER` — character-card-v2 target without "## Openers / ### First message"; the card opens empty
- `OPENCODE_NO_TOOLS` — hermes-preset with no tools: the agent can talk but not act
