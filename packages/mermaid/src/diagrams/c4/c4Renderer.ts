import svgDraw from './svgDraw.js';
import { log } from '../../logger.js';
// @ts-ignore: JISON doesn't support types
import { parser } from './parser/c4Diagram.jison';
import common from '../common/common.js';
import c4Db from './c4Db.js';
import { getConfig } from '../../diagram-api/diagramAPI.js';
import { getRequiredConfig } from '../../diagram-api/requiredConfig.js';
import assignWithDepth from '../../assignWithDepth.js';
import { wrapLabel, calculateTextWidth, calculateTextHeight } from '../../utils.js';
import { getDiagramRoot } from '../../utils/diagramRoot.js';
import { configureSvgSize } from '../../setupGraphViewbox.js';
import type { Diagram } from '../../Diagram.js';
import type { C4DiagramConfig } from '../../config.type.js';
import type { SVG } from '../../diagram-api/types.js';
import type { TextDimensionConfig } from '../../types.js';
import type {
  C4Boundary,
  C4DrawConfig,
  C4Element,
  C4Font,
  C4Point,
  C4Rel,
  C4Shape,
  C4Text,
} from './c4Types.js';
import { shapes } from '../../rendering-util/rendering-elements/shapes.js';
import { buildC4Node } from './c4ShapeAdapter.js';
import intersect from '../../rendering-util/rendering-elements/intersect/index.js';
import {
  computeC4RelWrapLimit,
  computeC4ViewBox,
  estimateC4TextWidth,
  resolveC4RelLabelPlacements,
  wrapC4TextLines,
  type C4RectBox,
  type C4RelLayoutInput,
} from './c4Layout.js';

type C4DB = typeof c4Db;

/** The config passed to {@link setConf} may carry the global font settings. */
type C4SetConfigParam = C4DiagramConfig & {
  fontFamily?: string;
  fontSize?: string | number;
  fontWeight?: string | number;
};

interface BoundsData {
  startx?: number;
  stopx?: number;
  starty?: number;
  stopy?: number;
  widthLimit?: number;
}

interface NextBoundsData {
  startx?: number;
  stopx?: number;
  starty?: number;
  stopy?: number;
  cnt: number;
}

/** A {@link C4Text} after measurement: the layout fields are populated. */
type MeasuredC4Text = C4Text & { width: number; height: number; textLines: number };

let globalBoundaryMaxX = 0,
  globalBoundaryMaxY = 0;

let c4ShapeInRow = 4;
let c4BoundaryInRow = 2;

parser.yy = c4Db;

let conf = {} as C4DrawConfig;

class Bounds {
  name: string;
  data: BoundsData;
  nextData: NextBoundsData;

  constructor(diagObj: Diagram) {
    this.name = '';
    this.data = {};
    this.data.startx = undefined;
    this.data.stopx = undefined;
    this.data.starty = undefined;
    this.data.stopy = undefined;
    this.data.widthLimit = undefined;

    this.nextData = {} as NextBoundsData;
    this.nextData.startx = undefined;
    this.nextData.stopx = undefined;
    this.nextData.starty = undefined;
    this.nextData.stopy = undefined;
    this.nextData.cnt = 0;

    setConf((diagObj.db as C4DB).getConfig());
  }

  setData(startx: number, stopx: number, starty: number, stopy: number) {
    this.nextData.startx = this.data.startx = startx;
    this.nextData.stopx = this.data.stopx = stopx;
    this.nextData.starty = this.data.starty = starty;
    this.nextData.stopy = this.data.stopy = stopy;
  }

  updateVal(
    obj: BoundsData | NextBoundsData,
    key: 'startx' | 'stopx' | 'starty' | 'stopy',
    val: number,
    fun: (a: number, b: number) => number
  ) {
    if (obj[key] === undefined) {
      obj[key] = val;
    } else {
      obj[key] = fun(val, obj[key]);
    }
  }

