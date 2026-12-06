import type { Diagram } from '../../Diagram.js';
import type { DiagramRenderer, DrawDefinition, SVG } from '../../diagram-api/types.js';
import { selectSvgElement } from '../../rendering-util/selectSvgElement.js';
import { configureSvgSize } from '../../setupGraphViewbox.js';
import { log } from '../../logger.js';
import { getConfig as getConfigAPI } from '../../config.js';
import { getThemeVariables } from '../../themes/theme-default.js';
import { cleanAndMerge } from '../../utils.js';
import type { CynefinDB, DomainName } from './types.js';
import {
  generateFoldPath,
  generateHorizontalBoundary,
  generateCliffPath,
  generateConfusionPath,
  resolveSeed,
} from './cynefinBoundaries.js';
import { computeCynefinLayout, sanitizeCynefinFontSizes } from './cynefinLayout.js';

interface CynefinThemeConfig {
  complexBg: string;
  complicatedBg: string;
  chaoticBg: string;
  clearBg: string;
  confusionBg: string;
  domainFontSize: number;
  itemFontSize: number;
}

/** Resolve the cynefin theme block from the current mermaid theme. */
const getCynefinThemeConfig = (): CynefinThemeConfig & { background: string } => {
  const defaultThemeVariables = getThemeVariables();
  const currentConfig = getConfigAPI();
  const themeVariables = cleanAndMerge(defaultThemeVariables, currentConfig.themeVariables);
  const cynefin = themeVariables.cynefin as CynefinThemeConfig;
  return {
    ...cynefin,
    background:
      typeof themeVariables.background === 'string' && themeVariables.background
        ? themeVariables.background
        : '#ffffff',
  };
};

/** Maximum items rendered inside the confusion ellipse before overflow badge is shown. */
const MAX_CONFUSION_ITEMS = 3;

