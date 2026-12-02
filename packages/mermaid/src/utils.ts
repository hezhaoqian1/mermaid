import { sanitizeUrl } from '@braintree/sanitize-url';
import type { BaseType, CurveFactory } from 'd3';
import {
  curveBasis,
  curveBasisClosed,
  curveBasisOpen,
  curveBumpX,
  curveBumpY,
  curveBundle,
  curveCardinalClosed,
  curveCardinalOpen,
  curveCardinal,
  curveCatmullRomClosed,
  curveCatmullRomOpen,
  curveCatmullRom,
  curveLinear,
  curveLinearClosed,
  curveMonotoneX,
  curveMonotoneY,
  curveNatural,
  curveStep,
  curveStepAfter,
  curveStepBefore,
  select,
} from 'd3';
import common from './diagrams/common/common.js';
import { sanitizeDirective } from './utils/sanitizeDirective.js';
import { log } from './logger.js';
import { detectType } from './diagram-api/detectType.js';
import assignWithDepth from './assignWithDepth.js';
import type { MermaidConfig } from './config.type.js';
import { merge } from 'es-toolkit/compat';
import { directiveRegex } from './diagram-api/regexes.js';
import type { D3Element, Point, TextDimensionConfig, TextDimensions } from './types.js';

export const ZERO_WIDTH_SPACE = '\u200b';

// Effectively an enum of the supported curve types, accessible by name
const d3CurveTypes = {
  curveBasis: curveBasis,
  curveBasisClosed: curveBasisClosed,
  curveBasisOpen: curveBasisOpen,
  curveBumpX: curveBumpX,
  curveBumpY: curveBumpY,
  curveBundle: curveBundle,
  curveCardinalClosed: curveCardinalClosed,
  curveCardinalOpen: curveCardinalOpen,
  curveCardinal: curveCardinal,
  curveCatmullRomClosed: curveCatmullRomClosed,
  curveCatmullRomOpen: curveCatmullRomOpen,
  curveCatmullRom: curveCatmullRom,
  curveLinear: curveLinear,
  curveLinearClosed: curveLinearClosed,
  curveMonotoneX: curveMonotoneX,
  curveMonotoneY: curveMonotoneY,
  curveNatural: curveNatural,
  curveStep: curveStep,
  curveStepAfter: curveStepAfter,
  curveStepBefore: curveStepBefore,
} as const;

const isLineTerminatorCode = (code: number): boolean =>
  code === 0x0a || code === 0x0d || code === 0x2028 || code === 0x2029;

/**
 * Removes lines matching `%%}%%.*\n` in strictly O(N) linear time, matching the
 * semantics of the previous `commentWithoutDirectives` RegExp without catastrophic
 * lookahead backtracking.
 */
const stripClosingDirectiveComments = (text: string): string => {
  if (!text.includes('%%}%%')) {
    return text;
  }
  let out = '';
  let consumed = 0;
  let searchFrom = 0;

  while (searchFrom < text.length) {
    const marker = text.indexOf('%%}%%', searchFrom);
    if (marker === -1) {
      break;
    }
    let end = marker + 5;
    while (end < text.length && !isLineTerminatorCode(text.charCodeAt(end))) {
      end++;
    }
    if (end >= text.length) {
      // No line terminator left in the string, so no later `%%}%%` can match either.
      break;
    }
    if (text.charCodeAt(end) === 0x0a) {
      out += text.slice(consumed, marker);
      consumed = end + 1;
      searchFrom = consumed;
    } else {
      // Hit \r, \u2028, or \u2029 before \n; skip past it so we never rescan.
      searchFrom = end + 1;
    }
  }

  return consumed === 0 ? text : out + text.slice(consumed);
};
/**
 * Detects the init config object from the text
 *
 * @param text - The text defining the graph. For example:
 *
 * ```mermaid
 * %%{init: {"theme": "debug", "logLevel": 1 }}%%
 * graph LR
 *      a-->b
 *      b-->c
 *      c-->d
 *      d-->e
 *      e-->f
 *      f-->g
 *      g-->h
 * ```
 *
 * Or
 *
 * ```mermaid
 * %%{initialize: {"theme": "dark", logLevel: "debug" }}%%
 * graph LR
 *    a-->b
 *    b-->c
 *    c-->d
 *    d-->e
 *    e-->f
 *    f-->g
 *    g-->h
 * ```
 *
 * @param config - Optional mermaid configuration object.
 * @returns The json object representing the init passed to mermaid.initialize()
 */
export const detectInit = function (
  text: string,
  config?: MermaidConfig
): MermaidConfig | undefined {
  const inits = detectDirective(text, /(?:init\b)|(?:initialize\b)/);
  let results: MermaidConfig & { config?: unknown } = {};

  if (Array.isArray(inits)) {
    const args = inits.map((init) => init.args);
    sanitizeDirective(args);
    results = assignWithDepth(results, [...args]);
  } else {
    results = inits.args as MermaidConfig;
  }

  if (!results) {
    return;
  }

  let type = detectType(text, config);

  // Move the `config` value to appropriate diagram type value
  const prop = 'config';
  if (results[prop] !== undefined) {
    if (type === 'flowchart-v2') {
      type = 'flowchart';
    }
    results[type as keyof MermaidConfig] = results[prop];
    delete results[prop];
  }

  return results;
};

interface Directive {
  type?: string;
  args?: unknown;
}
/**
 * Detects the directive from the text.
 *
 * Text can be single line or multiline. If type is null or omitted,
 * the first directive encountered in text will be returned
 *
 * ```mermaid
 * graph LR
 * %%{someDirective}%%
 *    a-->b
 *    b-->c
 *    c-->d
 *    d-->e
 *    e-->f
 *    f-->g
 *    g-->h
 * ```
 *
 * @param text - The text defining the graph
 * @param type - The directive to return (default: `null`)
 * @returns An object or Array representing the directive(s) matched by the input type.
 * If a single directive was found, that directive object will be returned.
 */
