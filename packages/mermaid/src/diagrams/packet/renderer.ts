import type { Diagram } from '../../Diagram.js';
import type { PacketDiagramConfig } from '../../config.type.js';
import type { DiagramRenderer, DrawDefinition, SVG, SVGGroup } from '../../diagram-api/types.js';
import { selectSvgElement } from '../../rendering-util/selectSvgElement.js';
import { configureSvgSize } from '../../setupGraphViewbox.js';
import {
  computePacketBitFontSize,
  computePacketBlockLabelLayout,
  computePacketTitleLayout,
  type PacketBlockLabelLayout,
} from './packetLayout.js';
import type { PacketDB, PacketWord } from './types.js';

const draw: DrawDefinition = (_text, id, _version, diagram: Diagram) => {
  const db = diagram.db as PacketDB;
  const config = db.getConfig();
  const { rowHeight, paddingX, paddingY, bitWidth, bitsPerRow } = config;
  const words = db.getPacket();
  const title = db.getDiagramTitle();
  const totalRowHeight = rowHeight + paddingY;
  const svgWidth = bitWidth * bitsPerRow + 2;

  // Precompute per-block label layouts and exact per-row heights so narrow 1-4 bit fields
  // wrap cleanly inside their boxes while unchanged rows keep exact zero-drift coordinates.
  const rowPlan: {
    rowY: number;
    rowHeight: number;
    blockLayouts: PacketBlockLabelLayout[];
  }[] = [];
  let cursorY = paddingY;
  for (const packet of words) {
    let resolvedRowHeight = rowHeight;
    const blockLayouts: PacketBlockLabelLayout[] = [];
    for (const block of packet) {
      const bits = block.end - block.start + 1;
      const width = bits * bitWidth - paddingX;
      const layout = computePacketBlockLabelLayout(block.label, width, rowHeight);
      blockLayouts.push(layout);
      if (layout.neededHeight > resolvedRowHeight) {
        resolvedRowHeight = layout.neededHeight;
      }
    }
    rowPlan.push({
      rowY: cursorY,
      rowHeight: resolvedRowHeight,
      blockLayouts,
    });
    cursorY += resolvedRowHeight + paddingY;
  }

  const titleLayout = computePacketTitleLayout(title, svgWidth, totalRowHeight);
  const contentHeight = words.length > 0 ? cursorY : paddingY;
  const svgHeight = title ? contentHeight + titleLayout.areaHeight : contentHeight;
  const svg: SVG = selectSvgElement(id);

  svg.attr('viewBox', `0 0 ${svgWidth} ${svgHeight}`);
  configureSvgSize(svg, svgHeight, svgWidth, config.useMaxWidth);

  for (const [wordIndex, packet] of words.entries()) {
    const plan = rowPlan[wordIndex];
    drawWord(svg, packet, plan.rowY, plan.rowHeight, plan.blockLayouts, config);
  }

  if (titleLayout.isDefaultFit || titleLayout.lines.length <= 1) {
    svg
      .append('text')
      .text(title)
      .attr('x', svgWidth / 2)
      .attr('y', svgHeight - totalRowHeight / 2)
      .attr('dominant-baseline', 'middle')
      .attr('text-anchor', 'middle')
      .attr('class', 'packetTitle');
  } else {
    const titleCenterY = contentHeight + titleLayout.areaHeight / 2;
    const firstLineY = titleCenterY - ((titleLayout.lines.length - 1) * titleLayout.lineHeight) / 2;
    const titleEl = svg
      .append('text')
      .attr('x', svgWidth / 2)
      .attr('y', firstLineY)
      .attr('dominant-baseline', 'middle')
      .attr('text-anchor', 'middle')
      .attr('class', 'packetTitle')
      .style('font-size', `${titleLayout.fontSize}px`);
    for (const [lineIndex, line] of titleLayout.lines.entries()) {
      titleEl
        .append('tspan')
        .attr('x', svgWidth / 2)
        .attr('dy', lineIndex === 0 ? 0 : titleLayout.lineHeight)
        .text(line);
    }
  }
};

