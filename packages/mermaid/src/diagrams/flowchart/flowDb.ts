import { select } from 'd3';
import * as yaml from 'js-yaml';
import { getConfig, defaultConfig } from '../../diagram-api/diagramAPI.js';
import type { DiagramDB } from '../../diagram-api/types.js';
import { registerDiagnosticLocation } from '../../errorDiagnostics.js';
import { log } from '../../logger.js';
import { isValidShape, type ShapeID } from '../../rendering-util/rendering-elements/shapes.js';
import { getStepDuration, isStepEdge } from '../../rendering-util/edgeStep.js';
import type { Edge, Node } from '../../rendering-util/types.js';
import type { EdgeMetaData, NodeMetaData } from '../../types.js';
import utils, { getEdgeId, splitCallbackArgs } from '../../utils.js';
import { validateGridPlacementCoordinates } from '../../utils/gridPlacement.js';
import common from '../common/common.js';
import {
  setAccTitle,
  getAccTitle,
  getAccDescription,
  setAccDescription,
  clear as commonClear,
  setDiagramTitle,
  getDiagramTitle,
} from '../common/commonDb.js';
import { stripPrototypeKeys } from '../common/sanitizeMetadata.js';
import { createTooltip } from '../common/svgDrawCommon.js';
import type {
  DroppedSubGraphMember,
  FlowClass,
  FlowEdge,
  FlowLink,
  FlowSubGraph,
  FlowText,
  FlowVertex,
  FlowVertexTypeParam,
} from './types.js';
import DOMPurify from 'dompurify';
interface FlowLoc {
  first_line?: number;
  last_line?: number;
  first_column?: number;
  last_column?: number;
}

interface LinkData {
  id: string;
}

const MERMAID_DOM_ID_PREFIX = 'flowchart-';
const GRID_LAYOUT_METADATA_KEYS = ['row', 'column', 'horizontalAlign', 'verticalAlign'] as const;
const FLOWCHART_METADATA_KEYS = new Set<string>([
  'shape',
  'label',
  'icon',
  'form',
  'pos',
  'img',
  'w',
  'h',
  'constraint',
  'priority',
  'assigned',
  'ticket',
  'labelType',
  'view',
  ...GRID_LAYOUT_METADATA_KEYS,
] satisfies (keyof NodeMetaData)[]);

/**
 * Projects only own grid-placement properties into renderer metadata, or returns `undefined`.
 * Container callers may also forward `algorithm`; unrelated author metadata stays in the DB.
 */
function pickFlowchartLayoutMetadata(
  metadata: NodeMetaData | undefined,
  includeContainerAlgorithm = false
): Record<string, unknown> | undefined {
  if (!metadata) {
    return undefined;
  }
  const source = metadata as unknown as Record<string, unknown>;
  const layoutMetadata: Record<string, unknown> = {};
  for (const key of GRID_LAYOUT_METADATA_KEYS) {
    if (Object.hasOwn(source, key)) {
      layoutMetadata[key] = source[key];
    }
  }
  if (includeContainerAlgorithm && Object.hasOwn(source, 'algorithm')) {
    layoutMetadata.algorithm = source.algorithm;
  }
  return Object.keys(layoutMetadata).length > 0 ? layoutMetadata : undefined;
}

// Set by a diagram that models pools and lanes itself, never by the author of a `@{ }` block.
const INTERNAL_METADATA_KEYS = ['laneRole', 'laneIndex', 'drawnExtent'];

function withoutInternalKeys(doc: NodeMetaData): NodeMetaData {
  if (!doc || typeof doc !== 'object') {
    return doc;
  }
  const kept = { ...doc };
  for (const key of INTERNAL_METADATA_KEYS) {
    Reflect.deleteProperty(kept, key);
  }
  return kept;
}

// We are using arrow functions assigned to class instance fields instead of methods as they are required by flow JISON
export class FlowDB implements DiagramDB {
  private vertexCounter = 0;
  private config = getConfig();
  private diagramId = '';
  private vertices = new Map<string, FlowVertex>();
  private edges: FlowEdge[] & { defaultInterpolate?: string; defaultStyle?: string[] } = [];
  private edgeById = new Map<string, FlowEdge>();
  private edgePairCount = new Map<string, number>();
  private classes = new Map<string, FlowClass>();
  private subGraphs: FlowSubGraph[] = [];
  private subGraphLookup = new Map<string, FlowSubGraph>();
  private subGraphNodeOwner = new Map<string, FlowSubGraph>();
  private droppedSubGraphMembers: DroppedSubGraphMember[] = [];
  private tooltips = new Map<string, string>();
  private subCount = 0;
  private firstGraphFlag = true;
  private direction: string | undefined;
  private version: string | undefined; // As in graph
  private secCount = -1;
  private posCrossRef: number[] = [];

  // Functions to be run after graph rendering
  private funs: ((element: Element) => void)[] = []; // cspell:ignore funs

  constructor() {
    this.funs.push(this.setupToolTips.bind(this));

    // Needed for JISON since it only supports direct properties
    this.addVertex = this.addVertex.bind(this);
    this.firstGraph = this.firstGraph.bind(this);
    this.setDirection = this.setDirection.bind(this);
    this.addSubGraph = this.addSubGraph.bind(this);
    this.addLink = this.addLink.bind(this);
    this.setLink = this.setLink.bind(this);
    this.updateLink = this.updateLink.bind(this);
    this.addClass = this.addClass.bind(this);
    this.setClass = this.setClass.bind(this);
    this.destructLink = this.destructLink.bind(this);
    this.setClickEvent = this.setClickEvent.bind(this);
    this.setTooltip = this.setTooltip.bind(this);
    this.updateLinkInterpolate = this.updateLinkInterpolate.bind(this);
    this.setClickFun = this.setClickFun.bind(this);
    this.bindFunctions = this.bindFunctions.bind(this);

    this.lex = {
      firstGraph: this.firstGraph.bind(this),
    };

    this.clear();
    this.setGen('gen-2');
  }

  private sanitizeText(txt: string) {
    return common.sanitizeText(txt, this.config);
  }

  private sanitizeNodeLabelType(labelType?: string) {
    switch (labelType) {
      case 'markdown':
      case 'string':
      case 'text':
        return labelType;
      default:
        return 'markdown';
    }
  }

  /**
   * Sets the diagram's SVG element ID, used to prefix domIds for uniqueness
   * across multiple diagrams on the same page.
   */
  public setDiagramId(svgElementId: string) {
    this.diagramId = svgElementId;
  }

