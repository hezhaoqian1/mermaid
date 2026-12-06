import * as graphlib from 'dagre-d3-es/src/graphlib/index.js';
import { defaultConfig, getConfig } from '../../config.js';
import {
  insertEdge,
  insertEdgeLabel,
  positionEdgeLabel,
} from '../../rendering-util/rendering-elements/edges.js';
import { insertNode, positionNode } from '../../rendering-util/rendering-elements/nodes.js';
import { stampColorSlot } from '../common/colorThemeGate.js';
import type { D3Selection } from '../../types.js';
import type { ShapeID } from '../../rendering-util/rendering-elements/shapes.js';
import { getStylesFromArray } from '../../utils.js';
import type { BlockDB } from './blockDB.js';
import { computeBlockEdgeMidpoint, computeBlockWrappingWidth } from './blockLayout.js';
import type { Block } from './blockTypes.js';

function getNodeFromBlock(block: Block, db: BlockDB, positioned = false, parentColumns?: number) {
  const vertex = block;

  let classStr = 'default';
  if ((vertex?.classes?.length || 0) > 0) {
    classStr = (vertex?.classes ?? []).join(' ');
  }
  classStr = classStr + ' flowchart-label';
  const cssCompiledStyles = (vertex?.classes ?? []).flatMap(
    (className) => db.getClasses().get(className)?.styles ?? []
  );

  // We create a SVG label, either by delegating to addHtmlLabel or manually
  let radius = 0;
  let shape: ShapeID = 'rect';
  let padding;
  // Set the shape based parameters
  switch (vertex.type) {
    case 'round':
      radius = 5;
      shape = 'rect';
      break;
    case 'composite':
      radius = 0;
      shape = 'composite';
      padding = 0;
      break;
    case 'square':
      shape = 'rect';
      break;
    case 'diamond':
      shape = 'question';
      break;
    case 'hexagon':
      shape = 'hexagon';
      break;
    case 'block_arrow':
      shape = 'block_arrow';
      break;
    case 'odd':
      shape = 'rect_left_inv_arrow';
      break;
    case 'lean_right':
      shape = 'lean_right';
      break;
    case 'lean_left':
      shape = 'lean_left';
      break;
    case 'trapezoid':
      shape = 'trapezoid';
      break;
    case 'inv_trapezoid':
      shape = 'inv_trapezoid';
      break;
    case 'rect_left_inv_arrow':
      shape = 'rect_left_inv_arrow';
      break;
    case 'circle':
      shape = 'circle';
      break;
    case 'ellipse':
      // @ts-expect-error -- Ellipses are broken, see https://github.com/mermaid-js/mermaid/issues/5976
      shape = 'ellipse';
      break;
    case 'stadium':
      shape = 'stadium';
      break;
    case 'subroutine':
      shape = 'subroutine';
      break;
    case 'cylinder':
      shape = 'cylinder';
      break;
    case 'group':
      shape = 'rect';
      break;
    case 'doublecircle':
      shape = 'doublecircle';
      break;
    default:
      shape = 'rect';
  }

  const styles = getStylesFromArray(vertex?.styles ?? []);

  // Use vertex id as text in the box if no text is provided by the graph definition
  const vertexText = vertex.label;

  const config = getConfig();
  const bounds = vertex.size ?? { width: 0, height: 0, x: 0, y: 0 };
  const dbDiagramId = db.getDiagramId();
  const configuredWrap = config.flowchart?.wrappingWidth;
  const defaultFlowchartWrap = defaultConfig.flowchart?.wrappingWidth;
  const effectiveBaseWrap =
    typeof configuredWrap === 'number' &&
    Number.isFinite(configuredWrap) &&
    configuredWrap > 0 &&
    configuredWrap !== defaultFlowchartWrap
      ? configuredWrap
      : 260;
  const wrappingWidth = computeBlockWrappingWidth(
    vertex.widthInColumns,
    effectiveBaseWrap,
    parentColumns
  );
  // Add the node
  const node = {
    labelStyle: styles.labelStyle,
    shape,
    label: vertexText,
    labelText: vertexText,
    rx: radius,
    ry: radius,
    class: classStr,
    cssClasses: classStr,
    cssStyles: vertex?.styles ?? [],
    cssCompiledStyles,
    style: styles.style,
    id: vertex.id,
    domId: dbDiagramId ? `${dbDiagramId}-${vertex.id}` : vertex.id,
    isGroup: false as const,
    directions: vertex.directions,
    width: bounds.width || undefined,
    height: bounds.height || undefined,
    wrappingWidth,
    x: bounds.x,
    y: bounds.y,
    positioned,
    intersect: undefined,
    padding: padding ?? config?.block?.padding ?? 0,
    widthInColumns: vertex.widthInColumns ?? 1,
    colorIndex: vertex.colorIndex,
    look: config.look,
  };
  return node;
}
async function calculateBlockSize(
  elem: d3.Selection<SVGGElement, unknown, HTMLElement, any>,
  block: any,
  db: any,
  parentColumns?: number
) {
  if (block.type === 'group') {
    return;
  }
  if (block.type === 'space') {
    const obj = db.getBlock(block.id);
    if (obj) {
      obj.size = { width: 0, height: 0, x: 0, y: 0 };
      db.setBlock(obj);
    }
    return;
  }
  const node = getNodeFromBlock(block, db, false, parentColumns);

  // Add the element to the DOM to size it
  const config = getConfig();
  const nodeEl = await insertNode(elem, node, { config });
  let measuredWidth = 0;
  let measuredHeight = 0;
  try {
    const boundingBox = nodeEl.node()?.getBBox();
    if (boundingBox) {
      if (Number.isFinite(boundingBox.width) && boundingBox.width >= 0) {
        measuredWidth = boundingBox.width;
      }
      if (Number.isFinite(boundingBox.height) && boundingBox.height >= 0) {
        measuredHeight = boundingBox.height;
      }
    }
  } catch {
    // Fallback to 0x0 if getBBox throws on hidden/detached SVG nodes
  } finally {
    nodeEl.remove();
  }
  const obj = db.getBlock(node.id);
  obj.size = { width: measuredWidth, height: measuredHeight, x: 0, y: 0 };
  db.setBlock(obj);
}
type ActionFun = typeof calculateBlockSize;

