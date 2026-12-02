import type { Diagram } from '../../Diagram.js';
import type { RadarDiagramConfig } from '../../config.type.js';
import type { DiagramRenderer, DrawDefinition, SVG, SVGGroup } from '../../diagram-api/types.js';
import { selectSvgElement } from '../../rendering-util/selectSvgElement.js';
import { configureSvgSize } from '../../setupGraphViewbox.js';
import {
  computeRadarLayout,
  estimateRadarTextWidth,
  type RadarAxisLabelPlacement,
  type RadarLegendLayout,
  type RadarTitleLayout,
} from './radarLayout.js';
import { buildRadarStyleOptions } from './styles.js';
import type { RadarDB, RadarAxis, RadarCurve } from './types.js';

function parseFontSizePx(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const parsed = Number.parseFloat(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return fallback;
}

const draw: DrawDefinition = (_text, id, _version, diagram: Diagram) => {
  const db = diagram.db as RadarDB;
  const axes = db.getAxes();
  const curves = db.getCurves();
  const options = db.getOptions();
  const config = db.getConfig();
  const title = db.getDiagramTitle();

  const svg: SVG = selectSvgElement(id);
  const { themeVariables, radarOptions } = buildRadarStyleOptions();
  const axisFontSize = parseFontSizePx(radarOptions.axisLabelFontSize, 12);
  const legendFontSize = parseFontSizePx(radarOptions.legendFontSize, 12);
  const titleFontSize = parseFontSizePx(themeVariables.fontSize, 16);

  // Batch-measure all axis labels, legend labels & title in a single hidden <g> (<= 1 reflow).
  const measuredCache = new Map<string, number>();
  const measureItems: { key: string; text: string; fontSize: number; className: string }[] = [];
  const seenKeys = new Set<string>();
  const enqueue = (text: string, fontSize: number, className: string) => {
    if (!text) {
      return;
    }
    const key = `${fontSize}\0${text}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      measureItems.push({ key, text, fontSize, className });
    }
  };

  for (const axis of axes) {
    enqueue(axis.label, axisFontSize, 'radarAxisLabel');
  }
  if (options.showLegend) {
    for (const curve of curves) {
      enqueue(curve.label, legendFontSize, 'radarLegendText');
    }
  }
  if (title) {
    enqueue(title, titleFontSize, 'radarTitle');
  }

  let fontCalibrationRatio = 1;
  if (measureItems.length > 0 && typeof svg.append === 'function') {
    const tmpGroup = svg.append('g').attr('visibility', 'hidden');
    try {
      const nodes = measureItems.map((item) =>
        tmpGroup
          .append('text')
          .attr('class', item.className)
          .attr('font-size', item.fontSize)
          .text(item.text)
          .node()
      );
      let measuredSum = 0;
      let estimatedSum = 0;
      for (const [idx, node] of nodes.entries()) {
        const item = measureItems[idx];
        const est = estimateRadarTextWidth(item.text, item.fontSize);
        let width = 0;
        if (node && typeof node.getBBox === 'function') {
          try {
            const bbox = node.getBBox();
            if (bbox && Number.isFinite(bbox.width) && bbox.width > 0) {
              width = bbox.width;
            }
          } catch {
            // Fall back to proportional estimator below.
          }
        }
        if (width > 0) {
          measuredCache.set(item.key, width);
          measuredSum += width;
          estimatedSum += est;
        } else {
          measuredCache.set(item.key, est);
        }
      }
      if (measuredSum > 0 && estimatedSum > 0) {
        fontCalibrationRatio = measuredSum / estimatedSum;
      }
    } finally {
      tmpGroup.remove();
    }
  }

  const measureWidth = (text: string, fontSize: number): number => {
    const cached = measuredCache.get(`${fontSize}\0${text}`);
    if (cached !== undefined) {
      return cached;
    }
    return estimateRadarTextWidth(text, fontSize) * fontCalibrationRatio;
  };

  const layout = computeRadarLayout({
    axes,
    curves,
    title,
    showLegend: options.showLegend,
    width: config.width,
    height: config.height,
    marginTop: config.marginTop,
    marginRight: config.marginRight,
    marginBottom: config.marginBottom,
    marginLeft: config.marginLeft,
    axisScaleFactor: config.axisScaleFactor,
    axisLabelFactor: config.axisLabelFactor,
    axisFontSize,
    legendFontSize,
    titleFontSize,
    measureWidth,
  });

  // Draw the main frame with viewBox hugging all wrapped labels, legend & title
  const g = drawFrame(svg, layout, config.useMaxWidth ?? true);

  // The maximum value for the radar chart is the 'max' option if it exists,
  // otherwise it is the maximum finite value of the curves.
  const minValue: number = Number.isFinite(options.min) ? options.min : 0;
  let computedMax = -Infinity;
  for (const curve of curves) {
    for (const entry of curve.entries) {
      if (Number.isFinite(entry) && entry > computedMax) {
        computedMax = entry;
      }
    }
  }
  const maxValue: number =
    options.max !== null && Number.isFinite(options.max)
      ? options.max
      : Number.isFinite(computedMax) && computedMax > minValue
        ? computedMax
        : minValue + 1;
  const radius = layout.radius;

  // Draw graticule
  drawGraticule(g, axes, radius, options.ticks, options.graticule);

  // Draw the axes and wrapped labels
  drawAxes(g, axes, layout.axisLabels, radius, config);

  // Draw the curves
  drawCurves(g, axes, curves, minValue, maxValue, options.graticule, config);

  // Draw Legend
  drawLegend(g, curves, layout.legend);

  // Draw Title
  drawTitle(g, layout.titleLayout);
};

const drawFrame = (
  svg: SVG,
  layout: { totalWidth: number; totalHeight: number; centerX: number; centerY: number },
  useMaxWidth: boolean
): SVGGroup => {
  configureSvgSize(svg, layout.totalHeight, layout.totalWidth, useMaxWidth);

  svg.attr('viewBox', `0 0 ${layout.totalWidth} ${layout.totalHeight}`).attr('overflow', 'visible');
  // g element to center the radar chart
  return svg.append('g').attr('transform', `translate(${layout.centerX}, ${layout.centerY})`);
};

const drawGraticule = (
  g: SVGGroup,
  axes: RadarAxis[],
  radius: number,
  ticks: number,
  graticule: string
) => {
  if (ticks <= 0) {
    return;
  }
  if (graticule === 'circle') {
    // Draw a circle for each tick
    for (let i = 0; i < ticks; i++) {
      const r = (radius * (i + 1)) / ticks;
      g.append('circle').attr('r', r).attr('class', 'radarGraticule');
    }
  } else if (graticule === 'polygon') {
    // Draw a polygon
    const numAxes = axes.length;
    if (numAxes === 0) {
      return;
    }
    for (let i = 0; i < ticks; i++) {
      const r = (radius * (i + 1)) / ticks;
      const points = axes
        .map((_, j) => {
          const angle = (2 * j * Math.PI) / numAxes - Math.PI / 2;
          const x = r * Math.cos(angle);
          const y = r * Math.sin(angle);
          return `${x},${y}`;
        })
        .join(' ');
      g.append('polygon').attr('points', points).attr('class', 'radarGraticule');
    }
  }
};

const drawAxes = (
  g: SVGGroup,
  axes: RadarAxis[],
  axisLabels: readonly RadarAxisLabelPlacement[],
  radius: number,
  config: Required<RadarDiagramConfig>
) => {
  const numAxes = axes.length;
  if (numAxes === 0) {
    return;
  }

  for (let i = 0; i < numAxes; i++) {
    const angle = (2 * i * Math.PI) / numAxes - Math.PI / 2;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    g.append('line')
      .attr('x1', 0)
      .attr('y1', 0)
      .attr('x2', radius * config.axisScaleFactor * cosA)
      .attr('y2', radius * config.axisScaleFactor * sinA)
      .attr('class', 'radarAxisLine');

    const placement = axisLabels[i];
    if (!placement) {
      continue;
    }

    const textEl = g
      .append('text')
      .attr('x', placement.x)
      .attr('y', placement.y)
      .attr('text-anchor', placement.textAnchor)
      .attr('dominant-baseline', placement.dominantBaseline)
      .attr('class', 'radarAxisLabel');

    if (placement.lines.length <= 1) {
      textEl.text(placement.lines[0] ?? axes[i].label);
    } else {
      const lineCount = placement.lines.length;
      for (const [lineIdx, line] of placement.lines.entries()) {
        let lineY = placement.y;
        if (placement.dominantBaseline === 'auto') {
          lineY = placement.y - (lineCount - 1 - lineIdx) * placement.lineHeight;
        } else if (placement.dominantBaseline === 'hanging') {
          lineY = placement.y + lineIdx * placement.lineHeight;
        } else {
          lineY = placement.y + (lineIdx - (lineCount - 1) / 2) * placement.lineHeight;
        }
        textEl.append('tspan').attr('x', placement.x).attr('y', lineY).text(line);
      }
    }
  }
};

function drawCurves(
  g: SVGGroup,
  axes: RadarAxis[],
  curves: RadarCurve[],
  minValue: number,
  maxValue: number,
  graticule: string,
  config: Required<RadarDiagramConfig>
) {
  const numAxes = axes.length;
  if (numAxes === 0) {
    return;
  }
  const radius = Math.min(config.width, config.height) / 2;

  curves.forEach((curve, index) => {
    if (curve.entries.length !== numAxes) {
      // Skip curves that do not have an entry for each axis.
      return;
    }
    // Compute points for the curve.
    const points = curve.entries.map((entry, i) => {
      const angle = (2 * Math.PI * i) / numAxes - Math.PI / 2;
      const r = relativeRadius(entry, minValue, maxValue, radius);
      const x = r * Math.cos(angle);
      const y = r * Math.sin(angle);
      return { x, y };
    });

    if (graticule === 'circle') {
      // Draw a closed curve through the points.
      g.append('path')
        .attr('d', closedRoundCurve(points, config.curveTension))
        .attr('class', `radarCurve-${index}`);
    } else if (graticule === 'polygon') {
      // Draw a polygon for each curve.
      g.append('polygon')
        .attr('points', points.map((p) => `${p.x},${p.y}`).join(' '))
        .attr('class', `radarCurve-${index}`);
    }
  });
}

export function relativeRadius(
  value: number,
  minValue: number,
  maxValue: number,
  radius: number
): number {
  const span = maxValue - minValue;
  if (!Number.isFinite(span) || span <= 0 || !Number.isFinite(value) || !Number.isFinite(radius)) {
    return 0;
  }
  const clippedValue = Math.min(Math.max(value, minValue), maxValue);
  return (radius * (clippedValue - minValue)) / span;
}

export function closedRoundCurve(points: { x: number; y: number }[], tension: number): string {
  // Catmull-Rom spline helper function
  const numPoints = points.length;
  if (numPoints === 0) {
    return '';
  }
  let d = `M${points[0].x},${points[0].y}`;
  // For each segment from point i to point (i+1) mod n, compute control points.
  for (let i = 0; i < numPoints; i++) {
    const p0 = points[(i - 1 + numPoints) % numPoints];
    const p1 = points[i];
    const p2 = points[(i + 1) % numPoints];
    const p3 = points[(i + 2) % numPoints];
    // Calculate the control points for the cubic Bezier segment
    const cp1 = {
      x: p1.x + (p2.x - p0.x) * tension,
      y: p1.y + (p2.y - p0.y) * tension,
    };
    const cp2 = {
      x: p2.x - (p3.x - p1.x) * tension,
      y: p2.y - (p3.y - p1.y) * tension,
    };
    d += ` C${cp1.x},${cp1.y} ${cp2.x},${cp2.y} ${p2.x},${p2.y}`;
  }
  return `${d} Z`;
}

function drawLegend(g: SVGGroup, curves: RadarCurve[], legend: RadarLegendLayout | null) {
  if (!legend) {
    return;
  }

  curves.forEach((curve, index) => {
    const itemGroup = g
      .append('g')
      .attr('transform', `translate(${legend.x}, ${legend.y + index * legend.lineHeight})`);

    // Draw a square marker for this curve.
    itemGroup
      .append('rect')
      .attr('width', 12)
      .attr('height', 12)
      .attr('class', `radarLegendBox-${index}`);

    // Draw the label text next to the marker.
    itemGroup
      .append('text')
      .attr('x', 16)
      .attr('y', 0)
      .attr('class', 'radarLegendText')
      .text(curve.label);
  });
}

function drawTitle(g: SVGGroup, titleLayout: RadarTitleLayout | null) {
  if (!titleLayout) {
    return;
  }
  const titleEl = g
    .append('text')
    .attr('class', 'radarTitle')
    .attr('x', titleLayout.x)
    .attr('y', titleLayout.y);

  if (titleLayout.lines.length <= 1) {
    titleEl.text(titleLayout.lines[0] ?? '');
  } else {
    for (const [lineIdx, line] of titleLayout.lines.entries()) {
      titleEl
        .append('tspan')
        .attr('x', titleLayout.x)
        .attr('y', titleLayout.y + lineIdx * titleLayout.lineHeight)
        .text(line);
    }
  }
}

export const renderer: DiagramRenderer = { draw };
