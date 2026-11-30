import { getConfig } from '../../diagram-api/diagramAPI.js';
import type { D3Element } from '../../types.js';
import { sanitizeText } from '../../diagrams/common/common.js';
import { registerDiagnosticLocation, type DiagnosticLocation } from '../../errorDiagnostics.js';
import { log } from '../../logger.js';
import type { Edge, KanbanNode } from '../../rendering-util/types.js';
import defaultConfig from '../../defaultConfig.js';
import type { NodeMetaData } from '../../types.js';
import * as yaml from 'js-yaml';

let nodes: KanbanNode[] = [];
let sections: KanbanNode[] = [];
let cnt = 0;
let elements: Record<number, D3Element> = Object.create(null);
let nodeLocations = new WeakMap<KanbanNode, DiagnosticLocation>();

const clear = () => {
  nodes = [];
  sections = [];
  cnt = 0;
  elements = Object.create(null);
  nodeLocations = new WeakMap<KanbanNode, DiagnosticLocation>();
};
/*
 * if your level is the section level return null - then you do not belong to a level
 * otherwise return the current section
 */
const getSection = (level: number) => {
  if (nodes.length === 0) {
    // console.log('No nodes');
    return null;
  }
  const sectionLevel = nodes[0].level;
  let lastSection = null;
  for (let i = nodes.length - 1; i >= 0; i--) {
    if (nodes[i].level === sectionLevel && !lastSection) {
      lastSection = nodes[i];
      // console.log('lastSection found', lastSection);
    }
    // console.log('HERE', nodes[i].id, level, nodes[i].level, sectionLevel);
    if (nodes[i].level < sectionLevel) {
      const err = new Error(
        'Items without section detected, found section ("' + nodes[i].label + '")'
      );
      const loc = nodeLocations.get(nodes[i]);
      if (loc) {
        registerDiagnosticLocation(err, loc);
      }
      throw err;
    }
  }
  if (level === lastSection?.level) {
    return null;
  }

  // No found
  return lastSection;
};

const getSections = function () {
  return sections;
};

const getData = function () {
  const edges = [] as Edge[];
  const _nodes: KanbanNode[] = [];

  const sections = getSections();
  const conf = getConfig();

  for (const section of sections) {
    const node = {
      id: section.id,
      label: sanitizeText(section.label ?? '', conf),
      labelType: 'markdown',
      isGroup: true,
      ticket: section.ticket,
      shape: 'kanbanSection',
      level: section.level,
      look: conf.look,
    } satisfies KanbanNode;
    _nodes.push(node);
    const children = nodes.filter((n) => n.parentId === section.id);

    for (const item of children) {
      const childNode = {
        id: item.id,
        parentId: section.id,
        label: sanitizeText(item.label ?? '', conf),
        labelType: 'markdown',
        isGroup: false,
        ticket: item?.ticket,
        priority: item?.priority,
        assigned: item?.assigned,
        icon: item?.icon,
        shape: 'kanbanItem',
        level: item.level,
        rx: 5,
        ry: 5,
        cssStyles: ['text-align: left'],
      } satisfies KanbanNode;
      _nodes.push(childNode);
    }
  }

  return { nodes: _nodes, edges, other: {}, config: getConfig() };
};

const computeKanbanYamlErrorLocation = (
  error: unknown,
  shapeData: string,
  shapeDataLoc: DiagnosticLocation | undefined
): DiagnosticLocation | undefined => {
  if (!shapeDataLoc || typeof shapeDataLoc.first_line !== 'number') {
    return shapeDataLoc;
  }
  const mark =
    error !== null && typeof error === 'object' && 'mark' in error
      ? (error as { mark?: { line?: unknown; column?: unknown } }).mark
      : undefined;
  const markLine =
    typeof mark?.line === 'number' && Number.isFinite(mark.line) && mark.line >= 0
      ? Math.floor(mark.line)
      : undefined;
  const markCol =
    typeof mark?.column === 'number' && Number.isFinite(mark.column) && mark.column >= 0
      ? Math.floor(mark.column)
      : 0;
  if (markLine === undefined) {
    return shapeDataLoc;
  }
  const baseLine = shapeDataLoc.first_line;
  const contentCol =
    typeof shapeDataLoc.first_column === 'number' ? shapeDataLoc.first_column + 2 : 0;
  if (!shapeData.includes('\n')) {
    // Inline wrapper: `{\n${shapeData}\n}` -> `mark.line === 1` is `shapeData` itself
    const col = contentCol + (markLine === 1 ? markCol : 0);
    return {
      first_line: baseLine,
      last_line: baseLine,
      first_column: col,
      last_column: col,
    };
  }
  const maxLine =
    typeof shapeDataLoc.last_line === 'number' && shapeDataLoc.last_line >= baseLine
      ? shapeDataLoc.last_line
      : baseLine + markLine;
  const rawLine = baseLine + markLine;
  const clampedLine = Math.max(baseLine, Math.min(rawLine, maxLine));
  let col: number;
  if (rawLine > maxLine) {
    col = typeof shapeDataLoc.last_column === 'number' ? shapeDataLoc.last_column : 0;
  } else if (markLine === 0) {
    col = contentCol + markCol;
  } else {
    col = markCol;
  }
  return {
    first_line: clampedLine,
    last_line: clampedLine,
    first_column: col,
    last_column: col,
  };
};

