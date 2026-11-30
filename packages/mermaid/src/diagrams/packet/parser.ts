import type { Packet } from '@mermaid-js/parser';
import { parse } from '@mermaid-js/parser';
import type { ParserDefinition } from '../../diagram-api/types.js';
import { registerDiagnosticLocation, type DiagnosticLocation } from '../../errorDiagnostics.js';
import { log } from '../../logger.js';
import { populateCommonDb } from '../common/populateCommonDb.js';
import { PacketDB } from './db.js';
import type { PacketBlock, PacketWord } from './types.js';

const maxPacketSize = 10_000;

interface PacketCstPositionLike {
  line: number;
  character: number;
}

interface PacketCstChildNodeLike {
  offset?: number;
  range: { start: PacketCstPositionLike; end: PacketCstPositionLike };
  text: string;
  content?: readonly PacketCstChildNodeLike[];
  grammarSource?: { $container?: { feature?: string } };
}

interface PacketCstNodeLike {
  offset?: number;
  range: { start: PacketCstPositionLike; end?: PacketCstPositionLike };
  text: string;
  content?: readonly PacketCstChildNodeLike[];
}

const isWordCharCode = (code: number): boolean =>
  (code >= 0x30 && code <= 0x39) ||
  (code >= 0x41 && code <= 0x5a) ||
  (code >= 0x61 && code <= 0x7a) ||
  code === 0x5f;

const isDigitCharCode = (code: number): boolean => code >= 0x30 && code <= 0x39;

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

const findPacketCstLeaf = (
  children: readonly PacketCstChildNodeLike[] | undefined,
  feature: string,
  depth = 0
): PacketCstChildNodeLike | undefined => {
  if (!children || depth > 4) {
    return undefined;
  }
  for (const child of children) {
    if (child.grammarSource?.$container?.feature === feature) {
      return child;
    }
    if (child.content) {
      const nested = findPacketCstLeaf(child.content, feature, depth + 1);
      if (nested) {
        return nested;
      }
    }
  }
  return undefined;
};

const computeLeafEntityExtra = (
  cstNode: PacketCstNodeLike,
  leaf: PacketCstChildNodeLike
): number => {
  if (typeof leaf.offset === 'number' && typeof cstNode.offset === 'number') {
    const relOffset = leaf.offset - cstNode.offset;
    if (relOffset > 0 && relOffset <= cstNode.text.length) {
      const lastNl = cstNode.text.lastIndexOf('\n', relOffset - 1);
      return countEncodedEntityExpansion(cstNode.text.slice(lastNl + 1, relOffset));
    }
  }
  return 0;
};

const locatePacketCstRange = (
  cstNode: PacketCstNodeLike | undefined,
  startFeature: string,
  endFeature?: string
): DiagnosticLocation | undefined => {
  if (!cstNode) {
    return undefined;
  }
  const startLeaf = findPacketCstLeaf(cstNode.content, startFeature);
  const endLeaf =
    endFeature !== undefined
      ? (findPacketCstLeaf(cstNode.content, endFeature) ?? startLeaf)
      : startLeaf;

  if (startLeaf && endLeaf) {
    const startExtra = computeLeafEntityExtra(cstNode, startLeaf);
    const endExtra = computeLeafEntityExtra(cstNode, endLeaf);
    const firstCol = Math.max(0, startLeaf.range.start.character - startExtra);
    const lastCol =
      endLeaf.range.end.line === startLeaf.range.start.line
        ? Math.max(firstCol, endLeaf.range.end.character - endExtra)
        : Math.max(0, endLeaf.range.end.character - endExtra);
    return {
      first_line: startLeaf.range.start.line + 1,
      last_line: endLeaf.range.end.line + 1,
      first_column: firstCol,
      last_column: lastCol,
    };
  }

  // Fallback path: never use raw `cstNode.range.end` because `EOL` absorbs comments & blank lines.
  const text = cstNode.text;
  let end = 0;
  while (end < text.length) {
    const ch = text.charAt(end);
    if (ch === '\n' || ch === '\r') {
      break;
    }
    end++;
  }
  const lineSlice = text.slice(0, end).trimEnd();
  const extra = countEncodedEntityExpansion(lineSlice);
  const firstCol = cstNode.range.start.character;
  return {
    first_line: cstNode.range.start.line + 1,
    last_line: cstNode.range.start.line + 1,
    first_column: firstCol,
    last_column: firstCol + Math.max(1, lineSlice.length - extra),
  };
};