export const detectDirective = function (
  text: string,
  type: string | RegExp | null = null
): Directive | Directive[] {
  directiveRegex.lastIndex = 0;
  try {
    text = stripClosingDirectiveComments(text.trim()).replace(/'/gm, '"');
    log.debug(
      `Detecting diagram directive${type !== null ? ' type:' + type : ''} based on the text:${text}`
    );
    let match: RegExpExecArray | null;
    const result: Directive[] = [];
    while ((match = directiveRegex.exec(text)) !== null) {
      // This is necessary to avoid infinite loops with zero-width matches
      if (match.index === directiveRegex.lastIndex) {
        directiveRegex.lastIndex++;
      }
      if ((match && !type) || (type && match[1]?.match(type)) || (type && match[2]?.match(type))) {
        const type = match[1] ? match[1] : match[2];
        const args = match[3] ? match[3].trim() : match[4] ? JSON.parse(match[4].trim()) : null;
        result.push({ type, args });
      }
    }
    if (result.length === 0) {
      return { type: text, args: null };
    }

    return result.length === 1 ? result[0] : result;
  } catch (error) {
    log.error(
      `ERROR: ${
        (error as Error).message
      } - Unable to parse directive type: '${type}' based on the text: '${text}'`
    );
    return { type: undefined, args: null };
  } finally {
    directiveRegex.lastIndex = 0;
  }
};

export const removeDirectives = function (text: string): string {
  return text.replace(directiveRegex, '');
};

/**
 * Detects whether a substring in present in a given array
 *
 * @param str - The substring to detect
 * @param arr - The array to search
 * @returns The array index containing the substring or -1 if not present
 */
export const isSubstringInArray = function (str: string, arr: string[]): number {
  for (const [i, element] of arr.entries()) {
    if (element.match(str)) {
      return i;
    }
  }
  return -1;
};

/**
 * Returns a d3 curve given a curve name
 *
 * @param interpolate - The interpolation name
 * @param defaultCurve - The default curve to return
 * @returns The curve factory to use
 */
export function interpolateToCurve(
  interpolate: string | undefined,
  defaultCurve: CurveFactory
): CurveFactory {
  if (!interpolate) {
    return defaultCurve;
  }
  const curveName = `curve${interpolate.charAt(0).toUpperCase() + interpolate.slice(1)}`;

  // @ts-ignore TODO: Fix issue with curve type
  return d3CurveTypes[curveName as keyof typeof d3CurveTypes] ?? defaultCurve;
}

/**
 * Formats a URL string
 *
 * @param linkStr - String of the URL
 * @param config - Configuration passed to MermaidJS
 * @returns The formatted URL or `undefined`.
 */
export function formatUrl(linkStr: string, config: MermaidConfig): string | undefined {
  const url = linkStr.trim();

  if (!url) {
    return undefined;
  }

  if (config.securityLevel !== 'loose') {
    return sanitizeUrl(url);
  }

  return url;
}

/**
 * Runs a function
 *
 * @param functionName - A dot separated path to the function relative to the `window`
 * @param params - Parameters to pass to the function
 */
export const runFunc = (functionName: string, ...params: unknown[]) => {
  const arrPaths = functionName.split('.');

  const len = arrPaths.length - 1;
  const fnName = arrPaths[len];

  let obj = window;
  for (let i = 0; i < len; i++) {
    obj = obj[arrPaths[i] as keyof typeof obj];
    if (!obj) {
      log.error(`Function name: ${functionName} not found in window`);
      return;
    }
  }

  obj[fnName as keyof typeof obj](...params);
};

/**
 * Splits comma-separated `click` callback arguments in strictly O(N) time,
 * ignoring commas inside double-quoted strings, trimming each argument, and
 * unwrapping one matching outer pair of double quotes while preserving inner whitespace.
 */
export function splitCallbackArgs(functionArgs: string): string[] {
  const args: string[] = [];
  let inDoubleQuote = false;
  let start = 0;

  const pushArg = (raw: string) => {
    let item = raw.trim();
    if (item.length >= 2 && item.startsWith('"') && item.endsWith('"')) {
      item = item.slice(1, -1);
    }
    args.push(item);
  };

  for (let i = 0; i < functionArgs.length; i++) {
    const ch = functionArgs[i];
    if (ch === '"') {
      inDoubleQuote = !inDoubleQuote;
    } else if (ch === ',' && !inDoubleQuote) {
      pushArg(functionArgs.slice(start, i));
      start = i + 1;
    }
  }
  pushArg(functionArgs.slice(start));
  return args;
}

/**
 * Finds the distance between two points using the Distance Formula
 *
 * @param p1 - The first point
 * @param p2 - The second point
 * @returns The distance between the two points.
 */
function distance(p1?: Point, p2?: Point): number {
  if (!p1 || !p2) {
    return 0;
  }
  return Math.sqrt(Math.pow(p2.x - p1.x, 2) + Math.pow(p2.y - p1.y, 2));
}

/**
 * TODO: Give this a description
 *
 * @param points - List of points
 */
function traverseEdge(points: Point[]): Point {
  let prevPoint: Point | undefined;
  let totalDistance = 0;

  points.forEach((point) => {
    totalDistance += distance(point, prevPoint);
    prevPoint = point;
  });

  // Traverse half of total distance along points
  const remainingDistance = totalDistance / 2;
  return calculatePoint(points, remainingDistance);
}

/**
 * {@inheritdoc traverseEdge}
 */
function calcLabelPosition(points: Point[]): Point {
  if (points.length === 1) {
    return points[0];
  }
  return traverseEdge(points);
}

export const roundNumber = (num: number, precision = 2) => {
  const factor = Math.pow(10, precision);
  return Math.round(num * factor) / factor;
};

export const calculatePoint = (points: Point[], distanceToTraverse: number): Point => {
  let prevPoint: Point | undefined = undefined;
  let remainingDistance = distanceToTraverse;
  for (const point of points) {
    if (prevPoint) {
      const vectorDistance = distance(point, prevPoint);
      if (vectorDistance === 0) {
        return prevPoint;
      }
      if (vectorDistance < remainingDistance) {
        remainingDistance -= vectorDistance;
      } else {
        // The point is remainingDistance from prevPoint in the vector between prevPoint and point
        // Calculate the coordinates
        const distanceRatio = remainingDistance / vectorDistance;
        if (distanceRatio <= 0) {
          return prevPoint;
        }
        if (distanceRatio >= 1) {
          return { x: point.x, y: point.y };
        }
        if (distanceRatio > 0 && distanceRatio < 1) {
          return {
            x: roundNumber((1 - distanceRatio) * prevPoint.x + distanceRatio * point.x, 5),
            y: roundNumber((1 - distanceRatio) * prevPoint.y + distanceRatio * point.y, 5),
          };
        }
      }
    }
    prevPoint = point;
  }
  throw new Error('Could not find a suitable point for the given distance');
};

function dedupeConsecutivePoints(points: Point[]): Point[] {
  const result: Point[] = [];
  for (const curr of points) {
    if (!curr || !Number.isFinite(curr.x) || !Number.isFinite(curr.y)) {
      continue;
    }
    const prev = result[result.length - 1];
    if (!prev || curr.x !== prev.x || curr.y !== prev.y) {
      result.push(curr);
    }
  }
  return result;
}

function getPolylineLength(points: Point[]): number {
  let totalLength = 0;
  for (let i = 1; i < points.length; i++) {
    totalLength += distance(points[i], points[i - 1]);
  }
  return totalLength;
}

function clipSegmentToBounds(
  a: Point,
  b: Point,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): { t0: number; t1: number } | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;

  const clip = (p: number, q: number): boolean => {
    if (p === 0) {
      return q >= 0;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) {
        return false;
      }
      if (r > t0) {
        t0 = r;
      }
    } else {
      if (r < t0) {
        return false;
      }
      if (r < t1) {
        t1 = r;
      }
    }
    return true;
  };

  if (
    clip(-dx, a.x - minX) &&
    clip(dx, maxX - a.x) &&
    clip(-dy, a.y - minY) &&
    clip(dy, maxY - a.y)
  ) {
    return { t0, t1 };
  }
  return null;
}

