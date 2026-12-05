import type { Diagram } from '../../Diagram.js';
import type { VennData, VennDB, VennTextData, VennStyleData } from './vennTypes.js';
import type { DiagramRenderer, DrawDefinition } from '../../diagram-api/types.js';
import type { VennDiagramConfig } from '../../config.type.js';
import type { BaseType, Selection } from 'd3';
import { select as d3select } from 'd3';
// @ts-expect-error Incorrect khroma types
import { isDark, lighten, darken, transparentize } from 'khroma';
import { getConfig } from '../../config.js';
import { selectSvgElement } from '../../rendering-util/selectSvgElement.js';
import * as venn from '@upsetjs/venn.js';
import { configureSvgSize } from '../../setupGraphViewbox.js';
import rough from 'roughjs';
import {
  computeVennRegionLayout,
  computeVennTitleLayout,
  type VennCircleSpec,
  type VennPlacedLabel,
  type VennRegionLayoutResult,
} from './vennLayout.js';

type DummyD3Root = Selection<HTMLDivElement, unknown, null, undefined>;

function buildStyleByKey(styleData: VennStyleData[]): Map<string, Record<string, string>> {
  const map = new Map<string, Record<string, string>>();
  for (const entry of styleData) {
    const key = entry.targets.join('|');
    const existing = map.get(key);
    if (existing) {
      Object.assign(existing, entry.styles);
    } else {
      map.set(key, { ...entry.styles });
    }
  }
  return map;
}