  insert(c4Shape: C4Shape) {
    this.nextData.cnt = this.nextData.cnt + 1;
    // `setData()` seeds the bounds before any `insert()` call.
    const nextStopx = this.nextData.stopx!;
    const widthLimit = this.data.widthLimit!;
    let _startx =
      this.nextData.startx === this.nextData.stopx
        ? nextStopx + c4Shape.margin
        : nextStopx + c4Shape.margin * 2;
    let _stopx = _startx + c4Shape.width;
    let _starty = this.nextData.starty! + c4Shape.margin * 2;
    let _stopy = _starty + c4Shape.height;
    if (_startx >= widthLimit || _stopx >= widthLimit || this.nextData.cnt > c4ShapeInRow) {
      _startx = this.nextData.startx! + c4Shape.margin + conf.nextLinePaddingX;
      _starty = this.nextData.stopy! + c4Shape.margin * 2;

      this.nextData.stopx = _stopx = _startx + c4Shape.width;
      this.nextData.starty = this.nextData.stopy;
      this.nextData.stopy = _stopy = _starty + c4Shape.height;
      this.nextData.cnt = 1;
    }

    c4Shape.x = _startx;
    c4Shape.y = _starty;

    this.updateVal(this.data, 'startx', _startx, Math.min);
    this.updateVal(this.data, 'starty', _starty, Math.min);
    this.updateVal(this.data, 'stopx', _stopx, Math.max);
    this.updateVal(this.data, 'stopy', _stopy, Math.max);

    this.updateVal(this.nextData, 'startx', _startx, Math.min);
    this.updateVal(this.nextData, 'starty', _starty, Math.min);
    this.updateVal(this.nextData, 'stopx', _stopx, Math.max);
    this.updateVal(this.nextData, 'stopy', _stopy, Math.max);
  }

  init(diagObj: Diagram) {
    this.name = '';
    this.data = {
      startx: undefined,
      stopx: undefined,
      starty: undefined,
      stopy: undefined,
      widthLimit: undefined,
    };
    this.nextData = {
      startx: undefined,
      stopx: undefined,
      starty: undefined,
      stopy: undefined,
      cnt: 0,
    };
    setConf((diagObj.db as C4DB).getConfig());
  }

  bumpLastMargin(margin: number) {
    this.data.stopx! += margin;
    this.data.stopy! += margin;
  }
}

export const setConf = function (cnf?: C4SetConfigParam) {
  assignWithDepth(conf, cnf);

  if (cnf?.fontFamily) {
    conf.personFontFamily = conf.systemFontFamily = conf.messageFontFamily = cnf.fontFamily;
  }
  if (cnf?.fontSize) {
    conf.personFontSize = conf.systemFontSize = conf.messageFontSize = cnf.fontSize;
  }
  if (cnf?.fontWeight) {
    conf.personFontWeight = conf.systemFontWeight = conf.messageFontWeight = cnf.fontWeight;
  }
};

const boundaryFont = (cnf: C4DrawConfig): C4Font => {
  return {
    fontFamily: cnf.boundaryFontFamily,
    fontSize: cnf.boundaryFontSize as number,
    fontWeight: cnf.boundaryFontWeight,
  };
};

const messageFont = (cnf: C4DrawConfig): C4Font => {
  return {
    fontFamily: cnf.messageFontFamily,
    fontSize: cnf.messageFontSize as number,
    fontWeight: cnf.messageFontWeight,
  };
};

