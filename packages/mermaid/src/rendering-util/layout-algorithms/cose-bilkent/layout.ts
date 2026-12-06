import type { MermaidConfig } from '../../../config.type.js';
import { log } from '../../../logger.js';
import type { LayoutData } from '../../types.js';
import type { LayoutResult } from './types.js';
import {
  createCytoscapeInstance,
  extractPositionedNodes,
  extractPositionedEdges,
  LARGE_MINDMAP_PRESET_THRESHOLD,
} from './cytoscape-setup.js';
import {
  computeBalancedTwoSidedTreeLayout,
  computePlanarRadialTreeLayout,
  countEdgeNodeIntersections,
  refreshPositionedEdges,
  resolveMindmapNodeOverlaps,
} from './mindmapLayout.js';

/**
 * Execute the cose-bilkent layout algorithm on generic layout data
 *
 * This function takes layout data and uses Cytoscape with the cose-bilkent
 * algorithm to calculate optimal node positions and edge paths.
 *
 * @param data - The layout data containing nodes, edges, and configuration
 * @param config - Mermaid configuration object
 * @returns Promise resolving to layout result with positioned nodes and edges
 */
export async function executeCoseBilkentLayout(
  data: LayoutData,
  _config: MermaidConfig
): Promise<LayoutResult> {
  log.debug('Starting cose-bilkent layout algorithm');

  try {
    // Validate layout data structure
    validateLayoutData(data);

    const explicitRootId =
      data.rootNode && typeof data.rootNode === 'object' && 'id' in data.rootNode
        ? String((data.rootNode as { id: string | number }).id)
        : undefined;

    // For large rooted trees (> 45 nodes), bypass O(N^2) Cytoscape force layout and Canvas2D
    // setup completely with an O(N) balanced two-sided tidy tree: 0 overlaps, 0 edge-node cuts,
    // compact readable aspect ratio, and ~5x faster large-graph rendering.
    if (data.nodes.length > LARGE_MINDMAP_PRESET_THRESHOLD) {
      const balanced = computeBalancedTwoSidedTreeLayout(data.nodes, data.edges, explicitRootId);
      if (balanced) {
        log.debug(
          `Large-tree O(N) balanced mindmap layout completed: ${balanced.nodes.length} nodes, ${balanced.edges.length} edges`
        );
        return balanced;
      }
    }

    const radialSeed = computePlanarRadialTreeLayout(data.nodes, data.edges, explicitRootId);

    // Create and configure cytoscape instance
    const cy = await createCytoscapeInstance(data, radialSeed);

    let positionedNodes;
    let positionedEdges;
    try {
      // Extract positioned nodes and edges after layout
      positionedNodes = extractPositionedNodes(cy);
      positionedEdges = extractPositionedEdges(cy);
    } finally {
      // Destroy Cytoscape instance cleanly to prevent memory/listener leaks across renders
      cy.destroy?.();
    }

    const moved = resolveMindmapNodeOverlaps(positionedNodes);
    if (moved) {
      positionedEdges = refreshPositionedEdges(positionedNodes, positionedEdges);
    }
    // If force-directed polish still caused non-incident edge-node cuts on a rooted tree,
    // fall back cleanly to the guaranteed-planar anisotropic radial layout.
    if (radialSeed && positionedNodes.length === radialSeed.positions.size) {
      const cuts = countEdgeNodeIntersections(positionedNodes, positionedEdges);
      if (cuts > 0) {
        for (const node of positionedNodes) {
          const seed = radialSeed.positions.get(String(node.id));
          if (seed) {
            node.x = seed.x;
            node.y = seed.y;
          }
        }
        resolveMindmapNodeOverlaps(positionedNodes);
        positionedEdges = refreshPositionedEdges(positionedNodes, positionedEdges, radialSeed);
        // If even the radial fallback still has an edge-node cut (e.g. extreme aspect ratio),
        // fall back to the channel-routed two-sided tidy tree which guarantees 0 overlaps & 0 cuts.
        if (countEdgeNodeIntersections(positionedNodes, positionedEdges) > 0) {
          const balancedFallback = computeBalancedTwoSidedTreeLayout(
            data.nodes,
            data.edges,
            explicitRootId
          );
          if (balancedFallback) {
            positionedNodes = balancedFallback.nodes;
            positionedEdges = balancedFallback.edges;
          }
        }
      }
    }

    log.debug(`Layout completed: ${positionedNodes.length} nodes, ${positionedEdges.length} edges`);

    return {
      nodes: positionedNodes,
      edges: positionedEdges,
    };
  } catch (error) {
    log.error('Error in cose-bilkent layout algorithm:', error);
    throw error;
  }
}

/**
 * Validate layout data structure
 * @param data - The data to validate
 * @returns True if data is valid, throws error otherwise
 */
export function validateLayoutData(data: LayoutData): boolean {
  if (!data) {
    throw new Error('Layout data is required');
  }

  if (!data.config) {
    throw new Error('Configuration is required in layout data');
  }

  if (!data.rootNode) {
    throw new Error('Root node is required');
  }

  if (!data.nodes || !Array.isArray(data.nodes)) {
    throw new Error('No nodes found in layout data');
  }

  if (!Array.isArray(data.edges)) {
    throw new Error('Edges array is required in layout data');
  }

  return true;
}
