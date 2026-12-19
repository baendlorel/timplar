/**
 * Virtual-source rewriter used by the timplar tsserver plugin.
 *
 * TypeScript does not infer literal template arguments for tagged template
 * calls, so `html\`...\`` degrades to `Template<string>` while the call form
 * `html(\`...\`)` keeps the literal and yields precise per-ref element types.
 *
 * The plugin hands tsserver a virtual copy of each file where tagged templates
 * are rewritten to a call through a short helper alias:
 *
 *   original: html`<div ref="x"></div>`      (4 + 1 + T + 1)
 *   virtual:  _h(`<div ref="x"></div>`)      (2 + 1 + 1 + T + 1 + 1)
 *
 * Both forms are T + 6 characters long: `html` (4) becomes `_h(` (3) and a `)`
 * is inserted right after the template. Every offset is preserved, so
 * diagnostics, hovers and completions map back to the real file without a
 * source map. An import binding `_h` is appended past the end of the original
 * text, where it cannot shift any existing offset.
 */

/** Tag name recognized by the plugin. */
export const TAG_NAME = 'html';

/** Module specifier the tag must be imported from. */
export const MODULE_NAME = 'timplar';

/** Candidate helper names (2 chars, so `<helper>(` is 3 chars vs `html` 4 chars). */
const HELPER_CANDIDATES = ['_h', '$h', 'h_', '_t'] as const;

export interface RewriteResult {
  /** Virtual source: same length as input, followed by an appended helper import. */
  text: string;
  /** Whether any template was rewritten. */
  changed: boolean;
  /** Number of tagged templates rewritten. */
  sites: number;
  /** Helper identifier used for the rewritten calls, when `sites > 0`. */
  helper?: string;
  /** Length of the original source (start of appended helper text). */
  originalLength: number;
}

interface Splice {
  start: number;
  end: number;
  text: string;
}

/**
 * Rewrites tagged `html` templates in `text` into `<helper>(`...`)` calls that
 * TypeScript can infer literal types for.
 *
 * Only files that import `html` from `timplar` are rewritten.
 */
export function rewriteTaggedHtml(text: string): RewriteResult {
  const tokens = tokenize(text);
  if (!importsHtmlFromTimplar(tokens)) {
    return { text, changed: false, sites: 0, originalLength: text.length };
  }

  const helper = pickHelper(tokens);
  const splices: Splice[] = [];
  let sites = 0;

  for (let k = 0; k < tokens.length; k++) {
    const token = tokens[k]!;
    if (token.kind !== 'identifier' || token.text !== TAG_NAME) continue;
    if (!isTagPosition(tokens, k)) continue;

    const tpl = tokens[k + 1];
    if (!tpl || tpl.kind !== 'template') continue;

    // `html` (4) -> `<helper>(` (3), and `)` inserted after the template (1):
    // the total length is unchanged and all later offsets stay put.
    splices.push({ start: token.start, end: token.end, text: `${helper}(` });
    splices.push({ start: tpl.end, end: tpl.end, text: ')' });
    sites++;
  }

  if (sites === 0) {
    return { text, changed: false, sites: 0, originalLength: text.length };
  }

  // Apply from right to left so earlier offsets remain valid.
  splices.sort((a, b) => b.start - a.start || b.end - a.end);
  let out = text;
  for (const s of splices) {
    out = out.slice(0, s.start) + s.text + out.slice(s.end);
  }
  if (out.length !== text.length) {
    throw new Error('timplar-tsplugin: rewrite changed source length');
  }

  // Appended import does not shift any original offset.
  out += `\nimport { html as ${helper} } from '${MODULE_NAME}';\n`;

  return { text: out, changed: true, sites, helper, originalLength: text.length };
}