function buildCurveBasisSamples(points: Point[]): Point[] {
  const n = points.length;
  if (n < 3) {
    return points;
  }
  const samples: Point[] = [
    points[0],
    {
      x: (5 * points[0].x + points[1].x) / 6,
      y: (5 * points[0].y + points[1].y) / 6,
    },
  ];
  for (let i = 1; i < n - 1; i++) {
    const p0 = points[i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    samples.push({
      x: (p0.x + 4 * p1.x + p2.x) / 6,
      y: (p0.y + 4 * p1.y + p2.y) / 6,
    });
  }
  samples.push(
    {
      x: (points[n - 2].x + 5 * points[n - 1].x) / 6,
      y: (points[n - 2].y + 5 * points[n - 1].y) / 6,
    },
    points[n - 1]
  );
  return samples;
}

const calcCardinalityPosition = (
  isRelationTypePresent: boolean,
  points: Point[],
  initialPosition: Point
): Point => {
  log.info(`our points ${JSON.stringify(points)}`);
  if (!points || points.length === 0) {
    return { x: 0, y: 0 };
  }
  const orientedPoints = points[0] !== initialPosition ? [...points].reverse() : [...points];
  const cleanedPoints = dedupeConsecutivePoints(orientedPoints);
  if (cleanedPoints.length === 0) {
    return { x: 0, y: 0 };
  }
  const totalLength = getPolylineLength(cleanedPoints);
  if (cleanedPoints.length < 2 || !Number.isFinite(totalLength) || totalLength <= 0) {
    return { x: cleanedPoints[0].x, y: cleanedPoints[0].y };
  }
  // Traverse up to 25px along points, clamped to 45% of total length on short edges.
  const distanceToCardinalityPoint = Math.min(25, totalLength * 0.45);
  const center = calculatePoint(cleanedPoints, distanceToCardinalityPoint);
  // if relation is present (Arrows will be added), change cardinality point off-set distance (d)
  const d = isRelationTypePresent ? 10 : 5;
  //Calculate Angle for x and y axis
  const angle = Math.atan2(cleanedPoints[0].y - center.y, cleanedPoints[0].x - center.x);
  const cardinalityPosition = { x: 0, y: 0 };
  //Calculation cardinality position using angle, center point on the line/curve but perpendicular and with offset-distance
  cardinalityPosition.x = Math.sin(angle) * d + (cleanedPoints[0].x + center.x) / 2;
  cardinalityPosition.y = -Math.cos(angle) * d + (cleanedPoints[0].y + center.y) / 2;
  return cardinalityPosition;
};

/**
 * Calculates the terminal label position.
 *
 * @param terminalMarkerSize - Terminal marker size.
 * @param position - Position of label relative to points.
 * @param _points - Array of points.
 * @param labelSize - Optional measured terminal label dimensions for edge-stroke clearance.
 * @param centerLabel - Optional center edge label box to keep clear of.
 * @returns - The `cardinalityPosition`.
 */
function calcTerminalLabelPosition(
  terminalMarkerSize: number,
  position: 'start_left' | 'start_right' | 'end_left' | 'end_right',
  _points: Point[],
  labelSize?: { width: number; height: number },
  centerLabel?: { x: number; y: number; width: number; height: number }
): Point {
  if (!_points || _points.length === 0) {
    return { x: 0, y: 0 };
  }
  const orientedPoints =
    position !== 'start_left' && position !== 'start_right' ? [..._points].reverse() : [..._points];
  log.info('our points', orientedPoints);

  const points = dedupeConsecutivePoints(orientedPoints);
  if (points.length === 0) {
    return { x: 0, y: 0 };
  }
  const totalLength = getPolylineLength(points);
  if (points.length < 2 || !Number.isFinite(totalLength) || totalLength <= 0) {
    return { x: points[0].x, y: points[0].y };
  }

  // Traverse up to 25 + markerSize along points, clamped to 45% of total length so short edges
  // (e.g. tight rankSpacing) never throw in calculatePoint.
  const safeMarkerSize =
    Number.isFinite(terminalMarkerSize) && terminalMarkerSize > 0 ? terminalMarkerSize : 0;
  const requestedDistance = 25 + safeMarkerSize;
  const distanceToCardinalityPoint = Math.min(requestedDistance, totalLength * 0.45);
  const center = calculatePoint(points, distanceToCardinalityPoint);

  // if relation is present (Arrows will be added), change cardinality point off-set distance (d)
  const baseD = 10 + safeMarkerSize * 0.5;
  // Calculate angle for x and y axis
  const angle = Math.atan2(points[0].y - center.y, points[0].x - center.x);

  const normalAngle =
    position === 'start_left'
      ? angle + Math.PI
      : position === 'end_right'
        ? angle - Math.PI
        : angle;
  const nx = Math.sin(normalAngle);
  const ny = -Math.cos(normalAngle);

  const labelW =
    labelSize && Number.isFinite(labelSize.width) && labelSize.width > 0 ? labelSize.width : 0;
  const labelH =
    labelSize && Number.isFinite(labelSize.height) && labelSize.height > 0 ? labelSize.height : 0;

  let effectiveD = baseD;
  let halfProj = 0;
  if (labelW > 0 || labelH > 0) {
    halfProj = Math.abs(nx) * (labelW / 2) + Math.abs(ny) * (labelH / 2);
    effectiveD = Math.max(baseD, halfProj + 6);
  }

  let anchorPoint: Point = {
    x: (points[0].x + center.x) / 2,
    y: (points[0].y + center.y) / 2,
  };
  if (distanceToCardinalityPoint < requestedDistance && (labelW > 0 || labelH > 0)) {
    // On short edges where the traversal was clamped, shift the anchor along the edge
    // toward the midpoint so the label clears the start/end node border without colliding
    // with the opposite side's label.
    const halfTangProj = Math.abs(ny) * (labelW / 2) + Math.abs(nx) * (labelH / 2);
    const defaultAnchorDist = distanceToCardinalityPoint * 0.5;
    const desiredAnchorDist = Math.min(
      totalLength * 0.48,
      Math.max(defaultAnchorDist, halfTangProj + 2)
    );
    if (desiredAnchorDist > defaultAnchorDist) {
      anchorPoint = calculatePoint(points, desiredAnchorDist);
    }
  }

  let posX = nx * effectiveD + anchorPoint.x;
  let posY = ny * effectiveD + anchorPoint.y;

  if (labelW > 0 && labelH > 0) {
    const hw = labelW / 2;
    const hh = labelH / 2;
    const edgeCheckMargin = 4;
    const edgeClearance = 6;
    const chains = points.length >= 3 ? [points, buildCurveBasisSamples(points)] : [points];

    const nudgeClearOfEdge = () => {
      const maxExtraNudge = Math.max(halfProj + edgeClearance + 24, 64);
      let totalShift = 0;

      for (let iter = 0; iter < 3; iter++) {
        const remainingBudget = maxExtraNudge - totalShift;
        if (remainingBudget <= 0) {
          break;
        }
        let maxShift = 0;
        const minX = posX - hw - edgeCheckMargin;
        const maxX = posX + hw + edgeCheckMargin;
        const minY = posY - hh - edgeCheckMargin;
        const maxY = posY + hh + edgeCheckMargin;

        for (const chain of chains) {
          for (let i = 0; i < chain.length - 1; i++) {
            const a = chain[i];
            const b = chain[i + 1];
            const clipped = clipSegmentToBounds(a, b, minX, minY, maxX, maxY);
            if (!clipped) {
              continue;
            }
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const segLen = Math.hypot(dx, dy);
            // Skip chasing long segments running nearly parallel to the normal vector
            // whose far endpoint extends past our nudge budget (e.g. long orthogonal doglegs).
            if (segLen > 0 && Math.abs((dx * nx + dy * ny) / segLen) > 0.95) {
              const farDot = Math.max(
                (a.x - posX) * nx + (a.y - posY) * ny,
                (b.x - posX) * nx + (b.y - posY) * ny
              );
              if (farDot + halfProj + edgeClearance > remainingBudget) {
                continue;
              }
            }
            const q0x = a.x + clipped.t0 * dx;
            const q0y = a.y + clipped.t0 * dy;
            const q1x = a.x + clipped.t1 * dx;
            const q1y = a.y + clipped.t1 * dy;
            const dot0 = (q0x - posX) * nx + (q0y - posY) * ny;
            const dot1 = (q1x - posX) * nx + (q1y - posY) * ny;
            const shift = Math.max(dot0, dot1) + halfProj + edgeClearance;
            if (shift > maxShift) {
              maxShift = shift;
            }
          }
        }
        const appliedShift = Math.min(maxShift, remainingBudget);
        if (appliedShift <= 0) {
          break;
        }
        posX += nx * appliedShift;
        posY += ny * appliedShift;
        totalShift += appliedShift;
      }
    };

    nudgeClearOfEdge();

    if (
      centerLabel &&
      Number.isFinite(centerLabel.x) &&
      Number.isFinite(centerLabel.y) &&
      Number.isFinite(centerLabel.width) &&
      Number.isFinite(centerLabel.height) &&
      centerLabel.width > 0 &&
      centerLabel.height > 0
    ) {
      const labelGap = 6;
      const reqX = (labelW + centerLabel.width) / 2 + labelGap;
      const reqY = (labelH + centerLabel.height) / 2 + labelGap;
      if (Math.abs(posX - centerLabel.x) < reqX && Math.abs(posY - centerLabel.y) < reqY) {
        let bestShift = Number.POSITIVE_INFINITY;
        if (Math.abs(nx) > 1e-6) {
          const tX = (reqX - (posX - centerLabel.x) * Math.sign(nx)) / Math.abs(nx);
          if (tX > 0 && tX < bestShift) {
            bestShift = tX;
          }
        }
        if (Math.abs(ny) > 1e-6) {
          const tY = (reqY - (posY - centerLabel.y) * Math.sign(ny)) / Math.abs(ny);
          if (tY > 0 && tY < bestShift) {
            bestShift = tY;
          }
        }
        if (Number.isFinite(bestShift) && bestShift > 0) {
          posX += nx * bestShift;
          posY += ny * bestShift;
          nudgeClearOfEdge();
        }
      }
    }
  }

  return { x: posX, y: posY };
}

/**
 * Gets styles from an array of declarations
 *
 * @param arr - Declarations
 * @returns The styles grouped as strings
 */
export function getStylesFromArray(arr: string[]): { style: string; labelStyle: string } {
  let style = '';
  let labelStyle = '';

  for (const element of arr) {
    if (element !== undefined) {
      // add text properties to label style definition
      if (element.startsWith('color:') || element.startsWith('text-align:')) {
        labelStyle = labelStyle + element + ';';
      } else {
        style = style + element + ';';
      }
    }
  }

  return { style, labelStyle };
}

let cnt = 0;
export const generateId = () => {
  cnt++;
  return 'id-' + Math.random().toString(36).substr(2, 12) + '-' + cnt;
};

/**
 * Generates a random hexadecimal id of the given length.
 *
 * @param length - Length of string.
 * @returns The generated string.
 */
function makeRandomHex(length: number): string {
  let result = '';
  const characters = '0123456789abcdef';
  const charactersLength = characters.length;
  for (let i = 0; i < length; i++) {
    result += characters.charAt(Math.floor(Math.random() * charactersLength));
  }
  return result;
}

export const random = (options: { length: number }) => {
  return makeRandomHex(options.length);
};

export const getTextObj = function () {
  return {
    x: 0,
    y: 0,
    fill: undefined,
    anchor: 'start',
    style: '#666',
    width: 100,
    height: 100,
    textMargin: 0,
    rx: 0,
    ry: 0,
    valign: undefined,
    text: '',
  };
};

/**
 * Adds text to an element
 *
 * @param elem - SVG Element to add text to
 * @param textData - Text options.
 * @returns Text element with given styling and content
 */
export const drawSimpleText = function (
  elem: SVGElement,
  textData: {
    text: string;
    x: number;
    y: number;
    anchor: 'start' | 'middle' | 'end';
    fontFamily: string;
    fontSize: string | number;
    fontWeight: string | number;
    fill: string;
    class: string | undefined;
    textMargin: number;
  }
): SVGTextElement {
  // Remove and ignore br:s
  const nText = textData.text.replace(common.lineBreakRegex, ' ');

  const [, _fontSizePx] = parseFontSize(textData.fontSize);

  const textElem = elem.append('text') as any;
  textElem.attr('x', textData.x);
  textElem.attr('y', textData.y);
  textElem.style('text-anchor', textData.anchor);
  textElem.style('font-family', textData.fontFamily);
  textElem.style('font-size', _fontSizePx);
  textElem.style('font-weight', textData.fontWeight);
  textElem.attr('fill', textData.fill);

  if (textData.class !== undefined) {
    textElem.attr('class', textData.class);
  }

  const span = textElem.append('tspan');
  span.attr('x', textData.x + textData.textMargin * 2);
  span.attr('fill', textData.fill);
  span.text(nText);

  return textElem;
};

export interface WrapLabelConfig {
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  joinWith: string;
}

export interface MemoizedFunction<Args extends unknown[], Result> {
  (...args: Args): Result;
  cache: Map<string, Result>;
}

const TEXT_CACHE_MAX_SIZE = 2048;

/**
 * Creates a bounded LRU-memoized wrapper backed by a Map.
 * Exposes `.cache` for test/caller compatibility (e.g. `.cache.clear()`).
 */
function createLruMemoize<Args extends unknown[], Result>(
  fn: (...args: Args) => Result,
  resolveKey: (...args: Args) => string,
  maxSize: number = TEXT_CACHE_MAX_SIZE
): MemoizedFunction<Args, Result> {
  const cache = new Map<string, Result>();
  const memoized = ((...args: Args): Result => {
    const key = resolveKey(...args);
    if (cache.has(key)) {
      const cached = cache.get(key) as Result;
      // Refresh recency for LRU ordering
      cache.delete(key);
      cache.set(key, cached);
      return cached;
    }
    const result = fn(...args);
    if (cache.size >= maxSize) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) {
        cache.delete(oldestKey);
      }
    }
    cache.set(key, result);
    return result;
  }) as MemoizedFunction<Args, Result>;
  memoized.cache = cache;
  return memoized;
}

