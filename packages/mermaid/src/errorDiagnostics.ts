// cspell:ignore chevrotain fullwidth kanban langium levenshtein mindmap sankey treemap xychart zenuml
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
}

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
  (code >= 0x3000 && code <= 0x9fff) ||
  (code >= 0xac00 && code <= 0xd7af) ||
  (code >= 0xf900 && code <= 0xfaff) ||
  (code >= 0xff00 && code <= 0xffef);

/**
 * Returns the monospace display column width of a string.
 * CJK/Fullwidth ranges (`U+3000-U+9FFF`, `U+AC00-U+D7AF`, `U+F900-U+FAFF`, `U+FF00-U+FFEF`)
 * count as width 2; ASCII and emoji code points count as width 1.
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
 * Formats a diagnostic into a human-readable multi-line snippet with aligned caret and hint.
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
  return String(error);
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
  // 1. Jison `hash.loc` (1-based lines, 0-based columns)
  const hash = extractJisonHash(error);
  const loc = hash?.loc;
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
  const isUnknownDiagram =
    (error instanceof Error && error.name === 'UnknownDiagramError') ||
    /no diagram type detected/i.test(message) ||
    (diagramType === undefined && /diagram .* not found/i.test(message));

  if (!isUnknownDiagram) {
    return undefined;
  }

  const headerLine = rawLines[headerIdx] ?? '';
  const headerLineNumber = headerIdx + 1;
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

  for (const canonical of KNOWN_DIAGRAM_KEYWORDS) {
    if (canonical.toLowerCase() === lowerToken && canonical !== token) {
      return {
        code: 'HEADER_CASE_MISMATCH',
        line: headerLineNumber,
        column,
        hint: `Diagram headers are case-sensitive. Did you mean '${canonical}'?`,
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

const finalizeDiagnostic = (params: {
  code?: string;
  message: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  rawLines: readonly string[];
  hint?: string;
  diagramType?: string;
}): MermaidErrorDiagnostic => {
  const safeLine = clampPositiveInt(params.line, Math.max(1, params.rawLines.length));
  const rawSourceLine = params.rawLines[safeLine - 1] ?? '';
  const sourceLine = stripXmlControlChars(rawSourceLine);
  const safeColumn = clampPositiveInt(params.column, sourceLine.length + 1);
  const visualColumn = computeVisualColumn(sourceLine, safeColumn);
  const pointer = buildPointer(visualColumn);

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
  if (sourceLine.includes('\t') || /tab character/i.test(message)) {
    hint =
      'Invalid YAML frontmatter indentation (tabs are disallowed in YAML). Did you mean spaces (e.g. 2 spaces)?';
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

  // 4. Unknown diagram typo / case-sensitivity mismatch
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
      diagramType: options?.diagramType,
    });
  }

  // Extension point for diagram-specific & full-width punctuation mistake detectors (PR #2B–#2D)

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
  if (error === null || typeof error !== 'object') {
    return error;
  }
  const normalizedRaw = normalizeNewlines(rawText ?? '');
  const rawLines = normalizedRaw.split('\n');
  const message = extractRawErrorMessage(error);
  const diagnostic = buildFrontmatterYamlDiagnostic(message, rawLines, line, column);
  (error as { diagnostic?: MermaidErrorDiagnostic }).diagnostic = diagnostic;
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
  if (error === null || typeof error !== 'object') {
    return error;
  }
  const target = error as { diagnostic?: MermaidErrorDiagnostic };
  if (target.diagnostic) {
    return error;
  }
  target.diagnostic = buildErrorDiagnostic(error, rawText, options);
  return error;
}
