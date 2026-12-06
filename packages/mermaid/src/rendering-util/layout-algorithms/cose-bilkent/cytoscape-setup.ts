import cytoscape from 'cytoscape';
import coseBilkent from 'cytoscape-cose-bilkent';
import { log } from '../../../logger.js';
import type { LayoutData, Node, Edge } from '../../types.js';
import type { CytoscapeLayoutConfig, PositionedNode, PositionedEdge } from './types.js';
import { computeAdaptiveCoseOptions, type PlanarRadialTreeResult } from './mindmapLayout.js';

// Inject the layout algorithm into cytoscape
cytoscape.use(coseBilkent);

/**
 * Declare module augmentation for cytoscape edge types
 */
declare module 'cytoscape' {
  interface EdgeSingular {
    _private: {
      bodyBounds: unknown;
      rscratch: {
        startX: number;
        startY: number;
        midX: number;
        midY: number;
        endX: number;
        endY: number;
      };
    };
  }
}

/**
 * Add nodes to cytoscape instance from provided node array
 * This function processes only the nodes provided in the data structure
 * @param nodes - Array of nodes to add
 * @param cy - The cytoscape instance
 */
export function addNodes(nodes: Node[], cy: cytoscape.Core): void {
  nodes.forEach((node) => {
    const nodeData: Record<string, unknown> = {
      id: node.id,
      labelText: node.label,
      height: node.height,
      width: node.width,
      padding: node.padding ?? 0,
    };

    // Add any additional properties from the node
    Object.keys(node).forEach((key) => {
      if (!['id', 'label', 'height', 'width', 'padding', 'x', 'y'].includes(key)) {
        nodeData[key] = (node as unknown as Record<string, unknown>)[key];
      }
    });

    cy.add({
      group: 'nodes',
      data: nodeData,
      position: {
        x: node.x ?? 0,
        y: node.y ?? 0,
      },
    });
  });
}

/**
 * Add edges to cytoscape instance from provided edge array
 * This function processes only the edges provided in the data structure
 * @param edges - Array of edges to add
 * @param cy - The cytoscape instance
 */
export function addEdges(edges: Edge[], cy: cytoscape.Core): void {
  edges.forEach((edge) => {
    const edgeData: Record<string, unknown> = {
      id: edge.id,
      source: edge.start,
      target: edge.end,
    };

    // Add any additional properties from the edge
    Object.keys(edge).forEach((key) => {
      if (!['id', 'start', 'end'].includes(key)) {
        edgeData[key] = (edge as unknown as Record<string, unknown>)[key];
      }
    });

    cy.add({
      group: 'edges',
      data: edgeData,
    });
  });
}

export const LARGE_MINDMAP_PRESET_THRESHOLD = 45;

/**
 * Create and configure cytoscape instance
 * @param data - Layout data containing nodes and edges
 * @param radialSeed - Optional deterministic planar radial tree seed for rooted mindmaps
 * @returns Promise resolving to configured cytoscape instance
 */