  /**
   * Function to lookup domId from id in the graph definition.
   * When diagramId is set, returns the prefixed version for DOM uniqueness.
   *
   * @param id - id of the node
   */
  public lookUpDomId(id: string) {
    for (const vertex of this.vertices.values()) {
      if (vertex.id === id) {
        return this.diagramId ? `${this.diagramId}-${vertex.domId}` : vertex.domId;
      }
    }
    return this.diagramId ? `${this.diagramId}-${id}` : id;
  }

  private computeYamlConfigLocation(
    error: unknown,
    metadata: string,
    shapeDataLoc?: FlowLoc
  ): FlowLoc | undefined {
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
    if (!metadata.includes('\n')) {
      const col =
        markLine === 1
          ? contentCol + markCol
          : markLine >= 2
            ? contentCol + metadata.length
            : contentCol;
      return {
        first_line: baseLine,
        last_line: baseLine,
        first_column: col,
        last_column: col,
      };
    }
    const metaLines = metadata.split('\n');
    const maxLine = baseLine + Math.max(0, metaLines.length - 1);
    const rawLine = baseLine + markLine;
    const clampedLine = Math.max(baseLine, Math.min(rawLine, maxLine));
    const col =
      rawLine > maxLine
        ? (metaLines.at(-1)?.length ?? 0)
        : markLine === 0
          ? contentCol + markCol
          : markCol;
    return {
      first_line: clampedLine,
      last_line: clampedLine,
      first_column: col,
      last_column: col,
    };
  }

