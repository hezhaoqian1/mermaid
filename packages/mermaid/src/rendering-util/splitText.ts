import type { CheckFitFunction, MarkdownLine, MarkdownWord, MarkdownWordType } from './types.js';
import { PROHIBITED_LINE_END_CHARS, PROHIBITED_LINE_START_CHARS } from './handle-markdown-text.js';

const startsWithProhibitedLineStart = (text: string): boolean => {
  if (!text) {
    return false;
  }
  const first = [...text][0];
  return first !== undefined && PROHIBITED_LINE_START_CHARS.has(first);
};

const endsWithProhibitedLineEnd = (text: string): boolean => {
  if (!text) {
    return false;
  }
  const chars = [...text];
  const last = chars[chars.length - 1];
  return last !== undefined && PROHIBITED_LINE_END_CHARS.has(last);
};

/**
 * Splits a string into graphemes if available, otherwise characters.
 */
export function splitTextToChars(text: string): string[] {
  if (Intl.Segmenter) {
    return [...new Intl.Segmenter().segment(text)].map((s) => s.segment);
  }
  return [...text];
}

/**
 * Splits a string into words by using `Intl.Segmenter` if available, or splitting by ' '.
 * `Intl.Segmenter` uses the default locale, which might be different across browsers.
 */
export function splitLineToWords(text: string): string[] {
  if (Intl.Segmenter) {
    return [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)].map(
      (s) => s.segment
    );
  }
  // Split by ' ' removes the ' 's from the result.
  const words = text.split(' ');
  // Add the ' 's back to the result.
  const wordsWithSpaces = words.flatMap((s) => [s, ' ']).filter((s) => s);
  // Remove last space.
  wordsWithSpaces.pop();
  return wordsWithSpaces;
}

function findFittingPrefixLength(
  characters: readonly string[],
  start: number,
  type: MarkdownWordType,
  checkFit: CheckFitFunction
): number {
  const remaining = characters.length - start;
  if (remaining <= 0) {
    return 0;
  }
  // If even the first grapheme does not fit, split 1 grapheme anyway.
  if (!checkFit([{ content: characters[start], type }])) {
    return 1;
  }
  if (remaining === 1) {
    return 1;
  }

  // Exponential search to bound prefix length in O(log k) without slicing huge prefixes.
  let low = 1;
  let high = 2;
  while (
    high < remaining &&
    checkFit([{ content: characters.slice(start, start + high).join(''), type }])
  ) {
    low = high;
    high *= 2;
  }

  if (high >= remaining) {
    if (checkFit([{ content: characters.slice(start).join(''), type }])) {
      return remaining;
    }
    high = remaining - 1;
  } else {
    high -= 1;
  }

  // Binary search in [low + 1, high]: `low` fits and `high + 1` does not fit.
  let left = low + 1;
  let right = high;
  let best = low;
  while (left <= right) {
    const mid = (left + right) >>> 1;
    if (checkFit([{ content: characters.slice(start, start + mid).join(''), type }])) {
      best = mid;
      left = mid + 1;
    } else {
      right = mid - 1;
    }
  }
  return best;
}

/**
 * Splits a word into two parts, the first part fits the width and the remaining part.
 * @param checkFit - Function to check if word fits
 * @param word - Word to split
 * @returns [first part of word that fits, rest of word]
 */
export function splitWordToFitWidth(
  checkFit: CheckFitFunction,
  word: MarkdownWord
): [MarkdownWord, MarkdownWord] {
  const characters = splitTextToChars(word.content);
  const { type } = word;
  if (characters.length === 0) {
    return [
      { content: '', type },
      { content: '', type },
    ];
  }
  const fitLen = findFittingPrefixLength(characters, 0, type, checkFit);
  return [
    { content: characters.slice(0, fitLen).join(''), type },
    { content: characters.slice(fitLen).join(''), type },
  ];
}

/**
 * Splits a line into multiple lines that satisfy the checkFit function.
 * @param line - Line to split
 * @param checkFit - Function to check if line fits
 * @returns Array of lines that fit
 */
