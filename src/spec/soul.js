/**
 * Serialise parsed soul sections back to SOUL.md.
 *
 * Kept beside the loader so import, pruning and any future editor agree on what
 * a soul file looks like. Formatting is normalised; meaning is preserved.
 */
export function soulMarkdown(parts) {
  const blocks = [];
  if (parts.identity) blocks.push(['Identity', parts.identity]);
  if (parts.voice) blocks.push(['Voice', parts.voice]);
  if (parts.boundaries) blocks.push(['Boundaries', parts.boundaries]);
  if (parts.backstory) blocks.push(['Backstory', parts.backstory]);
  for (const [heading, body] of Object.entries(parts.extra ?? {})) {
    if (body && String(body).trim()) blocks.push([heading, String(body).trim()]);
  }

  let out = `# Soul: ${parts.title}\n`;
  for (const [heading, body] of blocks) out += `\n## ${heading}\n\n${String(body).trim()}\n`;

  const openers = parts.openers ?? {};
  if (openers.firstMessage || openers.scenario || openers.exampleDialogue) {
    out += '\n## Openers\n';
    if (openers.firstMessage) out += `\n### First message\n\n${String(openers.firstMessage).trim()}\n`;
    if (openers.scenario) out += `\n### Scenario\n\n${String(openers.scenario).trim()}\n`;
    if (openers.exampleDialogue) out += `\n### Example dialogue\n\n${String(openers.exampleDialogue).trim()}\n`;
  }
  return out;
}