  private computeShapePropertyLocation(
    metadata: string,
    badShape: string,
    shapeDataLoc?: FlowLoc
  ): FlowLoc | undefined {
    if (!shapeDataLoc || typeof shapeDataLoc.first_line !== 'number') {
      return shapeDataLoc;
    }
    const baseLine = shapeDataLoc.first_line;
    const contentCol =
      typeof shapeDataLoc.first_column === 'number' ? shapeDataLoc.first_column + 2 : 0;
    const metaLines = metadata.split('\n');
    for (const [i, lineText] of metaLines.entries()) {
      const m = /(?:^|[\s,{])shape[\t ]*:[\t ]*["']?/i.exec(lineText);
      if (m) {
        const valColInLine = m.index + m[0].length;
        const exactValIdx = lineText.indexOf(badShape, valColInLine);
        const offsetInLine = exactValIdx !== -1 ? exactValIdx : valColInLine;
        const col = i === 0 ? contentCol + offsetInLine : offsetInLine;
        return {
          first_line: baseLine + i,
          last_line: baseLine + i,
          first_column: col,
          last_column: col + badShape.length,
        };
      }
    }
    return shapeDataLoc;
  }

  /**
   * Function called by parser when a node definition has been found
   */
  public addVertex(
    id: string,
    textObj: FlowText,
    type: FlowVertexTypeParam,
    style: string[],
    classes: string[],
    dir: string,
    props = {},
    metadata: any,
    shapeDataLoc?: FlowLoc
  ) {
    if (!id || id.trim().length === 0) {
      return;
    }
    // Extract the metadata from the shapeData, the syntax for adding metadata for nodes and edges is the same
    // so at this point we don't know if it's a node or an edge, but we can still extract the metadata
    let doc;
    if (metadata !== undefined) {
      let yamlData;
      // detect if shapeData contains a newline character
      if (!metadata.includes('\n')) {
        yamlData = '{\n' + metadata + '\n}';
      } else {
        yamlData = metadata + '\n';
      }
      try {
        doc = withoutInternalKeys(
          stripPrototypeKeys(yaml.load(yamlData, { schema: yaml.JSON_SCHEMA }) as NodeMetaData)
        );
      } catch (err) {
        if (err !== null && typeof err === 'object') {
          const resolvedLoc = this.computeYamlConfigLocation(err, String(metadata), shapeDataLoc);
          if (resolvedLoc) {
            registerDiagnosticLocation(err, resolvedLoc);
          }
        }
        throw err;
      }
    }

    // Check if this is metadata for an already-declared subgraph
    // (e.g. `sub1@{ view: collapsed }`). The id refers to a subgraph, so
    // route the metadata onto the subgraph instead of creating a vertex.
    const subGraph = this.subGraphLookup.get(id);
    if (subGraph && doc) {
      if (Object.keys(doc).length > 0) {
        subGraph.metadata = { ...subGraph.metadata, ...doc };
      }
      return;
    }

    // Check if this is an edge
    const edge = this.edgeById.get(id);
    if (edge) {
      const edgeDoc = doc as EdgeMetaData;
      if (edgeDoc?.animate !== undefined) {
        edge.animate = edgeDoc.animate;
      }
      if (edgeDoc?.animation !== undefined) {
        edge.animation = edgeDoc.animation;
      }
      if (edgeDoc?.curve !== undefined) {
        edge.interpolate = edgeDoc.curve;
      }
      if (edgeDoc?.step !== undefined) {
        if (isStepEdge(edgeDoc)) {
          edge.step = edgeDoc.step;
        } else {
          log.warn(`Ignoring step on edge ${id}: expected a positive integer`, edgeDoc.step);
        }
      }
      return;
    }

    let txt;

    let vertex = this.vertices.get(id);
    if (vertex === undefined) {
      if (textObj === undefined && type === undefined && style !== undefined && style !== null) {
        log.warn(
          `Style applied to unknown node "${id}". This may indicate a typo. The node will be created automatically.`
        );
      }
      vertex = {
        id,
        labelType: 'text',
        domId: MERMAID_DOM_ID_PREFIX + id + '-' + this.vertexCounter,
        styles: [],
        classes: [],
      };
      this.vertices.set(id, vertex);
    }
    this.vertexCounter++;

    if (textObj !== undefined) {
      this.config = getConfig();
      txt = this.sanitizeText(textObj.text.trim());
      vertex.labelType = textObj.type;
      // strip quotes if string starts and ends with a quote
      if (txt.startsWith('"') && txt.endsWith('"')) {
        txt = txt.substring(1, txt.length - 1);
      }
      vertex.text = txt;
    } else {
      if (vertex.text === undefined) {
        vertex.text = id;
      }
    }
    if (type !== undefined) {
      vertex.type = type;
    }
    if (style !== undefined && style !== null) {
      style.forEach((s) => {
        vertex.styles.push(s);
      });
    }
    if (classes !== undefined && classes !== null) {
      classes.forEach((s) => {
        vertex.classes.push(s);
      });
    }
    if (dir !== undefined) {
      vertex.dir = dir;
    }
    if (vertex.props === undefined) {
      vertex.props = props;
    } else if (props !== undefined) {
      Object.assign(vertex.props, props);
    }

    if (doc !== undefined) {
      vertex.metadata = { ...vertex.metadata, ...doc };

      if (doc.shape) {
        if (doc.shape !== doc.shape.toLowerCase() || doc.shape.includes('_')) {
          const error = new Error(`No such shape: ${doc.shape}. Shape names should be lowercase.`);
          const shapeLoc = this.computeShapePropertyLocation(
            String(metadata),
            String(doc.shape),
            shapeDataLoc
          );
          if (shapeLoc) {
            registerDiagnosticLocation(error, shapeLoc);
          }
          throw error;
        } else if (!isValidShape(doc.shape)) {
          const error = new Error(`No such shape: ${doc.shape}.`);
          const shapeLoc = this.computeShapePropertyLocation(
            String(metadata),
            String(doc.shape),
            shapeDataLoc
          );
          if (shapeLoc) {
            registerDiagnosticLocation(error, shapeLoc);
          }
          throw error;
        }
        vertex.type = doc?.shape;
      }

      if (doc?.label) {
        vertex.text = doc?.label;
        vertex.labelType = this.sanitizeNodeLabelType(doc?.labelType);
      }
      if (doc?.icon) {
        vertex.icon = doc?.icon;
        if (!doc.label?.trim() && vertex.text === id) {
          vertex.text = '';
        }
      }
      if (doc?.form) {
        vertex.form = doc?.form;
      }
      if (doc?.pos) {
        vertex.pos = doc?.pos;
      }
      if (doc?.img) {
        vertex.img = doc?.img;
        if (!doc.label?.trim() && vertex.text === id) {
          vertex.text = '';
        }
      }
      if (doc?.constraint) {
        vertex.constraint = doc.constraint;
      }
      if (doc.w) {
        vertex.assetWidth = Number(doc.w);
      }
      if (doc.h) {
        vertex.assetHeight = Number(doc.h);
      }
    }
  }

  /**
   * Function called by parser when a link/edge definition has been found
   *
   */
  public addSingleLink(_start: string, _end: string, type: any, id?: string) {
    const start = _start;
    const end = _end;

    const edge: FlowEdge = {
      start: start,
      end: end,
      type: undefined,
      text: '',
      labelType: 'text',
      classes: [],
      isUserDefinedId: false,
      interpolate: this.edges.defaultInterpolate,
    };
    log.info('abc78 Got edge...', edge);
    const linkTextObj = type.text;

    if (linkTextObj !== undefined) {
      edge.text = this.sanitizeText(linkTextObj.text.trim());

      // strip quotes if string starts and ends with a quote
      if (edge.text.startsWith('"') && edge.text.endsWith('"')) {
        edge.text = edge.text.substring(1, edge.text.length - 1);
      }
      edge.labelType = this.sanitizeNodeLabelType(linkTextObj.type);
    }

    if (type !== undefined) {
      edge.type = type.type;
      edge.stroke = type.stroke;
      edge.length = type.length > 10 ? 10 : type.length;
    }
    const pairKey = `${edge.start}\0${edge.end}`;
    const existingCount = this.edgePairCount.get(pairKey) ?? 0;
    if (id && !this.edgeById.has(id)) {
      edge.id = id;
      edge.isUserDefinedId = true;
    } else if (existingCount === 0) {
      edge.id = getEdgeId(edge.start, edge.end, { counter: 0, prefix: 'L' });
    } else {
      edge.id = getEdgeId(edge.start, edge.end, {
        counter: existingCount + 1,
        prefix: 'L',
      });
    }

    if (this.edges.length < (this.config.maxEdges ?? 500)) {
      log.info('Pushing edge...');
      this.edges.push(edge);
      if (edge.id && !this.edgeById.has(edge.id)) {
        this.edgeById.set(edge.id, edge);
      }
      this.edgePairCount.set(pairKey, existingCount + 1);
    } else {
      throw new Error(
        `Edge limit exceeded. ${this.edges.length} edges found, but the limit is ${this.config.maxEdges}.

Initialize mermaid with maxEdges set to a higher number to allow more edges.
You cannot set this config via configuration inside the diagram as it is a secure config.
You have to call mermaid.initialize.`
      );
    }
  }

  private isLinkData(value: unknown): value is LinkData {
    return (
      value !== null &&
      typeof value === 'object' &&
      'id' in value &&
      typeof (value as LinkData).id === 'string'
    );
  }

  public addLink(_start: string[], _end: string[], linkData: unknown) {
    const id = this.isLinkData(linkData) ? linkData.id.replace('@', '') : undefined;

    log.info('addLink', _start, _end, id);

    // for a group syntax like A e1@--> B & C, only the first edge should have a userDefined id
    // the rest of the edges should have auto generated ids
    for (const start of _start) {
      for (const end of _end) {
        //use the id only for last node in _start and first node in _end
        const isLastStart = start === _start[_start.length - 1];
        const isFirstEnd = end === _end[0];
        if (isLastStart && isFirstEnd) {
          this.addSingleLink(start, end, linkData, id);
        } else {
          this.addSingleLink(start, end, linkData, undefined);
        }
      }
    }
  }

  private resolveLinkIndex(pos: number | string): 'default' | number {
    if (pos === 'default') {
      return 'default';
    }
    const idx = typeof pos === 'number' ? pos : Number(pos);
    if (this.edges.length === 0) {
      throw new Error(
        `Cannot apply 'linkStyle ${pos}' because the diagram has no edges yet. Add an edge (e.g. 'A --> B') first.`
      );
    }
    if (!Number.isInteger(idx) || idx < 0 || idx >= this.edges.length) {
      throw new Error(
        `The index ${pos} for linkStyle is out of bounds. Valid indices for linkStyle are between 0 and ${
          this.edges.length - 1
        }. (Help: Ensure that the index is within the range of existing edges.)`
      );
    }
    return idx;
  }

  /**
   * Updates a link's line interpolation algorithm
   */
  public updateLinkInterpolate(positions: (number | string)[], interpolate: string) {
    positions.forEach((pos) => {
      const resolved = this.resolveLinkIndex(pos);
      if (resolved === 'default') {
        this.edges.defaultInterpolate = interpolate;
      } else {
        this.edges[resolved].interpolate = interpolate;
      }
    });
  }

  /**
   * Updates a link with a style
   *
   */
  public updateLink(positions: (number | string)[], style: string[]) {
    positions.forEach((pos) => {
      const resolved = this.resolveLinkIndex(pos);
      if (resolved === 'default') {
        this.edges.defaultStyle = style;
      } else {
        this.edges[resolved].style = style;
        // if edges[resolved].style does have fill not set, set it to none
        if (
          (this.edges[resolved]?.style?.length ?? 0) > 0 &&
          !this.edges[resolved]?.style?.some((s) => s?.startsWith('fill'))
        ) {
          this.edges[resolved]?.style?.push('fill:none');
        }
      }
    });
  }

  public addClass(ids: string, _style: string[]) {
    const style = _style
      .join()
      .replace(/\\,/g, '§§§')
      .replace(/,/g, ';')
      .replace(/§§§/g, ',')
      .split(';');
    ids.split(',').forEach((id) => {
      let classNode = this.classes.get(id);
      if (classNode === undefined) {
        classNode = { id, styles: [], textStyles: [] };
        this.classes.set(id, classNode);
      }

      if (style !== undefined && style !== null) {
        style.forEach((s) => {
          if (/color/.exec(s)) {
            const newStyle = s.replace('fill', 'bgFill'); // .replace('color', 'fill');
            classNode.textStyles.push(newStyle);
          }
          classNode.styles.push(s);
        });
      }
    });
  }

  /**
   * Called by parser when a graph definition is found, stores the direction of the chart.
   *
   */
  public setDirection(dir: string) {
    this.direction = dir.trim();

    if (/.*</.exec(this.direction)) {
      this.direction = 'RL';
    }
    if (/.*\^/.exec(this.direction)) {
      this.direction = 'BT';
    }
    if (/.*>/.exec(this.direction)) {
      this.direction = 'LR';
    }
    if (/.*v/.exec(this.direction)) {
      this.direction = 'TB';
    }
    if (this.direction === 'TD') {
      this.direction = 'TB';
    }
  }

  /**
   * Called by parser when a special node is found, e.g. a clickable element.
   *
   * @param ids - Comma separated list of ids
   * @param className - Class to add
   */
  public setClass(ids: string, className: string) {
    for (const id of ids.split(',')) {
      const vertex = this.vertices.get(id);
      if (vertex) {
        vertex.classes.push(className);
      }
      const edge = this.edgeById.get(id);
      if (edge) {
        edge.classes.push(className);
      }
      const subGraph = this.subGraphLookup.get(id);
      if (subGraph) {
        subGraph.classes.push(className);
      }
    }
  }

  public setTooltip(ids: string, tooltip: string) {
    if (tooltip === undefined) {
      return;
    }
    tooltip = this.sanitizeText(tooltip);
    for (const id of ids.split(',')) {
      this.tooltips.set(this.version === 'gen-1' ? this.lookUpDomId(id) : id, tooltip);
    }
  }

  private setClickFun(id: string, functionName: string, functionArgs: string) {
    // if (_id[0].match(/\d/)) id = MERMAID_DOM_ID_PREFIX + id;
    if (getConfig().securityLevel !== 'loose') {
      return;
    }
    if (functionName === undefined) {
      return;
    }
    let argList: string[] = [];
    if (typeof functionArgs === 'string') {
      argList = splitCallbackArgs(functionArgs);
    }

    /* if no arguments passed into callback, default to passing in id */
    if (argList.length === 0) {
      argList.push(id);
    }

    const vertex = this.vertices.get(id);
    if (vertex) {
      vertex.haveCallback = true;
      this.funs.push(() => {
        // Defer lookUpDomId to bind time so it includes the diagramId prefix
        const domId = this.lookUpDomId(id);
        const elem = document.querySelector(`[id="${domId}"]`);
        if (elem !== null) {
          elem.addEventListener(
            'click',
            () => {
              utils.runFunc(functionName, ...argList);
            },
            false
          );
        }
      });
    }
  }

  /**
   * Called by parser when a link is found. Adds the URL to the vertex data.
   *
   * @param ids - Comma separated list of ids
   * @param linkStr - URL to create a link for
   * @param target - Target attribute for the link
   */
  public setLink(ids: string, linkStr: string, target: string) {
    ids.split(',').forEach((id) => {
      const vertex = this.vertices.get(id);
      if (vertex !== undefined) {
        vertex.link = utils.formatUrl(linkStr, this.config);
        vertex.linkTarget = target;
      }
    });
    this.setClass(ids, 'clickable');
  }

  public getTooltip(id: string) {
    return this.tooltips.get(id);
  }

  /**
   * Called by parser when a click definition is found. Registers an event handler.
   *
   * @param ids - Comma separated list of ids
   * @param functionName - Function to be called on click
   * @param functionArgs - Arguments to be passed to the function
   */
  public setClickEvent(ids: string, functionName: string, functionArgs: string) {
    ids.split(',').forEach((id) => {
      this.setClickFun(id, functionName, functionArgs);
    });
    this.setClass(ids, 'clickable');
  }

  public bindFunctions(element: Element) {
    this.funs.forEach((fun) => {
      fun(element);
    });
  }
  public getDirection() {
    return this.direction?.trim();
  }
  /**
   * Retrieval function for fetching the found nodes after parsing has completed.
   *
   */
  public getVertices() {
    return this.vertices;
  }

  /**
   * Retrieval function for fetching the found links after parsing has completed.
   *
   */
  public getEdges() {
    return this.edges;
  }

  /**
   * Retrieval function for fetching the found class definitions after parsing has completed.
   *
   */
  public getClasses() {
    return this.classes;
  }

  private setupToolTips(element: Element) {
    const tooltipElem = createTooltip();

    const svg = select(element).select('svg');

    const nodes = svg.selectAll('g.node');
    nodes
      .on('mouseover', (e: MouseEvent) => {
        const el = select(e.currentTarget as Element);
        const title = el.attr('title');

        // Don't try to draw a tooltip if no data is provided
        if (title === null) {
          return;
        }
        const rect = (e.currentTarget as Element)?.getBoundingClientRect();

        tooltipElem.transition().duration(200).style('opacity', '.9');
        tooltipElem
          .text(el.attr('title'))
          .style('left', window.scrollX + rect.left + (rect.right - rect.left) / 2 + 'px')
          .style('top', window.scrollY + rect.bottom + 'px');
        tooltipElem.html(
          DOMPurify.sanitize(title, {
            ALLOWED_TAGS: ['b', 'i', 'em', 'strong', 'br', 'code', 'span'],
            ALLOWED_ATTR: [],
          })
        );
        el.classed('hover', true);
      })
      .on('mouseout', (e: MouseEvent) => {
        tooltipElem.transition().duration(500).style('opacity', 0);
        const el = select(e.currentTarget as Element);
        el.classed('hover', false);
      });
  }

  /**
   * Clears the internal graph db so that a new graph can be parsed.
   *
   */
  public clear(ver = 'gen-2') {
    this.vertices = new Map();
    this.classes = new Map();
    this.edges = [];
    this.edgeById = new Map();
    this.edgePairCount = new Map();
    this.funs = [this.setupToolTips.bind(this)];
    this.diagramId = '';
    this.subGraphs = [];
    this.subGraphLookup = new Map();
    this.subGraphNodeOwner = new Map();
    this.droppedSubGraphMembers = [];
    this.subCount = 0;
    this.tooltips = new Map();
    this.firstGraphFlag = true;
    this.version = ver;
    this.config = getConfig();
    commonClear();
  }

  public setGen(ver: string) {
    this.version = ver || 'gen-2';
  }

  public defaultStyle() {
    return 'fill:#ffa;stroke: #f66; stroke-width: 3px; stroke-dasharray: 5, 5;fill:#ffa;stroke: #666;';
  }

  public addSubGraph(
    _id: { text: string } | undefined,
    list: string[],
    _title: { text: string; type: string } | undefined
  ) {
    if (!_id || typeof _id !== 'object' || typeof _id.text !== 'string') {
      throw new Error(
        "'subgraph' requires an ID or title. Did you mean 'subgraph MyGroup' or 'subgraph sg1 [My Group]'?"
      );
    }
    let id: string | undefined = _id.text.trim();
    let title = _title?.text ?? _id.text;
    if (_id === _title && /\s/.exec(title)) {
      id = undefined;
    }

    const uniq = (a: unknown[]) => {
      const seen = new Set<unknown>();
      let dir: string | undefined;

      const nodeList = a.filter((item): item is string => {
        if (typeof item === 'object' && item !== null && 'stmt' in item && item.stmt === 'dir') {
          if ('value' in item && typeof item.value === 'string') {
            dir = item.value;
          }
          return false;
        }
        if (typeof item !== 'string' || item.trim() === '') {
          return false;
        }
        if (seen.has(item)) {
          return false;
        }
        seen.add(item);
        return true;
      });
      return { nodeList, dir };
    };

    const result = uniq(list.flat());
    const nodeList = result.nodeList;
    let dir = result.dir;
    const flowchartConfig = getConfig().flowchart ?? {};
    dir =
      dir ??
      (flowchartConfig.inheritDir
        ? (this.getDirection() ?? (getConfig() as any).direction ?? undefined)
        : undefined);

    if (this.version === 'gen-1') {
      for (let i = 0; i < nodeList.length; i++) {
        nodeList[i] = this.lookUpDomId(nodeList[i]);
      }
    }

    id = id ?? 'subGraph' + this.subCount;
    title = title || '';
    title = this.sanitizeText(title);
    this.subCount = this.subCount + 1;

    const subGraph = {
      id: id,
      nodes: nodeList,
      title: title.trim(),
      classes: [],
      dir,
      labelType: this.sanitizeNodeLabelType(_title?.type),
    };

    log.info('Adding', subGraph.id, subGraph.nodes, subGraph.dir);

    // Remove the members in the new subgraph if they already belong to another subgraph.
    // A subgraph never contains itself, so a redeclaration nested in its own body flattens.
    const uniqueNodes = this.makeUniq(subGraph, this.subGraphs).nodes;
    this.recordDroppedMembers(subGraph, uniqueNodes);
    subGraph.nodes = uniqueNodes.filter((nodeId) => nodeId !== id);

    // A repeated id merges its members into the first declaration, which keeps its
    // title, direction and position, so every layout sees a single subgraph.
    const existing = this.subGraphLookup.get(id);
    if (existing) {
      existing.nodes.push(...subGraph.nodes);
    } else {
      this.subGraphs.push(subGraph);
    }
    const targetSubGraph = existing ?? subGraph;
    // The lookup points at the subgraph that is drawn, so classes and metadata such as
    // `view: collapsed` apply whichever declaration they follow.
    this.subGraphLookup.set(id, targetSubGraph);
    for (const nodeId of subGraph.nodes) {
      if (!this.subGraphNodeOwner.has(nodeId)) {
        this.subGraphNodeOwner.set(nodeId, targetSubGraph);
      }
    }
    return id;
  }

  /**
   * Notes each member `subGraph` listed but lost to an earlier subgraph. An earlier
   * subgraph nested anywhere inside `subGraph` is not a conflict, and neither is a
   * repeated id, which is one subgraph.
   */
  private recordDroppedMembers(subGraph: FlowSubGraph, uniqueNodes: string[]) {
    const kept = new Set(uniqueNodes);
    const ancestorNodeSet = new Set(subGraph.nodes);
    for (const node of subGraph.nodes) {
      if (kept.has(node) || node === subGraph.id) {
        continue;
      }
      const owner = this.subGraphNodeOwner.get(node);
      if (owner && owner.id !== subGraph.id && !this.isNestedIn(owner.id, ancestorNodeSet)) {
        this.droppedSubGraphMembers.push({ node, keptBy: owner.id, droppedFrom: subGraph.id });
      }
    }
  }

  /** Whether the subgraph `id` sits under `ancestor`, at any depth, among the subgraphs so far. */
  private isNestedIn(id: string, ancestorNodeSet: Set<string>): boolean {
    const visited = new Set<string>();
    let current: string | undefined = id;
    while (current !== undefined && !visited.has(current)) {
      if (ancestorNodeSet.has(current)) {
        return true;
      }
      visited.add(current);
      current = this.subGraphNodeOwner.get(current)?.id;
    }
    return false;
  }

  private getPosForId(id: string) {
    for (const [i, subGraph] of this.subGraphs.entries()) {
      if (subGraph.id === id) {
        return i;
      }
    }
    return -1;
  }

  private indexNodes2(id: string, pos: number): { result: boolean; count: number } {
    const nodes = this.subGraphs[pos].nodes;
    this.secCount = this.secCount + 1;
    if (this.secCount > 2000) {
      return {
        result: false,
        count: 0,
      };
    }
    this.posCrossRef[this.secCount] = pos;
    // Check if match
    if (this.subGraphs[pos].id === id) {
      return {
        result: true,
        count: 0,
      };
    }

    let count = 0;
    let posCount = 1;
    while (count < nodes.length) {
      const childPos = this.getPosForId(nodes[count]);
      // Ignore regular nodes (pos will be -1)
      if (childPos >= 0) {
        const res = this.indexNodes2(id, childPos);
        if (res.result) {
          return {
            result: true,
            count: posCount + res.count,
          };
        } else {
          posCount = posCount + res.count;
        }
      }
      count = count + 1;
    }

    return {
      result: false,
      count: posCount,
    };
  }

  public getDepthFirstPos(pos: number) {
    return this.posCrossRef[pos];
  }
  public indexNodes() {
    this.secCount = -1;
    if (this.subGraphs.length > 0) {
      this.indexNodes2('none', this.subGraphs.length - 1);
    }
  }

  public getSubGraphs() {
    return this.subGraphs;
  }

  public firstGraph() {
    if (this.firstGraphFlag) {
      this.firstGraphFlag = false;
      return true;
    }
    return false;
  }

  private destructStartLink(_str: string): FlowLink {
    let str = _str.trim();
    let type = 'arrow_open';

    switch (str[0]) {
      case '<':
        type = 'arrow_point';
        str = str.slice(1);
        break;
      case 'x':
        type = 'arrow_cross';
        str = str.slice(1);
        break;
      case 'o':
        type = 'arrow_circle';
        str = str.slice(1);
        break;
    }

    let stroke = 'normal';

    if (str.includes('=')) {
      stroke = 'thick';
    }

    if (str.includes('.')) {
      stroke = 'dotted';
    }

    return { type, stroke };
  }

  private countChar(char: string, str: string) {
    const length = str.length;
    let count = 0;
    for (let i = 0; i < length; ++i) {
      if (str[i] === char) {
        ++count;
      }
    }
    return count;
  }

  private destructEndLink(_str: string) {
    const str = _str.trim();
    let line = str.slice(0, -1);
    let type = 'arrow_open';

    switch (str.slice(-1)) {
      case 'x':
        type = 'arrow_cross';
        if (str.startsWith('x')) {
          type = 'double_' + type;
          line = line.slice(1);
        }
        break;
      case '>':
        type = 'arrow_point';
        if (str.startsWith('<')) {
          type = 'double_' + type;
          line = line.slice(1);
        }
        break;
      case 'o':
        type = 'arrow_circle';
        if (str.startsWith('o')) {
          type = 'double_' + type;
          line = line.slice(1);
        }
        break;
    }

    let stroke = 'normal';
    let length = line.length - 1;

    if (line.startsWith('=')) {
      stroke = 'thick';
    }

    if (line.startsWith('~')) {
      stroke = 'invisible';
    }

    const dots = this.countChar('.', line);

    if (dots) {
      stroke = 'dotted';
      length = dots;
    }

    return { type, stroke, length };
  }

  public destructLink(_str: string, _startStr: string) {
    const info = this.destructEndLink(_str);
    let startInfo;
    if (_startStr) {
      startInfo = this.destructStartLink(_startStr);

      if (startInfo.stroke !== info.stroke) {
        return { type: 'INVALID', stroke: 'INVALID' };
      }

      if (startInfo.type === 'arrow_open') {
        // -- xyz -->  - take arrow type from ending
        startInfo.type = info.type;
      } else {
        // x-- xyz -->  - not supported
        if (startInfo.type !== info.type) {
          return { type: 'INVALID', stroke: 'INVALID' };
        }

        startInfo.type = 'double_' + startInfo.type;
      }

      if (startInfo.type === 'double_arrow') {
        startInfo.type = 'double_arrow_point';
      }

      startInfo.length = info.length;
      return startInfo;
    }

    return info;
  }

  public exists(allSgs: FlowSubGraph[], _id: string) {
    if (allSgs === this.subGraphs) {
      return this.subGraphNodeOwner.has(_id);
    }
    for (const sg of allSgs) {
      if (sg.nodes.includes(_id)) {
        return true;
      }
    }
    return false;
  }
  /**
   * Deletes an id from all subgraphs
   *
   */
  public makeUniq(sg: FlowSubGraph, allSubgraphs: FlowSubGraph[]) {
    const res: string[] = [];
    if (allSubgraphs === this.subGraphs) {
      for (const nodeId of sg.nodes) {
        if (!this.subGraphNodeOwner.has(nodeId)) {
          res.push(nodeId);
        }
      }
      return { nodes: res };
    }
    const existingNodes = new Set<string>();
    for (const existingSg of allSubgraphs) {
      for (const nodeId of existingSg.nodes) {
        existingNodes.add(nodeId);
      }
    }
    for (const nodeId of sg.nodes) {
      if (!existingNodes.has(nodeId)) {
        res.push(nodeId);
      }
    }
    return { nodes: res };
  }

  public lex: { firstGraph: typeof FlowDB.prototype.firstGraph };

  private getTypeFromVertex(vertex: FlowVertex): ShapeID {
    if (vertex.img) {
      return 'imageSquare';
    }
    if (vertex.icon) {
      if (vertex.form === 'circle') {
        return 'iconCircle';
      }
      if (vertex.form === 'square') {
        return 'iconSquare';
      }
      if (vertex.form === 'rounded') {
        return 'iconRounded';
      }
      return 'icon';
    }
    switch (vertex.type) {
      case 'square':
      case undefined:
        return 'squareRect';
      case 'round':
        return 'roundedRect';
      case 'ellipse':
        // @ts-expect-error -- Ellipses are broken, see https://github.com/mermaid-js/mermaid/issues/5976
        return 'ellipse';
      default:
        return vertex.type;
    }
  }

  private destructEdgeType(type: string | undefined) {
    let arrowTypeStart = 'none';
    let arrowTypeEnd = 'arrow_point';
    switch (type) {
      case 'arrow_point':
      case 'arrow_circle':
      case 'arrow_cross':
        arrowTypeEnd = type;
        break;

      case 'double_arrow_point':
      case 'double_arrow_circle':
      case 'double_arrow_cross':
        arrowTypeStart = type.replace('double_', '');
        arrowTypeEnd = arrowTypeStart;
        break;
    }
    return { arrowTypeStart, arrowTypeEnd };
  }

  /**
   * Adds a renderer node with parent, shape, style, and filtered layout metadata.
   * Existing nodes receive style updates rather than being duplicated.
   */
  private addNodeFromVertex(
    vertex: FlowVertex,
    nodes: Node[],
    nodeById: Map<string, Node>,
    parentDB: Map<string, string>,
    subGraphDB: Map<string, boolean>,
    config: any,
    look: string
  ) {
    const parentId = parentDB.get(vertex.id);
    const isGroup = subGraphDB.get(vertex.id) ?? false;

    const node = nodeById.get(vertex.id);
    if (node) {
      node.cssStyles = vertex.styles;
      node.cssCompiledStyles = this.getCompiledStyles(vertex.classes);
      node.cssClasses = vertex.classes.join(' ');
    } else {
      const baseNode = {
        id: vertex.id,
        label: vertex.text,
        labelType: vertex.labelType,
        labelStyle: '',
        parentId,
        padding: config.flowchart?.padding || 8,
        cssStyles: vertex.styles,
        cssCompiledStyles: this.getCompiledStyles(['default', 'node', ...vertex.classes]),
        cssClasses: 'default ' + vertex.classes.join(' '),
        dir: vertex.dir,
        domId: vertex.domId,
        look,
        link: vertex.link,
        linkTarget: vertex.linkTarget,
        tooltip: this.getTooltip(vertex.id),
        icon: vertex.icon,
        pos: vertex.pos,
        img: vertex.img,
        assetWidth: vertex.assetWidth,
        assetHeight: vertex.assetHeight,
        constraint: vertex.constraint,
        metadata: pickFlowchartLayoutMetadata(vertex.metadata),
      };
      const createdNode: Node = isGroup
        ? {
            ...baseNode,
            isGroup: true,
            shape: 'rect',
          }
        : {
            ...baseNode,
            isGroup: false,
            shape: this.getTypeFromVertex(vertex),
            minWidth: config.flowchart?.minNodeWidth,
          };
      nodes.push(createdNode);
      nodeById.set(createdNode.id, createdNode);
    }
  }

  private getCompiledStyles(classDefs: string[]) {
    let compiledStyles: string[] = [];
    for (const customClass of classDefs) {
      const cssClass = this.classes.get(customClass);
      if (cssClass?.styles) {
        compiledStyles = [...compiledStyles, ...(cssClass.styles ?? [])].map((s) => s.trim());
      }
      if (cssClass?.textStyles) {
        compiledStyles = [...compiledStyles, ...(cssClass.textStyles ?? [])].map((s) => s.trim());
      }
    }
    return compiledStyles;
  }

  /**
   * Projects the database into renderer nodes and edges using the current configuration.
   * Hides collapsed descendants, redirects boundary edges, and forwards only supported
   * layout metadata for visible vertices and expanded subgraphs.
   */
  public getData() {
    const config = getConfig();
    const nodes: Node[] = [];
    const edges: Edge[] = [];

    const subGraphs = this.getSubGraphs();
    const parentDB = new Map<string, string>();
    const subGraphDB = new Map<string, boolean>();

    // ── Collapsible subgraphs (issue #7784) ──────────────────────────────
    // A subgraph carrying `@{ view: collapsed }` is drawn as a single compact
    // node; its descendants are hidden and any edge that crosses the boundary
    // is redirected to the outermost collapsed ancestor.
    //
    // `subGraphParent` maps a subgraph id to the subgraph that directly
    // contains it, so we can walk up the containment chain to find the
    // outermost collapsed ancestor regardless of declaration order.
    const subGraphParent = new Map<string, string>();
    for (const sg of subGraphs) {
      for (const childId of sg.nodes) {
        if (this.subGraphLookup.has(childId)) {
          subGraphParent.set(childId, sg.id);
        }
      }
    }
    /* Colour slots follow the order the subgraphs appear in the source.
     *
     * `subGraphs` is not in that order: the grammar reduces a subgraph when it *closes*,
     * so a nested one lands before its parent -- `Outer { InnerOne, InnerTwo }, Sibling`
     * arrives as [InnerOne, InnerTwo, Outer, Sibling]. Taking the array index directly
     * would hand Outer slot 2 while its own children took 0 and 1.
     *
     * A pre-order walk of the containment forest recovers source order: roots complete in
     * source order relative to each other, and a parent is always declared before the
     * children it contains. Assigned once here so the collapsed and expanded branches
     * below cannot drift apart.
     */
    const declarationIndex = new Map<string, number>();
    const childrenOf = new Map<string, string[]>();
    for (const sg of subGraphs) {
      const parent = subGraphParent.get(sg.id);
      if (parent !== undefined) {
        childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), sg.id]);
      }
    }
    let nextDeclarationIndex = 0;
    const walk = (sgId: string) => {
      declarationIndex.set(sgId, nextDeclarationIndex++);
      for (const childId of childrenOf.get(sgId) ?? []) {
        walk(childId);
      }
    };
    for (const sg of subGraphs) {
      if (!subGraphParent.has(sg.id)) {
        walk(sg.id);
      }
    }