function calcC4ShapeTextWH(
  textType: 'label' | 'type' | 'techn' | 'descr',
  c4Shape: C4Shape | C4Boundary | C4Rel,
  c4ShapeTextWrap: boolean | undefined,
  textConf: C4Font,
  textLimitWidth: number
): MeasuredC4Text {
  // `textType` is always one of the `C4Text` valued fields of `c4Shape`, and
  // the layout fields are populated below (or by an earlier measurement).
  const textElement = c4Shape[textType] as MeasuredC4Text;
  if (!textElement.width) {
    if (c4ShapeTextWrap) {
      textElement.text = wrapLabel(
        textElement.text,
        textLimitWidth,
        textConf as Parameters<typeof wrapLabel>[2]
      );
      textElement.textLines = textElement.text.split(common.lineBreakRegex).length;
      // textElement.width = calculateTextWidth(textElement.text, textConf);
      textElement.width = textLimitWidth;
      // textElement.height = textElement.textLines * textConf.fontSize;
      textElement.height = calculateTextHeight(textElement.text, textConf as TextDimensionConfig);
    } else {
      const lines = textElement.text.split(common.lineBreakRegex);
      textElement.textLines = lines.length;
      let lineHeight = 0;
      textElement.height = 0;
      textElement.width = 0;
      for (const line of lines) {
        textElement.width = Math.max(
          calculateTextWidth(line, textConf as TextDimensionConfig),
          textElement.width
        );
        lineHeight = calculateTextHeight(line, textConf as TextDimensionConfig);
        textElement.height = textElement.height + lineHeight;
      }
      // c4Shapes[textType].height = c4Shapes[textType].textLines * textConf.fontSize;
    }
  }
  return textElement;
}

export const drawBoundary = function (diagram: SVG, boundary: C4Boundary, bounds: Bounds) {
  // The bounds are seeded via `setData()` before a boundary is drawn.
  const startx = bounds.data.startx!;
  const starty = bounds.data.starty!;
  boundary.x = startx;
  boundary.y = starty;
  boundary.width = bounds.data.stopx! - startx;
  boundary.height = bounds.data.stopy! - starty;
  // A boundary can be a relationship endpoint, and its box is a plain rectangle.
  // intersect.rect measures from the centre, while the C4 grid stores the top-left corner.
  boundary.intersect = (point: C4Point) =>
    intersect.rect(
      {
        x: boundary.x + boundary.width / 2,
        y: boundary.y + boundary.height / 2,
        width: boundary.width,
        height: boundary.height,
      },
      point
    );

  boundary.label.y = conf.c4ShapeMargin - 35;

  const boundaryTextWrap = boundary.wrap && conf.wrap;
  const boundaryLabelConf = boundaryFont(conf);
  boundaryLabelConf.fontSize = boundaryLabelConf.fontSize + 2;
  boundaryLabelConf.fontWeight = 'bold';
  const textLimitWidth = calculateTextWidth(
    boundary.label.text,
    boundaryLabelConf as TextDimensionConfig
  );
  calcC4ShapeTextWH('label', boundary, boundaryTextWrap, boundaryLabelConf, textLimitWidth);

  svgDraw.drawBoundary(diagram, boundary, conf);
};

interface C4RenderObstacles {
  shapeBoxes: C4RectBox[];
  boundaryBoxes: C4RectBox[];
  boundaryHeaderBoxes: C4RectBox[];
  boundaryTopBorders: C4RectBox[];
}

function measureLinesWidth(lines: readonly string[], textConf: C4Font): number {
  let maxW = 0;
  for (const line of lines) {
    const measured = calculateTextWidth(line, textConf as TextDimensionConfig);
    const est = estimateC4TextWidth(line, textConf.fontSize);
    const w = Number.isFinite(measured) && measured > 0 ? Math.max(measured, est * 0.92) : est;
    if (w > maxW) {
      maxW = w;
    }
  }
  return maxW;
}

function safeReadSvgTextWidth(
  node: SVGTextElement | null,
  fallbackText: string,
  fontSize: number
): number {
  if (node && typeof node.getBBox === 'function') {
    try {
      const bbox = node.getBBox();
      if (bbox && Number.isFinite(bbox.width) && bbox.width > 0) {
        return bbox.width;
      }
    } catch {
      // Fallback below
    }
  }
  return estimateC4TextWidth(fallbackText, fontSize);
}

