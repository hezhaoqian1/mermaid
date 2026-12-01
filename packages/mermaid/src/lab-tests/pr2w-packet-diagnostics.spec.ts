// cspell:ignore fullwidth packte packetful packetize accdescr acctitle
import { describe, it, expect, beforeEach } from 'vitest';
import { mermaidAPI } from '../mermaidAPI.js';
import {
  buildErrorDiagnostic,
  isPacketDiagram,
  scanPacketStructure,
  type DiagnosticError,
  type MermaidErrorDiagnostic,
} from '../errorDiagnostics.js';

async function parseAndCaptureError(
  code: string
): Promise<{ error: DiagnosticError; diagnostic: MermaidErrorDiagnostic }> {
  try {
    await mermaidAPI.parse(code);
  } catch (err) {
    const diagErr = err as DiagnosticError;
    expect(diagErr).toBeInstanceOf(Error);
    expect(diagErr.diagnostic).toBeDefined();
    return { error: diagErr, diagnostic: diagErr.diagnostic! };
  }
  throw new Error(`Expected Packet diagram to fail parsing:\n${code}`);
}

async function applyPacketSuggestionAndVerify(
  code: string,
  line: number,
  suggestion: string | undefined
): Promise<string> {
  expect(suggestion, `Expected a verified Try: suggestion for:\n${code}`).toBeDefined();
  const lines = code.split('\n');
  lines[line - 1] = suggestion!;
  const patched = lines.join('\n');
  expect(
    await mermaidAPI.parse(patched),
    `Suggestion failed live mermaidAPI.parse!\nOriginal:\n${code}\nPatched:\n${patched}`
  ).toBeTruthy();
  return patched;
}