    const isCollapsed = (sgId: string) =>
      this.subGraphLookup.get(sgId)?.metadata?.view === 'collapsed';
    const outermostCollapsed = (sgId: string): string | undefined => {
      let result: string | undefined;
      const seen = new Set<string>();
      let current: string | undefined = sgId;
      while (current !== undefined && !seen.has(current)) {
        seen.add(current);
        if (isCollapsed(current)) {
          result = current;
        }
        current = subGraphParent.get(current);
      }
      return result;
    };

    // `hiddenIds` are nodes/subgraphs that are not drawn; `collapsedAncestorMap`
    // maps each hidden id to the visible collapsed node that replaces it.
    const hiddenIds = new Set<string>();
    const collapsedAncestorMap = new Map<string, string>();
    for (const sg of subGraphs) {
      const ancestor = outermostCollapsed(sg.id);
      if (ancestor === undefined) {
        continue;
      }
      // Hide the subgraph itself unless it is the visible collapsed node.
      if (sg.id !== ancestor) {
        hiddenIds.add(sg.id);
        collapsedAncestorMap.set(sg.id, ancestor);
      }
      // Hide every member, redirecting it to the visible collapsed node.
      for (const childId of sg.nodes) {
        if (childId === ancestor) {
          continue;
        }
        hiddenIds.add(childId);
        collapsedAncestorMap.set(childId, ancestor);
      }
    }