const populate = (ast: Packet, db: PacketDB) => {
  populateCommonDb(ast, db);
  let lastBit = -1;
  let word: PacketWord = [];
  let row = 1;
  const { bitsPerRow } = db.getConfig();

  for (const astBlock of ast.blocks) {
    let { start, end, bits, label } = astBlock;
    const cstNode = astBlock.$cstNode as PacketCstNodeLike | undefined;
    if (start !== undefined && end !== undefined && end < start) {
      const err = new Error(
        `Packet block ${start} - ${end} is invalid. End must be greater than start.`
      );
      const loc = locatePacketCstRange(cstNode, 'start', 'end');
      if (loc) {
        registerDiagnosticLocation(err, loc);
      }
      throw err;
    }
    start ??= lastBit + 1;
    if (start !== lastBit + 1) {
      const err = new Error(
        `Packet block ${start} - ${end ?? start} is not contiguous. It should start from ${
          lastBit + 1
        }.`
      );
      const loc = locatePacketCstRange(cstNode, 'start');
      if (loc) {
        registerDiagnosticLocation(err, loc);
      }
      throw err;
    }
    if (bits === 0) {
      const err = new Error(`Packet block ${start} is invalid. Cannot have a zero bit field.`);
      const loc = locatePacketCstRange(cstNode, 'bits');
      if (loc) {
        registerDiagnosticLocation(err, loc);
      }
      throw err;
    }
    end ??= start + (bits ?? 1) - 1;
    bits ??= end - start + 1;
    lastBit = end;
    log.debug(`Packet block ${start} - ${lastBit} with label ${label}`);

    while (word.length <= bitsPerRow + 1 && db.getPacket().length < maxPacketSize) {
      let block: Required<PacketBlock>;
      let nextBlock: PacketBlock | undefined;
      try {
        [block, nextBlock] = getNextFittingBlock({ start, end, bits, label }, row, bitsPerRow);
      } catch (err) {
        if (err !== null && typeof err === 'object') {
          const loc = locatePacketCstRange(cstNode, 'start', 'end');
          if (loc) {
            registerDiagnosticLocation(err, loc);
          }
        }
        throw err;
      }
      word.push(block);
      if (block.end + 1 === row * bitsPerRow) {
        db.pushWord(word);
        word = [];
        row++;
      }
      if (!nextBlock) {
        break;
      }
      ({ start, end, bits, label } = nextBlock);
    }
  }
  db.pushWord(word);
};

const getNextFittingBlock = (
  block: PacketBlock,
  row: number,
  bitsPerRow: number
): [Required<PacketBlock>, PacketBlock | undefined] => {
  if (block.start === undefined) {
    throw new Error('start should have been set during first phase');
  }
  if (block.end === undefined) {
    throw new Error('end should have been set during first phase');
  }

  if (block.start > block.end) {
    throw new Error(`Block start ${block.start} is greater than block end ${block.end}.`);
  }

  if (block.end + 1 <= row * bitsPerRow) {
    return [block as Required<PacketBlock>, undefined];
  }

  const rowEnd = row * bitsPerRow - 1;
  const rowStart = row * bitsPerRow;
  return [
    {
      start: block.start,
      end: rowEnd,
      label: block.label,
      bits: rowEnd - block.start,
    },
    {
      start: rowStart,
      end: block.end,
      label: block.label,
      bits: block.end - rowStart,
    },
  ];
};

export const parser: ParserDefinition = {
  // @ts-expect-error - PacketDB is not assignable to DiagramDB
  parser: { yy: undefined },
  parse: async (input: string): Promise<void> => {
    const ast: Packet = await parse('packet', input);
    const db = parser.parser?.yy;
    if (!(db instanceof PacketDB)) {
      throw new Error(
        'parser.parser?.yy was not a PacketDB. This is due to a bug within Mermaid, please report this issue at https://github.com/mermaid-js/mermaid/issues.'
      );
    }
    log.debug(ast);
    populate(ast, db);
  },
};
