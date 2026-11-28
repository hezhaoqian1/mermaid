// cspell:ignore accdescr acctitle autonumber chevrotain classdiagram descr erdiagram fullwidth kanban langium levenshtein linkstyle mindmap sankey sequencediagram treemap unquoted xychart zenuml
import { directiveRegex, matchFrontMatter } from './diagram-api/regexes.js';

export interface MermaidErrorDiagnostic {
  code?: string;
  message: string;
  line: number;
  column: number;
  visualColumn: number;
  endLine?: number;
  endColumn?: number;
  sourceLine: string;
  pointer: string;
  hint?: string;
  /** Ready-to-copy corrected source line when a concrete fix can be generated. */
  suggestion?: string;
  diagramType?: string;
  formatted: string;
}

export interface DiagnosticError extends Error {
  diagnostic?: MermaidErrorDiagnostic;
}

export interface BuildErrorDiagnosticOptions {
  cleanedText?: string;
  diagramType?: string;
  frontmatterLineOffset?: number;
}

export interface ClassDiagramBlockEntry {
  kind: 'class' | 'namespace';
  /** 1-based raw line number */
  line: number;
  /** 1-based column of the opening keyword */
  col: number;
  name?: string;
  rawLine: string;
}

export interface ClassDiagramLineContext {
  /** Whether the line is inside a `class ... { ... }` body */
  inClassBody: boolean;
  /** Whether the line is inside a `namespace ... { ... }` body */
  inNamespaceBody: boolean;
  /** Whether the line is inside an `accDescr { ... }` multi-line block */
  inAccDescr: boolean;
}

export interface ClassDiagramStructure {
  /** Unclosed `class` / `namespace` blocks remaining on the stack at EOF */
  unclosedBlocks: ClassDiagramBlockEntry[];
  /** First nested `{` found inside an already-open `class { ... }` body (e.g. method body) */
  nestedBraceInClass?: {
    line: number;
    col: number;
    classLine: number;
    className?: string;
    rawLine: string;
  };
  /** Context at the start of each raw line, indexed by 0-based raw line index. */
  lineContexts: ClassDiagramLineContext[];
}

export interface DiagnosticLocation {
  first_line?: number;
  last_line?: number;
  first_column?: number;
  last_column?: number;
}

const diagnosticLocations = new WeakMap<object, DiagnosticLocation>();

/**
 * Registers source coordinates for a semantic error without attaching a synthetic `error.hash`
 * property (preserving the D-011 downstream contract for errors that do not carry a Jison hash).
 */
export function registerDiagnosticLocation(error: object, loc: DiagnosticLocation): void {
  diagnosticLocations.set(error, loc);
}

interface JisonLocationLike {
  first_line?: unknown;
  last_line?: unknown;
  first_column?: unknown;
  last_column?: unknown;
}

interface JisonHashLike {
  line?: unknown;
  loc?: JisonLocationLike;
  text?: unknown;
  token?: unknown;
  expected?: unknown;
}

interface LangiumLexerErrorLike {
  line?: unknown;
  column?: unknown;
}

interface LangiumParserErrorLike {
  token?: {
    startLine?: unknown;
    startColumn?: unknown;
    endLine?: unknown;
    endColumn?: unknown;
  };
}

interface DiagnosticMistakeMatch {
  code: string;
  line: number;
  column: number;
  hint: string;
  suggestion?: string;
}

interface FullwidthRule {
  token: string;
  ascii: string;
}

const FULLWIDTH_RULES: readonly FullwidthRule[] = [
  { token: '——>', ascii: '-->' },
  { token: '—>', ascii: '-->' },
  { token: '：', ascii: ':' },
  { token: '；', ascii: ';' },
  { token: '（', ascii: '(' },
  { token: '）', ascii: ')' },
  { token: '【', ascii: '[' },
  { token: '】', ascii: ']' },
  { token: '“', ascii: '"' },
  { token: '”', ascii: '"' },
  { token: '‘', ascii: "'" },
  { token: '’', ascii: "'" },
  { token: '，', ascii: ',' },
];