const BREAKABLE_SCRIPT_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\u3100-\u312F\u31A0-\u31BF\uFE10-\uFE1F\uFE30-\uFE6F\uFF01-\uFF60\uFF65-\uFF9F\uFFE0-\uFFE6\p{Extended_Pictographic}]/u;

const LATIN_WORD_CHAR_RE = /^(?:[0-9]|[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}])/u;

const COMBINING_MARK_RE = /^\p{Mark}$/u;
const REGIONAL_INDICATOR_RE = /^\p{Regional_Indicator}$/u;

function isCombiningOrModifier(codePoint: string): boolean {
  const cp = codePoint.codePointAt(0);
  if (cp === undefined) {
    return false;
  }
  return (
    cp === 0xfe0e ||
    cp === 0xfe0f ||
    cp === 0x20e3 ||
    (cp >= 0x1f3fb && cp <= 0x1f3ff) ||
    (cp >= 0xe0020 && cp <= 0xe007f) ||
    COMBINING_MARK_RE.test(codePoint)
  );
}

// CJK line-breaking rules: closing punctuation prohibited at line start, opening at line end.
const PROHIBITED_LINE_START_CHARS = new Set([
  '。',
  '，',
  '、',
  '；',
  '：',
  '！',
  '？',
  '）',
  '》',
  '】',
  '」',
  '』',
  '〉',
  '〕',
  '〗',
  '〙',
  '〛',
  '”',
  '’',
  '…',
  '—',
  '·',
  '.',
  ',',
  ';',
  ':',
  '!',
  '?',
  ')',
  ']',
  '}',
]);

const PROHIBITED_LINE_END_CHARS = new Set([
  '（',
  '《',
  '【',
  '「',
  '『',
  '〈',
  '〔',
  '〖',
  '〘',
  '〚',
  '“',
  '‘',
  '(',
  '[',
  '{',
]);