export async function insertBlockPositioned(
  elem: any,
  block: Block,
  db: any,
  parentColumns?: number
) {
  const node = getNodeFromBlock(block, db, true, parentColumns);
  // Add the element to the DOM to size it
  const obj = db.getBlock(node.id);
  if (obj.type !== 'space') {
    const config = getConfig();
    const el = await insertNode(elem, node, { config });
    /* Only where a slot was actually assigned -- composites. `stampColorSlot` falls back
       to `colorIndex ?? 0`, so calling it unconditionally would stamp every plain block
       with slot 0 and paint the whole diagram one colour. `squareRect.ts` guards the same
       way for the same reason.

       Stamped here rather than inside the shapes because `composite.ts` does not stamp
       for itself, and doing it in the block renderer keeps the change inside the block
       diagram: no other diagram routes through this call. */
    if (node.colorIndex !== undefined) {
      stampColorSlot(
        // `insertNode` returns an anchor instead of a group when the node carries a
        // link, and both are `SVGGraphicsElement`s -- but the union of the two selections
        // is not assignable to one instantiation of the generic, so it is narrowed here.
        el as D3Selection<SVGGraphicsElement>,
        node.colorIndex,
        config.theme,
        config.themeVariables?.borderColorArray
      );
    }
    block.intersect = node?.intersect;
    positionNode(node);
  }
}

export async function performOperations(
  elem: d3.Selection<SVGGElement, unknown, HTMLElement, any>,
  blocks: Block[],
  db: BlockDB,
  operation: ActionFun,
  visiting = new Set<Block>(),
  parentColumns?: number
) {
  for (const block of blocks) {
    if (visiting.has(block)) {
      continue;
    }
    visiting.add(block);
    try {
      await operation(elem, block, db, parentColumns);
      if (block.children) {
        await performOperations(elem, block.children, db, operation, visiting, block.columns);
      }
    } finally {
      visiting.delete(block);
    }
  }
}

export async function calculateBlockSizes(elem: any, blocks: Block[], db: BlockDB) {
  const rootColumns = db.getBlock('root')?.columns;
  await performOperations(elem, blocks, db, calculateBlockSize, new Set<Block>(), rootColumns);
}

export async function insertBlocks(
  elem: d3.Selection<SVGGElement, unknown, HTMLElement, any>,
  blocks: Block[],
  db: BlockDB
) {
  const rootColumns = db.getBlock('root')?.columns;
  await performOperations(elem, blocks, db, insertBlockPositioned, new Set<Block>(), rootColumns);
}

export async function insertEdges(
  elem: any,
  edges: Block[],
  blocks: Block[],
  db: BlockDB,
  id: string
) {
  const g = new graphlib.Graph({
    multigraph: true,
    compound: true,
  });
  g.setGraph({
    rankdir: 'TB',
    nodesep: 10,
    ranksep: 10,
    marginx: 8,
    marginy: 8,
  });

  for (const block of blocks) {
    if (block.size) {
      g.setNode(block.id, {
        width: block.size.width,
        height: block.size.height,
        intersect: block.intersect,
      });
    }
  }

  for (const edge of edges) {
    // elem, e, edge, clusterDb, diagramType, graph;
    if (edge.start && edge.end) {
      const startBlock = db.getBlock(edge.start);
      const endBlock = db.getBlock(edge.end);

      if (startBlock?.size && endBlock?.size) {
        const start = startBlock.size;
        const end = endBlock.size;
        const midpoint = computeBlockEdgeMidpoint(
          { x: start.x, y: start.y },
          { x: end.x, y: end.y },
          startBlock.intersect,
          endBlock.intersect
        );
        const points = [{ x: start.x, y: start.y }, midpoint, { x: end.x, y: end.y }];
        const prefixedEdgeId = id ? `${id}-${edge.id}` : edge.id;

        const thicknessClass =
          edge.thickness === 'thick' ? 'edge-thickness-thick' : 'edge-thickness-normal';
        const patternClass =
          edge.pattern === 'dotted' ? 'edge-pattern-dotted' : 'edge-pattern-solid';
        const dynamicClasses = `${thicknessClass} ${patternClass} flowchart-link LS-a1 LE-b1`;

        insertEdge(
          elem,
          {
            ...edge,
            id: prefixedEdgeId,
            arrowTypeEnd: edge.arrowTypeEnd,
            arrowTypeStart: edge.arrowTypeStart,
            points,
            classes: dynamicClasses,
          },
          {},
          'block',
          g.node(edge.start),
          g.node(edge.end),
          id
        );
        if (edge.label) {
          await insertEdgeLabel(elem, {
            ...edge,
            label: edge.label,
            labelStyle: '',
            arrowTypeEnd: edge.arrowTypeEnd,
            arrowTypeStart: edge.arrowTypeStart,
            points,
            classes: dynamicClasses,
          });
          positionEdgeLabel(
            { ...edge, x: points[1].x, y: points[1].y },
            {
              originalPath: points,
            }
          );
        }
      }
    }
  }
}