const SEQUENCE_FREE_TEXT_DECLARATION_RE =
  /^\s*(?:participant|actor|create|box|loop|alt|else|opt|par_over|par|and|critical|option|break|title|acctitle|accdescr)(?=[\s#;]|$)/i;
const NON_SEQUENCE_FREE_TEXT_DECLARATION_RE = /^\s*(?:title|section|acctitle|accdescr)(?=\s|$)/i;
const SEQUENCE_NON_MESSAGE_LINE_RE =
  /^\s*(?:participant|actor|create|destroy|activate|deactivate|box|loop|alt|else|opt|par_over|par|and|critical|option|break|rect|note|title|autonumber|end|links?|properties|details|acctitle|accdescr)(?=[\s#;]|$)/i;
const MAX_FULLWIDTH_ISSUES_PER_LINE = 6;
const MAX_SUGGESTION_LENGTH = 160;

interface MappedPosition {
  line: number;
  columnShift: number;
}

interface ExtractedParserPosition {
  cleanedLine: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  hasExplicitPosition: boolean;
}

const KNOWN_DIAGRAM_KEYWORDS = [
  'flowchart',
  'flowchart-v2',
  'flowchart-elk',
  'graph',
  'sequenceDiagram',
  'classDiagram',
  'classDiagram-v2',
  'stateDiagram',
  'stateDiagram-v2',
  'erDiagram',
  'gantt',
  'pie',
  'journey',
  'gitGraph',
  'mindmap',
  'timeline',
  'quadrantChart',
  'requirementDiagram',
  'sankey-beta',
  'xychart-beta',
  'block-beta',
  'packet-beta',
  'kanban',
  'architecture-beta',
  'radar-beta',
  'treemap-beta',
  'C4Context',
  'C4Container',
  'C4Component',
  'C4Dynamic',
  'C4Deployment',
  'zenuml',
] as const;

const isWideCharCode = (code: number): boolean =>
  (code >= 0x2e80 && code <= 0x2fdf) ||
  (code >= 0x3000 && code <= 0x9fff) ||
  (code >= 0xac00 && code <= 0xd7af) ||
  (code >= 0xf900 && code <= 0xfaff) ||
  (code >= 0xfe10 && code <= 0xfe19) ||
  (code >= 0xfe30 && code <= 0xfe6b) ||
  (code >= 0xff01 && code <= 0xff60) ||
  (code >= 0xffe0 && code <= 0xffe6) ||
  (code >= 0x20000 && code <= 0x2fffd) ||
  (code >= 0x30000 && code <= 0x3fffd);

/**
 * Returns the monospace display column width of a string using UAX #11 East Asian
 * Wide/Full-width ranges (CJK Unified/Compatibility/Supplementary Extensions, Hangul,
 * and full-width forms, excluding half-width Katakana/Hangul) as width 2; ASCII,
 * half-width, and emoji code points count as width 1.
 */
export function getVisualColumnWidth(str: string): number {
  let width = 0;
  for (const ch of str) {
    const code = ch.codePointAt(0) ?? 0;
    width += isWideCharCode(code) ? 2 : 1;
  }
  return width;
}

const isXmlControlCode = (code: number): boolean =>
  (code >= 0x00 && code <= 0x08) ||
  code === 0x0b ||
  code === 0x0c ||
  (code >= 0x0e && code <= 0x1f);

/**
 * Strips XML 1.0 non-printable control characters so source excerpts remain safe for SVG text.
 */
const stripXmlControlChars = (str: string): string => {
  let out = '';
  let lastClean = 0;
  for (let i = 0; i < str.length; i++) {
    if (isXmlControlCode(str.charCodeAt(i))) {
      out += str.slice(lastClean, i);
      lastClean = i + 1;
    }
  }
  return lastClean === 0 ? str : out + str.slice(lastClean);
};

const normalizeNewlines = (text: string): string => text.replace(/\r\n?/g, '\n');

const clampPositiveInt = (value: number, max: number): number => {
  if (!Number.isFinite(value) || value < 1) {
    return 1;
  }
  const rounded = Math.floor(value);
  return max > 0 ? Math.min(rounded, max) : rounded;
};

const toPositiveIntOrUndefined = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
    return Math.floor(value);
  }
  return undefined;
};

const computeVisualColumn = (sourceLine: string, column: number): number => {
  const safeCol = Math.max(1, Math.min(column, sourceLine.length + 1));
  return getVisualColumnWidth(sourceLine.slice(0, safeCol - 1)) + 1;
};

const buildPointer = (visualColumn: number): string =>
  ' '.repeat(Math.max(0, visualColumn - 1)) + '^';

/**
 * Formats a diagnostic into a human-readable multi-line snippet with aligned caret, hint,
 * and optional ready-to-copy corrected source line.
 */
export function formatErrorDiagnostic(diagnostic: MermaidErrorDiagnostic): string {
  const lineStr = String(diagnostic.line);
  const gutterPad = ' '.repeat(lineStr.length);
  const lines = [
    `Syntax error at line ${diagnostic.line}, column ${diagnostic.column}:`,
    `  ${lineStr} | ${diagnostic.sourceLine}`,
    `  ${gutterPad} | ${diagnostic.pointer}`,
  ];
  if (diagnostic.hint) {
    lines.push(`Hint: ${diagnostic.hint}`);
  }
  if (diagnostic.suggestion) {
    lines.push('Try:', `  ${diagnostic.suggestion}`);
  }
  return lines.join('\n');
}

const extractRawErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  if (error !== null && typeof error === 'object') {
    if ('str' in error && typeof (error as { str?: unknown }).str === 'string') {
      return (error as { str: string }).str;
    }
    if ('message' in error && typeof (error as { message?: unknown }).message === 'string') {
      return (error as { message: string }).message;
    }
  }
  try {
    return String(error);
  } catch {
    return Object.prototype.toString.call(error);
  }
};

const extractJisonHash = (error: unknown): JisonHashLike | undefined => {
  if (error !== null && typeof error === 'object' && 'hash' in error) {
    const hash = (error as { hash?: unknown }).hash;
    if (hash !== null && typeof hash === 'object') {
      return hash as JisonHashLike;
    }
  }
  return undefined;
};

const extractLangiumPosition = (error: unknown): ExtractedParserPosition | undefined => {
  if (error === null || typeof error !== 'object') {
    return undefined;
  }
  const obj = error as { lexerErrors?: unknown; parserErrors?: unknown };

  if (Array.isArray(obj.lexerErrors) && obj.lexerErrors.length > 0) {
    const first = obj.lexerErrors[0] as LangiumLexerErrorLike | undefined;
    const line = toPositiveIntOrUndefined(first?.line);
    if (line !== undefined) {
      return {
        cleanedLine: line,
        column: toPositiveIntOrUndefined(first?.column) ?? 1,
        hasExplicitPosition: true,
      };
    }
  }

  if (Array.isArray(obj.parserErrors) && obj.parserErrors.length > 0) {
    const first = obj.parserErrors[0] as LangiumParserErrorLike | undefined;
    const token = first?.token;
    const line = toPositiveIntOrUndefined(token?.startLine);
    if (line !== undefined) {
      return {
        cleanedLine: line,
        column: toPositiveIntOrUndefined(token?.startColumn) ?? 1,
        endLine: toPositiveIntOrUndefined(token?.endLine),
        endColumn: toPositiveIntOrUndefined(token?.endColumn),
        hasExplicitPosition: true,
      };
    }
  }

  return undefined;
};

const isCommentRawLine = (line: string): boolean => {
  const trimmed = line.trimStart();
  return trimmed.startsWith('%%') && !trimmed.startsWith('%%{');
};

const stripInlineDirectives = (line: string): string => {
  directiveRegex.lastIndex = 0;
  return line.replace(directiveRegex, '');
};

const linesMatchPreprocessed = (rawLine: string, cleanedLine: string): boolean => {
  if (rawLine === cleanedLine) {
    return true;
  }
  const rawTrim = rawLine.trim();
  const cleanTrim = cleanedLine.trim();
  if (rawTrim === cleanTrim) {
    return true;
  }
  if (rawLine.includes('%%{')) {
    const withoutDirectives = stripInlineDirectives(rawLine).trim();
    if (withoutDirectives === cleanTrim) {
      return true;
    }
  }
  // Account for `normalizeHtmlTagQuotes` replacing double-quoted HTML attributes with single quotes
  if (
    rawTrim.includes('"') &&
    cleanTrim.includes("'") &&
    rawTrim.replace(/"/g, "'") === cleanTrim
  ) {
    return true;
  }
  return false;
};

const computeFrontmatterLineOffset = (normalizedRaw: string, explicitOffset?: number): number => {
  if (typeof explicitOffset === 'number' && Number.isFinite(explicitOffset) && explicitOffset > 0) {
    return Math.floor(explicitOffset);
  }
  const match = matchFrontMatter(normalizedRaw);
  if (!match) {
    return 0;
  }
  return (normalizedRaw.slice(0, match.length).match(/\n/g) ?? []).length;
};

/**
 * Maps a 1-based line number in preprocessed `cleanedText` back to the exact 1-based line
 * number in `rawText`, accounting for YAML frontmatter, `%%` comment lines, `%%{...}%%`
 * directives, leading blank lines removed by `trimStart()`, and the trailing `\n` appended
 * by `Diagram.fromText`.
 */
const mapCleanedLineToRawLine = (
  cleanedLine: number,
  rawLines: readonly string[],
  cleanedText: string | undefined,
  frontmatterLineOffset: number
): MappedPosition => {
  if (rawLines.length === 0) {
    return { line: 1, columnShift: 0 };
  }
  if (!cleanedText) {
    return {
      line: clampPositiveInt(cleanedLine + frontmatterLineOffset, rawLines.length),
      columnShift: 0,
    };
  }

  const cleanedLines = normalizeNewlines(cleanedText).split('\n');
  const clampedCleanedIdx = Math.max(0, Math.min(cleanedLine - 1, cleanedLines.length - 1));

  let rawIdx = Math.max(0, Math.min(frontmatterLineOffset, rawLines.length - 1));
  let mappedRawIdx = rawIdx;
  let inMultilineDirective = false;

  for (let cIdx = 0; cIdx <= clampedCleanedIdx; cIdx++) {
    const cLine = cleanedLines[cIdx];
    const cTrim = cLine.trim();

    while (rawIdx < rawLines.length) {
      const rLine = rawLines[rawIdx];
      const rTrim = rLine.trim();

      if (inMultilineDirective) {
        if (rLine.includes('}%%')) {
          inMultilineDirective = false;
        }
        rawIdx++;
        continue;
      }

      if (rTrim === '' && cTrim !== '') {
        rawIdx++;
        continue;
      }

      if (isCommentRawLine(rLine) && !linesMatchPreprocessed(rLine, cLine)) {
        rawIdx++;
        continue;
      }

      if (rTrim.startsWith('%%{')) {
        if (!rLine.includes('}%%')) {
          inMultilineDirective = true;
          rawIdx++;
          continue;
        }
        if (stripInlineDirectives(rLine).trim() === '' && cTrim !== '') {
          rawIdx++;
          continue;
        }
      }

      if (linesMatchPreprocessed(rLine, cLine)) {
        mappedRawIdx = rawIdx;
        rawIdx++;
        break;
      }

      // Bounded lookahead in case an extra blank/directive line was collapsed
      let foundAhead = -1;
      for (let look = rawIdx + 1; look < Math.min(rawLines.length, rawIdx + 6); look++) {
        if (linesMatchPreprocessed(rawLines[look], cLine)) {
          foundAhead = look;
          break;
        }
      }
      if (foundAhead !== -1) {
        mappedRawIdx = foundAhead;
        rawIdx = foundAhead + 1;
        break;
      }

      mappedRawIdx = rawIdx;
      rawIdx++;
      break;
    }
  }

  let columnShift = 0;
  if (clampedCleanedIdx === 0) {
    const rawLine = rawLines[mappedRawIdx] ?? '';
    const firstCleaned = cleanedLines[0] ?? '';
    if (rawLine.length > firstCleaned.length && rawLine.endsWith(firstCleaned)) {
      columnShift = rawLine.length - firstCleaned.length;
    }
  }

  return { line: mappedRawIdx + 1, columnShift };
};

const extractCaretColumnFromMessage = (
  message: string,
  cleanedLineText: string | undefined
): number | undefined => {
  const lines = normalizeNewlines(message).split('\n');
  for (let i = 1; i < lines.length; i++) {
    const caretIdx = lines[i].indexOf('^');
    if (caretIdx !== -1 && /^-+\^$/.test(lines[i])) {
      const snippet = lines[i - 1] ?? '';
      if (!snippet.startsWith('...')) {
        return caretIdx + 1;
      }
      if (cleanedLineText) {
        const cleanSnippet = snippet.replace(/^\.{3}/, '').replace(/\.{3}$/, '');
        const matchPos = cleanedLineText.indexOf(cleanSnippet);
        if (matchPos !== -1) {
          return Math.max(1, matchPos + (caretIdx - 3) + 1);
        }
      }
    }
  }
  return undefined;
};

const extractParserPosition = (
  error: unknown,
  message: string,
  cleanedText: string | undefined
): ExtractedParserPosition => {
  // 1. Jison `hash.loc` or registered semantic location (1-based lines, 0-based columns)
  const hash = extractJisonHash(error);
  const loc =
    hash?.loc ??
    (error !== null && typeof error === 'object' ? diagnosticLocations.get(error) : undefined);
  const locLine = toPositiveIntOrUndefined(loc?.first_line);
  if (locLine !== undefined) {
    const rawFirstCol =
      typeof loc?.first_column === 'number' &&
      Number.isFinite(loc.first_column) &&
      loc.first_column >= 0
        ? Math.floor(loc.first_column) + 1
        : 1;
    const endLine = toPositiveIntOrUndefined(loc?.last_line);
    const endColumn =
      typeof loc?.last_column === 'number' &&
      Number.isFinite(loc.last_column) &&
      loc.last_column >= 0
        ? Math.floor(loc.last_column) + 1
        : undefined;
    return {
      cleanedLine: locLine,
      column: rawFirstCol,
      endLine,
      endColumn,
      hasExplicitPosition: true,
    };
  }

  // 2. Structured Langium `lexerErrors` / `parserErrors` (1-based, guard -1/NaN)
  const langiumPos = extractLangiumPosition(error);
  if (langiumPos) {
    return langiumPos;
  }

  // 3. Langium / Chevrotain message format (`Lexer/Parse error on line L, column C`, 1-based)
  const lineColMatch = /(?:lexer|parse|lexical) error on line (\d+),\s*column (\d+)/i.exec(message);
  if (lineColMatch) {
    return {
      cleanedLine: Math.max(1, Number.parseInt(lineColMatch[1], 10)),
      column: Math.max(1, Number.parseInt(lineColMatch[2], 10)),
      hasExplicitPosition: true,
    };
  }

  // 4. Jison Parse / Lexical error message line + optional caret snippet
  const lineOnlyMatch = /(?:parse|lexical|lexer) error on line (\d+)/i.exec(message);
  if (lineOnlyMatch) {
    const cleanedLine = Math.max(1, Number.parseInt(lineOnlyMatch[1], 10));
    const cleanedLines = cleanedText ? normalizeNewlines(cleanedText).split('\n') : undefined;
    const cleanedLineText = cleanedLines?.[Math.min(cleanedLine - 1, cleanedLines.length - 1)];
    const caretCol = extractCaretColumnFromMessage(message, cleanedLineText);
    return {
      cleanedLine,
      column: caretCol ?? 1,
      hasExplicitPosition: true,
    };
  }

  // 5. Fallback to `hash.line` when finite and >= 1
  if (hash && (typeof hash.line === 'number' || typeof hash.line === 'string')) {
    const parsedLine = toPositiveIntOrUndefined(Number(hash.line));
    if (parsedLine !== undefined) {
      return {
        cleanedLine: parsedLine,
        column: 1,
        hasExplicitPosition: true,
      };
    }
  }

  return {
    cleanedLine: 1,
    column: 1,
    hasExplicitPosition: false,
  };
};

const findFirstDiagramHeaderLineIndex = (rawLines: readonly string[], startIdx: number): number => {
  let inDirective = false;
  for (let i = startIdx; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (inDirective) {
      if (rawLines[i].includes('}%%')) {
        inDirective = false;
      }
      continue;
    }
    if (trimmed === '' || isCommentRawLine(rawLines[i])) {
      continue;
    }
    if (trimmed.startsWith('%%{')) {
      if (!rawLines[i].includes('}%%')) {
        inDirective = true;
        continue;
      }
      if (stripInlineDirectives(rawLines[i]).trim() === '') {
        continue;
      }
    }
    return i;
  }
  return Math.min(startIdx, Math.max(0, rawLines.length - 1));
};

const levenshteinDistance = (a: string, b: string): number => {
  const m = a.length;
  const n = b.length;
  if (m === 0) {
    return n;
  }
  if (n === 0) {
    return m;
  }
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = Array.from({ length: n + 1 }, () => 0);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
};

const findUnclosedFrontmatter = (
  normalizedRaw: string,
  rawLines: readonly string[]
): DiagnosticMistakeMatch | undefined => {
  if (matchFrontMatter(normalizedRaw)) {
    return undefined;
  }
  for (const [index, rawLine] of rawLines.entries()) {
    const trimmed = rawLine.trim();
    if (trimmed === '') {
      continue;
    }
    if (/^---(?:\s|$)/.test(trimmed)) {
      const col = rawLine.indexOf('---') + 1;
      const line = index + 1;
      return {
        code: 'FRONTMATTER_UNCLOSED',
        line,
        column: col,
        hint: `YAML frontmatter opened on line ${line} is missing a closing '---' line.`,
        suggestion: '---',
      };
    }
    break;
  }
  return undefined;
};

const detectUnknownDiagramHeader = (
  error: unknown,
  message: string,
  rawLines: readonly string[],
  headerIdx: number,
  diagramType: string | undefined
): DiagnosticMistakeMatch | undefined => {
  const headerLine = rawLines[headerIdx] ?? '';
  const headerLineNumber = headerIdx + 1;

  // Missing space between `graph`/`flowchart` and direction (e.g. `graphTD`, `flowchartLR`)
  const missingSpaceMatch = /^(\s*)(graph|flowchart)(td|tb|bt|rl|lr)(?=\s|;|$)/i.exec(headerLine);
  if (missingSpaceMatch) {
    const keyword = missingSpaceMatch[2];
    const dir = missingSpaceMatch[3];
    const fixedHeader =
      headerLine.length <= MAX_SUGGESTION_LENGTH
        ? `${keyword} ${dir}${headerLine.slice(missingSpaceMatch[0].length)}`
        : undefined;
    return {
      code: 'HEADER_MISSING_SPACE',
      line: headerLineNumber,
      column: missingSpaceMatch[1].length + keyword.length + 1,
      hint: `Missing space between diagram keyword and direction. Did you mean '${keyword} ${dir}'?`,
      suggestion: fixedHeader,
    };
  }

  const isUnknownDiagram =
    (error instanceof Error && error.name === 'UnknownDiagramError') ||
    /no diagram type detected/i.test(message) ||
    (diagramType === undefined && /diagram .* not found/i.test(message));

  if (!isUnknownDiagram) {
    return undefined;
  }

  const tokenMatch = /^(\s*)([^\s:;{]+)/.exec(headerLine);
  if (!tokenMatch) {
    return {
      code: 'UNKNOWN_DIAGRAM',
      line: headerLineNumber,
      column: 1,
      hint: "Unrecognized diagram header. Start with a valid Mermaid diagram keyword such as 'flowchart TD', 'sequenceDiagram', 'classDiagram', 'stateDiagram-v2', 'erDiagram', or 'gantt'.",
    };
  }

  const token = tokenMatch[2];
  const displayToken = token.length > 40 ? `${token.slice(0, 37)}...` : token;
  const column = tokenMatch[1].length + 1;
  const lowerToken = token.toLowerCase();
  const headerRest =
    headerLine.length <= MAX_SUGGESTION_LENGTH ? headerLine.slice(tokenMatch[0].length) : undefined;

  for (const canonical of KNOWN_DIAGRAM_KEYWORDS) {
    if (canonical.toLowerCase() === lowerToken && canonical !== token) {
      return {
        code: 'HEADER_CASE_MISMATCH',
        line: headerLineNumber,
        column,
        hint: `Diagram headers are case-sensitive. Did you mean '${canonical}'?`,
        suggestion: headerRest !== undefined ? `${canonical}${headerRest}` : undefined,
      };
    }
  }

  if (lowerToken.length >= 3) {
    let bestKeyword: string | undefined;
    let bestDist = 3;
    for (const canonical of KNOWN_DIAGRAM_KEYWORDS) {
      if (Math.abs(lowerToken.length - canonical.length) > 2) {
        continue;
      }
      const dist = levenshteinDistance(lowerToken, canonical.toLowerCase());
      if (dist < bestDist) {
        bestDist = dist;
        bestKeyword = canonical;
      }
    }
    if (bestKeyword && bestDist <= 2) {
      return {
        code: 'UNKNOWN_DIAGRAM_TYPO',
        line: headerLineNumber,
        column,
        hint: `Unknown diagram type '${displayToken}'. Did you mean '${bestKeyword}'?`,
        suggestion: headerRest !== undefined ? `${bestKeyword}${headerRest}` : undefined,
      };
    }
  }

  return {
    code: 'UNKNOWN_DIAGRAM',
    line: headerLineNumber,
    column,
    hint: `Unknown diagram type '${displayToken}'. Start with a valid Mermaid diagram keyword such as 'flowchart TD', 'sequenceDiagram', 'classDiagram', 'stateDiagram-v2', 'erDiagram', or 'gantt'.`,
  };
};

const isFlowchartDiagram = (diagramType: string | undefined, headerLine: string): boolean => {
  const dt = (diagramType ?? '').toLowerCase();
  if (dt.startsWith('flowchart') || dt === 'graph') {
    return true;
  }
  const trimmed = headerLine.trimStart();
  return (
    /^(?:flowchart|graph)\b/i.test(trimmed) ||
    /^(?:flowchart|graph)(?:td|tb|bt|rl|lr)\b/i.test(trimmed)
  );
};

const isSequenceDiagram = (diagramType: string | undefined, headerLine: string): boolean => {
  const dt = (diagramType ?? '').toLowerCase();
  if (dt.startsWith('sequence')) {
    return true;
  }
  return /^sequencediagram\b/i.test(headerLine.trimStart());
};

/**
 * Returns `true` when `diagramType` (or an optional `headerLine` fallback) identifies a
 * Mermaid Class diagram (`class`, `classDiagram`, or `classDiagram-v2`).
 */
export function isClassDiagram(diagramType?: string, headerLine?: string): boolean {
  const dt = (diagramType ?? '').trim().toLowerCase();
  if (dt === 'class' || dt === 'classdiagram' || dt === 'classdiagram-v2') {
    return true;
  }
  if (dt.length === 0 && headerLine !== undefined) {
    return /^classdiagram(?:-v2)?(?:td|tb|bt|rl|lr)?(?=[\s;]|$)/i.test(headerLine.trimStart());
  }
  return false;
}

const isColonDelimitedDiagram = (diagramType: string | undefined, headerLine: string): boolean => {
  const dt = (diagramType ?? '').toLowerCase();
  if (dt.startsWith('sequence') || dt === 'er' || dt === 'gantt') {
    return true;
  }
  const trimmed = headerLine.trimStart();
  return /^(?:sequencediagram|erdiagram|gantt)\b/i.test(trimmed);
};

const hasFreeTextDeclarations = (diagramType: string | undefined, headerLine: string): boolean => {
  const dt = (diagramType ?? '').toLowerCase();
  if (dt.startsWith('sequence') || dt === 'gantt') {
    return true;
  }
  const trimmed = headerLine.trimStart();
  return /^(?:sequencediagram|gantt)\b/i.test(trimmed);
};

const isSequenceCommentRawLine = (line: string): boolean =>
  isCommentRawLine(line) || line.trimStart().startsWith('#');

/**
 * Scans a single raw line for full-width punctuation outside ASCII quoted strings.
 * Skips free-text declarations (`participant`, `actor`, `create`, block headers, `title`,
 * `section`), stops at the first ASCII `:` in colon-delimited diagrams, and skips full-width
 * punctuation inside balanced ASCII `[...]`, `(...)`, `{...}`, and `|...|` labels in flowcharts
 * so valid CJK node/edge text (including CJK quotes) never masks a real syntax error.
 *
 * Emits a clean English-default multi-line hint listing one issue per line (capped at
 * `MAX_FULLWIDTH_ISSUES_PER_LINE`) together with a ready-to-copy corrected `suggestion` line.
 */
const scanLineForFullwidth = (
  line: string,
  lineNumber: number,
  isFlowchart: boolean,
  isSequence: boolean,
  stopAtAsciiColon: boolean,
  skipFreeTextDecl: boolean
): DiagnosticMistakeMatch | undefined => {
  if (isSequence ? isSequenceCommentRawLine(line) : isCommentRawLine(line)) {
    return undefined;
  }
  if (isSequence && SEQUENCE_FREE_TEXT_DECLARATION_RE.test(line)) {
    return undefined;
  }
  if (!isSequence && skipFreeTextDecl && NON_SEQUENCE_FREE_TEXT_DECLARATION_RE.test(line)) {
    return undefined;
  }

  const lastBracketClose = isFlowchart ? line.lastIndexOf(']') : -1;
  const lastParenClose = isFlowchart ? line.lastIndexOf(')') : -1;
  const lastBraceClose = isFlowchart ? line.lastIndexOf('}') : -1;
  const lastPipe = isFlowchart ? line.lastIndexOf('|') : -1;

  const allowSingleQuotes = !isFlowchart && !isSequence;
  let inDoubleQuote = false;
  let inSingleQuote = false;
  let bracketDepth = 0;
  let parenDepth = 0;
  let braceDepth = 0;
  let inPipeLabel = false;

  const issues: { column: number; token: string; ascii: string }[] = [];
  let totalIssues = 0;
  const buildCorrected = line.length <= MAX_SUGGESTION_LENGTH;
  let corrected = '';
  let copiedFrom = 0;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && (inDoubleQuote || inSingleQuote)) {
      i++;
      continue;
    }
    if (ch === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }
    if (allowSingleQuotes && ch === "'" && !inDoubleQuote) {
      inSingleQuote = !inSingleQuote;
      continue;
    }
    if (inDoubleQuote || inSingleQuote) {
      continue;
    }
    if (ch === '%' && line[i + 1] === '%') {
      break;
    }
    if (isSequence && ch === '#') {
      break;
    }
    if (stopAtAsciiColon && ch === ':') {
      break;
    }
    if (isFlowchart) {
      if (ch === '[' && lastBracketClose > i) {
        bracketDepth++;
        continue;
      }
      if (ch === ']' && bracketDepth > 0) {
        bracketDepth--;
        continue;
      }
      if (ch === '(' && lastParenClose > i) {
        parenDepth++;
        continue;
      }
      if (ch === ')' && parenDepth > 0) {
        parenDepth--;
        continue;
      }
      if (ch === '{' && lastBraceClose > i) {
        braceDepth++;
        continue;
      }
      if (ch === '}' && braceDepth > 0) {
        braceDepth--;
        continue;
      }
      if (ch === '|') {
        if (inPipeLabel) {
          inPipeLabel = false;
          continue;
        }
        if (lastPipe > i) {
          inPipeLabel = true;
          continue;
        }
      }
    }

    const insideFlowLabel = bracketDepth > 0 || parenDepth > 0 || braceDepth > 0 || inPipeLabel;
    let stopScanningAfterColon = false;
    for (const rule of FULLWIDTH_RULES) {
      if (line.startsWith(rule.token, i)) {
        if (insideFlowLabel) {
          break;
        }
        totalIssues++;
        if (issues.length < MAX_FULLWIDTH_ISSUES_PER_LINE) {
          issues.push({ column: i + 1, token: rule.token, ascii: rule.ascii });
        }
        if (buildCorrected) {
          corrected += line.slice(copiedFrom, i) + rule.ascii;
          copiedFrom = i + rule.token.length;
        }
        i += rule.token.length - 1;
        if (stopAtAsciiColon && rule.ascii === ':') {
          stopScanningAfterColon = true;
        }
        break;
      }
    }
    if (stopScanningAfterColon) {
      break;
    }
  }

  if (issues.length === 0) {
    return undefined;
  }

  const issueLines = issues.map(
    (issue) =>
      `  line ${lineNumber}, col ${issue.column}: full-width '${issue.token}' -> use '${issue.ascii}'`
  );
  if (totalIssues > issues.length) {
    issueLines.push(`  ... and ${totalIssues - issues.length} more on line ${lineNumber}`);
  }

  const suggestion = buildCorrected ? corrected + line.slice(copiedFrom) : undefined;
  return {
    code: 'FULLWIDTH_PUNCTUATION',
    line: lineNumber,
    column: issues[0].column,
    hint: `Full-width punctuation detected outside quotes:\n${issueLines.join('\n')}`,
    suggestion,
  };
};

const detectFullwidthInNeighborhood = (
  rawLines: readonly string[],
  mappedLine: number,
  bodyStartIdx: number,
  isFlowchart: boolean,
  isSequence: boolean,
  stopAtAsciiColon: boolean,
  skipFreeTextDecl: boolean
): DiagnosticMistakeMatch | undefined => {
  const primaryIdx = Math.max(bodyStartIdx, Math.min(mappedLine - 1, rawLines.length - 1));
  const candidateIndices = [primaryIdx];
  if (primaryIdx - 1 >= bodyStartIdx) {
    candidateIndices.push(primaryIdx - 1);
  }
  for (const idx of candidateIndices) {
    const hit = scanLineForFullwidth(
      rawLines[idx] ?? '',
      idx + 1,
      isFlowchart,
      isSequence,
      stopAtAsciiColon,
      skipFreeTextDecl
    );
    if (hit) {
      return hit;
    }
  }
  return undefined;
};

const detectFullwidthInBody = (
  rawLines: readonly string[],
  mappedLine: number,
  bodyStartIdx: number,
  isFlowchart: boolean,
  isSequence: boolean,
  stopAtAsciiColon: boolean,
  skipFreeTextDecl: boolean
): DiagnosticMistakeMatch | undefined => {
  const primaryIdx = Math.max(bodyStartIdx, Math.min(mappedLine - 1, rawLines.length - 1));
  for (let idx = bodyStartIdx; idx < rawLines.length; idx++) {
    if (idx === primaryIdx || idx === primaryIdx - 1) {
      continue;
    }
    const hit = scanLineForFullwidth(
      rawLines[idx],
      idx + 1,
      isFlowchart,
      isSequence,
      stopAtAsciiColon,
      skipFreeTextDecl
    );
    if (hit) {
      return hit;
    }
  }
  return undefined;
};

const findIndexTokenOffset = (text: string, token: string): number => {
  let pos = 0;
  while (pos < text.length) {
    const idx = text.indexOf(token, pos);
    if (idx === -1) {
      return -1;
    }
    const beforeOk = idx === 0 || /[\s,]/.test(text[idx - 1]);
    const afterIdx = idx + token.length;
    const afterOk = afterIdx >= text.length || /[\s,]/.test(text[afterIdx]);
    if (beforeOk && afterOk) {
      return idx;
    }
    pos = idx + 1;
  }
  return -1;
};

const detectFlowchartDomainErrors = (
  message: string,
  rawLines: readonly string[],
  bodyStartIdx: number
): DiagnosticMistakeMatch | undefined => {
  // linkStyle applied before any edges exist
  const noEdgesMatch = /cannot apply 'linkstyle\s+([^']+)' because the diagram has no edges/i.exec(
    message
  );
  if (noEdgesMatch) {
    const targetToken = noEdgesMatch[1];
    for (let i = bodyStartIdx; i < rawLines.length; i++) {
      const m = /^(\s*linkstyle\s+)(\S+)/i.exec(rawLines[i]);
      if (m) {
        const idxPos = rawLines[i].indexOf(targetToken, m[1].length);
        return {
          code: 'FLOW_LINKSTYLE_NO_EDGES',
          line: i + 1,
          column: (idxPos !== -1 ? idxPos : m[1].length) + 1,
          hint: "Cannot apply 'linkStyle' because the diagram has no edges yet. Add an edge (e.g. 'A --> B') first.",
        };
      }
    }
    return {
      code: 'FLOW_LINKSTYLE_NO_EDGES',
      line: bodyStartIdx + 1,
      column: 1,
      hint: "Cannot apply 'linkStyle' because the diagram has no edges yet. Add an edge (e.g. 'A --> B') first.",
    };
  }

  // linkStyle edge index out of bounds
  const oobMatch = /the index (\S+) for linkstyle is out of bounds.*between 0 and (\d+)/i.exec(
    message
  );
  if (oobMatch) {
    const badIndex = oobMatch[1];
    const maxIndex = oobMatch[2];
    let fallbackLineIdx = -1;
    let fallbackCol = 1;
    for (let i = bodyStartIdx; i < rawLines.length; i++) {
      const lineText = rawLines[i];
      const m = /^(\s*linkstyle\s+)([^\n]+)/i.exec(lineText);
      if (m) {
        if (fallbackLineIdx === -1) {
          fallbackLineIdx = i;
          fallbackCol = m[1].length + 1;
        }
        const tokenOffset = findIndexTokenOffset(m[2], badIndex);
        if (tokenOffset !== -1) {
          const colOffset = m[1].length + tokenOffset;
          const fixedLine =
            lineText.length <= MAX_SUGGESTION_LENGTH
              ? `${lineText.slice(0, colOffset)}0${lineText.slice(colOffset + badIndex.length)}`
              : undefined;
          return {
            code: 'FLOW_LINKSTYLE_OOB',
            line: i + 1,
            column: colOffset + 1,
            hint: `Edge index ${badIndex} for 'linkStyle' is out of bounds (valid indices: 0 to ${maxIndex}). Did you mean 'linkStyle 0 ...'?`,
            suggestion: fixedLine,
          };
        }
      }
    }
    return {
      code: 'FLOW_LINKSTYLE_OOB',
      line: (fallbackLineIdx !== -1 ? fallbackLineIdx : bodyStartIdx) + 1,
      column: fallbackCol,
      hint: `Edge index ${badIndex} for 'linkStyle' is out of bounds (valid indices: 0 to ${maxIndex}). Did you mean 'linkStyle 0 ...'?`,
    };
  }

  // Bare `subgraph` without ID or title
  if (/'subgraph' requires an id or title/i.test(message)) {
    for (let i = bodyStartIdx; i < rawLines.length; i++) {
      const m = /^(\s*)subgraph\s*(?:;.*)?$/i.exec(rawLines[i]);
      if (m) {
        return {
          code: 'FLOW_BARE_SUBGRAPH',
          line: i + 1,
          column: m[1].length + 1,
          hint: "'subgraph' requires an ID or title. Did you mean 'subgraph MyGroup' or 'subgraph sg1 [My Group]'?",
          suggestion: 'subgraph MyGroup',
        };
      }
    }
    return {
      code: 'FLOW_BARE_SUBGRAPH',
      line: bodyStartIdx + 1,
      column: 1,
      hint: "'subgraph' requires an ID or title. Did you mean 'subgraph MyGroup' or 'subgraph sg1 [My Group]'?",
      suggestion: 'subgraph MyGroup',
    };
  }

  return undefined;
};

