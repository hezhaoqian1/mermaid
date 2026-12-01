import { getConfig as commonGetConfig } from '../../config.js';
import type { RadarDiagramConfig } from '../../config.type.js';
import DEFAULT_CONFIG from '../../defaultConfig.js';
import { cleanAndMerge } from '../../utils.js';
import {
  clear as commonClear,
  getAccDescription,
  getAccTitle,
  getDiagramTitle,
  setAccDescription,
  setAccTitle,
  setDiagramTitle,
} from '../common/commonDb.js';
import type {
  Axis,
  Curve,
  Option,
  Entry,
} from '../../../../parser/dist/src/language/generated/ast.js';
import type { RadarAxis, RadarCurve, RadarOptions, RadarDB, RadarData } from './types.js';
import { registerDiagnosticLocation, type DiagnosticLocation } from '../../errorDiagnostics.js';
import { log } from '../../logger.js';

interface RadarCstPositionLike {
  line: number;
  character: number;
}

interface RadarCstChildNodeLike {
  offset?: number;
  range: { start: RadarCstPositionLike; end: RadarCstPositionLike };
  text: string;
  content?: readonly RadarCstChildNodeLike[];
  grammarSource?: { $container?: { feature?: string } };
}

interface RadarCstNodeLike {
  offset?: number;
  range: { start: RadarCstPositionLike; end?: RadarCstPositionLike };
  text: string;
  root?: { text?: string };
  content?: readonly RadarCstChildNodeLike[];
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

const findRadarCstLeaf = (
  children: readonly RadarCstChildNodeLike[] | undefined,
  feature: string,
  depth = 0
): RadarCstChildNodeLike | undefined => {
  if (!children || depth > 4) {
    return undefined;
  }
  for (const child of children) {
    if (child.grammarSource?.$container?.feature === feature) {
      return child;
    }
    if (child.content) {
      const nested = findRadarCstLeaf(child.content, feature, depth + 1);
      if (nested) {
        return nested;
      }
    }
  }
  return undefined;
};

const computeLinePrefixEntityExtra = (
  cstNode: RadarCstNodeLike,
  targetOffset: number | undefined
): number => {
  const rootText = cstNode.root?.text;
  if (typeof rootText === 'string' && typeof targetOffset === 'number') {
    const clamped = Math.max(0, Math.min(targetOffset, rootText.length));
    const lastNl = rootText.lastIndexOf('\n', clamped - 1);
    return countEncodedEntityExpansion(rootText.slice(lastNl + 1, clamped));
  }
  if (typeof targetOffset === 'number' && typeof cstNode.offset === 'number') {
    const relOffset = targetOffset - cstNode.offset;
    if (relOffset > 0 && relOffset <= cstNode.text.length) {
      const lastNl = cstNode.text.lastIndexOf('\n', relOffset - 1);
      return countEncodedEntityExpansion(cstNode.text.slice(lastNl + 1, relOffset));
    }
  }
  return 0;
};

const locateRadarCstRange = (
  cstNode: RadarCstNodeLike | undefined,
  feature: string
): DiagnosticLocation | undefined => {
  if (!cstNode) {
    return undefined;
  }
  const leaf = findRadarCstLeaf(cstNode.content, feature);
  if (leaf) {
    const startExtra = computeLinePrefixEntityExtra(cstNode, leaf.offset);
    const leafEndOffset =
      typeof leaf.offset === 'number' ? leaf.offset + leaf.text.length : undefined;
    const endExtra = computeLinePrefixEntityExtra(cstNode, leafEndOffset);
    const firstCol = Math.max(0, leaf.range.start.character - startExtra);
    const lastCol =
      leaf.range.end.line === leaf.range.start.line
        ? Math.max(firstCol, leaf.range.end.character - endExtra)
        : Math.max(0, leaf.range.end.character - endExtra);
    return {
      first_line: leaf.range.start.line + 1,
      last_line: leaf.range.end.line + 1,
      first_column: firstCol,
      last_column: lastCol,
    };
  }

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
  const startExtra = computeLinePrefixEntityExtra(cstNode, cstNode.offset);
  const innerExtra = countEncodedEntityExpansion(lineSlice);
  const firstCol = Math.max(0, cstNode.range.start.character - startExtra);
  return {
    first_line: cstNode.range.start.line + 1,
    last_line: cstNode.range.start.line + 1,
    first_column: firstCol,
    last_column: firstCol + Math.max(1, lineSlice.length - innerExtra),
  };
};

const defaultOptions: RadarOptions = {
  showLegend: true,
  ticks: 5,
  max: null,
  min: 0,
  graticule: 'circle',
};

// Can't see people using more than this, since the gradient makes the diagram unreadable.
const MAX_TICKS = 32;

const defaultRadarData: RadarData = {
  axes: [],
  curves: [],
  options: defaultOptions,
};

let data: RadarData = structuredClone(defaultRadarData);

const DEFAULT_RADAR_CONFIG: Required<RadarDiagramConfig> = DEFAULT_CONFIG.radar;

const getConfig = (): Required<RadarDiagramConfig> => {
  const config = cleanAndMerge({
    ...DEFAULT_RADAR_CONFIG,
    ...commonGetConfig().radar,
  });
  return config;
};

const getAxes = (): RadarAxis[] => data.axes;
const getCurves = (): RadarCurve[] => data.curves;
const getOptions = (): RadarOptions => data.options;

const setAxes = (axes: Axis[]) => {
  data.axes = axes.map((axis) => {
    return {
      name: axis.name,
      label: axis.label ?? axis.name,
    };
  });
};

const setCurves = (curves: Curve[]) => {
  data.curves = curves.map((curve) => {
    return {
      name: curve.name,
      label: curve.label ?? curve.name,
      entries: computeCurveEntries(curve.entries, curve),
    };
  });
};

const computeCurveEntries = (entries: Entry[], curve?: Curve): number[] => {
  // If entries have axis reference, we must order them according to the axes
  if (entries[0].axis == undefined) {
    return entries.map((entry) => entry.value);
  }
  const axes = getAxes();
  if (axes.length === 0) {
    const err = new Error('Axes must be populated before curves for reference entries');
    const entryCst = (entries[0] as { $cstNode?: RadarCstNodeLike } | undefined)?.$cstNode;
    const curveCst = (curve as { $cstNode?: RadarCstNodeLike } | undefined)?.$cstNode;
    const loc = locateRadarCstRange(entryCst, 'axis') ?? locateRadarCstRange(curveCst, 'name');
    if (loc) {
      registerDiagnosticLocation(err, loc);
    }
    throw err;
  }
  return axes.map((axis) => {
    const entry = entries.find((entry) => entry.axis?.$refText === axis.name);
    if (entry === undefined) {
      const err = new Error('Missing entry for axis ' + axis.label);
      const curveCst = (curve as { $cstNode?: RadarCstNodeLike } | undefined)?.$cstNode;
      const loc = locateRadarCstRange(curveCst, 'name');
      if (loc) {
        registerDiagnosticLocation(err, loc);
      }
      throw err;
    }
    return entry.value;
  });
};

const setOptions = (options: Option[]) => {
  // Create a map from option names to option objects for quick lookup
  const optionMap = options.reduce(
    (acc, option) => {
      acc[option.name] = option;
      return acc;
    },
    {} as Record<string, Option>
  );

  data.options = {
    showLegend: (optionMap.showLegend?.value as boolean) ?? defaultOptions.showLegend,
    ticks: (optionMap.ticks?.value as number) ?? defaultOptions.ticks,
    max: (optionMap.max?.value as number) ?? defaultOptions.max,
    min: (optionMap.min?.value as number) ?? defaultOptions.min,
    graticule: (optionMap.graticule?.value as 'circle' | 'polygon') ?? defaultOptions.graticule,
  };

  if (data.options.ticks > MAX_TICKS) {
    log.warn(
      `Radar diagram ticks (${data.options.ticks}) exceeds maximum allowed (${MAX_TICKS}). Using ${MAX_TICKS} instead.`
    );
    data.options.ticks = MAX_TICKS;
  }
};

const clear = () => {
  commonClear();
  data = structuredClone(defaultRadarData);
};

export const db: RadarDB = {
  getAxes,
  getCurves,
  getOptions,
  setAxes,
  setCurves,
  setOptions,
  getConfig,
  clear,
  setAccTitle,
  getAccTitle,
  setDiagramTitle,
  getDiagramTitle,
  getAccDescription,
  setAccDescription,
};