const draw: DrawDefinition = (_text, id, _version, diagram: Diagram) => {
  const db = diagram.db as CynefinDB;
  const domains = db.getDomains();
  const transitions = db.getTransitions();
  const title = db.getDiagramTitle();
  const accTitle = db.getAccTitle();
  const accDescription = db.getAccDescription();
  const config = db.getConfig();
  const themeCfg = getCynefinThemeConfig();

  log.debug('Rendering Cynefin diagram');

  const showDomainDescriptions = config.showDomainDescriptions;
  const boundaryAmplitude =
    typeof config.boundaryAmplitude === 'number' &&
    Number.isFinite(config.boundaryAmplitude) &&
    config.boundaryAmplitude >= 0
      ? Math.min(120, config.boundaryAmplitude)
      : 12;

  const domainBg: Record<DomainName, string> = {
    complex: themeCfg.complexBg,
    complicated: themeCfg.complicatedBg,
    clear: themeCfg.clearBg,
    chaotic: themeCfg.chaoticBg,
    confusion: themeCfg.confusionBg,
  };

  const svg: SVG = selectSvgElement(id);

  // Accessibility: use <title> element (W3C recommendation for SVG)
  if (accTitle) {
    svg.append('title').text(accTitle);
  }
  if (accDescription) {
    svg.append('desc').text(accDescription);
  }

  // Single-reflow batched measurement pass inside a hidden probe group (cleaned in finally)
  const measuredWidths = new Map<string, number>();
  const { domainFontSize, itemFontSize, subtitleFontSize, titleFontSize } =
    sanitizeCynefinFontSizes(themeCfg.domainFontSize, themeCfg.itemFontSize);

  const probeEntries: {
    key: string;
    className: string;
    text: string;
    fontSize: number;
    fontWeight?: string;
    fontStyle?: string;
  }[] = [];
  const seenKeys = new Set<string>();
  const enqueueProbe = (
    key: string,
    className: string,
    text: string,
    fontSize: number,
    fontWeight?: string,
    fontStyle?: string
  ) => {
    if (!text || seenKeys.has(key)) {
      return;
    }
    seenKeys.add(key);
    probeEntries.push({ key, className, text, fontSize, fontWeight, fontStyle });
  };

  if (title) {
    enqueueProbe(`title:${title}`, 'cynefinTitle', title, titleFontSize, 'bold');
  }
  const allDomainNames: DomainName[] = ['complex', 'complicated', 'chaotic', 'clear', 'confusion'];
  for (const dName of allDomainNames) {
    const labelStr = dName.charAt(0).toUpperCase() + dName.slice(1);
    enqueueProbe(`domain:${labelStr}`, 'cynefinDomainLabel', labelStr, domainFontSize, 'bold');
    const dom = domains.get(dName);
    if (dom) {
      for (const item of dom.items) {
        enqueueProbe(`item:${item.label}`, 'cynefinItemText', item.label, itemFontSize);
      }
      if (dName === 'confusion' && dom.items.length > MAX_CONFUSION_ITEMS) {
        const ov = `+${dom.items.length - MAX_CONFUSION_ITEMS} more`;
        enqueueProbe(`overflow:${ov}`, 'cynefinItemText', ov, itemFontSize);
      }
    }
  }
  if (showDomainDescriptions) {
    for (const sub of [
      'Probe \u2192 Sense \u2192 Respond',
      'Emergent Practices',
      'Sense \u2192 Analyse \u2192 Respond',
      'Good Practices',
      'Sense \u2192 Categorise \u2192 Respond',
      'Best Practices',
      'Act \u2192 Sense \u2192 Respond',
      'Novel Practices',
      'Disorder',
    ]) {
      enqueueProbe(`sub:${sub}`, 'cynefinSubtitle', sub, subtitleFontSize, undefined, 'italic');
    }
  }
  for (const tr of transitions) {
    if (tr.label) {
      enqueueProbe(
        `arrow:${tr.label.trim()}`,
        'cynefinArrowLabel',
        tr.label.trim(),
        subtitleFontSize
      );
    }
  }

  const probeGroup = svg.append('g').attr('visibility', 'hidden');
  try {
    const probeNodes: { key: string; node: SVGTextElement | null }[] = [];
    for (const entry of probeEntries) {
      const el = probeGroup
        .append('text')
        .attr('class', entry.className)
        .attr('font-size', `${entry.fontSize}px`)
        .text(entry.text);
      if (entry.fontWeight) {
        el.attr('font-weight', entry.fontWeight);
      }
      if (entry.fontStyle) {
        el.attr('font-style', entry.fontStyle);
      }
      probeNodes.push({ key: entry.key, node: el.node() });
    }
    for (const { key, node } of probeNodes) {
      if (node && typeof node.getBBox === 'function') {
        try {
          const bbox = node.getBBox();
          if (Number.isFinite(bbox.width) && bbox.width > 0) {
            measuredWidths.set(key, bbox.width);
          }
        } catch {
          // Fallback to analytical width estimator in computeCynefinLayout
        }
      }
    }
  } finally {
    probeGroup.remove();
  }

  const computed = computeCynefinLayout({
    domains,
    transitions,
    title,
    baseWidth: config.width,
    baseHeight: config.height,
    padding: config.padding,
    showDomainDescriptions,
    domainFontSize: themeCfg.domainFontSize,
    itemFontSize: themeCfg.itemFontSize,
    maxConfusionItems: MAX_CONFUSION_ITEMS,
    measuredWidths,
  });

  const { width, height, padding, titleHeight, totalWidth, totalHeight } = computed;

  configureSvgSize(svg, totalHeight, totalWidth, config.useMaxWidth ?? true);
  svg.attr('viewBox', `0 0 ${totalWidth} ${totalHeight}`);

  const root = svg.append('g').attr('transform', `translate(${padding}, ${padding + titleHeight})`);

  const seed = resolveSeed(config.seed, id);

  // 1. Domain background rectangles
  const bgGroup = root.append('g').attr('class', 'cynefin-backgrounds');
  const quadrantDomains: ('complex' | 'complicated' | 'chaotic' | 'clear')[] = [
    'complex',
    'complicated',
    'chaotic',
    'clear',
  ];
  for (const domainName of quadrantDomains) {
    const rect = computed.domainRects[domainName];
    bgGroup
      .append('rect')
      .attr('class', 'cynefinDomain')
      .attr('x', rect.x)
      .attr('y', rect.y)
      .attr('width', rect.width)
      .attr('height', rect.height)
      .attr('fill', domainBg[domainName])
      .attr('fill-opacity', 0.4)
      .attr('stroke', 'none');
  }

  // 2. Wavy boundaries — stroke handled by .cynefinBoundary CSS class
  const boundaryGroup = root.append('g').attr('class', 'cynefin-boundaries');

  boundaryGroup
    .append('path')
    .attr('class', 'cynefinBoundary')
    .attr('d', generateFoldPath(width, height, seed, boundaryAmplitude))
    .attr('fill', 'none');

  boundaryGroup
    .append('path')
    .attr('class', 'cynefinBoundary')
    .attr('d', generateHorizontalBoundary(width, height, seed + 100, boundaryAmplitude))
    .attr('fill', 'none');

  // 3. The cliff (thicker, between Clear and Chaotic) — stroke handled by .cynefinCliff CSS class
  boundaryGroup
    .append('path')
    .attr('class', 'cynefinCliff')
    .attr('d', generateCliffPath(width, height))
    .attr('fill', 'none');

  // 4. Confusion ellipse (center overlay) — dynamically sized to enclose all confusion items
  root
    .append('path')
    .attr('class', 'cynefinConfusion')
    .attr(
      'd',
      generateConfusionPath(
        computed.confusionCx,
        computed.confusionCy,
        computed.confusionRx,
        computed.confusionRy
      )
    )
    .attr('fill', domainBg.confusion)
    .attr('fill-opacity', 0.5);

  // 5. Domain name labels
  const labelGroup = root.append('g').attr('class', 'cynefin-labels');
  for (const domainName of allDomainNames) {
    const hdr = computed.headers[domainName];
    labelGroup
      .append('text')
      .attr('class', 'cynefinDomainLabel')
      .attr('x', hdr.cx)
      .attr('y', hdr.labelY)
      .attr('text-anchor', 'middle')
      .attr('dominant-baseline', 'middle')
      .text(domainName.charAt(0).toUpperCase() + domainName.slice(1));
  }

  // 6. Domain description subtitles
  if (showDomainDescriptions) {
    const subtitleGroup = root.append('g').attr('class', 'cynefin-subtitles');
    for (const domainName of allDomainNames) {
      const hdr = computed.headers[domainName];
      if (hdr.model) {
        subtitleGroup
          .append('text')
          .attr('class', 'cynefinSubtitle')
          .attr('x', hdr.cx)
          .attr('y', hdr.modelY)
          .attr('text-anchor', 'middle')
          .attr('dominant-baseline', 'middle')
          .text(hdr.model);
      }
      if (hdr.practice) {
        subtitleGroup
          .append('text')
          .attr('class', 'cynefinSubtitle')
          .attr('x', hdr.cx)
          .attr('y', hdr.practiceY)
          .attr('text-anchor', 'middle')
          .attr('dominant-baseline', 'middle')
          .text(hdr.practice);
      }
    }
  }

  // 7. Wrapped, collision-free item badges within each domain
  const itemGroup = root.append('g').attr('class', 'cynefin-items');
  for (const badge of computed.badges) {
    const g = itemGroup.append('g').attr('transform', `translate(${badge.x}, ${badge.y})`);

    g.append('rect')
      .attr('class', badge.isOverflow ? 'cynefinItemOverflow' : 'cynefinItem')
      .attr('x', 0)
      .attr('y', 0)
      .attr('width', badge.width)
      .attr('height', badge.height)
      .attr('rx', 4)
      .attr('ry', 4)
      .attr('fill', domainBg[badge.domain])
      .attr('fill-opacity', badge.isOverflow ? 0.6 : 0.95);

    const textEl = g
      .append('text')
      .attr('class', 'cynefinItemText')
      .attr('x', badge.width / 2)
      .attr('text-anchor', 'middle')
      .attr('dominant-baseline', 'central');

    if (badge.lines.length <= 1) {
      textEl.attr('y', badge.height / 2).text(badge.lines[0] ?? badge.label);
    } else {
      const totalTextH = badge.lines.length * badge.lineHeight;
      const firstLineY = (badge.height - totalTextH) / 2 + badge.lineHeight / 2;
      textEl.attr('y', firstLineY);
      badge.lines.forEach((line, idx) => {
        textEl
          .append('tspan')
          .attr('x', badge.width / 2)
          .attr('y', firstLineY + idx * badge.lineHeight)
          .attr('dominant-baseline', 'central')
          .text(line);
      });
    }
  }

  // 8. Non-piercing transition arrows routed through open corridors + pill labels
  if (computed.transitions.length > 0) {
    const defs = svg.select('defs').empty() ? svg.append('defs') : svg.select('defs');
    const markerId = `cynefin-arrow-${id}`;
    // Remove any stale marker with the same ID when `draw()` re-renders into a reused `<svg>`.
    const defsNode = defs.node() as Element | null;
    if (defsNode) {
      for (const child of [...defsNode.children]) {
        if (child.tagName.toLowerCase() === 'marker' && child.getAttribute('id') === markerId) {
          child.remove();
        }
      }
    }

    defs
      .append('marker')
      .attr('id', markerId)
      .attr('viewBox', '0 0 10 10')
      .attr('refX', 9)
      .attr('refY', 5)
      .attr('markerWidth', 6)
      .attr('markerHeight', 6)
      .attr('orient', 'auto-start-reverse')
      .append('path')
      .attr('d', 'M 0 0 L 10 5 L 0 10 z')
      .attr('class', 'cynefinArrowHead');

    const arrowGroup = root.append('g').attr('class', 'cynefin-arrows');

    // Pass 1: draw all arrow paths first so no subsequent path can paint over an earlier label pill
    for (const tr of computed.transitions) {
      const pathD =
        tr.cp1x !== undefined &&
        tr.cp1y !== undefined &&
        tr.cp2x !== undefined &&
        tr.cp2y !== undefined
          ? `M${tr.x1},${tr.y1} C${tr.cp1x},${tr.cp1y} ${tr.cp2x},${tr.cp2y} ${tr.x2},${tr.y2}`
          : `M${tr.x1},${tr.y1} Q${tr.cpx},${tr.cpy} ${tr.x2},${tr.y2}`;
      arrowGroup
        .append('path')
        .attr('class', 'cynefinArrowLine')
        .attr('d', pathD)
        .attr('fill', 'none')
        .attr('marker-end', `url(#${markerId})`);
    }

    // Pass 2: draw all label pill halos and label texts strictly above all arrow lines
    for (const tr of computed.transitions) {
      if (tr.label) {
        arrowGroup
          .append('rect')
          .attr('class', 'cynefinArrowLabelBg')
          .attr('x', tr.labelX - tr.labelWidth / 2)
          .attr('y', tr.labelY - tr.labelHeight / 2)
          .attr('width', tr.labelWidth)
          .attr('height', tr.labelHeight)
          .attr('rx', 4)
          .attr('ry', 4)
          .attr('fill', themeCfg.background)
          .attr('fill-opacity', 0.88);

        arrowGroup
          .append('text')
          .attr('class', 'cynefinArrowLabel')
          .attr('x', tr.labelX)
          .attr('y', tr.labelY)
          .attr('text-anchor', 'middle')
          .attr('dominant-baseline', 'central')
          .text(tr.label);
      }
    }
  }

  // 9. Title in dedicated headroom above the Cynefin grid (multi-line safe)
  if (computed.titleLines.length > 0) {
    const titleEl = root
      .append('text')
      .attr('class', 'cynefinTitle')
      .attr('x', width / 2)
      .attr('text-anchor', 'middle')
      .attr('dominant-baseline', 'central');

    if (computed.titleLines.length === 1) {
      titleEl.attr('y', computed.titleY).text(computed.titleLines[0]);
    } else {
      const blockH = computed.titleLines.length * computed.titleLineHeight;
      const firstY = computed.titleY - blockH / 2 + computed.titleLineHeight / 2;
      titleEl.attr('y', firstY);
      computed.titleLines.forEach((line, idx) => {
        titleEl
          .append('tspan')
          .attr('x', width / 2)
          .attr('y', firstY + idx * computed.titleLineHeight)
          .attr('dominant-baseline', 'central')
          .text(line);
      });
    }
  }
};

export const renderer: DiagramRenderer = { draw };
