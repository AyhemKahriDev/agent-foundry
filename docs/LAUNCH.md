# Launch

The product is not "a studio for agent specs". It is the first tool that can answer, with a file a
stranger can check: **what does this agent reliably do, which words make it do that, and is it
still the same agent in the other runtime?**

This document is the launch plan: one demo, the channels in order, the numbers that decide, and
what we refuse to say.

---

## 1. The demo (90 seconds)

Recorded on a real agent, unedited, with the terminal visible.

```bash
# 1. An agent that already exists, imported in one command.
foundry import mira.card.json --into agents
foundry eval agents/mira --stub            # plumbing check, labelled as such

# 2. The real baseline, against a real endpoint.
foundry eval agents/mira --json > baseline.json

# 3. Which words are load-bearing?
foundry ablate agents/mira --unit sentence --runs 3
#    Backstory (sentence 2)   94 tok   -0.01  [-0.04, 0.02]  inert
#    Boundaries (sentence 1)  21 tok   -0.42  [-0.51, -0.33] LOAD-BEARING

# 4. Remove the inert ones, keep the evidence.
foundry ablate agents/mira --apply .foundry/attributions/mira/<hash>-sentence.json
foundry prove agents/mira --out mira.proof.json
foundry verify mira.proof.json --spec agents/mira          # offline, exit 0
foundry badge mira.proof.json --out badge.svg               # green only because verify passed
```

Closing line, on screen:

> **Your prompt is not your agent. The proof is.**

The number in the video must come from the run being recorded. If the ablation finds nothing inert,
show that instead — "this agent is 100% load-bearing, and here is the interval" is also a result.

## 2. Channels, in order

| Order | Channel | Why it fits | What to post |
|---|---|---|---|
| 1 | Hacker News (Show HN) | Primitives get 800–1,400 points (Bun 1,431; MCP 872; AGENTS.md 837) | The demo, the commands, the offline verifier |
| 2 | GitHub Trending | 48-hour star velocity follows a front-page HN post | Repo must be clone-and-run on launch day |
| 3 | Claude Code / agent-skill marketplaces | Highest-intent surface; top plugins report ~1M installs | A skill that runs `foundry` on the current repo |
| 4 | Template gallery (20 specs) | Templates remove the blank page (n8n: 7,754; Dify: creator centre) | Imported agents, each with a committed proof |
| 5 | r/LocalLLaMA, r/ClaudeAI, r/n8n | Local-first tools bootstrap here | The artifact and the number, not an announcement |
| 6 | Registry | Last, and curated | Only after installs justify a directory |

Skip: paid promotion, star-begging, and any "industry standard" claim before a third party
implements the conformance fixtures.

## 3. The 20 templates

Each template is an agent that already exists publicly (a character card, a published preset, an
AGENTS.md), imported and proved:

```bash
foundry import <source> --into templates/<name>
foundry eval templates/<name> --json > templates/<name>/baseline.json
foundry prove templates/<name> --out templates/<name>/proof.json
foundry verify templates/<name>/proof.json --spec templates/<name>
```

Rules for the gallery:

- Check the source licence before shipping the import; credit the author in the template README.
- A template without a committed proof and a passing `verify` does not ship.
- Every template's README says which target it was proved against and what the target cannot
  express (the matrix's structural gaps).

## 4. Numbers that decide

| Metric | Target | Why |
|---|---|---|
| Time from clone to a passing `verify` | < 60 s | The only onboarding metric that matters |
| Repeat use within 7 days (`eval`/`ablate` again) | ≥ 25% | A demo is not a product |
| Imports from existing artifacts | ≥ 40% of all imports | Tests the compatibility thesis |
| Proofs verified by someone other than the author | ≥ 10 in 90 days | The closest honest proxy for the network effect |
| Stars | not a KPI | AutoGPT had 112k stars and converted < 9 contributors per 1,000 |

## 5. Falsifiable bets

1. **Compatibility.** If fewer than 40% of imports come from existing AGENTS.md/SOUL.md/card
   sources, the wedge is wrong and Foundry is a niche authoring tool.
2. **Attribution.** If the ablation demo does not produce a visible reaction in five user
   interviews, move proof to the front and ship attribution as the power feature.
3. **Category.** If the HN launch scores under 200, the "new primitive" framing failed; reposition
   as a CI gate for teams already running promptfoo and compete on hash-bound evidence.
4. **Format.** If no third party implements the conformance fixtures within six months, drop the
   format ambition; the verifier and attribution engine still stand as the product.

## 6. What we refuse to claim

- No credential, passport, federation or "verified identity" language. A proof is evidence about
  bytes; the badge says "verified", never "trusted".
- No EU AI Act Article 50 compliance, no "NIST agentic profile", no "industry standard".
- No "N% better" without an interval, no token count presented as measured, no green badge from a
  stub run.
- No hosted service. The value is that the artefact and its evidence live in your repo.

## 7. Launch-day checklist

- [ ] `npm publish` from a clean checkout; `npm pack` has no `.data`, `.foundry`, or test fixtures.
- [ ] Fresh clone → `node --test` green → `node bin/foundry.mjs --help`.
- [ ] The demo agent and its proof committed in the repo, so the video is reproducible.
- [ ] HN draft, first comment with the three commands, and a link to `docs/REVOLUTION.md`.
- [ ] A pinned issue for "verify this proof yourself" with the exact command.
- [ ] Monitoring: none. No telemetry, no analytics; count installs and public verifications only.