    // Setup the subgraph data for adding nodes
    for (let i = subGraphs.length - 1; i >= 0; i--) {
      const subGraph = subGraphs[i];
      if (hiddenIds.has(subGraph.id)) {
        continue;
      }
      if (subGraph.nodes.length > 0) {
        subGraphDB.set(subGraph.id, true);
      }
      for (const id of subGraph.nodes) {
        parentDB.set(id, subGraph.id);
      }
    }

    // Data is setup, add the nodes
    const nodeById = new Map<string, Node>();
    for (let i = subGraphs.length - 1; i >= 0; i--) {
      const subGraph = subGraphs[i];
      if (hiddenIds.has(subGraph.id)) {
        continue;
      }
      const sgNode: Node =
        subGraph.metadata?.view === 'collapsed'
          ? {
              // Collapsed: draw as a single compact node instead of a container.
              id: subGraph.id,
              label: subGraph.title,
              labelStyle: '',
              labelType: subGraph.labelType,
              parentId: parentDB.get(subGraph.id),
              padding: 8,
              cssCompiledStyles: this.getCompiledStyles(subGraph.classes),
              cssClasses: subGraph.classes.join(' '),
              shape: 'collapsedGroup',
              dir: subGraph.dir,
              isGroup: false,
              look: config.look,
              // A collapsed subgraph still consumes its slot, so the cycle does not shift
              // when one is collapsed.
              colorIndex: declarationIndex.get(subGraph.id),
            }
          : {
              id: subGraph.id,
              label: subGraph.title,
              labelStyle: '',
              labelType: subGraph.labelType,
              parentId: parentDB.get(subGraph.id),
              padding: 8,
              cssCompiledStyles: this.getCompiledStyles(subGraph.classes),
              cssClasses: subGraph.classes.join(' '),
              shape: 'rect',
              dir: subGraph.dir,
              isGroup: true,
              look: config.look,
              colorIndex: declarationIndex.get(subGraph.id),
              metadata: pickFlowchartLayoutMetadata(subGraph.metadata, true),
            };
      nodes.push(sgNode);
      if (!nodeById.has(sgNode.id)) {
        nodeById.set(sgNode.id, sgNode);
      }
    }