const findFlowSingleDashArrow = (line: string): number => {
  let inDoubleQuote = false;
  let bracketDepth = 0;
  let parenDepth = 0;
  let braceDepth = 0;

  for (let i = 0; i < line.length - 1; i++) {
    const ch = line[i];
    if (ch === '\\' && inDoubleQuote) {
      i++;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }
    if (inDoubleQuote) {
      continue;
    }
    if (ch === '[') {
      bracketDepth++;
      continue;
    }
    if (ch === ']' && bracketDepth > 0) {
      bracketDepth--;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth--;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      continue;
    }
    if (ch === '}' && braceDepth > 0) {
      braceDepth--;
      continue;
    }
    if (
      bracketDepth === 0 &&
      parenDepth === 0 &&
      braceDepth === 0 &&
      ch === '-' &&
      line[i + 1] === '>'
    ) {
      const prev = i > 0 ? line[i - 1] : '';
      if (prev !== '-' && prev !== '.') {
        return i;
      }
    }
  }
  return -1;
};

const findUnclosedSubgraph = (
  rawLines: readonly string[],
  bodyStartIdx: number
): DiagnosticMistakeMatch | undefined => {
  const stack: { line: number; col: number }[] = [];
  for (let i = bodyStartIdx; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (isCommentRawLine(line)) {
      continue;
    }
    const openMatch = /^(\s*)subgraph\b/i.exec(line);
    if (openMatch) {
      stack.push({ line: i + 1, col: openMatch[1].length + 1 });
      continue;
    }
    if (/^\s*end\s*(?:;.*)?$/.test(line) && stack.length > 0) {
      stack.pop();
    }
  }
  const opener = stack.at(-1);
  if (!opener) {
    return undefined;
  }
  return {
    code: 'UNCLOSED_SUBGRAPH',
    line: opener.line,
    column: opener.col,
    hint: `Unclosed 'subgraph' opened on line ${opener.line}. Did you mean to add a matching 'end' line?`,
    suggestion: 'end',
  };
};