export function createCytoscapeInstance(
  data: LayoutData,
  radialSeed?: PlanarRadialTreeResult | null
): Promise<cytoscape.Core> {
  return new Promise((resolve, reject) => {
    let cy: cytoscape.Core | undefined;
    try {
      // Run Cytoscape in headless mode (zero hidden DOM container, zero `#cy` ID collision,
      // zero Canvas2D overhead, and full jsdom/SSR compatibility).
      cy = cytoscape({
        headless: true,
        styleEnabled: false,
        style: [
          {
            selector: 'edge',
            style: {
              'curve-style': 'bezier',
            },
          },
        ],
      });

      const hasSeed = Boolean(radialSeed && radialSeed.positions.size > 0);
      const seededNodes = hasSeed
        ? data.nodes.map((node) => {
            const seed = radialSeed!.positions.get(String(node.id));
            if (
              seed &&
              (node.x === undefined || node.y === undefined || (node.x === 0 && node.y === 0))
            ) {
              return { ...node, x: seed.x, y: seed.y };
            }
            return node;
          })
        : data.nodes;

      // Add all nodes and edges to cytoscape using the generic functions
      addNodes(seededNodes, cy);
      addEdges(data.edges, cy);

      // Make cytoscape care about the dimensions of the nodes, guarding against 0/NaN dims
      cy.nodes().forEach(function (n) {
        n.layoutDimensions = () => {
          const nodeData = n.data();
          const w =
            typeof nodeData.width === 'number' &&
            Number.isFinite(nodeData.width) &&
            nodeData.width > 0
              ? nodeData.width
              : 120;
          const h =
            typeof nodeData.height === 'number' &&
            Number.isFinite(nodeData.height) &&
            nodeData.height > 0
              ? nodeData.height
              : 44;
          return { w, h };
        };
      });

      const usePresetForLargeTree = hasSeed && data.nodes.length > LARGE_MINDMAP_PRESET_THRESHOLD;
      let layoutConfig: CytoscapeLayoutConfig;
      if (usePresetForLargeTree) {
        layoutConfig = {
          name: 'preset',
          fit: false,
          animate: false,
        };
      } else {
        const adaptive = computeAdaptiveCoseOptions(data.nodes, hasSeed);
        layoutConfig = {
          name: 'cose-bilkent',
          quality: adaptive.quality,
          styleEnabled: false,
          animate: false,
          randomize: adaptive.randomize,
          idealEdgeLength: adaptive.idealEdgeLength,
          nodeRepulsion: adaptive.nodeRepulsion,
          gravity: adaptive.gravity,
          numIter: adaptive.numIter,
        };
      }

      // @ts-ignore Cytoscape LayoutOptions union does not include cose-bilkent plugin fields
      cy.layout(layoutConfig).run();

      const readyCy = cy;
      readyCy.ready((e) => {
        log.info('Cytoscape ready', e);
        resolve(readyCy);
      });
    } catch (error) {
      cy?.destroy?.();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/**
 * Extract positioned nodes from cytoscape instance
 * @param cy - The cytoscape instance after layout
 * @returns Array of positioned nodes
 */
export function extractPositionedNodes(cy: cytoscape.Core): PositionedNode[] {
  return cy.nodes().map((node) => {
    const data = node.data();
    const position = node.position();

    // Create a positioned node with all original data plus position
    const positionedNode: PositionedNode = {
      id: data.id,
      x: position.x,
      y: position.y,
    };

    // Add all other properties from the original data
    Object.keys(data).forEach((key) => {
      if (key !== 'id') {
        positionedNode[key] = data[key];
      }
    });

    return positionedNode;
  });
}

/**
 * Extract positioned edges from cytoscape instance
 * @param cy - The cytoscape instance after layout
 * @returns Array of positioned edges
 */
export function extractPositionedEdges(cy: cytoscape.Core): PositionedEdge[] {
  return cy.edges().map((edge) => {
    const data = edge.data();
    const rscratch = edge._private?.rscratch;
    const srcPos = typeof edge.source === 'function' ? edge.source()?.position?.() : undefined;
    const tgtPos = typeof edge.target === 'function' ? edge.target()?.position?.() : undefined;

    const fallbackStartX = Number.isFinite(srcPos?.x) ? srcPos!.x : 0;
    const fallbackStartY = Number.isFinite(srcPos?.y) ? srcPos!.y : 0;
    const fallbackEndX = Number.isFinite(tgtPos?.x) ? tgtPos!.x : 0;
    const fallbackEndY = Number.isFinite(tgtPos?.y) ? tgtPos!.y : 0;

    const startX = Number.isFinite(rscratch?.startX) ? rscratch.startX : fallbackStartX;
    const startY = Number.isFinite(rscratch?.startY) ? rscratch.startY : fallbackStartY;
    const endX = Number.isFinite(rscratch?.endX) ? rscratch.endX : fallbackEndX;
    const endY = Number.isFinite(rscratch?.endY) ? rscratch.endY : fallbackEndY;
    const midX = Number.isFinite(rscratch?.midX) ? rscratch.midX : (startX + endX) / 2;
    const midY = Number.isFinite(rscratch?.midY) ? rscratch.midY : (startY + endY) / 2;

    // Create a positioned edge with all original data plus position
    const positionedEdge: PositionedEdge = {
      id: data.id,
      source: data.source,
      target: data.target,
      startX,
      startY,
      midX,
      midY,
      endX,
      endY,
    };

    // Add all other properties from the original data
    Object.keys(data).forEach((key) => {
      if (!['id', 'source', 'target'].includes(key)) {
        positionedEdge[key] = data[key];
      }
    });

    return positionedEdge;
  });
}
