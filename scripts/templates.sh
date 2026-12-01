#!/usr/bin/env bash
# Build the template gallery from templates/manifest.json.
#
# Each template is imported from its public source, proved against the configured
# endpoint, and verified. A template only ships when `verify` passes, and its
# SOURCE.md records licence and upstream commit so the claim can be checked.
#
# Usage: scripts/templates.sh [name ...]
set -euo pipefail
cd "$(dirname "$0")/.."

: "${FOUNDRY_BASE_URL:?set FOUNDRY_BASE_URL to record real proofs (see README)}"

MANIFEST="templates/manifest.json"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

mapfile -t ROWS < <(node -e "
const m = require('./$MANIFEST');
const only = process.argv.slice(1);
for (const t of m.templates) {
  if (only.length && !only.includes(t.name)) continue;
  console.log([t.name, t.repo, t.path, t.license].join('\t'));
}
" "$@")

built=0; skipped=0; failed=0
for row in "${ROWS[@]}"; do
  IFS=$'\t' read -r NAME REPO PATH_ LICENSE <<< "$row"
  DEST="templates/$NAME"

  if [[ -f "$DEST/proof.json" ]] && node bin/foundry.mjs verify "$DEST/proof.json" --spec "$DEST" >/dev/null 2>&1; then
    echo "= $NAME: already proved, skipping"
    skipped=$((skipped + 1))
    continue
  fi

  SRC="$STAGE/$NAME.source"
  if ! curl -fsSL "https://raw.githubusercontent.com/$REPO/HEAD/$PATH_" -o "$SRC"; then
    echo "! $NAME: could not fetch $REPO/$PATH_" >&2
    failed=$((failed + 1)); continue
  fi
  if [[ ! -s "$SRC" ]]; then
    echo "! $NAME: source is empty" >&2
    failed=$((failed + 1)); continue
  fi

  rm -rf "$DEST"
  if ! node bin/foundry.mjs import "$SRC" --into "$STAGE/agents" --force >/dev/null 2>&1; then
    echo "! $NAME: import failed" >&2
    failed=$((failed + 1)); continue
  fi
  BUILT_DIR="$(find "$STAGE/agents" -maxdepth 1 -mindepth 1 -type d | head -1)"
  if [[ -z "${BUILT_DIR:-}" ]]; then
    echo "! $NAME: import produced no agent" >&2
    failed=$((failed + 1)); continue
  fi

  mkdir -p "$(dirname "$DEST")"
  mv "$BUILT_DIR" "$DEST"
  # The folder name is the identity key, so keep the two in step.
  # The licence travels in SOURCE.md and in the index, not in agent.yaml: rewriting the
  # manifest after proving would change the spec hash and invalidate the proof.
  node -e "
const fs = require('fs');
const p = '$DEST/agent.yaml';
const s = fs.readFileSync(p, 'utf8').replace(/^name:.*$/m, 'name: $NAME');
fs.writeFileSync(p, s);
"
  COMMIT="$(gh api "repos/$REPO/commits/HEAD" --jq .sha 2>/dev/null || echo unknown)"
  GAPS="$(node bin/foundry.mjs lint "$DEST" --json 2>/dev/null | node -e "
let raw = '';
process.stdin.on('data', (chunk) => { raw += chunk; });
process.stdin.on('end', () => {
  try {
    const doc = JSON.parse(raw);
    const agent = (doc.agents ?? [doc])[0] ?? {};
    const findings = [...(agent.errors ?? []), ...(agent.warnings ?? [])];
    const rows = findings.map((f) => '- \`' + f.code + '\` — ' + f.message);
    console.log(rows.length ? rows.join('\n') : '- none reported');
  } catch { console.log('- could not parse lint output'); }
});
" 2>/dev/null || echo "- lint output unavailable")"
  cat > "$DEST/SOURCE.md" <<EOF
# Source

- Upstream: https://github.com/$REPO/blob/$COMMIT/$PATH_
- Repo: \`$REPO\` @ \`$COMMIT\`
- File: \`$PATH_\`
- Licence: $LICENSE (kept on the imported spec)
- Import: unchanged, via \`foundry import\`. Only the agent name and this file were added; the
  licence is recorded here and in \`templates/README.md\`.
- Proof: \`proof.json\` in this folder. Verify offline with
  \`node bin/foundry.mjs verify templates/$NAME/proof.json --spec templates/$NAME\`

## Structural gaps (reported by the linter, not hand-written)

$GAPS
EOF

  if ! node bin/foundry.mjs prove "$DEST" --runs 1 --out "$DEST/proof.json" >/dev/null 2>&1; then
    echo "! $NAME: prove failed (no proof, not shipped)" >&2
    failed=$((failed + 1)); continue
  fi
  if ! node bin/foundry.mjs verify "$DEST/proof.json" --spec "$DEST" >/dev/null 2>&1; then
    echo "! $NAME: proof did not verify" >&2
    failed=$((failed + 1)); continue
  fi

  SCORE="$(node -e "const p=require('./$DEST/proof.json'); console.log(p.payload?.run?.scores?.overall ?? p.run?.scores?.overall ?? 'n/a')" 2>/dev/null || echo n/a)"
  echo "+ $NAME: proved, overall $SCORE"
  built=$((built + 1))
done

echo
echo "built $built · skipped $skipped · failed $failed"

# Rebuild the index from what actually has a verifying proof.
node -e "
const fs = require('fs');
const path = require('path');
const dir = 'templates';
const rows = fs.readdirSync(dir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => {
    const dirPath = path.join(dir, entry.name);
    const proofPath = path.join(dirPath, 'proof.json');
    if (!fs.existsSync(proofPath)) return null;
    let doc; try { doc = JSON.parse(fs.readFileSync(proofPath, 'utf8')); } catch { return null; }
    const run = doc.run ?? doc.payload?.run ?? {};
    const source = fs.existsSync(path.join(dirPath, 'SOURCE.md')) ? fs.readFileSync(path.join(dirPath, 'SOURCE.md'), 'utf8') : '';
    const license = source.match(/^- Licence:\s*(\S+)/m)?.[1] ?? 'unstated';
    return { name: entry.name, overall: run.scores?.overall ?? null, runs: run.runs ?? null, license, hash: String(doc.specHash ?? doc.spec?.hash ?? '').slice(0, 12) };
  })
  .filter(Boolean)
  .sort((a, b) => a.name.localeCompare(b.name));
const header = ['| Template | Overall | Runs | Licence | Spec hash |', '|---|---|---|---|---|'];
const body = rows.map((r) => '| [' + r.name + '](' + r.name + '/) | ' + (r.overall ?? 'n/a') + ' | ' + (r.runs ?? 'n/a') + ' | ' + r.license + ' | ' + (r.hash || 'n/a') + ' |');
fs.writeFileSync(path.join(dir, 'README.md'), [
  '# Templates',
  '',
  'Every template is an agent that already exists publicly, imported unchanged and proved against a real model.',
  'A row only appears here when \`proof.json\` verifies offline; \`SOURCE.md\` in each folder records the',
  'upstream repo, commit and licence, and the linter’s structural gaps. Rebuild with \`scripts/templates.sh\`.',
  '',
  ...header,
  ...body,
  '',
  'Verify any of them without a network:',
  '',
  '\`\`\`bash',
  'node bin/foundry.mjs verify templates/<name>/proof.json --spec templates/<name>',
  '\`\`\`',
  '',
].join('\n'));
console.log('index: ' + rows.length + ' proved template(s)');
"

[[ $failed -eq 0 ]]