const findUnclosedQuoteOnLines = (
  rawLines: readonly string[],
  startIdx: number
): DiagnosticMistakeMatch | undefined => {
  let inQuote = false;
  let openLine = -1;
  let openCol = -1;
  for (let i = startIdx; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (!inQuote && isCommentRawLine(line)) {
      continue;
    }
    for (let j = 0; j < line.length; j++) {
      if (line[j] === '\\' && inQuote) {
        j++;
        continue;
      }
      if (line[j] === '"') {
        if (inQuote) {
          inQuote = false;
          openLine = -1;
          openCol = -1;
        } else {
          inQuote = true;
          openLine = i + 1;
          openCol = j + 1;
        }
      }
    }
  }
  if (inQuote && openLine !== -1 && openCol !== -1) {
    const offendingLine = rawLines[openLine - 1] ?? '';
    let suggestion: string | undefined;
    if (offendingLine.length <= MAX_SUGGESTION_LENGTH) {
      const prevChar = openCol >= 2 ? offendingLine[openCol - 2] : '';
      const expectedCloser =
        prevChar === '[' ? ']' : prevChar === '(' ? ')' : prevChar === '{' ? '}' : undefined;
      let insertAt = offendingLine.length;
      for (let k = openCol; k < offendingLine.length; k++) {
        const ch = offendingLine[k];
        if (expectedCloser ? ch === expectedCloser : ch === ']' || ch === ')' || ch === '}') {
          insertAt = k;
          break;
        }
      }
      suggestion = `${offendingLine.slice(0, insertAt)}"${offendingLine.slice(insertAt)}`;
    }
    return {
      code: 'FLOW_UNCLOSED_QUOTE',
      line: openLine,
      column: openCol,
      hint: `Unclosed double quote '"' starting at line ${openLine}, column ${openCol}. Did you mean to close it with '"'?`,
      suggestion,
    };
  }
  return undefined;
};

