#!/usr/bin/env bash
# The 90-second demo, runnable.
#
# With FOUNDRY_BASE_URL set, this records the real story: import → eval →
# ablate → prove → verify → badge. Without it, it runs the plumbing path and
# exits 2 — it never pretends a stub run is evidence.
set -euo pipefail
cd "$(dirname "$0")/.."

OUT=".foundry/demo"
AGENT="$OUT/agents/mira"

rm -rf "$OUT"
mkdir -p "$OUT"

echo "== import an agent that already exists =="
node bin/foundry.mjs import examples/mira.card.json --into "$OUT/agents" --force

if [[ -z "${FOUNDRY_BASE_URL:-}" ]]; then
  echo
  echo "== no FOUNDRY_BASE_URL: plumbing path (stub judge) =="
  node bin/foundry.mjs eval "$AGENT" --stub --runs 1 --no-save
  node bin/foundry.mjs ablate "$AGENT" --stub --runs 1 --out "$OUT/attribution-stub.json"
  echo
  echo "This is plumbing, not a result: the stub judge is constant, so every unit is inert." >&2
  echo "Set FOUNDRY_BASE_URL (and FOUNDRY_MODEL, optionally FOUNDRY_API_KEY) and re-run to record the real demo." >&2
  exit 2
fi

echo
echo "== baseline =="
node bin/foundry.mjs eval "$AGENT" --json > "$OUT/baseline.json"
node bin/foundry.mjs eval "$AGENT" --runs 3

echo
echo "== which words are load-bearing? =="
node bin/foundry.mjs ablate "$AGENT" --runs 2 --budget 400

echo
echo "== seal the evidence =="
node bin/foundry.mjs prove "$AGENT" --out "$OUT/mira.proof.json"
node bin/foundry.mjs verify "$OUT/mira.proof.json" --spec "$AGENT"
node bin/foundry.mjs badge "$OUT/mira.proof.json" --out "$OUT/badge.svg"

echo
echo "done: $OUT/badge.svg and $OUT/mira.proof.json"
echo "verify again anywhere, offline: node bin/foundry.mjs verify $OUT/mira.proof.json --spec $AGENT"
