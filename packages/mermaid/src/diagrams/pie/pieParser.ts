import type { Pie } from '@mermaid-js/parser';
import { parse } from '@mermaid-js/parser';
import { log } from '../../logger.js';
import type { ParserDefinition } from '../../diagram-api/types.js';
import { registerDiagnosticLocation, type DiagnosticLocation } from '../../errorDiagnostics.js';
import { populateCommonDb } from '../common/populateCommonDb.js';
import type { PieDB } from './pieTypes.js';
import { db } from './pieDb.js';

interface PieCstPositionLike {
  line: number;
  character: number;
}

interface PieCstChildNodeLike {
  offset?: number;
  range: { start: PieCstPositionLike; end: PieCstPositionLike };
  text: string;
  grammarSource?: { $container?: { feature?: string } };
}

interface PieCstNodeLike {
  offset?: number;
  range: { start: PieCstPositionLike; end?: PieCstPositionLike };
  text: string;
  content?: readonly PieCstChildNodeLike[];
}

const isWordCharCode = (code: number): boolean =>
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x61 && code <= 0x7a) ||
  code === 0x5f;

const isDigitCharCode = (code: number): boolean => code >= 0x30 && code <= 0x39;

/**
 * Computes the character-length expansion introduced by `encodeEntities` on a single-line slice
 * (`#name;` to `ﬂ°name¶ß` adds +2; `#123;` to `ﬂ°°123¶ß` adds +3) in strictly O(N) time so
 * Langium CST columns align back to the user's raw source line.
 */
const countEncodedEntityExpansion = (slice: string): number => {
  let extra = 0;
  let idx = slice.indexOf('ﬂ°');
  while (idx !== -1) {
    const isInt = slice.charAt(idx + 2) === '°';
    const innerStart = idx + (isInt ? 3 : 2);
    let i = innerStart;
    if (isInt) {
      if (i < slice.length && slice.charCodeAt(i) === 0x2b) {
        i++;
      }
      const digitsStart = i;
      while (i < slice.length && isDigitCharCode(slice.charCodeAt(i))) {
        i++;
      }
      if (i > digitsStart && slice.startsWith('¶ß', i)) {
        extra += 3;
        idx = slice.indexOf('ﬂ°', i + 2);
        continue;
      }
    } else {
      while (i < slice.length && isWordCharCode(slice.charCodeAt(i))) {
        i++;
      }
      if (i > innerStart && slice.startsWith('¶ß', i)) {
        extra += 2;
        idx = slice.indexOf('ﬂ°', i + 2);
        continue;
      }
    }
    idx = slice.indexOf('ﬂ°', Math.max(idx + 2, i));
  }
  return extra;
};

const isPieNumberCharCode = (code: number): boolean =>
  isDigitCharCode(code) || code === 0x2d || code === 0x2e;

const locatePieSectionValue = (cstNode: PieCstNodeLike): DiagnosticLocation => {
  // Primary path: read Langium's exact `value` leaf CST node (immune to trailing `%%` comments
  // and blank / bare `%%` lines absorbed by `EOL`).
  if (cstNode.content) {
    for (const child of cstNode.content) {
      if (child.grammarSource?.$container?.feature === 'value') {
        let entityExtra = 0;
        if (typeof child.offset === 'number' && typeof cstNode.offset === 'number') {
          const relValOffset = child.offset - cstNode.offset;
          if (relValOffset > 0 && relValOffset <= cstNode.text.length) {
            const lastNl = cstNode.text.lastIndexOf('\n', relValOffset - 1);
            entityExtra = countEncodedEntityExpansion(cstNode.text.slice(lastNl + 1, relValOffset));
          }
        }
        const firstCol = Math.max(0, child.range.start.character - entityExtra);
        const lastCol = Math.max(firstCol, child.range.end.character - entityExtra);
        return {
          first_line: child.range.start.line + 1,
          last_line: child.range.end.line + 1,
          first_column: firstCol,
          last_column: lastCol,
        };
      }
    }
  }

  // Fallback path (synthetic CST nodes without `content`): strictly O(N) zero-regex forward scan
  // from opening quote -> closing quote -> `:` -> `NUMBER_PIE` token.
  const { start } = cstNode.range;
  const text = cstNode.text;
  let line = start.line;
  let col = start.character;
  let lineStartIdx = 0;
  let i = 0;

  while (i < text.length && (text.charAt(i) === ' ' || text.charAt(i) === '\t')) {
    i++;
    col++;
  }

  const openQuote = text.charAt(i);
  if (openQuote === '"' || openQuote === "'") {
    i++;
    col++;
    let closed = false;
    while (i < text.length) {
      const ch = text.charAt(i);
      if (
        ch === '\\' &&
        i + 1 < text.length &&
        text.charAt(i + 1) !== '\n' &&
        text.charAt(i + 1) !== '\r'
      ) {
        i += 2;
        col += 2;
        continue;
      }
      if (ch === '\n') {
        i++;
        line++;
        col = 0;
        lineStartIdx = i;
        continue;
      }
      if (ch === '\r') {
        i++;
        continue;
      }
      if (ch === openQuote) {
        i++;
        col++;
        closed = true;
        break;
      }
      i++;
      col++;
    }

    if (closed) {
      while (i < text.length && (text.charAt(i) === ' ' || text.charAt(i) === '\t')) {
        i++;
        col++;
      }
      if (text.charAt(i) === ':') {
        i++;
        col++;
        while (i < text.length && (text.charAt(i) === ' ' || text.charAt(i) === '\t')) {
          i++;
          col++;
        }
        const valStartIdx = i;
        const valStartCol = col;
        while (i < text.length && isPieNumberCharCode(text.charCodeAt(i))) {
          i++;
        }
        if (i > valStartIdx) {
          const entityExtra = countEncodedEntityExpansion(text.slice(lineStartIdx, valStartIdx));
          const firstCol = Math.max(0, valStartCol - entityExtra);
          return {
            first_line: line + 1,
            last_line: line + 1,
            first_column: firstCol,
            last_column: firstCol + (i - valStartIdx),
          };
        }
      }
    }
  }

  // Last-resort fallback: first line span computed in O(firstLine) without regexes.
  let firstLineEnd = text.indexOf('\n');
  if (firstLineEnd === -1) {
    firstLineEnd = text.length;
  }
  while (
    firstLineEnd > 0 &&
    (text.charAt(firstLineEnd - 1) === '\r' ||
      text.charAt(firstLineEnd - 1) === ' ' ||
      text.charAt(firstLineEnd - 1) === '\t')
  ) {
    firstLineEnd--;
  }
  return {
    first_line: start.line + 1,
    last_line: start.line + 1,
    first_column: start.character,
    last_column: start.character + firstLineEnd,
  };
};

const populateDb = (ast: Pie, db: PieDB) => {
  populateCommonDb(ast, db);
  db.setShowData(ast.showData);
  for (const section of ast.sections) {
    try {
      db.addSection(section);
    } catch (error) {
      if (error !== null && typeof error === 'object' && section.$cstNode) {
        registerDiagnosticLocation(error, locatePieSectionValue(section.$cstNode));
      }
      throw error;
    }
  }
};

export const parser: ParserDefinition = {
  parse: async (input: string): Promise<void> => {
    const ast: Pie = await parse('pie', input);
    log.debug(ast);
    populateDb(ast, db);
  },
};