const buildBracketCloseMap = (line: string): Map<number, number> => {
  const matchClose = new Map<number, number>();
  const stack: number[] = [];
  let inDoubleQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && inDoubleQuote) {
      i++;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }
    if (inDoubleQuote) {
      continue;
    }
    if (ch === '[') {
      stack.push(i);
    } else if (ch === ']' && stack.length > 0) {
      const openIdx = stack.pop();
      if (openIdx !== undefined) {
        matchClose.set(openIdx, i);
      }
    }
  }
  return matchClose;
};

const findFlowUnquotedSpecialLabel = (
  line: string,
  lineNumber: number
): DiagnosticMistakeMatch | undefined => {
  const matchClose = buildBracketCloseMap(line);
  let i = 0;
  while (i < line.length) {
    if (line[i] !== '[') {
      i++;
      continue;
    }
    const outerCloseIdx = matchClose.get(i);
    if (outerCloseIdx === undefined || outerCloseIdx <= i) {
      i++;
      continue;
    }
    const nextChar = line[i + 1];
    // Skip quoted labels `A["..."]` and compound shape openers `[(`, `[[`, `[/`, `[\`
    if (
      nextChar === undefined ||
      nextChar === '"' ||
      nextChar === '[' ||
      nextChar === '(' ||
      nextChar === '/' ||
      nextChar === '\\'
    ) {
      i = outerCloseIdx + 1;
      continue;
    }
    let idStart = i;
    while (idStart > 0 && !/[\s();[\]{}]/.test(line[idStart - 1])) {
      idStart--;
    }
    const nodeId = line.slice(idStart, i);
    if (!nodeId) {
      i = outerCloseIdx + 1;
      continue;
    }
    const inner = line.slice(i + 1, outerCloseIdx);
    const specialIdx = inner.search(/[()[\]{}]/);
    if (specialIdx !== -1) {
      const specialChar = inner[specialIdx];
      const displayId = nodeId.length > 24 ? `${nodeId.slice(0, 21)}...` : nodeId;
      const displayInner = inner.length > 40 ? `${inner.slice(0, 37)}...` : inner;
      const suggestion =
        line.length <= MAX_SUGGESTION_LENGTH && !inner.includes('"')
          ? `${line.slice(0, i + 1)}"${inner}"${line.slice(outerCloseIdx)}`
          : undefined;
      return {
        code: 'FLOW_UNQUOTED_SPECIAL_LABEL',
        line: lineNumber,
        column: i + 1 + specialIdx + 1,
        hint: `Unquoted '${specialChar}' inside '[...]' node label conflicts with shape delimiters. Did you mean '${displayId}["${displayInner}"]'?`,
        suggestion,
      };
    }
    i = outerCloseIdx + 1;
  }
  return undefined;
};

const findFlowUnclosedBracket = (
  line: string,
  lineNumber: number
): DiagnosticMistakeMatch | undefined => {
  const stack: { ch: string; col: number }[] = [];
  const closerFor: Record<string, string> = { '[': ']', '(': ')', '{': '}' };
  const openerFor: Record<string, string> = { ']': '[', ')': '(', '}': '{' };
  let inDoubleQuote = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && inDoubleQuote) {
      i++;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }
    if (inDoubleQuote) {
      continue;
    }
    if (ch === '[' || ch === '(' || ch === '{') {
      stack.push({ ch, col: i + 1 });
      continue;
    }
    if (ch === ']' || ch === ')' || ch === '}') {
      const expectedOpener = openerFor[ch];
      if (stack.length > 0 && stack.at(-1)?.ch === expectedOpener) {
        stack.pop();
      }
    }
  }

  const opener = stack.at(-1);
  if (!opener) {
    return undefined;
  }
  const closer = closerFor[opener.ch];
  let suggestion: string | undefined;
  if (line.length <= MAX_SUGGESTION_LENGTH) {
    let closers = closer;
    let prevCol = opener.col;
    for (let s = stack.length - 2; s >= 0; s--) {
      if (stack[s].col !== prevCol - 1) {
        break;
      }
      closers += closerFor[stack[s].ch];
      prevCol = stack[s].col;
    }
    const tail = line.slice(opener.col);
    const arrowOffset = tail.search(/-->|---|-\.->|==>|;/);
    let insertAt = arrowOffset !== -1 ? opener.col + arrowOffset : line.length;
    while (insertAt > opener.col && (line[insertAt - 1] === ' ' || line[insertAt - 1] === '\t')) {
      insertAt--;
    }
    suggestion = `${line.slice(0, insertAt)}${closers}${line.slice(insertAt)}`;
  }
  return {
    code: 'FLOW_UNCLOSED_BRACKET',
    line: lineNumber,
    column: opener.col,
    hint: `Unclosed '${opener.ch}' shape delimiter starting at line ${lineNumber}, column ${opener.col}. Did you mean to close it with '${closer}'?`,
    suggestion,
  };
};

const findFlowReservedEndKeyword = (
  line: string,
  lineNumber: number
): DiagnosticMistakeMatch | undefined => {
  if (/^\s*end\s*(?:;.*)?$/.test(line)) {
    return undefined;
  }
  let inQuote = false;
  let bracketDepth = 0;
  let parenDepth = 0;
  let braceDepth = 0;
  let masked = '';

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && inQuote) {
      masked += '  ';
      i++;
      continue;
    }
    if (ch === '"') {
      inQuote = !inQuote;
      masked += ' ';
      continue;
    }
    if (inQuote) {
      masked += ' ';
      continue;
    }
    if (ch === '[') {
      bracketDepth++;
      masked += ch;
      continue;
    }
    if (ch === ']' && bracketDepth > 0) {
      bracketDepth--;
      masked += ch;
      continue;
    }
    if (ch === '(') {
      parenDepth++;
      masked += ch;
      continue;
    }
    if (ch === ')' && parenDepth > 0) {
      parenDepth--;
      masked += ch;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      masked += ch;
      continue;
    }
    if (ch === '}' && braceDepth > 0) {
      braceDepth--;
      masked += ch;
      continue;
    }
    masked += bracketDepth === 0 && parenDepth === 0 && braceDepth === 0 ? ch : ' ';
  }

  const endMatch = /\bend\b/.exec(masked);
  if (!endMatch) {
    return undefined;
  }
  const suggestion =
    line.length <= MAX_SUGGESTION_LENGTH
      ? `${line.slice(0, endMatch.index)}End${line.slice(endMatch.index + 3)}`
      : undefined;
  return {
    code: 'FLOW_RESERVED_END_KEYWORD',
    line: lineNumber,
    column: endMatch.index + 1,
    hint: "'end' is a reserved keyword in flowcharts (closes 'subgraph'). Did you mean 'End' or 'endNode[\"end\"]'?",
    suggestion,
  };
};