export const drawC4ShapeArray = async function (
  currentBounds: Bounds,
  diagram: SVG,
  c4ShapeArray: C4Shape[],
  c4ShapeKeys: string[],
  obstacles?: C4RenderObstacles
) {
  const mermaidConfig = getConfig();
  const look = mermaidConfig.look ?? 'classic';
  const renderOptions = { config: mermaidConfig };
  // Namespace the shape DOM ids with the diagram id so two diagrams on one page don't
  // collide (the unified shapes use node.domId for the element id).
  const diagramId = diagram.attr('id') ?? '';

  // `c4ShapeKeys` are the (numeric string) indices of `c4ShapeArray`.
  const c4Shapes = c4ShapeKeys.map((key) => c4ShapeArray[Number(key)]);

  const shapeHandlerFor = (node: ReturnType<typeof buildC4Node>) => {
    const handler = node.shape ? shapes[node.shape] : undefined;
    if (!handler) {
      throw new Error(`C4: no shape handler for "${node.shape}"`);
    }
    return handler;
  };

  // Pass 1 (measure): render each shape, read its self-sized dimensions onto the legacy
  // c4Shape, then discard the rendering. The shape is drawn again in pass 2 directly at its
  // final position, so its label (and any composited sub-element) lays out under the final
  // transform - drawing at the origin and translating afterwards leaves composited layers
  // (e.g. anything with opacity) painting at the stale origin.
  await Promise.all(
    c4Shapes.map(async (c4Shape) => {
      const node = buildC4Node(c4Shape, conf, conf.c4ShapePadding, look, conf.width);
      node.domId = `${diagramId}-${node.id}`;
      const measured = await shapeHandlerFor(node)(diagram, node, renderOptions);
      c4Shape.width = node.width ?? conf.width;
      c4Shape.height = node.height ?? conf.height;
      c4Shape.margin = conf.c4ShapeMargin;
      measured.remove();
    })
  );

  // Position with the legacy grid.
  for (const c4Shape of c4Shapes) {
    currentBounds.insert(c4Shape);
    obstacles?.shapeBoxes.push({
      x1: c4Shape.x,
      y1: c4Shape.y,
      x2: c4Shape.x + c4Shape.width,
      y2: c4Shape.y + c4Shape.height,
    });
  }

  // Pass 2 (draw): render each shape into a group already translated to its grid position
  // (unified shapes are centred at the origin; legacy x/y is the top-left corner).
  await Promise.all(
    c4Shapes.map(async (c4Shape) => {
      const node = buildC4Node(c4Shape, conf, conf.c4ShapePadding, look, conf.width);
      node.domId = `${diagramId}-${node.id}`;
      // Needed to properly calculate the intersection points.
      node.x = c4Shape.x + c4Shape.width / 2;
      node.y = c4Shape.y + c4Shape.height / 2;
      // Appending before the await keeps the shapes' stacking order deterministic.
      const positioned = diagram
        .append('g')
        .attr(
          'transform',
          `translate(${c4Shape.x + c4Shape.width / 2}, ${c4Shape.y + c4Shape.height / 2})`
        );
      await shapeHandlerFor(node)(positioned, node, renderOptions);
      c4Shape.intersect = node.intersect;
    })
  );

  currentBounds.bumpLastMargin(conf.c4ShapeMargin);
};

class Point {
  x: number;
  y: number;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }
}

/*
 * Get the intersection of the line between the center point of a rectangle and a point outside the rectangle.
 */
const getIntersectPoint = function (fromNode: C4Element, endPoint: Point): Point | null {
  if (!fromNode.intersect) {
    throw new Error(
      `C4 element "${fromNode.alias}" has no intersect function. Please report this to https://github.com/mermaid-js/mermaid/issues`
    );
  }
  const { x, y } = fromNode.intersect(endPoint);
  return new Point(x, y);
};

const getIntersectPoints = function (fromNode: C4Element, endNode: C4Element) {
  const endIntersectPoint = { x: 0, y: 0 };
  endIntersectPoint.x = endNode.x + endNode.width / 2;
  endIntersectPoint.y = endNode.y + endNode.height / 2;
  const startPoint = getIntersectPoint(fromNode, endIntersectPoint);

  endIntersectPoint.x = fromNode.x + fromNode.width / 2;
  endIntersectPoint.y = fromNode.y + fromNode.height / 2;
  const endPoint = getIntersectPoint(endNode, endIntersectPoint);
  return { startPoint: startPoint, endPoint: endPoint };
};