    const n = this.getVertices();
    n.forEach((vertex) => {
      // Skip vertices hidden inside a collapsed subgraph
      if (hiddenIds.has(vertex.id)) {
        return;
      }
      this.addNodeFromVertex(
        vertex,
        nodes,
        nodeById,
        parentDB,
        subGraphDB,
        config,
        config.look || 'classic'
      );
    });

    const e = this.getEdges();
    const stepCount = e.reduce(
      (max, rawEdge) => (isStepEdge(rawEdge) ? Math.max(max, rawEdge.step) : max),
      0
    );
    const stepDuration = getStepDuration(config.flowchart?.stepDuration);
    const stepNumber = config.flowchart?.stepNumbers === true ? { showStepNumber: true } : {};
    e.forEach((rawEdge, index) => {
      const { arrowTypeStart, arrowTypeEnd } = this.destructEdgeType(rawEdge.type);
      const styles = [...(e.defaultStyle ?? [])];

      // Redirect boundary-crossing edges to the visible collapsed node. An
      // edge that becomes a self-loop purely because both endpoints collapsed
      // into the same node (i.e. it was internal to a collapsed subgraph) is
      // dropped — self-loops on nodes that are not collapsed are preserved.
      const start = collapsedAncestorMap.get(rawEdge.start) ?? rawEdge.start;
      const end = collapsedAncestorMap.get(rawEdge.end) ?? rawEdge.end;
      if (
        start === end &&
        (collapsedAncestorMap.has(rawEdge.start) || collapsedAncestorMap.has(rawEdge.end))
      ) {
        return;
      }

      if (rawEdge.style) {
        styles.push(...rawEdge.style);
      }
      const edge: Edge = {
        id: getEdgeId(start, end, { counter: index, prefix: 'L' }, rawEdge.id),
        isUserDefinedId: rawEdge.isUserDefinedId,
        start,
        end,
        type: rawEdge.type ?? 'normal',
        label: rawEdge.text,
        labelType: rawEdge.labelType,
        labelpos: 'c',
        thickness: rawEdge.stroke,
        minlen: rawEdge.length,
        classes:
          rawEdge?.stroke === 'invisible'
            ? ''
            : 'edge-thickness-normal edge-pattern-solid flowchart-link',
        arrowTypeStart:
          rawEdge?.stroke === 'invisible' || rawEdge?.type === 'arrow_open'
            ? 'none'
            : arrowTypeStart,
        arrowTypeEnd:
          rawEdge?.stroke === 'invisible' || rawEdge?.type === 'arrow_open' ? 'none' : arrowTypeEnd,
        arrowheadStyle: 'fill: #333',
        cssCompiledStyles: this.getCompiledStyles(rawEdge.classes),
        labelStyle: styles,
        style: styles,
        pattern: rawEdge.stroke,
        look: config.look,
        animate: rawEdge.animate,
        animation: rawEdge.animation,
        ...(isStepEdge(rawEdge)
          ? { step: rawEdge.step, stepCount, stepDuration, ...stepNumber }
          : {}),
        curve: rawEdge.interpolate || this.edges.defaultInterpolate || config.flowchart?.curve,
      };

      edges.push(edge);
    });