/** Whether the file has a named import `html` from `timplar`. */
function importsHtmlFromTimplar(tokens: Token[]): boolean {
  for (let k = 0; k < tokens.length; k++) {
    const token = tokens[k]!;
    if (token.kind !== 'identifier' || token.text !== 'import') continue;

    // Scan forward to `from '<module>'` (or `import '<module>'`), collecting named bindings.
    let namedHtml = false;
    let inBraces = false;
    let expectAlias = false;
    for (let j = k + 1; j < tokens.length; j++) {
      const t = tokens[j]!;
      if (t.text === '{') {
        inBraces = true;
        continue;
      }
      if (t.text === '}') {
        inBraces = false;
        continue;
      }
      if (inBraces) {
        if (t.kind === 'identifier') {
          if (expectAlias) {
            expectAlias = false;
          } else if (t.text === 'html') {
            const next = tokens[j + 1];
            if (next && next.text === 'as') {
              // `html as alias` does not bind the tag name `html`.
              expectAlias = true;
              j++;
            } else {
              namedHtml = true;
            }
          }
        }
        continue;
      }
      if (t.kind === 'string') {
        const spec = t.text.slice(1, -1);
        if (spec === MODULE_NAME && namedHtml) return true;
        break;
      }
      if (t.text === ';') break;
    }
  }
  return false;
}

function pickHelper(tokens: Token[]): string {
  const used = new Set(tokens.filter((t) => t.kind === 'identifier').map((t) => t.text));
  for (const candidate of HELPER_CANDIDATES) {
    if (!used.has(candidate)) return candidate;
  }
  return HELPER_CANDIDATES[0];
}

type TokenKind = 'identifier' | 'punctuator' | 'string' | 'template' | 'regex' | 'number';

export interface Token {
  kind: TokenKind;
  start: number;
  end: number;
  text: string;
  templateKind?: 'no-substitution' | 'full';
}

const KEYWORDS_BEFORE_REGEX = new Set([
  'return',
  'typeof',
  'void',
  'delete',
  'throw',
  'new',
  'in',
  'of',
  'instanceof',
  'case',
  'do',
  'else',
  'yield',
  'await',
]);

const DECLARATION_KEYWORDS = new Set([
  'function',
  'class',
  'const',
  'let',
  'var',
  'import',
  'export',
  'interface',
  'type',
  'enum',
]);

function isWhitespace(ch: string): boolean {
  return /\s/.test(ch);
}

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_$]/.test(ch);
}

function isIdentPart(ch: string): boolean {
  return /[A-Za-z0-9_$]/.test(ch);
}

/**
 * Whether the identifier token at `index` can be the tag of a template
 * expression. Rejects property accesses (`a.html\`...\``), declarations
 * (`const html = ...`), type positions and object keys (`{ html: ... }`).
 */
function isTagPosition(tokens: Token[], index: number): boolean {
  const prev = tokens[index - 1];
  if (prev) {
    if (prev.text === '.' || prev.text === '?.') return false;
    if (prev.kind === 'identifier' && DECLARATION_KEYWORDS.has(prev.text)) return false;
  }
  const next = tokens[index + 1];
  if (!next) return false;
  if (next.text === ':' || next.text === '(') return false;
  return true;
}