export const drawRels = function (
  diagram: SVG,
  rels: C4Rel[],
  getC4ShapeObj: (alias: string) => C4Element | undefined,
  diagObj: Diagram,
  diagramId: string,
  obstacles?: C4RenderObstacles
): C4RectBox[] {
  const diagramType = (diagObj.db as C4DB).getC4Type();
  const relLayoutInputs: C4RelLayoutInput[] = [];
  let i = 0;
  for (const [relIdx, rel] of rels.entries()) {
    i = i + 1;
    const relTextWrap = Boolean(rel.wrap || conf.wrap);
    const relConf = messageFont(conf);
    const fontSize =
      Number.isFinite(relConf.fontSize) && relConf.fontSize > 0 ? relConf.fontSize : 12;
    const lineStep = Math.round(fontSize * 1.25);

    if (diagramType === 'C4Dynamic') {
      rel.label.text = i + ': ' + rel.label.text;
    }

    const fromNode = getC4ShapeObj(rel.from);
    const endNode = getC4ShapeObj(rel.to);
    if (!fromNode || !endNode) {
      throw new Error(
        `C4 rel "${rel.from}" -> "${rel.to}" references an unknown shape or boundary`
      );
    }
    const points = getIntersectPoints(fromNode, endNode);
    if (!points.startPoint || !points.endPoint) {
      throw new Error(
        `Could not calculate intersection points for rel "${rel.from}" -> "${rel.to}"`
      );
    }
    rel.startPoint = points.startPoint;
    rel.endPoint = points.endPoint;

    const wrapLimit = computeC4RelWrapLimit(points.startPoint, points.endPoint);

    // Measure and wrap rel.label cleanly for CJK & short horizontal corridors
    const rawMeasuredLabelW = calculateTextWidth(rel.label.text, relConf as TextDimensionConfig);
    const estLabelW = estimateC4TextWidth(rel.label.text, fontSize);
    const rawLabelW =
      Number.isFinite(rawMeasuredLabelW) && rawMeasuredLabelW > 0
        ? Math.max(rawMeasuredLabelW, estLabelW * 0.95)
        : estLabelW;
    const labelLines = relTextWrap
      ? wrapC4TextLines(rel.label.text, fontSize, wrapLimit, rawLabelW)
      : rel.label.text.split(common.lineBreakRegex);
    rel.label.text = labelLines.join('<br/>');
    rel.label.textLines = labelLines.length;
    rel.label.width = measureLinesWidth(labelLines, relConf);
    rel.label.height =
      labelLines.length > 1 ? (labelLines.length - 1) * lineStep + fontSize : fontSize + 2;

    let technW = 0;
    let technH = 0;
    if (rel.techn && rel.techn.text !== '') {
      const bracketedTechn = '[' + rel.techn.text + ']';
      const rawMeasuredTechnW = calculateTextWidth(bracketedTechn, relConf as TextDimensionConfig);
      const estTechnW = estimateC4TextWidth(bracketedTechn, fontSize);
      const rawTechnW =
        Number.isFinite(rawMeasuredTechnW) && rawMeasuredTechnW > 0
          ? Math.max(rawMeasuredTechnW, estTechnW * 0.95)
          : estTechnW;
      const technLines = relTextWrap
        ? wrapC4TextLines(rel.techn.text, fontSize, Math.max(wrapLimit, 110), rawTechnW)
        : rel.techn.text.split(common.lineBreakRegex);
      rel.techn.text = technLines.join('<br/>');
      rel.techn.textLines = technLines.length;
      const measuredBracketLines = technLines.map((line, idx) =>
        idx === 0 && idx === technLines.length - 1
          ? `[${line}]`
          : idx === 0
            ? `[${line}`
            : idx === technLines.length - 1
              ? `${line}]`
              : line
      );
      technW = measureLinesWidth(measuredBracketLines, relConf);
      technH = technLines.length > 1 ? (technLines.length - 1) * lineStep + fontSize : fontSize + 2;
      rel.techn.width = technW;
      rel.techn.height = technH;
    }

    if (rel.descr && rel.descr.text !== '') {
      const descrLimitWidth = calculateTextWidth(rel.descr.text, relConf as TextDimensionConfig);
      calcC4ShapeTextWH('descr', rel, relTextWrap, relConf, descrLimitWidth);
    }

    const offsetX = rel.offsetX ? parseInt(String(rel.offsetX)) : 0;
    const offsetY = rel.offsetY ? parseInt(String(rel.offsetY)) : 0;
    relLayoutInputs.push({
      start: points.startPoint,
      end: points.endPoint,
      curved: relIdx > 0,
      labelW: rel.label.width,
      labelH: rel.label.height,
      technW,
      technH,
      manualOffsetX: Number.isFinite(offsetX) ? offsetX : 0,
      manualOffsetY: Number.isFinite(offsetY) ? offsetY : 0,
    });
  }

  const placements = resolveC4RelLabelPlacements(
    relLayoutInputs,
    obstacles?.shapeBoxes ?? [],
    obstacles?.boundaryHeaderBoxes ?? [],
    obstacles?.boundaryTopBorders ?? []
  );
  svgDraw.drawRels(diagram, rels, conf, diagramId, placements);
  return placements.map((p) => p.box);
};