export const draw: DrawDefinition = (
  _text: string,
  id: string,
  _version: string,
  diagObj: Diagram
): void => {
  const db = diagObj.db as VennDB;
  const config = db.getConfig?.();
  const { themeVariables, look, handDrawnSeed } = getConfig();
  const isHandDrawn = look === 'handDrawn';
  const themeColors: string[] = [
    themeVariables.venn1,
    themeVariables.venn2,
    themeVariables.venn3,
    themeVariables.venn4,
    themeVariables.venn5,
    themeVariables.venn6,
    themeVariables.venn7,
    themeVariables.venn8,
  ].filter(Boolean);
  const title = db.getDiagramTitle?.();
  const sets = db.getSubsetData();
  const textNodes = db.getTextData();
  const styleByKey = buildStyleByKey(db.getStyleData());

  // For layout purposes, ensure all pairwise subsets exist for any N-set union (N >= 3).
  // The venn.js layout algorithm requires explicit pairwise intersection entries
  // to correctly position overlapping circles for 3+ set unions. We add these synthetic
  // entries only for rendering — the stored data model (sets) is not mutated so all
  // tests that check getSubsetData() continue to pass unchanged.
  const renderSets = ensurePairwiseSubsets(sets);

  // Configurable viewBox size with scale factor for proportional rendering
  const svgWidth = config?.width ?? 800;
  const baseSvgHeight = config?.height ?? 450;
  const REFERENCE_WIDTH = 1600;
  const scale = svgWidth / REFERENCE_WIDTH;
  const baseTitleHeight = title ? 48 * scale : 0;
  const titleLayout = title ? computeVennTitleLayout(title, svgWidth, scale) : undefined;
  const titleHeight = titleLayout ? titleLayout.titleHeight : 0;
  const vennAreaHeight = Math.max(120, baseSvgHeight - baseTitleHeight);
  const svgHeight = vennAreaHeight + titleHeight;
  const padding = config?.padding ?? 15;

  const defaultTextColor = themeVariables.primaryTextColor ?? themeVariables.textColor;

  // Prepare the target viewBox
  const svg = selectSvgElement(id);
  svg.attr('viewBox', `0 0 ${svgWidth} ${svgHeight}`);

  if (titleLayout && titleLayout.lines.length > 0) {
    const titleColor = themeVariables.vennTitleTextColor ?? themeVariables.titleColor;
    if (titleLayout.lines.length === 1) {
      svg
        .append('text')
        .text(titleLayout.lines[0])
        .attr('class', 'venn-title')
        .attr('font-size', `${titleLayout.fontSize}px`)
        .style('font-size', `${titleLayout.fontSize}px`)
        .attr('text-anchor', 'middle')
        .attr('dominant-baseline', 'middle')
        .attr('x', '50%')
        .attr('y', titleLayout.firstLineY)
        .style('fill', titleColor);
    } else {
      const titleEl = svg
        .append('text')
        .attr('class', 'venn-title')
        .attr('font-size', `${titleLayout.fontSize}px`)
        .style('font-size', `${titleLayout.fontSize}px`)
        .attr('text-anchor', 'middle')
        .attr('dominant-baseline', 'middle')
        .attr('x', svgWidth / 2)
        .attr('y', titleLayout.firstLineY)
        .style('fill', titleColor);
      for (const [idx, line] of titleLayout.lines.entries()) {
        titleEl
          .append('tspan')
          .attr('x', svgWidth / 2)
          .attr('dy', idx === 0 ? 0 : titleLayout.lineHeight)
          .text(line);
      }
    }
  }

  // Get the original SVG output of Venn.js from a dummy root
  const dummyD3root: DummyD3Root = d3select(document.createElement('div'));
  const vennDiagram = venn.VennDiagram().width(svgWidth).height(vennAreaHeight).padding(padding);
  dummyD3root.datum(renderSets).call(vennDiagram as never);

  const roughSvg = isHandDrawn
    ? rough.svg(dummyD3root.select('svg').node() as SVGSVGElement)
    : undefined;

  // Compute layout areas so we can position labels and additional text nodes accurately
  const layoutAreas = venn.layout(renderSets, {
    width: svgWidth,
    height: vennAreaHeight,
    padding,
  });

  // Build a lookup table from set key to layout area and collect all single-set circles
  const layoutByKey = new Map<string, (typeof layoutAreas)[number]>();
  const allCircles: VennCircleSpec[] = [];
  for (const area of layoutAreas) {
    const sortedSets = [...area.data.sets].sort();
    const key = stableSetsKey(sortedSets);
    layoutByKey.set(key, area);
    if (sortedSets.length === 1 && area.circles.length > 0) {
      allCircles.push({
        id: sortedSets[0],
        x: area.circles[0].x,
        y: area.circles[0].y,
        radius: area.circles[0].radius,
      });
    }
  }

  // Group text nodes by normalized sorted set key
  const nodesByArea = new Map<string, VennTextData[]>();
  for (const node of textNodes) {
    const key = stableSetsKey([...node.sets].sort());
    const existing = nodesByArea.get(key);
    if (existing) {
      existing.push(node);
    } else {
      nodesByArea.set(key, [node]);
    }
  }

  // Precompute circle-contained label + text-node layout for every Venn region
  const regionLayoutByKey = new Map<string, VennRegionLayoutResult>();
  for (const [key, area] of layoutByKey.entries()) {
    if (!area.text) {
      continue;
    }
    const ownerSetIds = new Set(area.data.sets);
    const owners =
      allCircles.length > 0
        ? allCircles.filter((c) => ownerSetIds.has(c.id))
        : area.circles.map((c, idx) => ({
            id: area.data.sets[idx] ?? String(idx),
            x: c.x,
            y: c.y,
            radius: c.radius,
          }));
    const others = allCircles.filter((c) => !ownerSetIds.has(c.id));
    const resolvedLabel =
      area.data.label ?? (area.data.sets.length === 1 ? (area.data.sets[0] ?? '') : '');
    const areaItems = (nodesByArea.get(key) ?? []).map((node) => ({
      id: node.id,
      text: node.label ?? node.id,
    }));

    regionLayoutByKey.set(
      key,
      computeVennRegionLayout({
        anchorX: area.text.x,
        anchorY: area.text.y,
        label: resolvedLabel,
        items: areaItems,
        owners,
        others,
        scale,
        canvasWidth: svgWidth,
        canvasHeight: vennAreaHeight,
      })
    );
  }

  if (textNodes.length > 0) {
    renderTextNodes(
      config,
      layoutByKey,
      nodesByArea,
      regionLayoutByKey,
      dummyD3root,
      scale,
      styleByKey
    );
  }

  // Style the set circles with theme colors
  const themeDark = isDark(themeVariables.background || '#f4f4f4');
  dummyD3root.selectAll('.venn-circle').each(function (d, i) {
    const group = d3select(this as Element);
    const data = d as VennData;
    const setsKey = stableSetsKey([...data.sets].sort());
    const customStyle = styleByKey.get(setsKey);
    // Empty for themes that define no `venn*`; the flat fallback is intended for those.
    // Spelled out because the old route to it was `i % 0` being NaN.
    const paletteColor = themeColors.length > 0 ? themeColors[i % themeColors.length] : undefined;
    const baseColor = customStyle?.fill || paletteColor || themeVariables.primaryColor;
    group.classed(`venn-set-${i % 8}`, true);
    const fillOpacity = customStyle?.['fill-opacity'] ?? 0.1;
    const strokeColor = customStyle?.stroke || baseColor;
    const strokeWidthVal = customStyle?.['stroke-width'] || `${5 * scale}`;

    if (isHandDrawn && roughSvg) {
      const layoutArea = layoutByKey.get(setsKey);
      if (layoutArea && layoutArea.circles.length > 0) {
        const c = layoutArea.circles[0];
        const roughNode = roughSvg.circle(c.x, c.y, c.radius * 2, {
          roughness: 0.7,
          seed: handDrawnSeed,
          fill: transparentize(baseColor, 0.7),
          fillStyle: 'hachure',
          fillWeight: 2,
          hachureGap: 8,
          hachureAngle: -41 + i * 60,
          stroke: strokeColor,
          strokeWidth: parseFloat(String(strokeWidthVal)),
        });
        group.select('path').remove();
        group.node()?.insertBefore(roughNode, group.select('text').node() as Node | null);
      }
    } else {
      group
        .select('path')
        .style('fill', baseColor)
        .style('fill-opacity', fillOpacity)
        .style('stroke', strokeColor)
        .style('stroke-width', strokeWidthVal)
        .style('stroke-opacity', 0.95);
    }
    // Blend border color toward black (light theme) or white (dark theme) for readable text
    const textColor: string =
      customStyle?.color || (themeDark ? lighten(baseColor, 30) : darken(baseColor, 30));
    const textSel = group.select('text');
    const regionLayout = regionLayoutByKey.get(setsKey);
    if (regionLayout?.label) {
      applyPlacedLabel(textSel, regionLayout.label, regionLayout.items.length > 0);
    } else {
      textSel.style('font-size', `${48 * scale}px`);
    }
    textSel.style('fill', textColor);
  });

  // Style the union labels
  if (isHandDrawn && roughSvg) {
    dummyD3root.selectAll('.venn-intersection').each(function (d) {
      const group = d3select(this as Element);
      const data = d as VennData;
      const setsKey = stableSetsKey([...data.sets].sort());
      const customStyle = styleByKey.get(setsKey);
      const customFill = customStyle?.fill;

      if (customFill) {
        const pathEl = group.select('path');
        const pathD = pathEl.attr('d');
        if (pathD) {
          const roughNode = roughSvg.path(pathD, {
            roughness: 0.7,
            seed: handDrawnSeed,
            fill: transparentize(customFill, 0.3),
            fillStyle: 'cross-hatch',
            fillWeight: 2,
            hachureGap: 6,
            hachureAngle: 60,
            stroke: 'none',
          });
          const existingPath = pathEl.node() as Element | null;
          existingPath?.parentNode?.insertBefore(roughNode, existingPath);
          pathEl.remove();
        }
      } else {
        group.select('path').style('fill-opacity', 0);
      }

      const textSel = group.select('text');
      const regionLayout = regionLayoutByKey.get(setsKey);
      if (regionLayout?.label) {
        applyPlacedLabel(textSel, regionLayout.label, regionLayout.items.length > 0);
      } else {
        textSel.style('font-size', `${48 * scale}px`);
      }
      textSel.style(
        'fill',
        customStyle?.color ?? themeVariables.vennSetTextColor ?? defaultTextColor
      );
    });
  } else {
    dummyD3root.selectAll('.venn-intersection').each(function (d) {
      const group = d3select(this as Element);
      const data = d as VennData;
      const setsKey = stableSetsKey([...data.sets].sort());
      const customStyle = styleByKey.get(setsKey);
      const textSel = group.select('text');
      const regionLayout = regionLayoutByKey.get(setsKey);
      if (regionLayout?.label) {
        applyPlacedLabel(textSel, regionLayout.label, regionLayout.items.length > 0);
      } else {
        textSel.style('font-size', `${48 * scale}px`);
      }
      textSel.style(
        'fill',
        customStyle?.color ?? themeVariables.vennSetTextColor ?? defaultTextColor
      );
    });
    dummyD3root
      .selectAll('.venn-intersection path')
      .style('fill-opacity', (e) => {
        const data = e as VennData;
        const setsKey = stableSetsKey([...data.sets].sort());
        return styleByKey.get(setsKey)?.fill ? 1 : 0;
      })
      .style('fill', (e) => {
        const data = e as VennData;
        const setsKey = stableSetsKey([...data.sets].sort());
        return styleByKey.get(setsKey)?.fill ?? 'transparent';
      });
  }

  // Transfer the dummy SVG contents into the real SVG group
  const vennGroup = svg.append('g').attr('transform', `translate(0, ${titleHeight})`);
  const dummySvg = dummyD3root.select('svg').node();
  if (dummySvg && 'childNodes' in dummySvg) {
    for (const child of [...dummySvg.childNodes]) {
      vennGroup.node()?.appendChild(child);
    }
  }
  configureSvgSize(svg, svgHeight, svgWidth, config?.useMaxWidth ?? true);
};