const detectFlowchartSyntaxMistakes = (
  rawLines: readonly string[],
  mappedLine: number,
  bodyStartIdx: number,
  isEofError: boolean
): DiagnosticMistakeMatch | undefined => {
  const targetIdx = Math.max(bodyStartIdx, Math.min(mappedLine - 1, rawLines.length - 1));
  const candidateIndices = [targetIdx];
  if (targetIdx - 1 >= bodyStartIdx) {
    candidateIndices.push(targetIdx - 1);
  }

  const unclosedQuote = findUnclosedQuoteOnLines(rawLines, bodyStartIdx);
  if (unclosedQuote) {
    return unclosedQuote;
  }

  if (isEofError) {
    const unclosedSubgraph = findUnclosedSubgraph(rawLines, bodyStartIdx);
    if (unclosedSubgraph) {
      return unclosedSubgraph;
    }
  }

  for (const idx of candidateIndices) {
    const line = rawLines[idx] ?? '';
    if (isCommentRawLine(line)) {
      continue;
    }
    const lineNum = idx + 1;

    const singleDashIdx = findFlowSingleDashArrow(line);
    if (singleDashIdx !== -1) {
      const suggestion =
        line.length <= MAX_SUGGESTION_LENGTH
          ? `${line.slice(0, singleDashIdx)}-->${line.slice(singleDashIdx + 2)}`
          : undefined;
      return {
        code: 'FLOW_SINGLE_DASH_ARROW',
        line: lineNum,
        column: singleDashIdx + 1,
        hint: "Flowchart arrows require at least two dashes. Did you mean '-->' (solid) or '-.->' (dotted)?",
        suggestion,
      };
    }

    const specialLabel = findFlowUnquotedSpecialLabel(line, lineNum);
    if (specialLabel) {
      return specialLabel;
    }

    const unclosedBracket = findFlowUnclosedBracket(line, lineNum);
    if (unclosedBracket) {
      return unclosedBracket;
    }

    const reservedEnd = findFlowReservedEndKeyword(line, lineNum);
    if (reservedEnd) {
      return reservedEnd;
    }
  }

  return findUnclosedSubgraph(rawLines, bodyStartIdx);
};

const detectSequenceDomainErrors = (
  message: string,
  rawLines: readonly string[],
  mappedLine: number,
  column: number,
  bodyStartIdx: number,
  hasExplicitPosition: boolean
): DiagnosticMistakeMatch | undefined => {
  const deactivateMatch = /trying to inactivate an inactive participant \((.+)\)/i.exec(message);
  if (deactivateMatch) {
    const actor = deactivateMatch[1];
    const displayActor = actor.length > 40 ? `${actor.slice(0, 37)}...` : actor;
    let targetLine = mappedLine;
    let targetCol = column;
    if (!hasExplicitPosition) {
      for (let i = bodyStartIdx; i < rawLines.length; i++) {
        const m = /^(\s*)deactivate\s+(\S+)/i.exec(rawLines[i]);
        if (m && m[2] === actor) {
          targetLine = i + 1;
          targetCol = m[1].length + 1;
          break;
        }
      }
    }
    return {
      code: 'SEQ_DEACTIVATE_INACTIVE',
      line: targetLine,
      column: targetCol,
      hint: `Cannot deactivate '${displayActor}' because it is not active. Did you mean to add 'activate ${displayActor}' (or 'Alice->>+${displayActor}: ...') before line ${targetLine}?`,
    };
  }

  const lifecycleMatch =
    /the (created|destroyed) participant (.+?) does not have an associated (creating|destroying) message/i.exec(
      message
    );
  if (lifecycleMatch) {
    const kind = lifecycleMatch[1].toLowerCase();
    const actor = lifecycleMatch[2];
    const displayActor = actor.length > 40 ? `${actor.slice(0, 37)}...` : actor;
    return {
      code: 'SEQ_CREATE_DESTROY_MISMATCH',
      line: mappedLine,
      column,
      hint: `The ${kind} participant '${displayActor}' must be used in the immediately following message. Did you mean to target '${displayActor}' in the next message?`,
    };
  }

  return undefined;
};