async function drawInsideBoundary(
  diagram: SVG,
  parentBoundaryAlias: string,
  parentBounds: Bounds,
  currentBoundaries: C4Boundary[],
  diagObj: Diagram,
  obstacles?: C4RenderObstacles
) {
  const db = diagObj.db as C4DB;
  const currentBounds = new Bounds(diagObj);
  // Calculate the width limit of the boundary.  label/type 的长度，
  currentBounds.data.widthLimit =
    parentBounds.data.widthLimit! / Math.min(c4BoundaryInRow, currentBoundaries.length);
  // Math.min(
  //   conf.width * conf.c4ShapeInRow + conf.c4ShapeMargin * conf.c4ShapeInRow * 2,
  //   parentBounds.data.widthLimit / Math.min(conf.c4BoundaryInRow, currentBoundaries.length)
  // );
  for (const [i, currentBoundary] of currentBoundaries.entries()) {
    let Y = 0;
    currentBoundary.image = { width: 0, height: 0, Y: 0 };
    if (currentBoundary.sprite) {
      currentBoundary.image.width = 48;
      currentBoundary.image.height = 48;
      currentBoundary.image.Y = Y;
      Y = currentBoundary.image.Y + currentBoundary.image.height;
    }

    const currentBoundaryTextWrap = currentBoundary.wrap && conf.wrap;

    const currentBoundaryLabelConf = boundaryFont(conf);
    currentBoundaryLabelConf.fontSize = currentBoundaryLabelConf.fontSize + 2;
    currentBoundaryLabelConf.fontWeight = 'bold';
    if (currentBoundary.alias !== 'global') {
      const label = calcC4ShapeTextWH(
        'label',
        currentBoundary,
        currentBoundaryTextWrap,
        currentBoundaryLabelConf,
        currentBounds.data.widthLimit
      );
      label.Y = Y + 16;
      Y = label.Y + label.height;

      if (currentBoundary.type && currentBoundary.type.text !== '') {
        currentBoundary.type.text = '[' + currentBoundary.type.text + ']';
        const currentBoundaryTypeConf = boundaryFont(conf);
        const type = calcC4ShapeTextWH(
          'type',
          currentBoundary,
          currentBoundaryTextWrap,
          currentBoundaryTypeConf,
          currentBounds.data.widthLimit
        );
        type.Y = Y + 8;
        Y = type.Y + type.height;
      }

      if (currentBoundary.descr && currentBoundary.descr.text !== '') {
        const currentBoundaryDescrConf = boundaryFont(conf);
        currentBoundaryDescrConf.fontSize = currentBoundaryDescrConf.fontSize - 2;
        const descr = calcC4ShapeTextWH(
          'descr',
          currentBoundary,
          currentBoundaryTextWrap,
          currentBoundaryDescrConf,
          currentBounds.data.widthLimit
        );
        descr.Y = Y + 20;
        Y = descr.Y + descr.height;
      }
    }

    if (i == 0 || i % c4BoundaryInRow === 0) {
      // Calculate the drawing start point of the currentBoundaries.
      const _x = parentBounds.data.startx! + conf.diagramMarginX;
      const _y = parentBounds.data.stopy! + conf.diagramMarginY + Y;

      currentBounds.setData(_x, _x, _y, _y);
    } else {
      // Calculate the drawing start point of the currentBoundaries.
      const _x =
        currentBounds.data.stopx !== currentBounds.data.startx
          ? currentBounds.data.stopx! + conf.diagramMarginX
          : currentBounds.data.startx!;
      const _y = currentBounds.data.starty!;

      currentBounds.setData(_x, _x, _y, _y);
    }
    currentBounds.name = currentBoundary.alias;
    const currentPersonOrSystemArray = db.getC4ShapeArray(currentBoundary.alias);
    const currentPersonOrSystemKeys = db.getC4ShapeKeys(currentBoundary.alias);

    if (currentPersonOrSystemKeys.length > 0) {
      await drawC4ShapeArray(
        currentBounds,
        diagram,
        currentPersonOrSystemArray,
        currentPersonOrSystemKeys,
        obstacles
      );
    }
    parentBoundaryAlias = currentBoundary.alias;
    const nextCurrentBoundaries = db.getBoundaries(parentBoundaryAlias);

    if (nextCurrentBoundaries.length > 0) {
      // draw boundary inside currentBoundary
      await drawInsideBoundary(
        diagram,
        parentBoundaryAlias,
        currentBounds,
        nextCurrentBoundaries,
        diagObj,
        obstacles
      );
    }
    // draw boundary
    if (currentBoundary.alias !== 'global') {
      drawBoundary(diagram, currentBoundary, currentBounds);
      if (obstacles) {
        obstacles.boundaryBoxes.push({
          x1: currentBoundary.x,
          y1: currentBoundary.y,
          x2: currentBoundary.x + currentBoundary.width,
          y2: currentBoundary.y + currentBoundary.height,
        });
        const labelW = Math.max(
          estimateC4TextWidth(currentBoundary.label.text, currentBoundaryLabelConf.fontSize),
          currentBoundary.type?.text
            ? estimateC4TextWidth(currentBoundary.type.text, boundaryFont(conf).fontSize)
            : 0
        );
        const hdrHalfW = Math.min(currentBoundary.width / 2, Math.max(40, labelW / 2 + 10));
        const hdrCenterX = currentBoundary.x + currentBoundary.width / 2;
        const hdrBottomY = currentBoundary.y + Math.max(Y + 8, 44);
        obstacles.boundaryHeaderBoxes.push({
          x1: hdrCenterX - hdrHalfW,
          y1: currentBoundary.y,
          x2: hdrCenterX + hdrHalfW,
          y2: hdrBottomY,
        });
        obstacles.boundaryTopBorders.push({
          x1: currentBoundary.x,
          y1: currentBoundary.y - 4,
          x2: currentBoundary.x + currentBoundary.width,
          y2: currentBoundary.y + 4,
        });
      }
    }
    parentBounds.data.stopy = Math.max(
      currentBounds.data.stopy! + conf.c4ShapeMargin,
      parentBounds.data.stopy!
    );
    parentBounds.data.stopx = Math.max(
      currentBounds.data.stopx! + conf.c4ShapeMargin,
      parentBounds.data.stopx!
    );
    globalBoundaryMaxX = Math.max(globalBoundaryMaxX, parentBounds.data.stopx);
    globalBoundaryMaxY = Math.max(globalBoundaryMaxY, parentBounds.data.stopy);
  }
}