const drawWord = (
  svg: SVG,
  word: PacketWord,
  wordY: number,
  rowHeight: number,
  blockLayouts: readonly PacketBlockLabelLayout[],
  { paddingX, bitWidth, bitsPerRow, showBits, bitOrder }: Required<PacketDiagramConfig>
) => {
  const group: SVGGroup = svg.append('g');
  const descending = bitOrder === 'descending';
  for (const [blockIndex, block] of word.entries()) {
    const bits = block.end - block.start + 1;
    // Column the block starts at within its row. `descending` mirrors the row, so the row
    // reads from its highest bit down to its lowest, as hardware registers are drawn.
    const firstColumn = block.start % bitsPerRow;
    const column = descending ? bitsPerRow - firstColumn - bits : firstColumn;
    const blockX = column * bitWidth + 1;
    const width = bits * bitWidth - paddingX;
    // Block rectangle
    group
      .append('rect')
      .attr('x', blockX)
      .attr('y', wordY)
      .attr('width', width)
      .attr('height', rowHeight)
      .attr('class', 'packetBlock');

    // Block label
    const labelLayout = blockLayouts[blockIndex];
    const centerX = blockX + width / 2;
    const centerY = wordY + rowHeight / 2;
    if (!labelLayout || labelLayout.isDefaultFit || labelLayout.lines.length <= 1) {
      const labelEl = group
        .append('text')
        .attr('x', centerX)
        .attr('y', centerY)
        .attr('class', 'packetLabel')
        .attr('dominant-baseline', 'middle')
        .attr('text-anchor', 'middle')
        .text(block.label);
      if (labelLayout && !labelLayout.isDefaultFit) {
        labelEl.style('font-size', `${labelLayout.fontSize}px`);
      }
    } else {
      const firstLineY = centerY - ((labelLayout.lines.length - 1) * labelLayout.lineHeight) / 2;
      const labelEl = group
        .append('text')
        .attr('x', centerX)
        .attr('y', firstLineY)
        .attr('class', 'packetLabel')
        .attr('dominant-baseline', 'middle')
        .attr('text-anchor', 'middle')
        .style('font-size', `${labelLayout.fontSize}px`);
      for (const [lineIndex, line] of labelLayout.lines.entries()) {
        labelEl
          .append('tspan')
          .attr('x', centerX)
          .attr('dy', lineIndex === 0 ? 0 : labelLayout.lineHeight)
          .text(line);
      }
    }

    if (!showBits) {
      continue;
    }
    // A mirrored block runs from its highest bit on the left down to its lowest on the right.
    const [leadingBit, trailingBit] = descending
      ? [block.end, block.start]
      : [block.start, block.end];

    // Start byte count
    const isSingleBlock = bits === 1;
    const bitNumberY = wordY - 2;
    const bitFontSize = isSingleBlock
      ? undefined
      : computePacketBitFontSize(String(leadingBit), String(trailingBit), width);

    const startEl = group
      .append('text')
      .attr('x', blockX + (isSingleBlock ? width / 2 : 0))
      .attr('y', bitNumberY)
      .attr('class', 'packetByte start')
      .attr('dominant-baseline', 'auto')
      .attr('text-anchor', isSingleBlock ? 'middle' : 'start')
      .text(leadingBit);
    if (bitFontSize !== undefined) {
      startEl.style('font-size', `${bitFontSize}px`);
    }

    // Draw end byte count if it is not the same as start byte count
    if (!isSingleBlock) {
      const endEl = group
        .append('text')
        .attr('x', blockX + width)
        .attr('y', bitNumberY)
        .attr('class', 'packetByte end')
        .attr('dominant-baseline', 'auto')
        .attr('text-anchor', 'end')
        .text(trailingBit);
      if (bitFontSize !== undefined) {
        endEl.style('font-size', `${bitFontSize}px`);
      }
    }
  }
};
export const renderer: DiagramRenderer = { draw };