function applyPlacedLabel(
  textSel: Selection<BaseType, unknown, null, undefined>,
  placed: VennPlacedLabel,
  isSectionHeader: boolean
) {
  if (textSel.empty() || placed.lines.length === 0) {
    return;
  }
  const firstLineY = placed.y - ((placed.lines.length - 1) * placed.lineHeight) / 2;
  textSel
    .attr('x', placed.x)
    .attr('y', firstLineY)
    .attr('dy', null)
    .attr('text-anchor', 'middle')
    .style('font-size', `${placed.fontSize}px`);
  if (isSectionHeader) {
    textSel.style('font-weight', '600');
  }
  textSel.selectAll('*').remove();
  textSel.text(null);
  for (const [idx, line] of placed.lines.entries()) {
    textSel
      .append('tspan')
      .attr('x', placed.x)
      .attr('dy', idx === 0 ? '0.35em' : placed.lineHeight)
      .text(line);
  }
}

function stableSetsKey(setIds: string[]): string {
  return setIds.join('|');
}

function renderTextNodes(
  config: Required<VennDiagramConfig>,
  layoutByKey: Map<string, venn.IVennLayout<VennData>>,
  nodesByArea: Map<string, VennTextData[]>,
  regionLayoutByKey: Map<string, VennRegionLayoutResult>,
  dummyD3root: DummyD3Root,
  scale: number,
  styleByKey: Map<string, Record<string, string>>
) {
  const useDebugLayout = config?.useDebugLayout ?? false;
  const vennSvg = dummyD3root.select('svg');
  const textGroup = vennSvg.append('g').attr('class', 'venn-text-nodes');

  // For each area, place nodes using precomputed circle-contained row bands.
  for (const [key, nodes] of nodesByArea.entries()) {
    const area = layoutByKey.get(key);
    const regionLayout = regionLayoutByKey.get(key);
    if (!area?.text || !regionLayout || regionLayout.items.length === 0) {
      continue;
    }
    const centerX = area.text.x;
    const centerY = area.text.y;
    const nodeById = new Map<string, VennTextData>();
    for (const node of nodes) {
      nodeById.set(node.id, node);
    }

    // Render text area container
    const areaGroup = textGroup
      .append('g')
      .attr('class', 'venn-text-area')
      .attr('font-size', `${regionLayout.itemFontSize}px`)
      .style('font-size', `${regionLayout.itemFontSize}px`);
    if (useDebugLayout) {
      areaGroup
        .append('circle')
        .attr('class', 'venn-text-debug-circle')
        .attr('cx', centerX)
        .attr('cy', centerY)
        .attr('r', regionLayout.innerRadius)
        .attr('fill', 'none')
        .attr('stroke', 'purple')
        .attr('stroke-width', 1.5 * scale)
        .attr('stroke-dasharray', `${6 * scale} ${4 * scale}`);
    }

    for (const placedItem of regionLayout.items) {
      if (useDebugLayout) {
        areaGroup
          .append('rect')
          .attr('class', 'venn-text-debug-cell')
          .attr('x', placedItem.cellX)
          .attr('y', placedItem.cellY)
          .attr('width', placedItem.cellWidth)
          .attr('height', placedItem.cellHeight)
          .attr('fill', 'none')
          .attr('stroke', 'teal')
          .attr('stroke-width', 1 * scale)
          .attr('stroke-dasharray', `${4 * scale} ${3 * scale}`);
      }

      // foreignObject lets us center pre-wrapped text cleanly inside exact cell bounds
      const container = areaGroup
        .append('foreignObject')
        .attr('class', 'venn-text-node-fo')
        .attr('width', placedItem.width)
        .attr('height', placedItem.height)
        .attr('x', placedItem.x)
        .attr('y', placedItem.y)
        .attr('overflow', 'visible');

      const sourceNode = nodeById.get(placedItem.id);
      const rawText = sourceNode?.label ?? placedItem.id;
      const isSingleLine = placedItem.lines.length <= 1;
      const displayText = isSingleLine ? rawText : placedItem.lines.join('\n');
      const textColor = styleByKey.get(placedItem.id)?.color;
      const text = container
        .append('xhtml:span')
        .attr('class', 'venn-text-node')
        .style('display', 'flex')
        .style('width', '100%')
        .style('height', '100%')
        .style('font-size', `${regionLayout.itemFontSize}px`)
        .style('line-height', '1.22')
        .style('white-space', isSingleLine ? 'nowrap' : 'pre-line')
        .style('align-items', 'center')
        .style('justify-content', 'center')
        .style('text-align', 'center')
        .style('overflow-wrap', 'break-word')
        .style('word-break', 'normal')
        .text(displayText);

      if (textColor) {
        text.style('color', textColor);
      }
    }
  }
}

