import type { Architecture } from '@mermaid-js/parser';
import { parse } from '@mermaid-js/parser';
import type { ParserDefinition } from '../../diagram-api/types.js';
import { registerDiagnosticLocation, type DiagnosticLocation } from '../../errorDiagnostics.js';
import { log } from '../../logger.js';
import { populateCommonDb } from '../common/populateCommonDb.js';
import { ArchitectureDB } from './architectureDb.js';
import type { ArchitectureEdge } from './architectureTypes.js';

interface ArchCstPositionLike {
  line: number;
  character: number;
}

interface ArchCstChildNodeLike {
  offset?: number;
  range: { start: ArchCstPositionLike; end: ArchCstPositionLike };
  text: string;
  content?: readonly ArchCstChildNodeLike[];
  grammarSource?: { $container?: { feature?: string } };
}

interface ArchCstNodeLike {
  offset?: number;
  range: { start: ArchCstPositionLike; end?: ArchCstPositionLike };
  text: string;
  content?: readonly ArchCstChildNodeLike[];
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

const findArchCstLeaf = (
  children: readonly ArchCstChildNodeLike[] | undefined,
  feature: string,
  matchText: string | undefined,
  state: { seen: number; targetOccurrence: number },
  depth = 0
): ArchCstChildNodeLike | undefined => {
  if (!children || depth > 4) {
    return undefined;
  }
  for (const child of children) {
    if (
      child.grammarSource?.$container?.feature === feature &&
      (matchText === undefined || child.text === matchText)
    ) {
      state.seen++;
      if (state.seen === state.targetOccurrence) {
        return child;
      }
    }
    if (child.content) {
      const nested = findArchCstLeaf(child.content, feature, matchText, state, depth + 1);
      if (nested) {
        return nested;
      }
    }
  }
  return undefined;
};

const locateArchCstNode = (
  cstNode: ArchCstNodeLike,
  feature?: string,
  fallbackFeature?: string,
  matchText?: string,
  targetOccurrence = 1
): DiagnosticLocation => {
  const leaf =
    (feature !== undefined
      ? findArchCstLeaf(cstNode.content, feature, matchText, {
          seen: 0,
          targetOccurrence,
        })
      : undefined) ??
    (fallbackFeature !== undefined
      ? findArchCstLeaf(cstNode.content, fallbackFeature, undefined, {
          seen: 0,
          targetOccurrence: 1,
        })
      : undefined);

  if (leaf) {
    let entityExtra = 0;
    if (typeof leaf.offset === 'number' && typeof cstNode.offset === 'number') {
      const relOffset = leaf.offset - cstNode.offset;
      if (relOffset > 0 && relOffset <= cstNode.text.length) {
        const lastNl = cstNode.text.lastIndexOf('\n', relOffset - 1);
        entityExtra = countEncodedEntityExpansion(cstNode.text.slice(lastNl + 1, relOffset));
      }
    }
    const firstCol = Math.max(0, leaf.range.start.character - entityExtra);
    const lastCol = Math.max(firstCol, leaf.range.end.character - entityExtra);
    return {
      first_line: leaf.range.start.line + 1,
      last_line: leaf.range.end.line + 1,
      first_column: firstCol,
      last_column: lastCol,
    };
  }

  // Fallback path (synthetic CST nodes or unmatched feature): never use raw `cstNode.range.end`
  // because `EOL` absorbs trailing `%%` comments and blank lines.
  const text = cstNode.text;
  let end = 0;
  let inBracket = false;
  let quoteChar = '';
  while (end < text.length) {
    const ch = text.charAt(end);
    if (ch === '\n' || ch === '\r') {
      break;
    }
    if (quoteChar.length > 0) {
      if (ch === '\\' && end + 1 < text.length) {
        end += 2;
        continue;
      }
      if (ch === quoteChar) {
        quoteChar = '';
      }
      end++;
      continue;
    }
    if (inBracket) {
      if (ch === ']') {
        inBracket = false;
      } else if (ch === '"' || ch === "'") {
        quoteChar = ch;
      }
      end++;
      continue;
    }
    if (ch === '[') {
      inBracket = true;
      end++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quoteChar = ch;
      end++;
      continue;
    }
    if (ch === '%' && text.charAt(end + 1) === '%') {
      break;
    }
    end++;
  }
  while (end > 0 && (text.charAt(end - 1) === ' ' || text.charAt(end - 1) === '\t')) {
    end--;
  }
  const lineSlice = text.slice(0, end);
  const entityExtra = countEncodedEntityExpansion(lineSlice);
  const cleanLen = Math.max(0, lineSlice.length - entityExtra);
  const firstLine = cstNode.range.start.line + 1;
  const firstCol = Math.max(0, cstNode.range.start.character);
  return {
    first_line: firstLine,
    last_line: firstLine,
    first_column: firstCol,
    last_column: firstCol + cleanLen,
  };
};

const registerArchNodeLocation = (
  error: unknown,
  cstNode: ArchCstNodeLike | undefined,
  feature?: string,
  fallbackFeature?: string,
  matchText?: string,
  targetOccurrence = 1
): void => {
  if (!cstNode || error === null || typeof error !== 'object') {
    return;
  }
  registerDiagnosticLocation(
    error,
    locateArchCstNode(cstNode, feature, fallbackFeature, matchText, targetOccurrence)
  );
};

const populateDb = (ast: Architecture, db: ArchitectureDB) => {
  populateCommonDb(ast, db);
  for (const group of ast.groups) {
    try {
      db.addGroup(group);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      registerArchNodeLocation(
        error,
        group.$cstNode as ArchCstNodeLike | undefined,
        msg.includes('already in use') ? 'id' : 'in'
      );
      throw error;
    }
  }
  for (const service of ast.services) {
    try {
      db.addService({ ...service, type: 'service' });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      registerArchNodeLocation(
        error,
        service.$cstNode as ArchCstNodeLike | undefined,
        msg.includes('already in use') ? 'id' : 'in'
      );
      throw error;
    }
  }
  for (const junction of ast.junctions) {
    try {
      db.addJunction({ ...junction, type: 'junction' });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      registerArchNodeLocation(
        error,
        junction.$cstNode as ArchCstNodeLike | undefined,
        msg.includes('already in use') ? 'id' : 'in'
      );
      throw error;
    }
  }
  for (const edge of ast.edges) {
    try {
      db.addEdge(edge as unknown as ArchitectureEdge);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      let feature: string | undefined;
      let fallbackFeature: string | undefined;
      if (error instanceof TypeError || /reading 'in'|property "in"|\.in\b/i.test(msg)) {
        feature = !db.getNode(edge.lhsId) ? 'lhsId' : !db.getNode(edge.rhsId) ? 'rhsId' : 'lhsId';
      } else if (msg.includes('left-hand') && msg.includes('traverse the group boundary')) {
        feature = 'lhsGroup';
        fallbackFeature = 'lhsId';
      } else if (msg.includes('right-hand') && msg.includes('traverse the group boundary')) {
        feature = 'rhsGroup';
        fallbackFeature = 'rhsId';
      } else if (msg.includes('left-hand')) {
        feature = 'lhsId';
      } else if (msg.includes('right-hand')) {
        feature = 'rhsId';
      } else if (msg.includes('left hand side')) {
        feature = 'lhsDir';
      } else if (msg.includes('right hand side')) {
        feature = 'rhsDir';
      }
      registerArchNodeLocation(
        error,
        edge.$cstNode as ArchCstNodeLike | undefined,
        feature,
        fallbackFeature
      );
      throw error;
    }
  }
  for (const alignment of ast.alignments ?? []) {
    try {
      db.addLayoutHint({ direction: alignment.direction, members: [...alignment.members] });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const refMatch = /references \[([^\]]+)]/.exec(msg);
      const dupMatch = /lists \[([^\]]+)] more than once/.exec(msg);
      if (refMatch) {
        registerArchNodeLocation(
          error,
          alignment.$cstNode as ArchCstNodeLike | undefined,
          'members',
          undefined,
          refMatch[1],
          1
        );
      } else if (dupMatch) {
        registerArchNodeLocation(
          error,
          alignment.$cstNode as ArchCstNodeLike | undefined,
          'members',
          undefined,
          dupMatch[1],
          2
        );
      } else {
        registerArchNodeLocation(error, alignment.$cstNode as ArchCstNodeLike | undefined);
      }
      throw error;
    }
  }
};

export const parser: ParserDefinition = {
  parser: {
    // @ts-expect-error - ArchitectureDB is not assignable to DiagramDB
    yy: undefined,
  },
  parse: async (input: string): Promise<void> => {
    const ast: Architecture = await parse('architecture', input);
    log.debug(ast);
    const db = parser.parser?.yy;
    if (!(db instanceof ArchitectureDB)) {
      throw new Error(
        'parser.parser?.yy was not a ArchitectureDB. This is due to a bug within Mermaid, please report this issue at https://github.com/mermaid-js/mermaid/issues.'
      );
    }
    populateDb(ast, db);
  },
};
