/**
 * Strict YAML subset used by Agent Foundry spec files.
 *
 * Supported: mappings, sequences, nested indentation (spaces only), single and
 * double quoted scalars, plain scalars, flow sequences/maps, comments, and
 * literal (`|`) / folded (`>`) block scalars with `-` and `+` chomping.
 *
 * Deliberately unsupported: anchors, aliases, tags, multi-document streams,
 * complex keys, and tabs. Anything outside the subset raises a YamlError with
 * a line number instead of being guessed at.
 */

export class YamlError extends Error {
  constructor(message, line) {
    super(line ? `line ${line}: ${message}` : message);
    this.name = 'YamlError';
    this.line = line;
  }
}

const RE_SEQ_ITEM = /^-(\s|$)/;
const RE_KEY = /^([^:#]+?)\s*:(?:\s+(.*))?$/;
const RE_BLOCK_SCALAR = /^([|>])([+-]?)$/;

const indentOf = (text) => {
  const match = /^ */.exec(text);
  return match ? match[0].length : 0;
};

const isBlankOrComment = (text) => text.trim() === '' || /^\s*#/.test(text);

export function parseYaml(source, options = {}) {
  const name = options.name ?? 'yaml';
  const lines = String(source)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((text, index) => ({ text, no: index + 1 }));
  let pos = 0;

  const fail = (message, lineNo) => {
    const line = lineNo ?? lines[Math.min(pos, lines.length - 1)]?.no;
    throw new YamlError(`${name}: ${message}`, line);
  };

  const skipTrivia = () => {
    while (pos < lines.length && isBlankOrComment(lines[pos].text)) pos += 1;
  };

  const assertNoTabs = (text, no) => {
    if (text.includes('\t')) fail('tabs are not allowed for indentation', no);
  };

  function parseBlock(indent) {
    skipTrivia();
    if (pos >= lines.length) return null;
    const line = lines[pos];
    const current = indentOf(line.text);
    if (current < indent) return null;
    if (current > indent) fail('unexpected indentation', line.no);
    if (RE_SEQ_ITEM.test(line.text.slice(current))) return parseSequence(current);
    return parseMapping(current);
  }

  function parseSequence(indent) {
    const result = [];
    for (;;) {
      skipTrivia();
      if (pos >= lines.length) break;
      const line = lines[pos];
      const current = indentOf(line.text);
      if (current < indent) break;
      if (current > indent) fail('unexpected indentation in sequence', line.no);
      const body = line.text.slice(current);
      if (!RE_SEQ_ITEM.test(body)) break;

      const after = body.replace(/^-\s?/, '');
      if (after === '') {
        pos += 1;
        skipTrivia();
        if (pos < lines.length && indentOf(lines[pos].text) > indent) {
          result.push(parseBlock(indentOf(lines[pos].text)));
        } else {
          result.push(null);
        }
      } else if (looksLikeKey(after)) {
        // `- key: value` becomes a mapping whose first line starts two columns in.
        lines[pos] = { text: ' '.repeat(indent + 2) + after, no: line.no };
        result.push(parseMapping(indent + 2));
      } else {
        pos += 1;
        result.push(parseScalar(after, line.no));
      }
    }
    return result;
  }

  function parseMapping(indent) {
    const result = {};
    for (;;) {
      skipTrivia();
      if (pos >= lines.length) break;
      const line = lines[pos];
      assertNoTabs(line.text, line.no);
      const current = indentOf(line.text);
      if (current < indent) break;
      if (current > indent) fail('unexpected indentation in mapping', line.no);
      const body = line.text.slice(current);
      if (RE_SEQ_ITEM.test(body)) break;

      const match = RE_KEY.exec(body);
      if (!match) fail(`expected "key: value", got "${body.trim()}"`, line.no);
      const key = unquoteKey(match[1].trim(), line.no, fail);
      if (Object.prototype.hasOwnProperty.call(result, key)) {
        fail(`duplicate key "${key}"`, line.no);
      }
      const valueText = (match[2] ?? '').trim();
      pos += 1;

      if (valueText === '') {
        skipTrivia();
        if (pos < lines.length && indentOf(lines[pos].text) > indent) {
          result[key] = parseBlock(indentOf(lines[pos].text));
        } else {
          result[key] = null;
        }
      } else if (RE_BLOCK_SCALAR.test(valueText)) {
        result[key] = parseBlockScalar(RE_BLOCK_SCALAR.exec(valueText), indent);
      } else {
        result[key] = parseScalar(valueText, line.no);
      }
    }
    return result;
  }

  function parseBlockScalar(header, parentIndent) {
    const style = header[1];
    const chomp = header[2];
    const collected = [];
    let blockIndent = null;
    while (pos < lines.length) {
      const text = lines[pos].text;
      if (text.trim() === '') {
        collected.push('');
        pos += 1;
        continue;
      }
      const current = indentOf(text);
      if (current <= parentIndent) break;
      if (blockIndent === null) blockIndent = current;
      collected.push(' '.repeat(Math.max(0, current - blockIndent)) + text.slice(current));
      pos += 1;
    }
    while (collected.length && collected[collected.length - 1] === '') collected.pop();

    const value = style === '|' ? collected.join('\n') : fold(collected);
    // `+` keeps trailing blank lines, which we already dropped; both it and the
    // default clip form therefore end with exactly one newline.
    return chomp === '-' ? value : `${value}\n`;
  }

  skipTrivia();
  if (pos >= lines.length) return null;
  const value = parseBlock(indentOf(lines[pos].text));
  skipTrivia();
  if (pos < lines.length) {
    fail(`trailing content after document: "${lines[pos].text.trim()}"`);
  }
  return value;
}

function looksLikeKey(text) {
  return RE_KEY.test(text) && !/^[|>]/.test(text);
}

function fold(collected) {
  const out = [];
  let run = [];
  const flush = () => {
    if (run.length) {
      out.push(run.join(' '));
      run = [];
    }
  };
  for (const line of collected) {
    if (line === '') {
      flush();
      out.push('');
    } else {
      run.push(line);
    }
  }
  flush();
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
}

function unquoteKey(raw, lineNo, fail) {
  if (raw.startsWith('"') || raw.startsWith("'")) {
    const value = parseQuoted(raw, lineNo, fail);
    if (typeof value !== 'string') fail('unquoted keys must be plain strings', lineNo);
    return value;
  }
  if (/[[\]{}|>&*!%@`]/.test(raw)) fail(`unsupported key "${raw}"`, lineNo);
  return raw;
}

export function parseScalar(text, lineNo) {
  let raw = text.trim();
  if (raw === '') return null;
  const first = raw[0];
  if (first !== '"' && first !== "'" && first !== '[' && first !== '{') {
    // An unquoted ` #` starts a trailing comment, as in YAML proper.
    const comment = raw.search(/\s#/);
    if (comment !== -1) raw = raw.slice(0, comment).trimEnd();
    if (raw === '') return null;
  }
  if (first === '"' || first === "'") return parseQuoted(raw, lineNo);
  if (raw === '~' || /^null$/i.test(raw)) return null;
  if (/^(true|yes|on)$/i.test(raw)) return true;
  if (/^(false|no|off)$/i.test(raw)) return false;
  if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(raw)) return Number(raw);
  if (first === '[') return parseFlowSequence(raw, lineNo);
  if (first === '{') return parseFlowMapping(raw, lineNo);
  if (/^[|>]/.test(raw)) throw new YamlError('block scalar not allowed inline', lineNo);
  if (/^[&*!%@`]/.test(raw)) throw new YamlError(`unsupported YAML feature "${first}"`, lineNo);
  return raw;
}

function parseQuoted(raw, lineNo) {
  const quote = raw[0];
  if (quote === "'") {
    if (!raw.endsWith("'") || raw.length < 2) throw new YamlError('unterminated string', lineNo);
    return raw.slice(1, -1).replace(/''/g, "'");
  }
  if (!raw.endsWith('"') || raw.length < 2) throw new YamlError('unterminated string', lineNo);
  try {
    return JSON.parse(raw);
  } catch {
    const body = raw.slice(1, -1);
    return body.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
}

function splitFlow(body, lineNo) {
  const parts = [];
  let current = '';
  let quote = null;
  let depth = 0;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quote) {
      current += ch;
      if (ch === '\\' && quote === '"') {
        i += 1;
        current += body[i] ?? '';
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '[' || ch === '{') depth += 1;
    if (ch === ']' || ch === '}') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (quote) throw new YamlError('unterminated string in flow collection', lineNo);
  if (current.trim() !== '') parts.push(current.trim());
  return parts;
}

function parseFlowSequence(raw, lineNo) {
  if (!raw.endsWith(']')) throw new YamlError('unterminated flow sequence', lineNo);
  return splitFlow(raw.slice(1, -1), lineNo).map((part) => parseScalar(part, lineNo));
}

function parseFlowMapping(raw, lineNo) {
  if (!raw.endsWith('}')) throw new YamlError('unterminated flow mapping', lineNo);
  const out = {};
  for (const part of splitFlow(raw.slice(1, -1), lineNo)) {
    const index = part.indexOf(':');
    if (index === -1) throw new YamlError(`flow mapping entry "${part}" has no ":"`, lineNo);
    const key = part.slice(0, index).trim().replace(/^["']|["']$/g, '');
    out[key] = parseScalar(part.slice(index + 1).trim(), lineNo);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Emitter                                                             */
/* ------------------------------------------------------------------ */

export function stringifyYaml(value) {
  const lines = emitNode(value, 0, true);
  return `${lines.join('\n')}\n`;
}

function emitNode(value, indent, root = false) {
  const pad = ' '.repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${pad}[]`];
    const out = [];
    for (const item of value) {
      if (isPlainObject(item)) {
        const entries = Object.entries(item);
        if (entries.length === 0) {
          out.push(`${pad}- {}`);
          continue;
        }
        const [firstKey, firstValue] = entries[0];
        if (typeof firstValue === 'string' && firstValue.includes('\n')) {
          out.push(`${pad}- ${emitKey(firstKey)}: ${blockHeader(firstValue)}`);
          out.push(...emitBlockBody(firstValue, indent + 4));
          out.push(...emitMappingTail(entries.slice(1), indent + 2));
        } else if (isScalar(firstValue)) {
          out.push(`${pad}- ${emitKey(firstKey)}: ${emitScalar(firstValue)}`);
          out.push(...emitMappingTail(entries.slice(1), indent + 2));
        } else if (isEmptyCollection(firstValue)) {
          out.push(`${pad}- ${emitKey(firstKey)}: ${Array.isArray(firstValue) ? '[]' : '{}'}`);
          out.push(...emitMappingTail(entries.slice(1), indent + 2));
        } else {
          out.push(`${pad}- ${emitKey(firstKey)}:`);
          out.push(...emitChild(firstValue, indent + 4));
          out.push(...emitMappingTail(entries.slice(1), indent + 2));
        }
      } else if (Array.isArray(item)) {
        out.push(`${pad}-`);
        out.push(...emitNode(item, indent + 2));
      } else {
        out.push(`${pad}- ${emitScalar(item)}`);
      }
    }
    return out;
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) return [`${pad}{}`];
    return emitMappingTail(entries, indent);
  }
  return [`${pad}${emitScalar(value)}`];
}

function emitMappingTail(entries, indent) {
  const pad = ' '.repeat(indent);
  const out = [];
  for (const [key, value] of entries) {
    const name = emitKey(key);
    if (typeof value === 'string' && value.includes('\n')) {
      out.push(`${pad}${name}: ${blockHeader(value)}`);
      out.push(...emitBlockBody(value, indent + 2));
    } else if (isScalar(value)) {
      out.push(`${pad}${name}: ${emitScalar(value)}`);
    } else if (isEmptyCollection(value)) {
      out.push(`${pad}${name}: ${Array.isArray(value) ? '[]' : '{}'}`);
    } else {
      out.push(`${pad}${name}:`);
      out.push(...emitChild(value, indent + 2));
    }
  }
  return out;
}

function emitChild(value, indent) {
  const pad = ' '.repeat(indent);
  if (typeof value === 'string' && value.includes('\n')) {
    return [`${pad}${blockHeader(value)}`, ...emitBlockBody(value, indent)];
  }
  if (Array.isArray(value) && value.length === 0) return [`${pad}[]`];
  if (isPlainObject(value) && Object.keys(value).length === 0) return [`${pad}{}`];
  return emitNode(value, indent);
}

function blockHeader(value) {
  return value.endsWith('\n') ? '|' : '|-';
}

function emitBlockBody(value, indent) {
  const pad = ' '.repeat(indent);
  const body = value.endsWith('\n') ? value.slice(0, -1) : value;
  return body.split('\n').map((line) => (line === '' ? '' : `${pad}${line}`));
}

function isScalar(value) {
  if (value === null) return true;
  const type = typeof value;
  if (type === 'string') return !value.includes('\n');
  return type !== 'object';
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEmptyCollection(value) {
  if (Array.isArray(value)) return value.length === 0;
  return isPlainObject(value) && Object.keys(value).length === 0;
}

function emitKey(key) {
  return needsQuote(key) ? JSON.stringify(key) : key;
}

function emitScalar(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`cannot emit non-finite number: ${value}`);
    return String(value);
  }
  const text = String(value);
  return needsQuote(text) ? JSON.stringify(text) : text;
}

function needsQuote(text) {
  if (text === '') return true;
  if (/^\s|\s$/.test(text)) return true;
  if (/^[!&*?|>%@`"'[\]{},#-]/.test(text)) return true;
  if (/(^|\s)#/.test(text)) return true;
  if (/:( |$)|\s:/.test(text)) return true;
  if (/[\n\t]/.test(text)) return true;
  if (/^(true|false|null|yes|no|on|off|~)$/i.test(text)) return true;
  if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(text)) return true;
  return false;
}