/**
 * Ensures that for every N-set union (N \>= 3) in the subset list, all pairwise
 * (2-set) intersections are present in the array passed to the layout engine.
 *
 * The venn.js layout algorithm needs explicit pairwise subset entries to
 * correctly overlap circles when three or more sets share a region. Without them,
 * `union A,B,C["Innovation"]` renders without the shared centre intersection.
 *
 * This function returns a *new* array — the original `subsets` from the DB is never
 * mutated, so all parser/DB tests that assert on `getSubsetData()` continue to pass.
 *
 * The default size for pairwise intersections is chosen as 1/4 of the smaller
 individual set size. This ratio ensures the overlap is visually distinct but
 smaller than either contributing set, maintaining a balanced representation.
 When set sizes are unknown, a fallback of 2.5 (the parser's default for 2-set unions)
 is used.
 */
export function ensurePairwiseSubsets(subsets: VennData[]): VennData[] {
  // Build a set of all existing subset keys (sorted, joined) for fast lookup.
  const existingKeys = new Set(subsets.map((s) => [...s.sets].sort().join('|')));

  // Pre-compute a map of individual set sizes for O(1) lookup
  const individualSetSizes = new Map(
    subsets
      .filter((s) => s.sets.length === 1 && s.size !== undefined)
      .map((s) => [s.sets[0], s.size])
  );

  const synthetic: VennData[] = [];

  for (const subset of subsets) {
    if (subset.sets.length < 3) {
      continue;
    }
    // For an N-set union, enumerate all pairs and add any that are missing.
    const members = [...subset.sets].sort();
    for (let i = 0; i < members.length - 1; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const pair = [members[i], members[j]];
        const key = pair.join('|');
        if (!existingKeys.has(key)) {
          existingKeys.add(key); // avoid duplicates if multiple N-set unions share pairs
          // Use a size that visually represents a meaningful pairwise overlap.
          // We default to 1/4 of the smaller of the two individual set sizes,
          // falling back to 2.5 (the default for a 2-set union in the parser).
          // This ratio was chosen so the pairwise overlap is visible but smaller
          // than either contributing set, providing a balanced visual representation
          // when the actual size relationship between sets is not specified.
          const sizeA = individualSetSizes.get(pair[0]);
          const sizeB = individualSetSizes.get(pair[1]);
          const pairSize =
            sizeA !== undefined && sizeB !== undefined ? Math.min(sizeA, sizeB) / 4 : 2.5;
          synthetic.push({ sets: pair, size: pairSize, label: '' });
        }
      }
    }
  }

  return synthetic.length > 0 ? [...subsets, ...synthetic] : subsets;
}

export const renderer: DiagramRenderer = { draw };