/**
 * Splits a string into user-perceived grapheme clusters without tearing surrogate
 * pairs, combining marks, skin-tone modifiers, flag pairs, or ZWJ emoji sequences.
 */
function splitGraphemes(text: string): string[] {
  if (!text) {
    return [];
  }
  const codePoints = [...text];
  const clusters: string[] = [];
  let i = 0;
  while (i < codePoints.length) {
    let cluster = codePoints[i];
    i++;
    if (
      REGIONAL_INDICATOR_RE.test(cluster) &&
      i < codePoints.length &&
      REGIONAL_INDICATOR_RE.test(codePoints[i])
    ) {
      cluster += codePoints[i];
      i++;
    }
    while (i < codePoints.length) {
      const next = codePoints[i];
      if (next === '\u200D') {
        cluster += next;
        i++;
        if (i < codePoints.length) {
          cluster += codePoints[i];
          i++;
        }
      } else if (isCombiningOrModifier(next)) {
        cluster += next;
        i++;
      } else {
        break;
      }
    }
    clusters.push(cluster);
  }
  return clusters;
}

function isLatinWordChar(grapheme: string): boolean {
  return LATIN_WORD_CHAR_RE.test(grapheme);
}

function isLatinRunGrapheme(grapheme: string): boolean {
  return grapheme === '_' || isLatinWordChar(grapheme);
}

function shouldHyphenateBoundary(
  leftGrapheme: string,
  rightGrapheme: string,
  hyphenCharacter: string
): boolean {
  return (
    hyphenCharacter.length > 0 && isLatinWordChar(leftGrapheme) && isLatinWordChar(rightGrapheme)
  );
}

/**
 * Splits a non-space token into atomic wrapping units:
 * contiguous Latin/alphanumeric runs stay together (e.g. `PaymentAPI`, `v2.0`, `user_id`),
 * while CJK characters, emoji, and punctuation become individual grapheme units.
 */
function tokenizeForWrapping(word: string): string[] {
  const graphemes = splitGraphemes(word);
  const units: string[] = [];
  let i = 0;
  while (i < graphemes.length) {
    if (isLatinRunGrapheme(graphemes[i])) {
      let run = graphemes[i];
      i++;
      while (i < graphemes.length) {
        if (isLatinRunGrapheme(graphemes[i])) {
          run += graphemes[i];
          i++;
        } else if (
          graphemes[i] === '.' &&
          i + 1 < graphemes.length &&
          isLatinWordChar(graphemes[i + 1])
        ) {
          run += graphemes[i];
          i++;
        } else {
          break;
        }
      }
      units.push(run);
    } else {
      units.push(graphemes[i]);
      i++;
    }
  }
  return units;
}

/**
 * Finds the largest count `k` in `[0, maxCount]` satisfying `fits(k)` using
 * exponential galloping + binary search in O(log k) probes.
 */
function findMaxFittingCount(maxCount: number, fits: (count: number) => boolean): number {
  if (maxCount <= 0 || !fits(1)) {
    return 0;
  }
  let lo = 1;
  let step = 1;
  let hi = maxCount;
  while (lo + step <= maxCount) {
    const probe = lo + step;
    if (fits(probe)) {
      lo = probe;
      step *= 2;
    } else {
      hi = probe - 1;
      break;
    }
  }
  if (hi === maxCount && lo < maxCount && fits(maxCount)) {
    return maxCount;
  }
  let right = hi === maxCount ? maxCount - 1 : hi;
  while (lo < right) {
    const mid = Math.ceil((lo + right) / 2);
    if (fits(mid)) {
      lo = mid;
    } else {
      right = mid - 1;
    }
  }
  return lo;
}

/**
 * Breaks a single oversized atomic unit (e.g. a very long Latin identifier) at
 * grapheme boundaries using exponential + binary search, ensuring hyphenated lines
 * never exceed `maxWidth` while guaranteeing forward progress of at least 1 grapheme.
 */
function breakOversizedUnit(
  unit: string,
  maxWidth: number,
  hyphenCharacter: string,
  config: WrapLabelConfig
): { lines: string[]; tail: string } {
  const graphemes = splitGraphemes(unit);
  if (graphemes.length <= 1) {
    return { lines: [], tail: unit };
  }

  const lines: string[] = [];
  let pos = 0;

  while (pos < graphemes.length) {
    const remainingCount = graphemes.length - pos;
    const remainingText = graphemes.slice(pos).join('');
    if (calculateTextWidth(remainingText, config) <= maxWidth) {
      return { lines, tail: remainingText };
    }

    if (remainingCount === 1) {
      return { lines, tail: graphemes[pos] };
    }

    const maxPrefixLen = remainingCount - 1;
    // Search with conservative hyphenated width so the predicate is strictly monotonic.
    let take = findMaxFittingCount(maxPrefixLen, (count) => {
      const candidate = graphemes.slice(pos, pos + count).join('');
      const suffix = hyphenCharacter.length > 0 ? hyphenCharacter : '';
      return calculateTextWidth(candidate + suffix, config) <= maxWidth;
    });

    // If breaking right at a non-hyphenated boundary (e.g. after `_` or `.`), one more
    // grapheme may fit without a hyphen.
    while (
      take < maxPrefixLen &&
      !shouldHyphenateBoundary(graphemes[pos + take], graphemes[pos + take + 1], hyphenCharacter) &&
      calculateTextWidth(graphemes.slice(pos, pos + take + 1).join(''), config) <= maxWidth
    ) {
      take++;
    }

    if (take === 0) {
      // Even 1 grapheme + hyphen exceeds maxWidth; take 1 grapheme without hyphen for progress.
      lines.push(graphemes[pos]);
      pos += 1;
      continue;
    }

    const prefix = graphemes.slice(pos, pos + take).join('');
    const useHyphen = shouldHyphenateBoundary(
      graphemes[pos + take - 1],
      graphemes[pos + take],
      hyphenCharacter
    );
    lines.push(useHyphen ? `${prefix}${hyphenCharacter}` : prefix);
    pos += take;
  }

  return { lines, tail: '' };
}

/**
 * Packs wrapping units onto lines of width at most `maxWidth`, starting from an optional
 * `initialLine` (joined with `initialSeparator` if non-empty), applying CJK line-breaking
 * rules (avoiding closing punctuation at line start and opening punctuation at line end)
 * and hyphenating only inside oversized Latin/alphanumeric words.
 */