/**
 * Tokenizes `text` skipping whitespace and comments, well enough to find
 * template literals without being confused by strings, regex literals or
 * nested templates.
 */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const n = text.length;
  let i = 0;

  /** Scans a template literal body starting at `start` (just past `` ` ``). */
  function scanTemplateBody(start: number): { end: number; full: boolean } {
    let j = start;
    let hasSub = false;
    while (j < n) {
      const c = text[j]!;
      if (c === '\\') {
        j += 2;
        continue;
      }
      if (c === '`') return { end: j + 1, full: hasSub };
      if (c === '$' && text[j + 1] === '{') {
        hasSub = true;
        j = scanBracedExpression(j + 2);
        continue;
      }
      j++;
    }
    return { end: n, full: hasSub };
  }

  /**
   * Scans a `${...}` embedded expression starting at `start` (just past `${`)
   * and returns the index just past its matching `}`.
   */
  function scanBracedExpression(start: number): number {
    let j = start;
    let depth = 1;
    while (j < n && depth > 0) {
      const c = text[j]!;
      if (isWhitespace(c)) {
        j++;
        continue;
      }
      if (c === '/' && text[j + 1] === '/') {
        j += 2;
        while (j < n && text[j] !== '\n' && text[j] !== '\r') j++;
        continue;
      }
      if (c === '/' && text[j + 1] === '*') {
        j += 2;
        while (j < n && !(text[j] === '*' && text[j + 1] === '/')) j++;
        j = Math.min(n, j + 2);
        continue;
      }
      if (c === "'" || c === '"') {
        j = scanString(j);
        continue;
      }
      if (c === '`') {
        j = scanTemplateBody(j + 1).end;
        continue;
      }
      if (c === '{') {
        depth++;
        j++;
        continue;
      }
      if (c === '}') {
        depth--;
        j++;
        continue;
      }
      j++;
    }
    return j;
  }

  function scanString(start: number): number {
    const quote = text[start];
    let j = start + 1;
    while (j < n) {
      const c = text[j]!;
      if (c === '\\') {
        j += 2;
        continue;
      }
      if (c === quote) return j + 1;
      if (c === '\n') return j;
      j++;
    }
    return j;
  }

  function scanRegex(start: number): number {
    let j = start + 1;
    let inClass = false;
    while (j < n) {
      const c = text[j]!;
      if (c === '\\') {
        j += 2;
        continue;
      }
      if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) {
        j++;
        while (j < n && /[a-z]/i.test(text[j]!)) j++;
        return j;
      } else if (c === '\n') return j;
      j++;
    }
    return j;
  }

  function canStartRegex(): boolean {
    const prev = tokens[tokens.length - 1];
    if (!prev) return true;
    if (prev.kind === 'identifier') return KEYWORDS_BEFORE_REGEX.has(prev.text);
    if (prev.kind === 'punctuator') return prev.text !== ')' && prev.text !== ']';
    return false;
  }

  while (i < n) {
    const c = text[i]!;
    if (isWhitespace(c)) {
      i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      i += 2;
      while (i < n && text[i] !== '\n' && text[i] !== '\r') i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i = Math.min(n, i + 2);
      continue;
    }
    if (c === "'" || c === '"') {
      const end = scanString(i);
      tokens.push({ kind: 'string', start: i, end, text: text.slice(i, end) });
      i = end;
      continue;
    }
    if (c === '`') {
      const { end, full } = scanTemplateBody(i + 1);
      tokens.push({
        kind: 'template',
        start: i,
        end,
        text: text.slice(i, end),
        templateKind: full ? 'full' : 'no-substitution',
      });
      i = end;
      continue;
    }
    if (isIdentStart(c)) {
      let j = i + 1;
      while (j < n && isIdentPart(text[j]!)) j++;
      tokens.push({ kind: 'identifier', start: i, end: j, text: text.slice(i, j) });
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < n && /[0-9a-zA-Z_.]/.test(text[j]!)) j++;
      tokens.push({ kind: 'number', start: i, end: j, text: text.slice(i, j) });
      i = j;
      continue;
    }
    if (c === '/' && canStartRegex()) {
      const end = scanRegex(i);
      tokens.push({ kind: 'regex', start: i, end, text: text.slice(i, end) });
      i = end;
      continue;
    }
    const two = text.slice(i, i + 2);
    if (
      ['=>', '?.', '++', '--', '===', '!==', '==', '!=', '<=', '>=', '&&', '||', '??'].includes(
        two,
      )
    ) {
      tokens.push({ kind: 'punctuator', start: i, end: i + 2, text: two });
      i += 2;
      continue;
    }
    tokens.push({ kind: 'punctuator', start: i, end: i + 1, text: c });
    i++;
  }

  return tokens;
}