/**
 * Draws a sequenceDiagram in the tag with id: id based on the graph definition in text.
 */
export const draw = async function (_text: string, id: string, _version: string, diagObj: Diagram) {
  conf = getRequiredConfig('c4') as C4DrawConfig;
  const securityLevel = getConfig().securityLevel;
  // Handle root and Document for when rendering in sandbox mode
  const { root } = getDiagramRoot(id, securityLevel);

  const db = diagObj.db as C4DB;

  db.setWrap(conf.wrap);

  c4ShapeInRow = db.getC4ShapeInRow();
  c4BoundaryInRow = db.getC4BoundaryInRow();

  log.debug(`C:${JSON.stringify(conf, null, 2)}`);

  const diagram: SVG = root.select<SVGSVGElement>(`[id="${id}"]`);

  svgDraw.insertComputerIcon(diagram, id);
  svgDraw.insertDatabaseIcon(diagram, id);
  svgDraw.insertClockIcon(diagram, id);

  const screenBounds = new Bounds(diagObj);

  screenBounds.setData(
    conf.diagramMarginX,
    conf.diagramMarginX,
    conf.diagramMarginY,
    conf.diagramMarginY
  );

  const minRowWidth = conf.width * c4ShapeInRow + conf.c4ShapeMargin * c4ShapeInRow * 2;
  const availWidth =
    typeof screen !== 'undefined' && Number.isFinite(screen.availWidth) && screen.availWidth > 0
      ? screen.availWidth
      : minRowWidth;
  screenBounds.data.widthLimit = Math.max(availWidth, minRowWidth);
  globalBoundaryMaxX = conf.diagramMarginX;
  globalBoundaryMaxY = conf.diagramMarginY;

  const title = db.getTitle();
  const currentBoundaries = db.getBoundaries('');
  const obstacles: C4RenderObstacles = {
    shapeBoxes: [],
    boundaryBoxes: [],
    boundaryHeaderBoxes: [],
    boundaryTopBorders: [],
  };
  await drawInsideBoundary(diagram, '', screenBounds, currentBoundaries, diagObj, obstacles);

  // The arrow head definition is attached to the svg once
  svgDraw.insertArrowHead(diagram, id);
  svgDraw.insertArrowEnd(diagram, id);
  svgDraw.insertArrowCrossHead(diagram, id);
  svgDraw.insertArrowFilledHead(diagram, id);

  const relLabelBoxes = drawRels(diagram, db.getRels(), db.getC4Shape, diagObj, id, obstacles);

  screenBounds.data.stopx = globalBoundaryMaxX;
  screenBounds.data.stopy = globalBoundaryMaxY;

  const box = screenBounds.data;
  const boxStartx = box.startx!;
  const boxStarty = box.starty!;
  const boxHeight = globalBoundaryMaxY - boxStarty;
  const fallbackHeight = boxHeight + 2 * conf.diagramMarginY;
  const boxWidth = globalBoundaryMaxX - boxStartx;
  const fallbackWidth = boxWidth + 2 * conf.diagramMarginX;

  const contentBoxes: C4RectBox[] = [
    ...obstacles.shapeBoxes,
    ...obstacles.boundaryBoxes,
    ...relLabelBoxes,
  ];

  let titleNode: SVGTextElement | null = null;
  let titleWidth = title ? estimateC4TextWidth(title, 18) : 0;
  let viewBox = computeC4ViewBox({
    contentBoxes,
    hasTitle: Boolean(title),
    titleWidth,
    marginX: conf.diagramMarginX,
    marginY: conf.diagramMarginY,
    fallbackWidth,
    fallbackHeight,
  });

  if (title) {
    const titleSel = diagram
      .append('text')
      .text(title)
      .attr('x', viewBox.titleX)
      .attr('y', viewBox.titleY)
      .attr('text-anchor', 'middle');
    titleNode = titleSel.node();
    const measuredTitleW = safeReadSvgTextWidth(titleNode, title, 18);
    if (measuredTitleW > titleWidth) {
      titleWidth = measuredTitleW;
      viewBox = computeC4ViewBox({
        contentBoxes,
        hasTitle: true,
        titleWidth,
        marginX: conf.diagramMarginX,
        marginY: conf.diagramMarginY,
        fallbackWidth,
        fallbackHeight,
      });
      titleSel.attr('x', viewBox.titleX).attr('y', viewBox.titleY);
    }
  }

  configureSvgSize(diagram, viewBox.height, viewBox.width, conf.useMaxWidth);
  diagram.attr('viewBox', `${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}`);

  log.debug(`models:`, box);
};

export default {
  drawPersonOrSystemArray: drawC4ShapeArray,
  drawBoundary,
  setConf,
  draw,
};