function packUnits(
  units: string[],
  initialLine: string,
  initialSeparator: string,
  maxWidth: number,
  hyphenCharacter: string,
  config: WrapLabelConfig
): { completedLines: string[]; currentLine: string } {
  const completedLines: string[] = [];
  let baseLine = initialLine;
  let prefix = baseLine ? `${baseLine}${initialSeparator}` : '';
  let start = 0;

  while (start < units.length) {
    const remaining = units.length - start;
    const fitted = findMaxFittingCount(remaining, (count) => {
      const candidate = prefix + units.slice(start, start + count).join('');
      return calculateTextWidth(candidate, config) <= maxWidth;
    });

    if (fitted === 0) {
      if (baseLine) {
        completedLines.push(baseLine);
        baseLine = '';
        prefix = '';
        continue;
      }
      const { lines, tail } = breakOversizedUnit(units[start], maxWidth, hyphenCharacter, config);
      completedLines.push(...lines);
      start += 1;
      if (start < units.length) {
        if (tail && calculateTextWidth(tail, config) > maxWidth) {
          completedLines.push(tail);
          baseLine = '';
          prefix = '';
        } else {
          baseLine = tail;
          prefix = tail;
        }
      } else {
        return { completedLines, currentLine: tail };
      }
      continue;
    }

    if (start + fitted === units.length) {
      return { completedLines, currentLine: prefix + units.slice(start).join('') };
    }

    // Apply CJK line-breaking rules: shift break point left by up to 2 units
    // to avoid starting the next line with closing punctuation or ending this line with opening.
    let take = fitted;
    const minTake = baseLine ? 0 : 1;
    let shifts = 0;
    while (take > minTake && shifts < 2) {
      const nextStartsForbidden = PROHIBITED_LINE_START_CHARS.has(units[start + take]);
      const currEndsForbidden = take > 0 && PROHIBITED_LINE_END_CHARS.has(units[start + take - 1]);
      if (!nextStartsForbidden && !currEndsForbidden) {
        break;
      }
      take--;
      shifts++;
    }
    if (take !== fitted) {
      const stillBadStart = PROHIBITED_LINE_START_CHARS.has(units[start + take]);
      const stillBadEnd = take > 0 && PROHIBITED_LINE_END_CHARS.has(units[start + take - 1]);
      if (stillBadStart || stillBadEnd) {
        take = fitted;
      }
    }

    if (take === 0) {
      completedLines.push(baseLine);
      baseLine = '';
      prefix = '';
      continue;
    }

    completedLines.push(prefix + units.slice(start, start + take).join(''));
    start += take;
    baseLine = '';
    prefix = '';
  }

  return { completedLines, currentLine: baseLine };
}

export const wrapLabel: MemoizedFunction<
  [label: string, maxWidth: number, config: WrapLabelConfig],
  string
> = createLruMemoize(
  (label: string, maxWidth: number, config: WrapLabelConfig): string => {
    if (!label || Number.isNaN(maxWidth)) {
      return label;
    }
    const normalizedConfig: WrapLabelConfig = Object.assign(
      { fontSize: 12, fontWeight: 400, fontFamily: 'Arial', joinWith: '<br/>' },
      config
    );
    if (common.hasBreaks(label)) {
      return label;
    }

    return withMeasureScope(() => {
      const words = label.split(' ').filter(Boolean);
      const completedLines: string[] = [];
      let nextLine = '';

      if (!BREAKABLE_SCRIPT_RE.test(label)) {
        // Pure Latin / space-delimited text: preserve exact ASCII word-wrapping behavior.
        words.forEach((word, index) => {
          const wordLength = calculateTextWidth(`${word} `, normalizedConfig);
          const nextLineLength = calculateTextWidth(nextLine, normalizedConfig);
          if (wordLength > maxWidth) {
            const { hyphenatedStrings, remainingWord } = breakString(
              word,
              maxWidth,
              '-',
              normalizedConfig
            );
            completedLines.push(nextLine, ...hyphenatedStrings);
            nextLine = remainingWord;
          } else if (nextLineLength + wordLength >= maxWidth) {
            completedLines.push(nextLine);
            nextLine = word;
          } else {
            nextLine = [nextLine, word].filter(Boolean).join(' ');
          }
          if (index + 1 === words.length) {
            completedLines.push(nextLine);
          }
        });
        return completedLines.filter((line) => line !== '').join(normalizedConfig.joinWith);
      }

      // CJK / Emoji / Mixed CJK+ASCII wrapping path.
      for (const word of words) {
        const candidate = nextLine ? `${nextLine} ${word}` : word;
        if (calculateTextWidth(candidate, normalizedConfig) <= maxWidth) {
          nextLine = candidate;
          continue;
        }
        if (!BREAKABLE_SCRIPT_RE.test(word)) {
          if (nextLine && calculateTextWidth(word, normalizedConfig) <= maxWidth) {
            completedLines.push(nextLine);
            nextLine = word;
          } else {
            if (nextLine) {
              completedLines.push(nextLine);
              nextLine = '';
            }
            const { hyphenatedStrings, remainingWord } = breakString(
              word,
              maxWidth,
              '-',
              normalizedConfig
            );
            completedLines.push(...hyphenatedStrings);
            nextLine = remainingWord;
          }
          continue;
        }
        const units = tokenizeForWrapping(word);
        const packed = packUnits(units, nextLine, ' ', maxWidth, '-', normalizedConfig);
        completedLines.push(...packed.completedLines);
        nextLine = packed.currentLine;
      }

      if (nextLine) {
        completedLines.push(nextLine);
      }
      return completedLines.filter((line) => line !== '').join(normalizedConfig.joinWith);
    });
  },
  (label, maxWidth, config) =>
    `${label}\0${maxWidth}\0${config?.fontSize ?? 12}\0${config?.fontWeight ?? 400}\0${config?.fontFamily ?? 'Arial'}\0${config?.joinWith ?? '<br/>'}`
);

interface BreakStringOutput {
  hyphenatedStrings: string[];
  remainingWord: string;
}

const breakString: MemoizedFunction<
  [word: string, maxWidth: number, hyphenCharacter: string, config: WrapLabelConfig],
  BreakStringOutput
> = createLruMemoize(
  (
    word: string,
    maxWidth: number,
    hyphenCharacter = '-',
    config: WrapLabelConfig
  ): BreakStringOutput => {
    const normalizedConfig: WrapLabelConfig = Object.assign(
      { fontSize: 12, fontWeight: 400, fontFamily: 'Arial', joinWith: '<br/>' },
      config
    );
    return withMeasureScope(() => {
      const units = tokenizeForWrapping(word);
      const { completedLines, currentLine } = packUnits(
        units,
        '',
        '',
        maxWidth,
        hyphenCharacter,
        normalizedConfig
      );
      return { hyphenatedStrings: completedLines, remainingWord: currentLine };
    });
  },
  (word, maxWidth, hyphenCharacter = '-', config) =>
    `${word}\0${maxWidth}\0${hyphenCharacter}\0${config?.fontSize ?? 12}\0${config?.fontWeight ?? 400}\0${config?.fontFamily ?? 'Arial'}`
);

const clearWrapLabelCache = wrapLabel.cache.clear.bind(wrapLabel.cache);
wrapLabel.cache.clear = (): void => {
  clearWrapLabelCache();
  breakString.cache.clear();
};

interface MeasurableTextNode {
  getBBox: () => { width: number; height: number };
}

interface SelectionLike {
  node?: () => MeasurableTextNode | null;
  _groups?: MeasurableTextNode[][];
  0?: { 0?: MeasurableTextNode };
}

interface TextMeasureContext {
  svg: D3Element;
  textElem: D3Element;
  tspanElem: D3Element;
  bboxNode: MeasurableTextNode | undefined;
}

let measureScopeDepth = 0;
let activeMeasureContext: TextMeasureContext | null = null;

function extractBBoxNode(selection: unknown): MeasurableTextNode | undefined {
  const s = selection as SelectionLike;
  if (typeof s.node === 'function') {
    return s.node() ?? undefined;
  }
  return s._groups?.[0]?.[0] ?? s[0]?.[0];
}

function acquireMeasureContext(): TextMeasureContext | null {
  if (activeMeasureContext) {
    return activeMeasureContext;
  }
  const body = select('body');
  // We don't want to leak DOM elements - if a removal operation isn't available
  // for any reason, do not continue.
  if (typeof body.remove !== 'function') {
    return null;
  }
  const svg = body
    .append('svg')
    .attr('aria-hidden', 'true')
    .style('position', 'absolute')
    .style('visibility', 'hidden')
    .style('left', '-9999px')
    .style('top', '-9999px')
    .style('pointer-events', 'none');
  try {
    const textElem = svg.append('text').attr('x', 0).attr('y', 0).style('text-anchor', 'start');
    const tspanElem = textElem.append('tspan').attr('x', 0);
    const ctx: TextMeasureContext = {
      svg: svg as unknown as D3Element,
      textElem: textElem as unknown as D3Element,
      tspanElem: tspanElem as unknown as D3Element,
      bboxNode: extractBBoxNode(textElem),
    };
    if (measureScopeDepth > 0) {
      activeMeasureContext = ctx;
    }
    return ctx;
  } catch (error) {
    svg.remove();
    throw error;
  }
}