const computeKanbanShapePropertyLocation = (
  shapeData: string,
  shapeDataLoc: DiagnosticLocation | undefined
): DiagnosticLocation | undefined => {
  if (!shapeDataLoc || typeof shapeDataLoc.first_line !== 'number' || shapeData.length > 8192) {
    return undefined;
  }
  const baseLine = shapeDataLoc.first_line;
  const contentCol =
    typeof shapeDataLoc.first_column === 'number' ? shapeDataLoc.first_column + 2 : 0;
  let lineOffset = 0;
  let lineStartIdx = 0;
  let depth = 0;
  let quote = '';
  let expectKey = true;

  for (let i = 0; i < shapeData.length; i++) {
    const ch = shapeData.charAt(i);
    if (quote.length > 0) {
      if (quote === '"' && ch === '\\' && i + 1 < shapeData.length) {
        i++;
        continue;
      }
      if (quote === "'" && ch === "'" && shapeData.charAt(i + 1) === "'") {
        i++;
        continue;
      }
      if (ch === quote) {
        quote = '';
      }
      if (ch === '\n') {
        lineOffset++;
        lineStartIdx = i + 1;
      }
      continue;
    }
    if (ch === '\n') {
      lineOffset++;
      lineStartIdx = i + 1;
      if (depth === 0) {
        expectKey = true;
      }
      continue;
    }
    if (ch === '#') {
      while (i + 1 < shapeData.length && shapeData.charAt(i + 1) !== '\n') {
        i++;
      }
      continue;
    }
    if (depth === 0 && expectKey) {
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === ',') {
        continue;
      }
      let keyEnd = -1;
      if (shapeData.startsWith('shape', i)) {
        keyEnd = i + 5;
      } else if (shapeData.startsWith('"shape"', i) || shapeData.startsWith("'shape'", i)) {
        keyEnd = i + 7;
      }
      if (keyEnd !== -1) {
        let afterKey = keyEnd;
        while (
          afterKey < shapeData.length &&
          (shapeData.charAt(afterKey) === ' ' || shapeData.charAt(afterKey) === '\t')
        ) {
          afterKey++;
        }
        if (shapeData.charAt(afterKey) === ':') {
          if (shapeData.slice(0, i).includes('<br/>')) {
            return undefined;
          }
          const line = baseLine + lineOffset;
          const colOffset = i - lineStartIdx;
          const col = lineOffset === 0 ? contentCol + colOffset : colOffset;
          return {
            first_line: line,
            last_line: line,
            first_column: col,
            last_column: col,
          };
        }
      }
      expectKey = false;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '{' || ch === '[') {
      depth++;
    } else if (ch === '}' || ch === ']') {
      if (depth > 0) {
        depth--;
      }
    } else if (ch === ',' && depth === 0) {
      expectKey = true;
    }
  }
  return undefined;
};

