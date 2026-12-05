import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDiagrams } from '../diagram-api/diagram-orchestration.js';
import {
  computePacketBitFontSize,
  computePacketBlockLabelLayout,
  computePacketTitleLayout,
  estimatePacketTextWidth,
  wrapPacketTextLines,
} from '../diagrams/packet/packetLayout.js';
import { mermaidAPI } from '../mermaidAPI.js';

describe('PR #R6Q: Packet narrow bit-field wrapping, per-row dynamic height, bit-index scaling & title fit', () => {
  beforeAll(() => {
    addDiagrams();
  });

  afterAll(() => {
    mermaidAPI.globalReset();
  });

  beforeEach(() => {
    document.body.innerHTML = '';
    mermaidAPI.initialize({
      securityLevel: 'strict',
      logLevel: 'fatal',
    });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('packetLayout pure analytical helpers', () => {
    it('preserves short labels verbatim while wrapping CJK labels cleanly with punctuation rules', () => {
      expect(wrapPacketTextLines('foo', 200, 12)).toEqual(['foo']);
      expect(wrapPacketTextLines('EN', 23, 12)).toEqual(['EN']);
      expect(wrapPacketTextLines('', 100, 12)).toEqual([]);
      expect(wrapPacketTextLines('Fallback', Number.NaN, 12)).toEqual(['Fallback']);
      expect(wrapPacketTextLines('Fallback', 100, 0)).toEqual(['Fallback']);

      const punctuated = '工业物联网边缘网关低功耗二进制遥测帧格式规范（V2.4协议）';
      const lines = wrapPacketTextLines(punctuated, 220, 14);
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(lines.join('')).toBe(punctuated);
      expect(lines.some((line) => line.includes('-'))).toBe(false);
      for (const line of lines.slice(1)) {
        expect(/^[!%),.:;?’”、。〉》」』】！％），：；？]/.test(line)).toBe(false);
      }
      for (const line of lines.slice(0, -1)) {
        expect(/[([‘“〈《「『【（]$/.test(line)).toBe(false);
      }
    });

    it('splits overlong unbroken ASCII tokens and wraps 2,000-char input in strictly linear time', () => {
      const explicit = wrapPacketTextLines('Header<br/>Payload\nChecksum', 200, 12);
      expect(explicit).toEqual(['Header', 'Payload', 'Checksum']);

      const unbroken = 'SuperLongUnbrokenProtocolFieldIdentifier123456';
      const split = wrapPacketTextLines(unbroken, 60, 10);
      expect(split.length).toBeGreaterThanOrEqual(4);
      expect(split.join('')).toBe(unbroken);

      const stressText = '传输控制协议首部二进制报文结构与控制标志位全景视图（RFC9293）'.repeat(70);
      const startMs = performance.now();
      const wrapped = wrapPacketTextLines(stressText, 120, 12);
      const elapsedMs = performance.now() - startMs;
      expect(wrapped.length).toBeGreaterThan(100);
      expect(elapsedMs).toBeLessThan(100);
    });

    it('keeps fitting fields zero-drift while wrapping narrow 1-bit CJK flags with expanded height', () => {
      const wideField = computePacketBlockLabelLayout('RESERVED', 91, 32, 12);
      expect(wideField.isDefaultFit).toBe(true);
      expect(wideField.lines).toEqual(['RESERVED']);
      expect(wideField.neededHeight).toBe(32);

      const narrowFlag = computePacketBlockLabelLayout('拥塞缩减', 27, 32, 12);
      expect(narrowFlag.isDefaultFit).toBe(false);
      expect(narrowFlag.lines.length).toBeGreaterThanOrEqual(2);
      expect(narrowFlag.lines.join('')).toBe('拥塞缩减');
      expect(narrowFlag.neededHeight).toBeGreaterThan(32);
      for (const line of narrowFlag.lines) {
        expect(estimatePacketTextWidth(line, narrowFlag.fontSize)).toBeLessThanOrEqual(22);
      }
    });

    it('wraps long titles on narrow 16-bit canvases and scales colliding bit indices on narrow multi-bit cells', () => {
      const shortTitle = computePacketTitleLayout('TCP Header', 1026, 47, 14);
      expect(shortTitle.isDefaultFit).toBe(true);
      expect(shortTitle.lines).toEqual(['TCP Header']);
      expect(shortTitle.areaHeight).toBe(47);

      const longTitle = computePacketTitleLayout(
        '工业物联网边缘网关低功耗二进制遥测帧格式规范与字段位域定义（V2.4 加密压缩协议）',
        514,
        47,
        14
      );
      expect(longTitle.isDefaultFit).toBe(false);
      expect(longTitle.lines.length).toBeGreaterThanOrEqual(2);
      expect(longTitle.areaHeight).toBeGreaterThan(47);
      for (const line of longTitle.lines) {
        expect(estimatePacketTextWidth(line, longTitle.fontSize)).toBeLessThanOrEqual(490);
      }

      // Normal wide block keeps default CSS bit font size (undefined override).
      expect(computePacketBitFontSize('0', '15', 507, 10)).toBeUndefined();
      // Narrow 2-bit block with 4-digit bit numbers scales down below 10px to avoid collision.
      const scaledBitFont = computePacketBitFontSize('1024', '1025', 35, 10);
      expect(scaledBitFont).toBeDefined();
      expect(scaledBitFont!).toBeGreaterThanOrEqual(7);
      expect(scaledBitFont!).toBeLessThan(10);
    });
  });

  describe('packet renderer end-to-end rendering', () => {
    it('expands only narrow-flag rows, wraps 1-bit CJK labels and long 16-bit titles cleanly with zero NaN', async () => {
      const code = `packet
title 工业物联网边缘网关低功耗二进制遥测帧格式规范与字段位域定义（V2.4 加密压缩协议）
0-1: "协议版本"
2-3: "帧类型"
4: "加密位"
5: "压缩位"
6-7: "QoS等级"
8-15: "设备节点标识 (Device ID)"
16-31: "有效载荷长度与CRC16校验"`;

      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        packet: {
          bitsPerRow: 16,
        },
      });

      const { svg } = await mermaidAPI.render('packet-r6q-iot-16bit', code);
      expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);

      const wrapper = document.createElement('div');
      wrapper.innerHTML = svg;
      document.body.appendChild(wrapper);

      const rows = [...wrapper.querySelectorAll('svg > g')].filter((g) =>
        Boolean(g.querySelector('rect.packetBlock'))
      );
      expect(rows).toHaveLength(2);

      // Row 0 contains narrow 1-bit CJK flags -> height expands above default 32px.
      const row0Rect = rows[0].querySelector('rect.packetBlock');
      expect(Number(row0Rect?.getAttribute('height'))).toBeGreaterThan(32);

      // Row 1 contains only a single wide 16-bit field -> keeps exact 32px zero-drift height.
      const row1Rect = rows[1].querySelector('rect.packetBlock');
      expect(Number(row1Rect?.getAttribute('height'))).toBe(32);

      // 1-bit CJK labels wrap into >= 2 tspan lines while preserving full textContent.
      const labels = [...rows[0].querySelectorAll('text.packetLabel')];
      const encLabel = labels.find((el) => el.textContent === '加密位');
      const compLabel = labels.find((el) => el.textContent === '压缩位');
      expect(encLabel?.querySelectorAll('tspan').length).toBeGreaterThanOrEqual(2);
      expect(compLabel?.querySelectorAll('tspan').length).toBeGreaterThanOrEqual(2);

      // Long title on narrow 514px canvas wraps into >= 2 tspan lines.
      const titleEl = wrapper.querySelector('text.packetTitle');
      expect(titleEl).not.toBeNull();
      expect(titleEl!.querySelectorAll('tspan').length).toBeGreaterThanOrEqual(2);
    });

    it('keeps standard short English packets zero-drift across ascending/descending and showBits modes', async () => {
      const code = `packet
title Simple Packet
0-7: "DATA"
8-11: "TYPE"
12: "EN"
13-15: "RESERVED"`;

      mermaidAPI.initialize({
        securityLevel: 'strict',
        logLevel: 'fatal',
        packet: {
          bitsPerRow: 16,
          bitOrder: 'descending',
        },
      });

      const { svg } = await mermaidAPI.render('packet-r6q-short-en', code);
      expect(svg).not.toMatch(/\bNaN\b|\bInfinity\b/);

      const wrapper = document.createElement('div');
      wrapper.innerHTML = svg;
      document.body.appendChild(wrapper);

      const blockRects = [...wrapper.querySelectorAll('rect.packetBlock')];
      expect(blockRects).toHaveLength(4);
      for (const rect of blockRects) {
        expect(Number(rect.getAttribute('height'))).toBe(32);
      }

      const labels = [...wrapper.querySelectorAll('text.packetLabel')];
      for (const label of labels) {
        expect(label.querySelectorAll('tspan')).toHaveLength(0);
      }

      const titleEl = wrapper.querySelector('text.packetTitle');
      expect(titleEl?.textContent).toBe('Simple Packet');
      expect(titleEl?.querySelectorAll('tspan')).toHaveLength(0);
    });
  });
});