function withMeasureScope<T>(fn: () => T): T {
  measureScopeDepth++;
  try {
    return fn();
  } finally {
    measureScopeDepth--;
    if (measureScopeDepth === 0 && activeMeasureContext) {
      const ctx = activeMeasureContext;
      activeMeasureContext = null;
      ctx.svg.remove();
    }
  }
}

function safeMaxDim(a: number, b: number): number {
  const aValid = !Number.isNaN(a);
  const bValid = !Number.isNaN(b);
  if (aValid && bValid) {
    return Math.max(a, b);
  }
  return aValid ? a : bValid ? b : 0;
}

/**
 * This calculates the text's height, taking into account the wrap breaks and both the statically
 * configured height, width, and the length of the text (in pixels).
 *
 * If the wrapped text has greater height, we extend the height, so it's value won't overflow.
 *
 * @param text - The text to measure
 * @param config - The config for fontSize, fontFamily, and fontWeight all impacting the
 *   resulting size
 * @returns The height for the given text
 */
export function calculateTextHeight(
  text: Parameters<typeof calculateTextDimensions>[0],
  config: Parameters<typeof calculateTextDimensions>[1]
): ReturnType<typeof calculateTextDimensions>['height'] {
  return calculateTextDimensions(text, config).height;
}

/**
 * This calculates the width of the given text, font size and family.
 *
 * @param text - The text to calculate the width of
 * @param config - The config for fontSize, fontFamily, and fontWeight all impacting the
 *   resulting size
 * @returns The width for the given text
 */
export function calculateTextWidth(
  text: Parameters<typeof calculateTextDimensions>[0],
  config: Parameters<typeof calculateTextDimensions>[1]
): ReturnType<typeof calculateTextDimensions>['width'] {
  return calculateTextDimensions(text, config).width;
}

/**
 * This calculates the dimensions of the given text, font size, font family, font weight, and
 * margins.
 *
 * @param text - The text to calculate the width of
 * @param config - The config for fontSize, fontFamily, fontWeight, and margin all impacting
 *   the resulting size
 * @returns The dimensions for the given text
 */
export const calculateTextDimensions: MemoizedFunction<
  [text: string, config: TextDimensionConfig],
  TextDimensions
> = createLruMemoize(
  (text: string, config: TextDimensionConfig): TextDimensions => {
    const { fontSize = 12, fontFamily = 'Arial', fontWeight = 400 } = config ?? {};
    if (!text) {
      return { width: 0, height: 0 };
    }

    const [, _fontSizePx] = parseFontSize(fontSize);

    // We can't really know if the user supplied font family will render on the user agent;
    // thus, we'll take the max dimensions between the user supplied font family and a default
    // of sans-serif.
    const fontFamilies = fontFamily === 'sans-serif' ? ['sans-serif'] : ['sans-serif', fontFamily];
    const lines = text.split(common.lineBreakRegex);

    return withMeasureScope(() => {
      const ctx = acquireMeasureContext();
      if (!ctx?.bboxNode) {
        return { width: 0, height: 0, lineHeight: 0 };
      }

      const dims: { width: number; height: number; lineHeight: number }[] = [];
      ctx.textElem.style('font-size', _fontSizePx ?? null).style('font-weight', fontWeight);

      for (const family of fontFamilies) {
        let cHeight = 0;
        const dim = { width: 0, height: 0, lineHeight: 0 };
        ctx.textElem.style('font-family', family);
        for (const line of lines) {
          ctx.tspanElem.text(line || ZERO_WIDTH_SPACE);
          const bBox = ctx.bboxNode.getBBox();
          if (bBox.width === 0 && bBox.height === 0) {
            throw new Error('svg element not in render tree');
          }
          dim.width = Math.round(Math.max(dim.width, bBox.width));
          cHeight = Math.round(bBox.height);
          dim.height += cHeight;
          dim.lineHeight = Math.round(Math.max(dim.lineHeight, cHeight));
        }
        dims.push(dim);
      }

      if (dims.length === 1) {
        return {
          width: Number.isNaN(dims[0].width) ? 0 : dims[0].width,
          height: Number.isNaN(dims[0].height) ? 0 : dims[0].height,
          lineHeight: Number.isNaN(dims[0].lineHeight) ? 0 : dims[0].lineHeight,
        };
      }

      if (BREAKABLE_SCRIPT_RE.test(text)) {
        return {
          width: safeMaxDim(dims[0].width, dims[1].width),
          height: safeMaxDim(dims[0].height, dims[1].height),
          lineHeight: safeMaxDim(dims[0].lineHeight, dims[1].lineHeight),
        };
      }

      const hasNaNDim = (d: { width: number; height: number; lineHeight: number }): boolean =>
        Number.isNaN(d.width) || Number.isNaN(d.height) || Number.isNaN(d.lineHeight);

      if (hasNaNDim(dims[1]) && !hasNaNDim(dims[0])) {
        return dims[0];
      }
      if (hasNaNDim(dims[0]) && !hasNaNDim(dims[1])) {
        return dims[1];
      }
      if (hasNaNDim(dims[0]) && hasNaNDim(dims[1])) {
        return {
          width: safeMaxDim(dims[0].width, dims[1].width),
          height: safeMaxDim(dims[0].height, dims[1].height),
          lineHeight: safeMaxDim(dims[0].lineHeight, dims[1].lineHeight),
        };
      }

      const index =
        dims[0].height > dims[1].height &&
        dims[0].width > dims[1].width &&
        dims[0].lineHeight > dims[1].lineHeight
          ? 0
          : 1;
      return dims[index];
    });
  },
  (text, config) =>
    `${text}\0${config?.fontSize ?? 12}\0${config?.fontWeight ?? 400}\0${config?.fontFamily ?? 'Arial'}`
);

export class InitIDGenerator {
  private count = 0;
  public next: () => number;
  constructor(deterministic = false, seed?: string) {
    // TODO: Seed is only used for length?
    // v11: Use the actual value of seed string to generate an initial value for count.
    this.count = seed ? seed.length : 0;
    this.next = deterministic ? () => this.count++ : () => Date.now();
  }
}

let decoder: HTMLDivElement;

/**
 * Decodes HTML, source: {@link https://github.com/shrpne/entity-decode/blob/v2.0.1/browser.js}
 *
 * @param html - HTML as a string
 * @returns Unescaped HTML
 */
export const entityDecode = function (html: string): string {
  decoder = decoder || document.createElement('div');
  // Escape HTML before decoding for HTML Entities
  html = escape(html).replace(/%26/g, '&').replace(/%23/g, '#').replace(/%3B/g, ';');
  decoder.innerHTML = html;

  return unescape(decoder.textContent!);
};

export interface DetailedError {
  str: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  hash: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  error?: any;
  message?: string;
}

/** @param error - The error to check */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function isDetailedError(error: any): error is DetailedError {
  return error !== null && typeof error === 'object' && 'str' in error;
}