const addNode = (
  level: number,
  id: string,
  descr: string,
  type: number,
  shapeData?: string,
  nodeLoc?: DiagnosticLocation,
  shapeDataLoc?: DiagnosticLocation
) => {
  const conf = getConfig();
  let padding: number = conf.mindmap?.padding ?? defaultConfig.mindmap.padding;
  switch (type) {
    case nodeType.ROUNDED_RECT:
    case nodeType.RECT:
    case nodeType.HEXAGON:
      padding *= 2;
  }

  const node: KanbanNode = {
    id: sanitizeText(id, conf) || 'kbn' + cnt++,
    level,
    label: sanitizeText(descr, conf),
    width: conf.mindmap?.maxNodeWidth ?? defaultConfig.mindmap.maxNodeWidth,
    padding,
    isGroup: false,
  } satisfies KanbanNode;

  if (shapeData !== undefined) {
    let yamlData;
    // detect if shapeData contains a newline character
    // console.log('shapeData', shapeData);
    if (!shapeData.includes('\n')) {
      // console.log('yamlData shapeData has no new lines', shapeData);
      yamlData = '{\n' + shapeData + '\n}';
    } else {
      // console.log('yamlData shapeData has new lines', shapeData);
      yamlData = shapeData + '\n';
    }
    let doc: NodeMetaData;
    try {
      doc = yaml.load(yamlData, { schema: yaml.JSON_SCHEMA }) as NodeMetaData;
    } catch (error) {
      if (error !== null && typeof error === 'object') {
        const yamlLoc = computeKanbanYamlErrorLocation(error, shapeData, shapeDataLoc ?? nodeLoc);
        if (yamlLoc) {
          registerDiagnosticLocation(error, yamlLoc);
        }
      }
      throw error;
    }
    let shapeErrRegistered = false;
    try {
      // console.log('yamlData', doc);
      if (doc.shape && (doc.shape !== doc.shape.toLowerCase() || doc.shape.includes('_'))) {
        const err = new Error(`No such shape: ${doc.shape}. Shape names should be lowercase.`);
        const loc =
          computeKanbanShapePropertyLocation(shapeData, shapeDataLoc) ?? shapeDataLoc ?? nodeLoc;
        if (loc) {
          registerDiagnosticLocation(err, loc);
          shapeErrRegistered = true;
        }
        throw err;
      }
    } catch (error) {
      if (!shapeErrRegistered && error !== null && typeof error === 'object') {
        const loc =
          (doc !== null && doc !== undefined
            ? computeKanbanShapePropertyLocation(shapeData, shapeDataLoc)
            : undefined) ??
          shapeDataLoc ??
          nodeLoc;
        if (loc) {
          registerDiagnosticLocation(error, loc);
        }
      }
      throw error;
    }

    // if shape is defined in the yaml data, use it if it is a valid shape kanbanItem
    if (doc?.shape && doc.shape === 'kanbanItem') {
      node.shape = doc?.shape;
    }
    if (doc?.label) {
      node.label = doc?.label;
    }
    if (doc?.icon) {
      node.icon = doc?.icon.toString();
    }
    if (doc?.assigned) {
      node.assigned = doc?.assigned.toString();
    }
    if (doc?.ticket) {
      node.ticket = doc?.ticket.toString();
    }

    if (doc?.priority) {
      node.priority = doc?.priority;
    }
  }

  const section = getSection(level);
  if (section) {
    // @ts-ignore false positive for section.id
    node.parentId = section.id || 'kbn' + cnt++;
  } else {
    sections.push(node);
  }
  if (nodeLoc) {
    nodeLocations.set(node, nodeLoc);
  }
  nodes.push(node);
};

const nodeType = {
  DEFAULT: 0,
  NO_BORDER: 0,
  ROUNDED_RECT: 1,
  RECT: 2,
  CIRCLE: 3,
  CLOUD: 4,
  BANG: 5,
  HEXAGON: 6,
};

const getType = (startStr: string, endStr: string): number => {
  log.debug('In get type', startStr, endStr);
  switch (startStr) {
    case '[':
      return nodeType.RECT;
    case '(':
      return endStr === ')' ? nodeType.ROUNDED_RECT : nodeType.CLOUD;
    case '((':
      return nodeType.CIRCLE;
    case ')':
      return nodeType.CLOUD;
    case '))':
      return nodeType.BANG;
    case '{{':
      return nodeType.HEXAGON;
    default:
      return nodeType.DEFAULT;
  }
};

const setElementForId = (id: number, element: D3Element) => {
  elements[id] = element;
};

const decorateNode = (decoration?: { class?: string; icon?: string }, loc?: DiagnosticLocation) => {
  if (!decoration) {
    return;
  }
  const config = getConfig();
  const node = nodes[nodes.length - 1];
  try {
    if (decoration.icon) {
      node.icon = sanitizeText(decoration.icon, config);
    }
    if (decoration.class) {
      node.cssClasses = sanitizeText(decoration.class, config);
    }
  } catch (error) {
    if (error !== null && typeof error === 'object' && loc) {
      const prefixLen = decoration.icon ? 7 : 3;
      const adjustedLoc: DiagnosticLocation = {
        ...loc,
        first_column:
          typeof loc.first_column === 'number'
            ? Math.max(0, loc.first_column - prefixLen)
            : loc.first_column,
        last_column:
          decoration.icon && typeof loc.last_column === 'number'
            ? loc.last_column + 1
            : loc.last_column,
      };
      registerDiagnosticLocation(error, adjustedLoc);
    }
    throw error;
  }
};

const type2Str = (type: number) => {
  switch (type) {
    case nodeType.DEFAULT:
      return 'no-border';
    case nodeType.RECT:
      return 'rect';
    case nodeType.ROUNDED_RECT:
      return 'rounded-rect';
    case nodeType.CIRCLE:
      return 'circle';
    case nodeType.CLOUD:
      return 'cloud';
    case nodeType.BANG:
      return 'bang';
    case nodeType.HEXAGON:
      return 'hexgon'; // cspell: disable-line
    default:
      return 'no-border';
  }
};

// Expose logger to grammar
const getLogger = () => log;
const getElementById = (id: number) => elements[id];

const db = {
  clear,
  addNode,
  getSections,
  getData,
  nodeType,
  getType,
  setElementForId,
  decorateNode,
  type2Str,
  getLogger,
  getElementById,
} as const;

export default db;
