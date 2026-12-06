import type { InternalHelpers, LayoutData, RenderOptions, SVG, SVGGroup } from 'mermaid';
import { executeCoseBilkentLayout } from './layout.js';
import type { D3Selection } from '../../../types.js';

type Node = Record<string, unknown>;

interface NodeWithPosition extends Node {
  x?: number;
  y?: number;
  domId?: string | SVGGroup | D3Selection<SVGAElement>;
  width?: number;
  height?: number;
  id?: string;
}

/**
 * Render function for cose-bilkent layout algorithm
 *
 * This follows the same pattern as ELK and dagre renderers:
 * 1. Insert nodes into DOM to get their actual dimensions
 * 2. Run the layout algorithm to calculate positions
 * 3. Position the nodes and edges based on layout results
 */
export const render = async (
  data4Layout: LayoutData,
  svg: SVG,
  {
    insertCluster,
    insertEdge,
    insertEdgeLabel,
    insertMarkers,
    insertNode,
    log,
    positionEdgeLabel,
  }: InternalHelpers,
  { algorithm: _algorithm }: RenderOptions
) => {
  const nodeDb = new Map<string, NodeWithPosition>();
  const clusterDb = new Map<string, { id: string; node: NodeWithPosition }>();

  // Insert markers for edges
  const element = svg.select('g');
  insertMarkers(element, data4Layout.markers, data4Layout.type, data4Layout.diagramId);

  // Create container groups
  const subGraphsEl = element.insert('g').attr('class', 'subgraphs');
  const edgePaths = element.insert('g').attr('class', 'edgePaths');
  const edgeLabels = element.insert('g').attr('class', 'edgeLabels');
  const nodes = element.insert('g').attr('class', 'nodes');

  // Step 1: Batch all DOM node insertions first, then read dimensions in a single pass
  // to avoid N interleaved write/read forced reflows on large mindmaps.
  log.debug('Inserting nodes into DOM for dimension calculation');

  const insertedRegularNodes: {
    sourceNode: (typeof data4Layout.nodes)[number];
    nodeWithPosition: NodeWithPosition;
    nodeEl: D3Selection<SVGAElement>;
  }[] = [];

  await Promise.all(
    data4Layout.nodes.map(async (node) => {
      if (node.isGroup) {
        // Handle subgraphs/clusters
        const clusterNode: NodeWithPosition = { ...node };
        const clusterAnchorId = typeof node.domId === 'string' ? node.domId : node.id;
        clusterDb.set(node.id, { id: clusterAnchorId, node: clusterNode });
        nodeDb.set(node.id, clusterNode);

        // Insert cluster to get dimensions
        await insertCluster(subGraphsEl, node);
      } else {
        // Handle regular nodes
        const nodeWithPosition: NodeWithPosition = { ...node };
        nodeDb.set(node.id, nodeWithPosition);

        // Insert node into DOM first (write-only phase)
        const nodeEl = (await insertNode(nodes, node, {
          config: data4Layout.config,
          dir: data4Layout.direction || 'TB',
        })) as D3Selection<SVGAElement>;
        nodeWithPosition.domId = nodeEl;
        insertedRegularNodes.push({ sourceNode: node, nodeWithPosition, nodeEl });
      }
    })
  );

  // Single batched read pass: prefer finite dimensions already populated by updateNodeBounds
  // (e.g. knownBounds on rects/defaultMindmapNode), falling back to guarded getBBox().
  for (const { sourceNode, nodeWithPosition, nodeEl } of insertedRegularNodes) {
    let width =
      typeof sourceNode.width === 'number' &&
      Number.isFinite(sourceNode.width) &&
      sourceNode.width > 0
        ? sourceNode.width
        : 0;
    let height =
      typeof sourceNode.height === 'number' &&
      Number.isFinite(sourceNode.height) &&
      sourceNode.height > 0
        ? sourceNode.height
        : 0;

    if (width <= 0 || height <= 0) {
      try {
        const boundingBox = nodeEl.node()?.getBBox();
        if (boundingBox) {
          if (width <= 0 && Number.isFinite(boundingBox.width) && boundingBox.width > 0) {
            width = boundingBox.width;
          }
          if (height <= 0 && Number.isFinite(boundingBox.height) && boundingBox.height > 0) {
            height = boundingBox.height;
          }
        }
      } catch {
        // Fallback safely if getBBox throws on hidden/detached SVG nodes
      }
    }

    nodeWithPosition.width = width;
    nodeWithPosition.height = height;
    log.debug(`Node ${sourceNode.id} dimensions: ${width}x${height}`);
  }

  // Step 2: Run the cose-bilkent layout algorithm
  log.debug('Running cose-bilkent layout algorithm');

  // Update the layout data with actual dimensions
  const updatedLayoutData = {
    ...data4Layout,
    nodes: data4Layout.nodes.map((node) => {
      const nodeWithDimensions = nodeDb.get(node.id);
      return {
        ...node,
        width: nodeWithDimensions?.width,
        height: nodeWithDimensions?.height,
      };
    }),
  };

  const layoutResult = await executeCoseBilkentLayout(updatedLayoutData, data4Layout.config);

  // Step 3: Position the nodes based on layout results
  log.debug('Positioning nodes based on layout results');

  layoutResult.nodes.forEach((positionedNode) => {
    const node = nodeDb.get(positionedNode.id);
    if (!node) {
      return;
    }
    if (node.isGroup) {
      node.x = positionedNode.x;
      node.y = positionedNode.y;
    } else if (node.domId && typeof node.domId !== 'string') {
      // Position the node at the calculated coordinates
      // The positionedNode.x/y represents the center of the node, so use directly
      (node.domId as D3Selection<SVGAElement>).attr(
        'transform',
        `translate(${positionedNode.x}, ${positionedNode.y})`
      );

      // Store the final position
      node.x = positionedNode.x;
      node.y = positionedNode.y;

      log.debug(`Positioned node ${node.id} at center (${positionedNode.x}, ${positionedNode.y})`);
    }
  });

  // O(E) Map lookups instead of O(E^2) Array.prototype.find scans on large mindmaps
  const edgeById = new Map<string, (typeof data4Layout.edges)[number]>();
  for (const edge of data4Layout.edges) {
    if (edge.id) {
      edgeById.set(edge.id, edge);
    }
  }
  const positionedEdgeById = new Map<string, (typeof layoutResult.edges)[number]>();
  for (const positionedEdge of layoutResult.edges) {
    positionedEdgeById.set(positionedEdge.id, positionedEdge);
    const edge = edgeById.get(positionedEdge.id);
    if (edge) {
      edge.points =
        Array.isArray(positionedEdge.points) && positionedEdge.points.length >= 2
          ? positionedEdge.points
          : [
              { x: positionedEdge.startX, y: positionedEdge.startY },
              { x: positionedEdge.midX, y: positionedEdge.midY },
              { x: positionedEdge.endX, y: positionedEdge.endY },
            ];
    }
  }

  // Step 4: Insert and position edges
  log.debug('Inserting and positioning edges');

  await Promise.all(
    data4Layout.edges.map(async (edge) => {
      const hasCenterLabel =
        typeof edge.label === 'string' ? edge.label.trim().length > 0 : Boolean(edge.label);
      const edgeWithTerminals = edge as typeof edge & {
        startLabelLeft?: string;
        startLabelRight?: string;
        endLabelLeft?: string;
        endLabelRight?: string;
      };
      const hasTerminalLabel = Boolean(
        edgeWithTerminals.startLabelLeft ||
          edgeWithTerminals.startLabelRight ||
          edgeWithTerminals.endLabelLeft ||
          edgeWithTerminals.endLabelRight
      );
      const hasLabel = hasCenterLabel || hasTerminalLabel;
      // Skip empty edgeLabel DOM/reflow overhead on label-less mindmap edges
      if (hasLabel) {
        await insertEdgeLabel(edgeLabels, edge);
      }

      // Get start and end nodes
      const startNode = edge.start !== undefined ? nodeDb.get(edge.start) : undefined;
      const endNode = edge.end !== undefined ? nodeDb.get(edge.end) : undefined;

      if (startNode && endNode) {
        // O(1) lookup for positioned edge data
        const positionedEdge = edge.id ? positionedEdgeById.get(edge.id) : undefined;

        if (positionedEdge) {
          log.debug('APA01 positionedEdge', positionedEdge);
          // Create edge path with positioned coordinates
          const edgeWithPath = { ...edge };

          // Insert the edge path
          const paths = insertEdge(
            edgePaths,
            edgeWithPath,
            clusterDb,
            data4Layout.type,
            startNode,
            endNode,
            data4Layout.diagramId
          );

          // Position the edge label only when one was inserted
          if (hasLabel) {
            positionEdgeLabel(edgeWithPath, paths);
          }
        } else {
          // Fallback: create a simple straight line between nodes
          const edgeWithPath = {
            ...edge,
            points: [
              { x: startNode.x || 0, y: startNode.y || 0 },
              { x: endNode.x || 0, y: endNode.y || 0 },
            ],
          };

          const paths = insertEdge(
            edgePaths,
            edgeWithPath,
            clusterDb,
            data4Layout.type,
            startNode,
            endNode,
            data4Layout.diagramId
          );
          if (hasLabel) {
            positionEdgeLabel(edgeWithPath, paths);
          }
        }
      }
    })
  );

  log.debug('Cose-bilkent rendering completed');
};