const findUnclosedSequenceBlock = (
  rawLines: readonly string[],
  bodyStartIdx: number
): DiagnosticMistakeMatch | undefined => {
  const stack: { keyword: string; line: number; col: number }[] = [];
  for (let i = bodyStartIdx; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (isSequenceCommentRawLine(line)) {
      continue;
    }
    const openMatch = /^(\s*)(loop|alt|opt|par_over|par|critical|break|rect|box)(?=[\s#;]|$)/i.exec(
      line
    );
    if (openMatch) {
      stack.push({
        keyword: openMatch[2].toLowerCase(),
        line: i + 1,
        col: openMatch[1].length + 1,
      });
      continue;
    }
    if (/^\s*end\s*(?:(?:[#;]|%%).*)?$/i.test(line) && stack.length > 0) {
      stack.pop();
    }
  }
  const opener = stack.at(-1);
  if (!opener) {
    return undefined;
  }
  return {
    code: 'SEQ_UNCLOSED_BLOCK',
    line: opener.line,
    column: opener.col,
    hint: `Unclosed '${opener.keyword}' block opened on line ${opener.line}. Did you mean to close it with 'end'?`,
    suggestion: 'end',
  };
};

const detectSequenceSyntaxMistakes = (
  rawLines: readonly string[],
  mappedLine: number,
  bodyStartIdx: number,
  isEofError: boolean
): DiagnosticMistakeMatch | undefined => {
  if (isEofError) {
    const unclosedBlock = findUnclosedSequenceBlock(rawLines, bodyStartIdx);
    if (unclosedBlock) {
      return unclosedBlock;
    }
  }

  const targetIdx = Math.max(bodyStartIdx, Math.min(mappedLine - 1, rawLines.length - 1));
  const candidateIndices = [targetIdx];
  if (targetIdx - 1 >= bodyStartIdx) {
    candidateIndices.push(targetIdx - 1);
  }

  for (const idx of candidateIndices) {
    const line = rawLines[idx] ?? '';
    if (
      isSequenceCommentRawLine(line) ||
      line.includes(':') ||
      SEQUENCE_NON_MESSAGE_LINE_RE.test(line)
    ) {
      continue;
    }
    const arrowMatch =
      /^(\s*[^\s:][^\n:]*?(?:<<?--?>>?|--?>>?|--?[)x]|--?>)[+-]?\s*)([^\s,:;]+)(.*)$/.exec(line);
    if (arrowMatch) {
      const prefixWithArrow = arrowMatch[1];
      const targetActor = arrowMatch[2];
      const rest = arrowMatch[3].trim();
      const targetEndIdx = prefixWithArrow.length + targetActor.length;
      const beforeColon = line.slice(0, targetEndIdx).trimStart();
      const displayBefore =
        beforeColon.length > 40 ? `${beforeColon.slice(0, 37)}...` : beforeColon;
      const displayRest = rest.length > 40 ? `${rest.slice(0, 37)}...` : rest;
      const example = displayRest
        ? `${displayBefore}: ${displayRest}`
        : `${displayBefore}: message`;
      let fullSuggestion: string | undefined;
      if (line.length <= MAX_SUGGESTION_LENGTH) {
        fullSuggestion = rest ? `${beforeColon}: ${rest}` : `${beforeColon}: message`;
      }
      return {
        code: 'SEQ_MISSING_COLON',
        line: idx + 1,
        column: targetEndIdx + 1,
        hint: `Sequence messages require ':' before the message text. Did you mean '${example}'?`,
        suggestion: fullSuggestion,
      };
    }
  }

  return findUnclosedSequenceBlock(rawLines, bodyStartIdx);
};

interface ClassBlockStackFrame {
  entry: ClassDiagramBlockEntry;
  extraBraceDepth: number;
}

const isClassKeywordDelimiter = (ch: string | undefined): boolean =>
  ch === undefined || ch === ' ' || ch === '\t' || ch === '`' || ch === '{';

const isIdentifierCharCode = (code: number): boolean =>
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x61 && code <= 0x7a) ||
  code === 0x5f ||
  code === 0x2d ||
  code >= 0x80;

const matchAccDirectiveAt = (
  line: string,
  pos: number
): { kind: 'descr-block' | 'single-line'; nextIdx: number } | undefined => {
  if (pos > 0 && isIdentifierCharCode(line.charCodeAt(pos - 1))) {
    return undefined;
  }
  const slice8 = line.slice(pos, pos + 8).toLowerCase();
  const isAccDescr = slice8 === 'accdescr';
  const isAccTitle = slice8 === 'acctitle';
  if (!isAccDescr && !isAccTitle) {
    return undefined;
  }
  let scan = pos + 8;
  while (scan < line.length && (line[scan] === ' ' || line[scan] === '\t')) {
    scan++;
  }
  if (isAccDescr && line[scan] === '{') {
    return { kind: 'descr-block', nextIdx: scan + 1 };
  }
  if (line[scan] === ':') {
    return { kind: 'single-line', nextIdx: line.length };
  }
  return undefined;
};

const extractClassOrNamespaceName = (
  line: string,
  afterKeywordIdx: number
): { name?: string; nextIdx: number } => {
  let pos = afterKeywordIdx;
  while (pos < line.length && (line[pos] === ' ' || line[pos] === '\t')) {
    pos++;
  }
  if (pos >= line.length) {
    return { name: undefined, nextIdx: pos };
  }
  const first = line[pos];
  if (
    first === '{' ||
    first === '}' ||
    first === '[' ||
    first === ':' ||
    first === '<' ||
    (first === '%' && line[pos + 1] === '%')
  ) {
    return { name: undefined, nextIdx: pos };
  }

  // Backtick-quoted class or namespace name (e.g. `My{Class}` or `List`~T~)
  if (first === '`') {
    const closeTick = line.indexOf('`', pos + 1);
    if (closeTick === -1) {
      const raw = line.slice(pos + 1).trim();
      return { name: raw || undefined, nextIdx: line.length };
    }
    let name = line.slice(pos + 1, closeTick);
    pos = closeTick + 1;
    if (line[pos] === '~') {
      const genericStart = pos;
      let inTilde = false;
      while (pos < line.length) {
        const ch = line[pos];
        if (ch === '~') {
          inTilde = !inTilde;
          pos++;
          continue;
        }
        if (
          ch === '{' ||
          ch === '}' ||
          (ch === '%' && line[pos + 1] === '%') ||
          (!inTilde && (ch === ' ' || ch === '\t' || ch === '[' || ch === ':' || ch === '<'))
        ) {
          break;
        }
        pos++;
      }
      name += line.slice(genericStart, pos);
    }
    return { name: name || undefined, nextIdx: pos };
  }

  // Regular identifier, dotted name, or generic name (e.g. Animal, Core.Order, List~T~, Map~K, V~)
  const start = pos;
  let inTilde = false;
  while (pos < line.length) {
    const ch = line[pos];
    if (ch === '~') {
      inTilde = !inTilde;
      pos++;
      continue;
    }
    if (
      ch === '{' ||
      ch === '}' ||
      (ch === '%' && line[pos + 1] === '%') ||
      (!inTilde &&
        (ch === ' ' ||
          ch === '\t' ||
          ch === '[' ||
          ch === ']' ||
          ch === ':' ||
          ch === '<' ||
          ch === '>' ||
          ch === ';'))
    ) {
      break;
    }
    pos++;
  }
  const name = line.slice(start, pos).trim();
  return { name: name || undefined, nextIdx: pos };
};

/**
 * Performs a single-pass O(N) structural scan of a Mermaid Class diagram to track
 * `class { ... }`, `namespace { ... }`, and `accDescr { ... }` blocks, per-line
 * structural contexts, and any illegal nested `{` inside an open `class` body.
 *
 * Ignores `%%` comments, `%%{...}%%` directives, `"..."` strings, and backtick-quoted names.
 */
export function scanClassDiagramStructure(
  rawLines: readonly string[],
  startLineIndex = 0
): ClassDiagramStructure {
  const safeStart = Number.isFinite(startLineIndex)
    ? Math.max(0, Math.min(Math.floor(startLineIndex), rawLines.length))
    : 0;

  const lineContexts: ClassDiagramLineContext[] = [];
  for (let i = 0; i < safeStart; i++) {
    lineContexts.push({ inClassBody: false, inNamespaceBody: false, inAccDescr: false });
  }

  const blockStack: ClassBlockStackFrame[] = [];
  let namespaceDepth = 0;
  let nestedBraceInClass: ClassDiagramStructure['nestedBraceInClass'];
  let inAccDescr = false;
  let inDirective = false;

  for (let i = safeStart; i < rawLines.length; i++) {
    const line = rawLines[i];
    const startTop = blockStack.at(-1);
    const startInClass = !inAccDescr && startTop?.entry.kind === 'class';
    const startInNamespace = !inAccDescr && namespaceDepth > 0;
    lineContexts.push({
      inClassBody: startInClass,
      inNamespaceBody: startInNamespace,
      inAccDescr,
    });

    let pos = 0;
    let pendingHeader: ClassDiagramBlockEntry | undefined;
    let inDoubleQuote = false;
    let inBacktick = false;
    let atStatementStart = !inAccDescr && !startInClass;

    while (pos < line.length) {
      if (inDirective) {
        const directiveEnd = line.indexOf('}%%', pos);
        if (directiveEnd === -1) {
          break;
        }
        inDirective = false;
        pos = directiveEnd + 3;
        continue;
      }

      if (inAccDescr) {
        const closeBrace = line.indexOf('}', pos);
        if (closeBrace === -1) {
          break;
        }
        inAccDescr = false;
        pos = closeBrace + 1;
        atStatementStart = blockStack.at(-1)?.entry.kind !== 'class';
        continue;
      }

      const ch = line[pos];

      if (inDoubleQuote) {
        if (ch === '"') {
          inDoubleQuote = false;
        }
        pos++;
        continue;
      }

      if (inBacktick) {
        if (ch === '`') {
          inBacktick = false;
        }
        pos++;
        continue;
      }

      if (ch === '%' && line[pos + 1] === '%') {
        if (line[pos + 2] === '{') {
          const directiveEnd = line.indexOf('}%%', pos + 3);
          if (directiveEnd === -1) {
            inDirective = true;
            break;
          }
          pos = directiveEnd + 3;
          continue;
        }
        break;
      }

      if (ch === '"') {
        if (atStatementStart) {
          pendingHeader = undefined;
          atStatementStart = false;
        }
        inDoubleQuote = true;
        pos++;
        continue;
      }

      if (ch === '`') {
        if (atStatementStart) {
          pendingHeader = undefined;
          atStatementStart = false;
        }
        inBacktick = true;
        pos++;
        continue;
      }

      if (ch === ' ' || ch === '\t') {
        pos++;
        continue;
      }

      const topFrame = blockStack.at(-1);
      const inClassBody = topFrame?.entry.kind === 'class';

      if (ch === '{') {
        if (inClassBody && topFrame) {
          nestedBraceInClass ??= {
            line: i + 1,
            col: pos + 1,
            classLine: topFrame.entry.line,
            ...(topFrame.entry.name !== undefined ? { className: topFrame.entry.name } : {}),
            rawLine: line,
          };
          topFrame.extraBraceDepth++;
        } else if (pendingHeader) {
          const openedKind = pendingHeader.kind;
          blockStack.push({ entry: pendingHeader, extraBraceDepth: 0 });
          if (openedKind === 'namespace') {
            namespaceDepth++;
          }
          pendingHeader = undefined;
          atStatementStart = openedKind === 'namespace';
        } else if (topFrame) {
          topFrame.extraBraceDepth++;
          atStatementStart = false;
        } else {
          atStatementStart = false;
        }
        pos++;
        continue;
      }

      if (ch === '}') {
        pendingHeader = undefined;
        if (topFrame) {
          if (topFrame.extraBraceDepth > 0) {
            topFrame.extraBraceDepth--;
          } else {
            const popped = blockStack.pop();
            if (popped?.entry.kind === 'namespace') {
              namespaceDepth--;
            }
          }
        }
        atStatementStart = blockStack.at(-1)?.entry.kind !== 'class';
        pos++;
        continue;
      }

      if (ch === ':') {
        if (!inClassBody) {
          if (line[pos + 1] === ':' && line[pos + 2] === ':') {
            pos += 3;
            continue;
          }
          if (line[pos + 1] === ':') {
            pos += 2;
            continue;
          }
          // Single `:` outside a class body starts a free-text LABEL to EOL (e.g. `A --> B : returns {ok}`)
          pendingHeader = undefined;
          break;
        }
        pos++;
        continue;
      }

      if (atStatementStart && !inClassBody) {
        const accMatch = matchAccDirectiveAt(line, pos);
        if (accMatch) {
          pendingHeader = undefined;
          atStatementStart = false;
          if (accMatch.kind === 'descr-block') {
            inAccDescr = true;
            pos = accMatch.nextIdx;
            continue;
          }
          break;
        }

        if (line.startsWith('class', pos) && isClassKeywordDelimiter(line[pos + 5])) {
          const { name, nextIdx } = extractClassOrNamespaceName(line, pos + 5);
          pendingHeader = {
            kind: 'class',
            line: i + 1,
            col: pos + 1,
            ...(name !== undefined ? { name } : {}),
            rawLine: line,
          };
          atStatementStart = false;
          pos = nextIdx;
          continue;
        }

        if (line.startsWith('namespace', pos) && isClassKeywordDelimiter(line[pos + 9])) {
          const { name, nextIdx } = extractClassOrNamespaceName(line, pos + 9);
          pendingHeader = {
            kind: 'namespace',
            line: i + 1,
            col: pos + 1,
            ...(name !== undefined ? { name } : {}),
            rawLine: line,
          };
          atStatementStart = false;
          pos = nextIdx;
          continue;
        }

        pendingHeader = undefined;
        atStatementStart = false;
      }

      pos++;
    }
  }

  const unclosedBlocks = blockStack.map((frame) => frame.entry);
  return {
    unclosedBlocks,
    ...(nestedBraceInClass ? { nestedBraceInClass } : {}),
    lineContexts,
  };
}

const normalizeSuggestion = (
  candidate: string | undefined,
  preserveLeadingIndent = false
): string | undefined => {
  if (!candidate) {
    return undefined;
  }
  const clean = stripXmlControlChars(candidate);
  const normalized = preserveLeadingIndent ? clean.trimEnd() : clean.trim();
  if (!normalized || normalized.length > MAX_SUGGESTION_LENGTH) {
    return undefined;
  }
  return normalized;
};

const finalizeDiagnostic = (params: {
  code?: string;
  message: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  rawLines: readonly string[];
  hint?: string;
  suggestion?: string;
  preserveSuggestionIndent?: boolean;
  diagramType?: string;
}): MermaidErrorDiagnostic => {
  const safeLine = clampPositiveInt(params.line, Math.max(1, params.rawLines.length));
  const rawSourceLine = params.rawLines[safeLine - 1] ?? '';
  const sourceLine = stripXmlControlChars(rawSourceLine);
  const safeColumn = clampPositiveInt(params.column, sourceLine.length + 1);
  const visualColumn = computeVisualColumn(sourceLine, safeColumn);
  const pointer = buildPointer(visualColumn);
  const suggestion = normalizeSuggestion(params.suggestion, params.preserveSuggestionIndent);

  const diagnostic: MermaidErrorDiagnostic = {
    code: params.code,
    message: params.message,
    line: safeLine,
    column: safeColumn,
    visualColumn,
    endLine: params.endLine,
    endColumn: params.endColumn,
    sourceLine,
    pointer,
    hint: params.hint,
    suggestion,
    diagramType: params.diagramType,
    formatted: '',
  };
  diagnostic.formatted = formatErrorDiagnostic(diagnostic);
  return diagnostic;
};

const buildFrontmatterYamlDiagnostic = (
  message: string,
  rawLines: readonly string[],
  line: number,
  column: number
): MermaidErrorDiagnostic => {
  const safeLine = clampPositiveInt(line, Math.max(1, rawLines.length));
  const sourceLine = rawLines[safeLine - 1] ?? '';

  let hint: string;
  let suggestion: string | undefined;
  if (sourceLine.includes('\t') || /tab character/i.test(message)) {
    hint =
      'Invalid YAML frontmatter indentation (tabs are disallowed in YAML). Did you mean spaces (e.g. 2 spaces)?';
    if (sourceLine.includes('\t') && sourceLine.length <= MAX_SUGGESTION_LENGTH) {
      suggestion = sourceLine.replaceAll('\t', '  ');
    }
  } else if (/indentation/i.test(message)) {
    hint = `Invalid YAML frontmatter indentation on line ${safeLine}. Did you mean consistent 2-space indentation?`;
  } else {
    hint = `Invalid YAML frontmatter syntax on line ${safeLine}. Check key-value colons ('key: value') and 2-space indentation.`;
  }

  return finalizeDiagnostic({
    code: 'FRONTMATTER_INVALID_YAML',
    message,
    line: safeLine,
    column,
    rawLines,
    hint,
    suggestion,
    preserveSuggestionIndent: true,
  });
};

const extractYamlMark = (error: unknown): { line: number; column: number } | undefined => {
  if (error === null || typeof error !== 'object' || !('mark' in error)) {
    return undefined;
  }
  const mark = (error as { mark?: unknown }).mark;
  if (mark === null || typeof mark !== 'object') {
    return undefined;
  }
  const line = (mark as { line?: unknown }).line;
  const column = (mark as { column?: unknown }).column;
  if (typeof line === 'number' && Number.isFinite(line)) {
    const safeColumn =
      typeof column === 'number' && Number.isFinite(column) ? Math.max(0, Math.floor(column)) : 0;
    return {
      line: Math.max(0, Math.floor(line)),
      column: safeColumn,
    };
  }
  return undefined;
};

/**
 * Builds a structured, source-aligned diagnostic for a Mermaid parse or validation error
 * without mutating the original error object (additive-only per D-011).
 */
export function buildErrorDiagnostic(
  error: unknown,
  rawText: string,
  options?: BuildErrorDiagnosticOptions
): MermaidErrorDiagnostic {
  const normalizedRaw = normalizeNewlines(rawText ?? '');
  const rawLines = normalizedRaw.split('\n');
  const message = extractRawErrorMessage(error);

  // 1. YAML frontmatter parse error (`js-yaml` YAMLException)
  if (error instanceof Error && error.name === 'YAMLException') {
    const mark = extractYamlMark(error);
    const fmMatch = matchFrontMatter(normalizedRaw);
    if (mark && fmMatch) {
      const firstNewline = normalizedRaw.indexOf('\n');
      const bodyStartIdx =
        firstNewline !== -1 ? normalizedRaw.indexOf(fmMatch.body, firstNewline + 1) : 0;
      const bodyStartLine =
        bodyStartIdx > 0 ? (normalizedRaw.slice(0, bodyStartIdx).match(/\n/g) ?? []).length + 1 : 2;
      return buildFrontmatterYamlDiagnostic(
        message,
        rawLines,
        bodyStartLine + mark.line,
        fmMatch.indent.length + mark.column + 1
      );
    }
    if (mark) {
      return buildFrontmatterYamlDiagnostic(message, rawLines, mark.line + 2, mark.column + 1);
    }
  }

  const frontmatterLineOffset = computeFrontmatterLineOffset(
    normalizedRaw,
    options?.frontmatterLineOffset
  );

  // 2. Unclosed YAML frontmatter (`---` without closing `---`)
  const isFrontmatterUnclosedError =
    options?.diagramType === '---' ||
    /diagrams beginning with --- are not valid/i.test(message) ||
    (error instanceof Error && error.name === 'UnknownDiagramError') ||
    /no diagram type detected/i.test(message);
  if (isFrontmatterUnclosedError) {
    const unclosedFm = findUnclosedFrontmatter(normalizedRaw, rawLines);
    if (unclosedFm) {
      return finalizeDiagnostic({
        code: unclosedFm.code,
        message,
        line: unclosedFm.line,
        column: unclosedFm.column,
        rawLines,
        hint: unclosedFm.hint,
        suggestion: unclosedFm.suggestion,
        diagramType: options?.diagramType,
      });
    }
  }

  // 3. Map parser position (Jison / Langium / Chevrotain) back to exact raw-source coordinates
  const parsedPos = extractParserPosition(error, message, options?.cleanedText);
  const headerIdx = findFirstDiagramHeaderLineIndex(rawLines, frontmatterLineOffset);
  const mapped = parsedPos.hasExplicitPosition
    ? mapCleanedLineToRawLine(
        parsedPos.cleanedLine,
        rawLines,
        options?.cleanedText,
        frontmatterLineOffset
      )
    : {
        line: headerIdx + 1,
        columnShift: 0,
      };
  const baseLine = mapped.line;
  const baseColumn = Math.max(1, parsedPos.column + mapped.columnShift);
  let mappedEndLine: number | undefined;
  if (parsedPos.endLine !== undefined) {
    mappedEndLine =
      parsedPos.endLine === parsedPos.cleanedLine
        ? baseLine
        : mapCleanedLineToRawLine(
            parsedPos.endLine,
            rawLines,
            options?.cleanedText,
            frontmatterLineOffset
          ).line;
  }

  // 4. Missing header space (`graphTD`) & unknown diagram typo / case-sensitivity mismatch
  const headerMistake = detectUnknownDiagramHeader(
    error,
    message,
    rawLines,
    headerIdx,
    options?.diagramType
  );
  if (headerMistake) {
    return finalizeDiagnostic({
      code: headerMistake.code,
      message,
      line: headerMistake.line,
      column: headerMistake.column,
      rawLines,
      hint: headerMistake.hint,
      suggestion: headerMistake.suggestion,
      diagramType: options?.diagramType,
    });
  }

  const headerLine = rawLines[headerIdx] ?? '';
  const isFlowchart = isFlowchartDiagram(options?.diagramType, headerLine);
  const isSequence = isSequenceDiagram(options?.diagramType, headerLine);
  const stopAtAsciiColon = isColonDelimitedDiagram(options?.diagramType, headerLine);
  const skipFreeTextDecl = hasFreeTextDeclarations(options?.diagramType, headerLine);
  const isEofError = /got 'eof'|unexpected end of input/i.test(message);

  // 5. Domain errors (Flowchart `linkStyle`/bare `subgraph`; Sequence `deactivate`/`create`/`destroy`)
  const domainMistake =
    detectFlowchartDomainErrors(message, rawLines, headerIdx) ??
    detectSequenceDomainErrors(
      message,
      rawLines,
      baseLine,
      baseColumn,
      headerIdx,
      parsedPos.hasExplicitPosition
    );
  if (domainMistake) {
    return finalizeDiagnostic({
      code: domainMistake.code,
      message,
      line: domainMistake.line,
      column: domainMistake.column,
      endLine: mappedEndLine,
      endColumn: parsedPos.endColumn,
      rawLines,
      hint: domainMistake.hint,
      suggestion: domainMistake.suggestion,
      diagramType: options?.diagramType,
    });
  }

  // 6. Full-width punctuation in parser error neighborhood (D-011 / D-014)
  const localFullwidthMistake = detectFullwidthInNeighborhood(
    rawLines,
    baseLine,
    headerIdx,
    isFlowchart,
    isSequence,
    stopAtAsciiColon,
    skipFreeTextDecl
  );
  if (localFullwidthMistake) {
    return finalizeDiagnostic({
      code: localFullwidthMistake.code,
      message,
      line: localFullwidthMistake.line,
      column: localFullwidthMistake.column,
      rawLines,
      hint: localFullwidthMistake.hint,
      suggestion: localFullwidthMistake.suggestion,
      diagramType: options?.diagramType,
    });
  }

  // 7. Diagram-family syntax mistake detectors (Flowchart PR #2B, Sequence PR #2C; PR #2D plugs rest)
  let syntaxMistake: DiagnosticMistakeMatch | undefined;
  if (isFlowchart) {
    syntaxMistake = detectFlowchartSyntaxMistakes(rawLines, baseLine, headerIdx, isEofError);
  } else if (isSequence) {
    syntaxMistake = detectSequenceSyntaxMistakes(rawLines, baseLine, headerIdx, isEofError);
  }
  if (syntaxMistake) {
    return finalizeDiagnostic({
      code: syntaxMistake.code,
      message,
      line: syntaxMistake.line,
      column: syntaxMistake.column,
      endLine: mappedEndLine,
      endColumn: parsedPos.endColumn,
      rawLines,
      hint: syntaxMistake.hint,
      suggestion: syntaxMistake.suggestion,
      diagramType: options?.diagramType,
    });
  }

  // 8. Wider diagram-body full-width punctuation fallback (only if Step 7 found no specific mistake)
  const bodyFullwidthMistake = detectFullwidthInBody(
    rawLines,
    baseLine,
    headerIdx,
    isFlowchart,
    isSequence,
    stopAtAsciiColon,
    skipFreeTextDecl
  );
  if (bodyFullwidthMistake) {
    return finalizeDiagnostic({
      code: bodyFullwidthMistake.code,
      message,
      line: bodyFullwidthMistake.line,
      column: bodyFullwidthMistake.column,
      rawLines,
      hint: bodyFullwidthMistake.hint,
      suggestion: bodyFullwidthMistake.suggestion,
      diagramType: options?.diagramType,
    });
  }

  return finalizeDiagnostic({
    message,
    line: baseLine,
    column: baseColumn,
    endLine: mappedEndLine,
    endColumn: parsedPos.endColumn,
    rawLines,
    diagramType: options?.diagramType,
  });
}

/**
 * Builds and attaches a `FRONTMATTER_INVALID_YAML` diagnostic for `js-yaml` frontmatter
 * errors without mutating the original `YAMLException` fields.
 */
export function attachFrontmatterYamlDiagnostic<T>(
  error: T,
  rawText: string,
  line: number,
  column: number
): T {
  if (error === null || typeof error !== 'object' || !Object.isExtensible(error)) {
    return error;
  }
  try {
    const target = error as { diagnostic?: MermaidErrorDiagnostic };
    if (target.diagnostic) {
      return error;
    }
    const normalizedRaw = normalizeNewlines(rawText ?? '');
    const rawLines = normalizedRaw.split('\n');
    const message = extractRawErrorMessage(error);
    const diagnostic = buildFrontmatterYamlDiagnostic(message, rawLines, line, column);
    target.diagnostic = diagnostic;
  } catch {
    // Never replace or mask the caller's original error if diagnostic attachment fails.
  }
  return error;
}

/**
 * Attaches an additive `error.diagnostic` property onto an error object without mutating
 * existing fields (`message`, `str`, `hash`). Idempotent if `error.diagnostic` is already set.
 */
export function attachErrorDiagnostic<T>(
  error: T,
  rawText: string,
  options?: BuildErrorDiagnosticOptions
): T {
  if (error === null || typeof error !== 'object' || !Object.isExtensible(error)) {
    return error;
  }
  try {
    const target = error as { diagnostic?: MermaidErrorDiagnostic };
    if (target.diagnostic) {
      return error;
    }
    target.diagnostic = buildErrorDiagnostic(error, rawText, options);
  } catch {
    // Never replace or mask the caller's original error if diagnostic attachment fails.
  }
  return error;
}