/** @param error - The error to convert to an error message */
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (isDetailedError(error)) {
    return error.str;
  }
  if (
    error !== null &&
    typeof error === 'object' &&
    'message' in error &&
    typeof (error as { message?: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message;
  }
  try {
    return String(error);
  } catch {
    return Object.prototype.toString.call(error);
  }
}

/**
 * Appends <text> element with the given title and css class.
 *
 * @param parent - d3 svg object to append title to
 * @param cssClass - CSS class for the <text> element containing the title
 * @param titleTopMargin - Margin in pixels between title and rest of the graph
 * @param title - The title. If empty, returns immediately.
 */
export const insertTitle = (
  parent: D3Element,
  cssClass: string,
  titleTopMargin: number,
  title?: string
): void => {
  if (!title) {
    return;
  }
  const bounds = parent.node()?.getBBox();
  if (!bounds) {
    return;
  }
  parent
    .append('text')
    .text(title)
    .attr('text-anchor', 'middle')
    .attr('x', bounds.x + bounds.width / 2)
    .attr('y', -titleTopMargin)
    .attr('class', cssClass);
};

/**
 * Parses a raw fontSize configuration value into a number and string value.
 *
 * @param fontSize - a string or number font size configuration value
 *
 * @returns parsed number and string style font size values, or nulls if a number value can't
 * be parsed from an input string.
 */
export const parseFontSize = (fontSize: string | number | undefined): [number?, string?] => {
  // if the font size is a number, assume a px string representation
  if (typeof fontSize === 'number') {
    return [fontSize, fontSize + 'px'];
  }

  const fontSizeNumber = parseInt(fontSize ?? '', 10);
  if (Number.isNaN(fontSizeNumber)) {
    // if a number value can't be parsed, return null for both values
    return [undefined, undefined];
  } else if (fontSize === String(fontSizeNumber)) {
    // if a string input doesn't contain any units, assume px units
    return [fontSizeNumber, fontSize + 'px'];
  } else {
    return [fontSizeNumber, fontSize];
  }
};

export function cleanAndMerge<T>(defaultData: T, data?: Partial<T>): T {
  return merge({}, defaultData, data);
}

export default {
  assignWithDepth,
  wrapLabel,
  calculateTextHeight,
  calculateTextWidth,
  calculateTextDimensions,
  cleanAndMerge,
  detectInit,
  detectDirective,
  isSubstringInArray,
  interpolateToCurve,
  calcLabelPosition,
  calcCardinalityPosition,
  calcTerminalLabelPosition,
  formatUrl,
  getStylesFromArray,
  generateId,
  random,
  runFunc,
  splitCallbackArgs,
  entityDecode,
  insertTitle,
  isLabelCoordinateInPath,
  parseFontSize,
  InitIDGenerator,
};

const WHITESPACE_CHAR_RE = /\s/;

const isWhitespaceCode = (code: number): boolean => {
  if (code <= 0x20) {
    return code === 0x20 || (code >= 0x09 && code <= 0x0d);
  }
  if (code < 0x80) {
    return false;
  }
  return WHITESPACE_CHAR_RE.test(String.fromCodePoint(code));
};

/**
 * Strips the last `;` on each line matching `/<keyword>.*:\S*#.*;/g` in strictly O(N) time.
 *
 * Jumps directly between occurrences of `keyword` via `indexOf`, then performs a single
 * forward pass to the end of that line tracking `:\S*#` and the final `;` after it. Because
 * `.` and `\S` never cross line terminators (`\n`, `\r`, `\u2028`, `\u2029`) and the trailing
 * `.*` is greedy, each line can match at most once (up to its last `;`), making this
 * byte-for-byte identical to the RegExp replacement without O(N³) backtracking or O(N²)
 * `lastIndexOf` scans.
 */
const stripTrailingStyleSemicolon = (text: string, keyword: string): string => {
  let kwIdx = text.indexOf(keyword);
  if (kwIdx === -1) {
    return text;
  }
  const keywordLength = keyword.length;
  if (!text.includes(';', kwIdx + keywordLength)) {
    return text;
  }

  let out = '';
  let copiedUntil = 0;
  const len = text.length;

  while (kwIdx !== -1) {
    let i = kwIdx + keywordLength;
    let inColonToken = false;
    let hasColonHash = false;
    let lastSemi = -1;

    for (; i < len; i++) {
      const code = text.charCodeAt(i);
      if (isLineTerminatorCode(code)) {
        break;
      }
      if (hasColonHash) {
        if (code === 0x3b) {
          lastSemi = i;
        }
      } else if (code === 0x3a) {
        inColonToken = true;
      } else if (code === 0x23) {
        if (inColonToken) {
          hasColonHash = true;
        }
      } else if (inColonToken && isWhitespaceCode(code)) {
        inColonToken = false;
      }
    }

    if (hasColonHash && lastSemi !== -1) {
      out += text.slice(copiedUntil, lastSemi);
      copiedUntil = lastSemi + 1;
    }

    kwIdx = i < len ? text.indexOf(keyword, i + 1) : -1;
  }

  return copiedUntil === 0 ? text : out + text.slice(copiedUntil);
};

/**
 * @param  text - text to be encoded
 * @returns
 */
export const encodeEntities = function (text: string): string {
  let txt = stripTrailingStyleSemicolon(text, 'style');
  txt = stripTrailingStyleSemicolon(txt, 'classDef');

  txt = txt.replace(/#\w+;/g, function (s) {
    const innerTxt = s.substring(1, s.length - 1);

    const isInt = /^\+?\d+$/.test(innerTxt);
    if (isInt) {
      return 'ﬂ°°' + innerTxt + '¶ß';
    } else {
      return 'ﬂ°' + innerTxt + '¶ß';
    }
  });

  return txt;
};

/**
 * Partially reverts encoding done via {@link encodeEntities}
 *
 * @param  text - text to be decoded
 * @returns
 */
export const decodeEntities = function (text: string): string {
  return text.replace(/ﬂ°°/g, '&#').replace(/ﬂ°/g, '&').replace(/¶ß/g, ';');
};

export const isString = (value: unknown): value is string => {
  return typeof value === 'string';
};

export const getEdgeId = (
  from: string,
  to: string,
  {
    counter = 0,
    prefix,
    suffix,
  }: {
    counter?: number;
    prefix?: string;
    suffix?: string;
  },
  id?: string
) => {
  if (id) {
    return id;
  }
  return `${prefix ? `${prefix}_` : ''}${from}_${to}_${counter}${suffix ? `_${suffix}` : ''}`;
};

/**
 * D3's `selection.attr` method doesn't officially support `undefined`.
 *
 * However, it seems if you do pass `undefined`, it seems to be treated as `null`
 * (e.g. it removes the attribute).
 */
export function handleUndefinedAttr(
  attrValue: Parameters<d3.Selection<BaseType, unknown, HTMLElement, any>['attr']>[1] | undefined
) {
  return attrValue ?? null;
}

/**
 * Checks if the  x or y coordinate of the edge label
 * appears in the given SVG path data string.
 *
 * @param point  - The Point object with x and y properties to check.
 * @param dAttr  - SVG path data string (the 'd' attribute of an SVG path element).
 * @returns      - True if the rounded x or y coordinate of the edge label is found
 *                 in the sanitized path data string; otherwise, false.
 */
export function isLabelCoordinateInPath(point: Point, dAttr: string) {
  const roundedX = Math.round(point.x);
  const roundedY = Math.round(point.y);

  const sanitizedD = dAttr.replace(/(\d+\.\d+)/g, (match) =>
    Math.round(parseFloat(match)).toString()
  );

  return sanitizedD.includes(roundedX.toString()) || sanitizedD.includes(roundedY.toString());
}