export function splitLineToFitWidth(
  line: MarkdownLine,
  checkFit: CheckFitFunction
): MarkdownLine[] {
  if (line.some(({ content }) => content.includes('\n'))) {
    throw new Error('splitLineToFitWidth does not support newlines in the line');
  }

  const lines: MarkdownLine[] = [];
  let index = 0;
  let pendingWord: MarkdownWord | undefined;

  interface StreamUnit {
    tokenEnd: number;
    nextWord: MarkdownWord;
    nextIndex: number;
  }

  const readNextUnit = (
    state: { pending: MarkdownWord | undefined; idx: number },
    out: MarkdownWord[]
  ): StreamUnit => {
    let joiner = '';
    const peek = state.pending ?? line[state.idx];
    if (peek?.content === ' ') {
      joiner = ' ';
      if (state.pending !== undefined) {
        state.pending = undefined;
      } else {
        state.idx++;
      }
    }

    let nextWord: MarkdownWord;
    if (state.pending !== undefined) {
      nextWord = state.pending;
      state.pending = undefined;
    } else if (state.idx < line.length) {
      nextWord = line[state.idx++];
    } else {
      // A standalone trailing space token reached the end of `line`; clear `joiner` so
      // it is emitted once rather than duplicated.
      joiner = '';
      nextWord = { content: ' ', type: 'normal' };
    }

    if (joiner !== '') {
      out.push({ content: joiner, type: 'normal' });
    }
    out.push(nextWord);
    return {
      tokenEnd: out.length,
      nextWord,
      nextIndex: state.idx,
    };
  };

  while (pendingWord !== undefined || index < line.length) {
    const cursor = { pending: pendingWord, idx: index };
    const candidate: MarkdownWord[] = [];
    const firstUnit = readNextUnit(cursor, candidate);

    if (!checkFit(candidate)) {
      pendingWord = undefined;
      index = firstUnit.nextIndex;
      if (firstUnit.nextWord.content) {
        const characters = splitTextToChars(firstUnit.nextWord.content);
        let charOffset = 0;
        while (charOffset < characters.length) {
          const fitLen = findFittingPrefixLength(
            characters,
            charOffset,
            firstUnit.nextWord.type,
            checkFit
          );
          if (charOffset > 0 && charOffset + fitLen === characters.length) {
            pendingWord = {
              content: characters.slice(charOffset).join(''),
              type: firstUnit.nextWord.type,
            };
            break;
          }
          lines.push([
            {
              content: characters.slice(charOffset, charOffset + fitLen).join(''),
              type: firstUnit.nextWord.type,
            },
          ]);
          charOffset += fitLen;
        }
      }
      continue;
    }

    // Exponential + binary search over logical units to bound checkFit calls to O(log k) per line.
    const units: StreamUnit[] = [firstUnit];
    let low = 1;
    let target = 2;
    let reachedEnd = cursor.pending === undefined && cursor.idx >= line.length;
    let overflowed = false;

    while (!reachedEnd) {
      while (units.length < target && (cursor.pending !== undefined || cursor.idx < line.length)) {
        units.push(readNextUnit(cursor, candidate));
      }
      if (checkFit(candidate)) {
        low = units.length;
        reachedEnd = cursor.pending === undefined && cursor.idx >= line.length;
        target *= 2;
      } else {
        overflowed = true;
        break;
      }
    }

    if (!overflowed) {
      lines.push(candidate);
      pendingWord = undefined;
      index = line.length;
      break;
    }

    let left = low + 1;
    let right = units.length - 1;
    let best = low;
    while (left <= right) {
      const mid = (left + right) >>> 1;
      if (checkFit(candidate.slice(0, units[mid - 1].tokenEnd))) {
        best = mid;
        left = mid + 1;
      } else {
        right = mid - 1;
      }
    }

    // Enforce cross-token opening/closing punctuation boundaries when tokens are directly
    // adjacent (e.g. `订单**支付**。` or `（**支付**）`), bounded to at most 2 adjustments so
    // forward progress (`best >= 1`) is always guaranteed.
    let adjustments = 0;
    while (best > 1 && adjustments < 2) {
      const nextUnit = units[best];
      const prevUnit = units[best - 1];
      const adjacent = nextUnit.nextWord.precededBySpace === false;
      if (
        adjacent &&
        (startsWithProhibitedLineStart(nextUnit.nextWord.content) ||
          endsWithProhibitedLineEnd(prevUnit.nextWord.content))
      ) {
        best--;
        adjustments++;
      } else {
        break;
      }
    }

    lines.push(candidate.slice(0, units[best - 1].tokenEnd));
    // Re-queue the failing unit's word (without its dropped joiner space) for the next line.
    const failingUnit = units[best];
    pendingWord = failingUnit.nextWord;
    index = failingUnit.nextIndex;
  }

  return lines;
}