    const other: { droppedSubGraphMembers?: DroppedSubGraphMember[] } =
      this.droppedSubGraphMembers.length > 0
        ? { droppedSubGraphMembers: [...this.droppedSubGraphMembers] }
        : {};
    return { nodes, edges, other, config };
  }

  /**
   * Rejects invalid inline coordinates and warns about unknown metadata when grid is selected.
   * Expanded subgraph metadata may additionally specify a container `algorithm`.
   */
  public validate() {
    const config = getConfig();
    if (config.layout !== 'grid') {
      return;
    }
    const items = [...this.vertices.values(), ...this.subGraphs];
    validateGridPlacementCoordinates(undefined, items);
    for (const item of items) {
      const isSubgraph = this.subGraphLookup.has(item.id);
      for (const key of Object.keys(item.metadata ?? {})) {
        if (FLOWCHART_METADATA_KEYS.has(key) || (isSubgraph && key === 'algorithm')) {
          continue;
        }
        log.warn(
          `Unknown metadata key "${key}" on ${isSubgraph ? 'subgraph' : 'node'} "${item.id}" with grid layout.`
        );
      }
    }
  }

  public defaultConfig() {
    return defaultConfig.flowchart;
  }
  public setAccTitle = setAccTitle;
  public setAccDescription = setAccDescription;
  public setDiagramTitle = setDiagramTitle;
  public getAccTitle = getAccTitle;
  public getAccDescription = getAccDescription;
  public getDiagramTitle = getDiagramTitle;
}