describe('PR #2W-1: Packet diagram diagnostics infrastructure & runtime semantic foundation', () => {
  beforeEach(() => {
    mermaidAPI.reset();
  });

  describe('isPacketDiagram & strict English-word exclusion', () => {
    it('identifies packet / packet-beta and rejects error type and unrelated English words', () => {
      expect(isPacketDiagram('packet', 'packet')).toBe(true);
      expect(isPacketDiagram('packet', 'packet-beta')).toBe(true);
      expect(isPacketDiagram('packet-beta', 'packet-beta')).toBe(true);
      expect(isPacketDiagram(undefined, 'packet')).toBe(true);
      expect(isPacketDiagram(undefined, 'packet-beta')).toBe(true);
      expect(isPacketDiagram(undefined, '  packet 0-7: "a"')).toBe(true);
      expect(isPacketDiagram(undefined, 'packet-beta0-7: "a"')).toBe(true);
      expect(isPacketDiagram(undefined, 'packetDiagram')).toBe(true);

      // Never treat diagramType === 'error' as Packet
      expect(isPacketDiagram('error', 'packet')).toBe(false);
      expect(isPacketDiagram('flowchart', 'flowchart TD')).toBe(false);

      // Excluded English words within Levenshtein <= 2 or sharing `packet` prefix
      const excludedWords = [
        'packetize',
        'packetized',
        'packetizing',
        'packetization',
        'packetful',
        'pocket',
        'pockets',
        'picket',
        'racket',
        'jacket',
        'bucket',
        'socket',
        'sockets',
        'ticket',
        'tickets',
        'rocket',
        'market',
        'packed',
        'packer',
        'pack',
        'locket',
        'wicket',
        'basket',
        'gasket',
        'casket',
        'bracket',
        'planet',
        'parent',
        'patent',
      ];
      for (const word of excludedWords) {
        expect(isPacketDiagram('packet', word), `isPacketDiagram('packet', '${word}')`).toBe(false);
        expect(isPacketDiagram(undefined, word), `isPacketDiagram(undefined, '${word}')`).toBe(
          false
        );
        const diag = buildErrorDiagnostic(
          new Error('No diagram type detected matching given configuration'),
          `${word}\n  0-7: "x"`,
          { diagramType: 'error' }
        );
        expect(diag.suggestion ?? '', `False packet suggestion for '${word}'`).not.toMatch(
          /^packet/i
        );
        expect(diag.hint ?? '', `False packet hint for '${word}'`).not.toMatch(/'packet(-beta)?'/i);
      }
    });
  });

  describe('Header diagnostics (aliases, case mismatch, typos, fullwidth, trailing junk)', () => {
    it('diagnoses case mismatch, aliases, spaced headers, fullwidth headers, and trailing colon with verified Try:', async () => {
      const headerCases: { code: string; expectedCode: string; expectedSuggestion: string }[] = [
        {
          code: 'Packet\n  0-15: "Source Port"',
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedSuggestion: 'packet',
        },
        {
          code: 'Packet-Beta\n  0-15: "Source Port"',
          expectedCode: 'HEADER_CASE_MISMATCH',
          expectedSuggestion: 'packet-beta',
        },
        {
          code: 'packte\n  0-15: "Source Port"',
          expectedCode: 'UNKNOWN_DIAGRAM_TYPO',
          expectedSuggestion: 'packet',
        },
        {
          code: 'packet_beta\n  0-15: "Source Port"',
          expectedCode: 'PACKET_HEADER_SYNTAX',
          expectedSuggestion: 'packet-beta',
        },
        {
          code: 'packetDiagram\n  0-15: "Source Port"',
          expectedCode: 'PACKET_HEADER_SYNTAX',
          expectedSuggestion: 'packet',
        },
        {
          code: 'Packet beta\n  0-15: "Source Port"',
          expectedCode: 'PACKET_HEADER_SYNTAX',
          expectedSuggestion: 'packet-beta',
        },
        {
          code: 'ｐａｃｋｅｔ\n  0-15: "Source Port"',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedSuggestion: 'packet',
        },
        {
          code: 'packet－beta\n  0-15: "Source Port"',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedSuggestion: 'packet-beta',
        },
        {
          code: 'packet：\n  0-15: "Source Port"',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedSuggestion: 'packet',
        },
        {
          code: 'packet\u3000\n  0-15: "Source Port"',
          expectedCode: 'FULLWIDTH_PUNCTUATION',
          expectedSuggestion: 'packet',
        },
        {
          code: 'packet:\n  0-15: "Source Port"',
          expectedCode: 'PACKET_HEADER_SYNTAX',
          expectedSuggestion: 'packet',
        },
        {
          code: 'packet-beta:\n  0-15: "Source Port"',
          expectedCode: 'PACKET_HEADER_SYNTAX',
          expectedSuggestion: 'packet-beta',
        },
        {
          code: 'packet LR\n  0-15: "Source Port"',
          expectedCode: 'PACKET_HEADER_SYNTAX',
          expectedSuggestion: 'packet',
        },
        {
          code: 'packet+8: "Byte"',
          expectedCode: 'PACKET_HEADER_SYNTAX',
          expectedSuggestion: 'packet +8: "Byte"',
        },
        {
          code: 'packet0-7: "Byte"',
          expectedCode: 'PACKET_HEADER_SYNTAX',
          expectedSuggestion: 'packet 0-7: "Byte"',
        },
      ];

      for (const tc of headerCases) {
        const { diagnostic } = await parseAndCaptureError(tc.code);
        expect(diagnostic.code, tc.code).toBe(tc.expectedCode);
        expect(diagnostic.line, tc.code).toBe(1);
        expect(diagnostic.suggestion, tc.code).toBe(tc.expectedSuggestion);
        await applyPacketSuggestionAndVerify(tc.code, diagnostic.line, diagnostic.suggestion);
      }
    });
  });

  describe('D-011 verbatim runtime semantic errors & exact WeakMap CST locations', () => {
    it('diagnoses reversed bit range (PACKET_REVERSED_RANGE) past YAML frontmatter & comments without mutating native Error', async () => {
      const code = [
        '---',
        'title: TCP Header',
        '---',
        '%% MSB-first mistake',
        'packet',
        '  0-15: "Source Port"',
        '  31-16: "Destination Port"',
      ].join('\n');

      const { error, diagnostic } = await parseAndCaptureError(code);
      // D-011: verbatim error message & zero synthetic hash
      expect(error.message).toBe(
        'Packet block 31 - 16 is invalid. End must be greater than start.'
      );
      expect((error as { hash?: unknown }).hash).toBeUndefined();

      expect(diagnostic.code).toBe('PACKET_REVERSED_RANGE');
      expect(diagnostic.line).toBe(7);
      expect(diagnostic.column).toBe(3);
      expect(diagnostic.hint).toMatch(/line 7/i);
      expect(diagnostic.hint).toMatch(/31-16/);
      await applyPacketSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);

      // Reversed range where swapping would still break contiguity must omit Try: (zero TRY_FAIL!)
      const unfixableReversed = ['packet', '  0-15: "Source Port"', '  25-20: "Dest Port"'].join(
        '\n'
      );
      const ur = await parseAndCaptureError(unfixableReversed);
      expect(ur.diagnostic.code).toBe('PACKET_REVERSED_RANGE');
      expect(ur.diagnostic.line).toBe(3);
      expect(ur.diagnostic.suggestion).toBeUndefined();
    });

    it('diagnoses non-contiguous blocks (1-based, overlap, gap, single-bit, +bits) with zero TRY_FAIL', async () => {
      // 1. 1-based single block -> verified 0-15
      const oneBasedSingle = ['---', 'title: IPv4', '---', 'packet', '  1-16: "Header"'].join('\n');
      const ob1 = await parseAndCaptureError(oneBasedSingle);
      expect(ob1.error.message).toBe(
        'Packet block 1 - 16 is not contiguous. It should start from 0.'
      );
      expect((ob1.error as { hash?: unknown }).hash).toBeUndefined();
      expect(ob1.diagnostic.code).toBe('PACKET_NON_CONTIGUOUS');
      expect(ob1.diagnostic.line).toBe(5);
      expect(ob1.diagnostic.column).toBe(3);
      expect(ob1.diagnostic.hint).toMatch(/0-based/i);
      const patchedOb1 = await applyPacketSuggestionAndVerify(
        oneBasedSingle,
        ob1.diagnostic.line,
        ob1.diagnostic.suggestion
      );
      expect(patchedOb1).toContain('0-15: "Header"');

      // 2. 1-based multi-block (1-16 then 17-32) must NOT silently widen to 0-16!
      const oneBasedMulti = ['packet', '  1-16: "Source Port"', '  17-32: "Dest Port"'].join('\n');
      const ob2 = await parseAndCaptureError(oneBasedMulti);
      expect(ob2.diagnostic.code).toBe('PACKET_NON_CONTIGUOUS');
      expect(ob2.diagnostic.line).toBe(2);
      expect(ob2.diagnostic.suggestion).toBeUndefined();

      // 3. Overlap (0-15 then 15-31) -> verified 16-31
      const overlap = ['packet', '  0-15: "Source Port"', '  15-31: "Dest Port"'].join('\n');
      const ov = await parseAndCaptureError(overlap);
      expect(ov.diagnostic.code).toBe('PACKET_NON_CONTIGUOUS');
      expect(ov.diagnostic.line).toBe(3);
      expect(ov.diagnostic.column).toBe(3);
      expect(ov.diagnostic.hint).toMatch(/overlaps/i);
      const patchedOv = await applyPacketSuggestionAndVerify(
        overlap,
        ov.diagnostic.line,
        ov.diagnostic.suggestion
      );
      expect(patchedOv).toContain('16-31: "Dest Port"');

      // 4. Gap after +bits (+16 then 18-20) -> verified 16-20
      const gapAfterBits = ['packet', '  +16: "Source Port"', '  18-20: "Flags"'].join('\n');
      const gb = await parseAndCaptureError(gapAfterBits);
      expect(gb.error.message).toBe(
        'Packet block 18 - 20 is not contiguous. It should start from 16.'
      );
      expect(gb.diagnostic.code).toBe('PACKET_NON_CONTIGUOUS');
      expect(gb.diagnostic.line).toBe(3);
      expect(gb.diagnostic.hint).toMatch(/gap/i);
      await applyPacketSuggestionAndVerify(
        gapAfterBits,
        gb.diagnostic.line,
        gb.diagnostic.suggestion
      );

      // 5. Single-bit gap (0-16 then 18: "Flag") -> verified 17: "Flag"
      const singleBitGap = ['packet', '  0-16: "Header"', '  18: "Flag"'].join('\n');
      const sb = await parseAndCaptureError(singleBitGap);
      expect(sb.diagnostic.code).toBe('PACKET_NON_CONTIGUOUS');
      expect(sb.diagnostic.line).toBe(3);
      const patchedSb = await applyPacketSuggestionAndVerify(
        singleBitGap,
        sb.diagnostic.line,
        sb.diagnostic.suggestion
      );
      expect(patchedSb).toContain('17: "Flag"');
    });

    it('diagnoses zero-bit fields (PACKET_ZERO_BITS) and preserves verbatim error & entity alignment', async () => {
      const zeroBits = [
        '---',
        'title: Zero Width Test',
        '---',
        'packet',
        '  0-7: "Version #amp; IHL"',
        '  +0: "Empty"',
      ].join('\n');
      const zb = await parseAndCaptureError(zeroBits);
      expect(zb.error.message).toBe('Packet block 8 is invalid. Cannot have a zero bit field.');
      expect((zb.error as { hash?: unknown }).hash).toBeUndefined();
      expect(zb.diagnostic.code).toBe('PACKET_ZERO_BITS');
      expect(zb.diagnostic.line).toBe(6);
      expect(zb.diagnostic.column).toBe(4);
      const patchedZb = await applyPacketSuggestionAndVerify(
        zeroBits,
        zb.diagnostic.line,
        zb.diagnostic.suggestion
      );
      expect(patchedZb).toContain('+1: "Empty"');

      // When replacing +0 with +1 would break a subsequent explicit range, omit Try: (zero TRY_FAIL!)
      const zeroBeforeExplicit = ['packet', '  0-7: "A"', '  +0: "Empty"', '  8-15: "B"'].join(
        '\n'
      );
      const zbe = await parseAndCaptureError(zeroBeforeExplicit);
      expect(zbe.diagnostic.code).toBe('PACKET_ZERO_BITS');
      expect(zbe.diagnostic.line).toBe(3);
      expect(zbe.diagnostic.suggestion).toBeUndefined();
    });

    it('diagnoses invalid block range from non-integer bitsPerRow (PACKET_INVALID_BLOCK_RANGE)', async () => {
      const badConfig = [
        '---',
        'config:',
        '  packet:',
        '    bitsPerRow: 1.5',
        '---',
        'packet',
        '  0-7: "Byte"',
      ].join('\n');
      const res = await parseAndCaptureError(badConfig);
      expect(res.error.message).toMatch(/block start .* is greater than block end/i);
      expect(res.diagnostic.code).toBe('PACKET_INVALID_BLOCK_RANGE');
      expect(res.diagnostic.line).toBe(7);
    });
  });

  describe('Live-parity scanner & zero-FP CJK preservation', () => {
    it('matches live mermaidAPI.parse across 12 valid Packet diagrams (including CJK & quirky Langium forms)', async () => {
      const validDiagrams = [
        // 1. Empty packet & packet-beta
        'packet',
        'packet-beta',
        // 2. PacketTokenBuilder quirk (`packet-beta` lacks `longer_alt`)
        'packet-beta0-7: "Byte"',
        // 3. Inline block on header line
        'packet 0-7: "Byte"\n  8-15: "Next"',
        // 4. Inline title on header line
        'packet title TCP Header\n  0-15: "Source Port"',
        // 5. `title` alone, `title : Valid`, `accTitle:`, `accDescr:`
        'packet\n  title\n  title : Valid Title\n  accTitle: Packet Title\n  accDescr: One line\n  0-7: "A"',
        // 6. Multiline `accDescr` including newline before `{` and `%%` inside braces
        'packet\n  accDescr\n  {\n    第一行：说明（含中文）\n    %% still inside accDescr\n  }\n  0-7: "字段（一）"',
        // 7. Single-bit, 0-0, whitespace around `-`/`:`/`+`, mixed `+bits`
        'packet\n  0-0: "Zero"\n  1 : "One"\n  2 - 7 : "Rest"\n  + 8 : "Byte"',
        // 8. Single quotes, escaped quotes, multiline string
        'packet\n  0-7: \'Line 1\nLine 2\'\n  8-15: "Say \\"hi\\""',
        // 9. Directives & trailing comments
        '%%{init: {"theme": "base"}}%%\npacket\n  %% 协议头注释（全角）：v1\n  0-15: "源端口（高16位）：TCP" %% 行尾注释：端口',
        // 10. YAML frontmatter + CJK fields
        [
          '---',
          'title: "自定义协议头（2026）：版本1"',
          '---',
          'packet-beta',
          '  title 协议包结构（核心）：第一版',
          '  0-7: "魔数（固定）：0x7F"',
          '  +8: "标志位：高，中；低"',
          '  +16: "校验和（CRC-16）"',
        ].join('\n'),
        // 11. `packet%%comment` (valid because `AbstractMermaidTokenBuilder` allows `(?=%%)`)
        'packet%% inline header comment\n  0-7: "Byte"',
      ];

      for (const code of validDiagrams) {
        expect(await mermaidAPI.parse(code), `Live parse failed for:\n${code}`).toBeTruthy();

        const rawLines = code.split('\n');
        let startIdx = 0;
        if (rawLines[0]?.trim() === '---') {
          const fmClose = rawLines.findIndex((l, idx) => idx > 0 && l.trim() === '---');
          if (fmClose !== -1) {
            startIdx = fmClose + 1;
          }
        }
        const headerIdx = rawLines.findIndex(
          (l, idx) => idx >= startIdx && l.trimStart().startsWith('packet')
        );
        const struct = scanPacketStructure(rawLines, headerIdx);
        expect(struct.valid, `scanPacketStructure.valid false for:\n${code}`).toBe(true);
      }

      // Live-parity negative check: `\\\n` inside STRING is rejected by BOTH live Langium and scanPacketStructure
      const escapedNewlineStr = 'packet\n  0-7: "a\\\nb"';
      await expect(mermaidAPI.parse(escapedNewlineStr)).rejects.toThrow();
      expect(scanPacketStructure(escapedNewlineStr.split('\n'), 0).valid).toBe(false);

      // Zero-FP: valid CJK lines above an unrelated error must NEVER be hijacked as FULLWIDTH_PUNCTUATION!
      const cjkWithTailError = [
        'packet',
        '  title 协议包（核心）：第一版',
        '  %% 注释：字段定义（全角）',
        '  0-15: "源端口（高16位）：TCP"',
        '  31-16: "目的端口"',
      ].join('\n');
      const res = await parseAndCaptureError(cjkWithTailError);
      expect(res.diagnostic.code).toBe('PACKET_REVERSED_RANGE');
      expect(res.diagnostic.line).toBe(5);
    });
  });

  describe('O(N) / DoS performance guards', () => {
    it('scans 50KB (1,000-block) and 480KB adversarial Packet inputs in < 100ms', () => {
      const blocks: string[] = ['packet'];
      for (let i = 0; i < 1000; i++) {
        blocks.push(`  ${i * 8}-${i * 8 + 7}: "Field_${i}"`);
      }
      blocks.push('  99999-99990: "Reversed"');
      const largeDiagram = blocks.join('\n');

      const t0 = performance.now();
      const d0 = buildErrorDiagnostic(
        new Error('Packet block 99999 - 99990 is invalid. End must be greater than start.'),
        largeDiagram,
        { diagramType: 'packet' }
      );
      expect(d0.code).toBe('PACKET_REVERSED_RANGE');
      expect(d0.line).toBe(1002);
      expect(performance.now() - t0).toBeLessThan(100);

      // 480KB repeated directive & comment payload
      const hugeDirectives = `packet\n${'%%{init:{}}%%\n'.repeat(30_000)}  15-0: "Bad"`;
      const t1 = performance.now();
      const d1 = buildErrorDiagnostic(
        new Error('Packet block 15 - 0 is invalid. End must be greater than start.'),
        hugeDirectives,
        { diagramType: 'packet' }
      );
      expect(d1.code).toBe('PACKET_REVERSED_RANGE');
      expect(performance.now() - t1).toBeLessThan(100);

      // 60KB trailing-colon ReDoS probe & 60K unclosed `%%{` DoS probe (both strictly O(N)!)
      const colonFlood = `packet${':'.repeat(60_000)}x\n  0-7: "A"`;
      const t2 = performance.now();
      const d2 = buildErrorDiagnostic(new Error('Lexer error on line 1, column 1'), colonFlood, {
        diagramType: 'packet',
      });
      expect(d2.line).toBe(1);
      expect(performance.now() - t2).toBeLessThan(100);

      const unclosedDirFlood = `packet\n${'%%{\n'.repeat(60_000)}  0-7: "A"`;
      const t3 = performance.now();
      const d3 = buildErrorDiagnostic(new Error('Parse error on line 2'), unclosedDirFlood, {
        diagramType: 'packet',
      });
      expect(d3.line).toBe(2);
      expect(performance.now() - t3).toBeLessThan(100);
    });
  });

  describe('PR #2W-2: Focused Top-6 Packet syntax mistakes & zero-FP CJK fullwidth scanner', () => {
    it('diagnoses unquoted & empty labels (PACKET_UNQUOTED_LABEL) and unclosed strings (PACKET_UNCLOSED_STRING)', async () => {
      const unquotedCases = [
        'packet\n  0-15: Source Port',
        'packet\n  +8: Flags %% trailing comment',
        'packet\n  0: Version',
        'packet\n  0-15: Source "TCP" Port',
        'packet 0-15: Source Port',
      ];
      for (const code of unquotedCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('PACKET_UNQUOTED_LABEL');
        await applyPacketSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }

      const emptyLabel = 'packet\n  0-15:';
      const elRes = await parseAndCaptureError(emptyLabel);
      expect(elRes.diagnostic.code).toBe('PACKET_UNQUOTED_LABEL');
      expect(elRes.diagnostic.line).toBe(2);
      expect(elRes.diagnostic.suggestion).toBeUndefined();

      for (const unclosed of [
        'packet\n  0-15: "Source Port',
        "packet\n  +8: 'Flags %% note",
        'packet\n  0-15: "Source Port\n  16-31: "Dest Port"',
      ]) {
        const { diagnostic } = await parseAndCaptureError(unclosed);
        expect(diagnostic.code, unclosed).toBe('PACKET_UNCLOSED_STRING');
        expect(diagnostic.line).toBe(2);
        await applyPacketSuggestionAndVerify(unclosed, diagnostic.line, diagnostic.suggestion);
      }
    });

    it('diagnoses +bits mistakes (PACKET_INVALID_BIT_COUNT)', async () => {
      const fixableCases: { code: string; expectedSubstr: string }[] = [
        { code: 'packet\n  +8 bits: "Type"', expectedSubstr: '+8: "Type"' },
        { code: 'packet\n  +1 bit: "Flag"', expectedSubstr: '+1: "Flag"' },
        { code: 'packet\n  +8b: "Byte"', expectedSubstr: '+8: "Byte"' },
        { code: 'packet\n  +2 bytes: "Port"', expectedSubstr: '+16: "Port"' },
        { code: 'packet\n  8+: "Type"', expectedSubstr: '+8: "Type"' },
        { code: 'packet\n  +0-7: "Header"', expectedSubstr: '0-7: "Header"' },
        { code: 'packet\n  0-7: "A"\n  +0-7: "B"', expectedSubstr: '+8: "B"' },
      ];
      for (const tc of fixableCases) {
        const { diagnostic } = await parseAndCaptureError(tc.code);
        expect(diagnostic.code, tc.code).toBe('PACKET_INVALID_BIT_COUNT');
        const patched = await applyPacketSuggestionAndVerify(
          tc.code,
          diagnostic.line,
          diagnostic.suggestion
        );
        expect(patched).toContain(tc.expectedSubstr);
      }

      for (const neg of ['packet\n  -8: "Neg"', 'packet\n  +-8: "Neg"']) {
        const { diagnostic } = await parseAndCaptureError(neg);
        expect(diagnostic.code, neg).toBe('PACKET_INVALID_BIT_COUNT');
        expect(diagnostic.line).toBe(2);
        expect(diagnostic.suggestion).toBeUndefined();
      }
    });

    it('diagnoses range separator, leading zero, float, and hex mistakes (PACKET_INVALID_RANGE_SYNTAX)', async () => {
      const fixableRangeCases = [
        'packet\n  0..15: "Port"',
        'packet\n  0...15: "Port"',
        'packet\n  0~15: "Port"',
        'packet\n  0 to 15: "Port"',
        'packet\n  0--15: "Port"',
        'packet\n  00-07: "Header"',
        'packet\n  0-7: "A"\n  08-15: "B"',
        'packet\n  +08: "Byte"',
        'packet\n  00: "Zero"',
        'packet\n  0x0-0xF: "Nibble"',
        'packet\n  +0x8: "Byte"',
      ];
      for (const code of fixableRangeCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('PACKET_INVALID_RANGE_SYNTAX');
        await applyPacketSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }

      for (const floatCase of [
        'packet\n  0-15.: "Port"',
        'packet\n  0.5-7: "Port"',
        'packet\n  +8.0: "Byte"',
      ]) {
        const { diagnostic } = await parseAndCaptureError(floatCase);
        expect(diagnostic.code, floatCase).toBe('PACKET_INVALID_RANGE_SYNTAX');
        expect(diagnostic.line).toBe(2);
        expect(diagnostic.suggestion).toBeUndefined();
      }
    });

    it('diagnoses missing colon, swapped fields, trailing delimiters, and directive syntax mistakes', async () => {
      // Missing colon
      for (const code of [
        'packet\n  0-15 "Source Port"',
        'packet\n  +8 "Byte"',
        'packet\n  0-15 Source Port',
      ]) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('PACKET_MISSING_COLON');
        expect(diagnostic.line).toBe(2);
        await applyPacketSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }

      // Swapped field order
      for (const code of ['packet\n  "Source Port": 0-15', 'packet\n  "Byte": +8']) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('PACKET_SWAPPED_FIELD');
        expect(diagnostic.line).toBe(2);
        await applyPacketSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }

      // Trailing `;` and `,`
      for (const code of [
        'packet\n  0-15: "Source Port";',
        'packet\n  0-15: "Source Port", %% note',
      ]) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('PACKET_TRAILING_DELIMITER');
        expect(diagnostic.line).toBe(2);
        await applyPacketSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }

      // Directive mistakes (`title:`, `Title`, `acctitle:`, `accTitle` missing `:`, unclosed `accDescr {`)
      for (const code of [
        'packet\n  title: TCP Header\n  0-15: "Port"',
        'packet\n  Title TCP Header\n  0-15: "Port"',
        'packet\n  acctitle: Packet\n  0-15: "Port"',
        'packet\n  accTitle Packet\n  0-15: "Port"',
        'packet\n  accDescr Packet desc\n  0-15: "Port"',
      ]) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('PACKET_HEADER_SYNTAX');
        expect(diagnostic.line).toBe(2);
        await applyPacketSuggestionAndVerify(code, diagnostic.line, diagnostic.suggestion);
      }

      const unclosedAccDescr = 'packet\n  accDescr {\n    Line 1\n  0-7: "Byte"';
      const uad = await parseAndCaptureError(unclosedAccDescr);
      expect(uad.diagnostic.code).toBe('PACKET_HEADER_SYNTAX');
      expect(uad.diagnostic.line).toBe(2);
    });

    it('diagnoses structural full-width punctuation in Packet fields while strictly preserving valid inner CJK text', async () => {
      const fwCases = [
        'packet\n  0-15：“源端口（高16位）：TCP”',
        'packet\n  0－15: "源端口（高16位）：TCP"',
        'packet\n  ＋8: "标志位：高，中；低"',
        'packet\n  ０-７: "版本（v1）"',
        'packet\n  0-15: "源端口（一期）”',
        'packet\n  0-15: ‘源端口（一期）’',
        'packet\n  0-15: "源端口（一期）"；',
        'packet\n  accTitle： 协议头（2026）\n  0-15: "源端口"',
      ];
      for (const code of fwCases) {
        const { diagnostic } = await parseAndCaptureError(code);
        expect(diagnostic.code, code).toBe('FULLWIDTH_PUNCTUATION');
        expect(diagnostic.line).toBe(2);
        const patched = await applyPacketSuggestionAndVerify(
          code,
          diagnostic.line,
          diagnostic.suggestion
        );
        if (code.includes('源端口（高16位）：TCP')) {
          expect(patched).toContain('"源端口（高16位）：TCP"');
        }
        if (code.includes('标志位：高，中；低')) {
          expect(patched).toContain('"标志位：高，中；低"');
        }
      }

      // Zero-FP: complex valid CJK lines above an unrelated syntax error must NEVER be hijacked!
      const validCjkWithTailSyntaxError = [
        '---',
        'title: "协议报头（2026年）：第一版"',
        '---',
        'packet-beta',
        '  title 协议结构（核心）：TCP，版本；v1',
        '  accTitle: 协议报头（全角）：说明',
        '  accDescr {',
        '    多行描述：支持全角（括号）、逗号，分号；',
        '  }',
        '  %% 中文注释：保留全角（标点）',
        '  0-15: "源端口（高16位）：TCP" %% 行尾注释：源端口',
        "  +8: '标志位（核心）：高，中；低'",
        '  24-31: Unquoted Tail Error',
      ].join('\n');
      const res = await parseAndCaptureError(validCjkWithTailSyntaxError);
      expect(res.diagnostic.code).toBe('PACKET_UNQUOTED_LABEL');
      expect(res.diagnostic.line).toBe(13);
      await applyPacketSuggestionAndVerify(
        validCjkWithTailSyntaxError,
        res.diagnostic.line,
        res.diagnostic.suggestion
      );
    });

    it('keeps PR #2W-2 scanners strictly O(N) (< 100ms) on 40KB adversarial lines', () => {
      const fwFlood = `packet\n  0-15: "${'”'.repeat(40_000)}`;
      const t0 = performance.now();
      const d0 = buildErrorDiagnostic(new Error('Lexer error on line 2, column 9'), fwFlood, {
        diagramType: 'packet',
      });
      expect(d0.line).toBe(2);
      expect(performance.now() - t0).toBeLessThan(100);

      const semiFlood = `packet\n  0-15: "Port"${';'.repeat(40_000)}`;
      const t1 = performance.now();
      const d1 = buildErrorDiagnostic(new Error('Parse error on line 2, column 16'), semiFlood, {
        diagramType: 'packet',
      });
      expect(d1.line).toBe(2);
      expect(performance.now() - t1).toBeLessThan(100);
    });

    it('guards against PR #2W-2 audit edge cases (multiline string + ;, bad-suggestion decoys, U+3000 hint, comment preservation, zero TRY_FAIL)', async () => {
      // 1. Valid multiline string followed by trailing `;` must NOT be misclassified as PACKET_UNCLOSED_STRING on line 2!
      const multiLineSemi = 'packet\n  0-7: "Line 1\nLine 2";';
      const mlsRes = await parseAndCaptureError(multiLineSemi);
      expect(mlsRes.diagnostic.code).not.toBe('PACKET_UNCLOSED_STRING');
      expect(mlsRes.diagnostic.line).toBe(3);

      // 2. Decoy lines must NOT emit bogus verified suggestions via missingColonMatch / colonBlockMatch
      for (const decoy of [
        'packet\n  0 15: "Port"',
        'packet\n  0-15 = "Port"',
        'packet\n  0-15 "Source Port',
        'packet\n  0-15 "A" "B"',
        'packet\n  0-15:: "Port"',
        'packet\n  0-15: “Source Port',
      ]) {
        const res = await parseAndCaptureError(decoy);
        expect(
          res.diagnostic.suggestion,
          `Unexpected bogus suggestion for:\n${decoy}`
        ).toBeUndefined();
      }

      // 3. `title;` must NOT be mislabeled as PACKET_TRAILING_DELIMITER for packet fields
      const titleSemi = 'packet\n  title;\n  0-7: "A"';
      const tsRes = await parseAndCaptureError(titleSemi);
      expect(tsRes.diagnostic.code).not.toBe('PACKET_TRAILING_DELIMITER');

      // 4. Full-width U+3000 space emits accurate space hint (not "remove trailing"), and trailing `%%` comment punctuation is preserved!
      const u3000Line = 'packet\n  \u30000-15: "Port"';
      const u3Res = await parseAndCaptureError(u3000Line);
      expect(u3Res.diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(u3Res.diagnostic.hint).toMatch(/full-width space/i);
      await applyPacketSuggestionAndVerify(
        u3000Line,
        u3Res.diagnostic.line,
        u3Res.diagnostic.suggestion
      );

      const commentPreserve = 'packet\n  0-15: "源端口（一期）” %% 注释，说明；v1';
      const cpRes = await parseAndCaptureError(commentPreserve);
      expect(cpRes.diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      const patchedCp = await applyPacketSuggestionAndVerify(
        commentPreserve,
        cpRes.diagnostic.line,
        cpRes.diagnostic.suggestion
      );
      expect(patchedCp).toContain('%% 注释，说明；v1');

      // 5. Zero TRY_FAIL: trailing `;` or fullwidth fix followed by semantic overlap omits suggestion
      const semiThenOverlap = 'packet\n  0-15: "A";\n  15-31: "B"';
      const stoRes = await parseAndCaptureError(semiThenOverlap);
      expect(stoRes.diagnostic.code).toBe('PACKET_TRAILING_DELIMITER');
      expect(stoRes.diagnostic.suggestion).toBeUndefined();

      const fwThenOverlap = 'packet\n  0-15：“A”\n  15-31: "B"';
      const ftoRes = await parseAndCaptureError(fwThenOverlap);
      expect(ftoRes.diagnostic.code).toBe('FULLWIDTH_PUNCTUATION');
      expect(ftoRes.diagnostic.suggestion).toBeUndefined();

      // 6. Bounded hint excerpts on 10KB digit token
      const hugeDigits = `packet\n  ${'0'.repeat(10_000)}8: "A"`;
      const hdDiag = buildErrorDiagnostic(new Error('Parse error on line 2'), hugeDigits, {
        diagramType: 'packet',
      });
      expect(hdDiag.code).toBe('PACKET_INVALID_RANGE_SYNTAX');
      expect((hdDiag.hint ?? '').length).toBeLessThan(200);
    });
  });
});
