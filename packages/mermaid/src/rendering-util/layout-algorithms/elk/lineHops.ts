import {
  applyLineJumpsToSvg,
  normalizeLineHops,
  resolveRenderedEdges,
  type EdgeGeom,
} from '../../rendering-elements/lineJump.js';
import type { CommonLayoutPaintContext } from '../common/index.js';
import type { LayoutData } from '../../types.js';
import { applyElkSubgraphTitleClearance } from './subgraphTitleClearance.js';
/**
 * Radius of the arc drawn where one edge hops another.
 *
 * Fixed rather than configurable: a hop reads as a hop because every one in the
 * diagram is the same size, and `lineJump` already shrinks or drops an
 * individual arc where a bend leaves it no room. `elk.lineHops` therefore
 * exposes the STYLE (`arc` or `gap`) but not the radius, since a per-diagram
 * radius would be a knob whose only good value is this one.
 */
const JUMP_RADIUS = 6;

/**
 * The paint groups `applyElkLineJumps` needs off the measure context.
 *
 * The selection type is taken from `applyLineJumpsToSvg`'s own signature rather
 * than named here: `D3Selection` is not part of mermaid's public surface, and
 * deriving it keeps the two in step without widening that surface.
 */
interface EdgePaintGroups {
  groups: {
    clusters?: Parameters<typeof applyLineJumpsToSvg>[0];
    edgePaths: Parameters<typeof applyLineJumpsToSvg>[0];
  };
}

/**
 * Post-paint ELK edge cleanup:
 * 1. Keeps cross-boundary edges from piercing subgraph titles (shifting wide
 *    titles into free horizontal slots, or gapping unavoidable crossings).
 * 2. Draws a hop where two edges cross (when `elk.lineHops` is enabled).
 *
 * Runs as `afterPaint` in a single unified path rewrite so rounded corners,
 * title-clearance gaps, line hops, arrow marker offsets, and `neo` stroke-dasharray
 * compose cleanly without overwriting each other.
 */
export function applyElkLineJumps(
  data4Layout: LayoutData,
  { measure }: CommonLayoutPaintContext<unknown, EdgePaintGroups>
): void {
  const lineHops = normalizeLineHops(data4Layout.config?.elk?.lineHops);

  const edgeGeometries: EdgeGeom[] = data4Layout.edges
    .filter(
      (edge): edge is typeof edge & { points: EdgeGeom['points'] } =>
        Array.isArray(edge.points) && edge.points.length >= 2
    )
    .map((edge) => ({
      // Line-hop rewriting is generic rendering work, so carry the edge's complete path style.
      id: edge.id,
      points: edge.points,
      curve: edge.curve,
      cornerRadius: edge.cornerRadius,
      arrowTypeStart: edge.arrowTypeStart,
      arrowTypeEnd: edge.arrowTypeEnd,
    }));

  const preResolved = resolveRenderedEdges(measure.groups.edgePaths, edgeGeometries);
  const titleGapBoxes = applyElkSubgraphTitleClearance(
    data4Layout,
    measure.groups.clusters,
    preResolved.renderedEdges
  );

  if (lineHops === false && titleGapBoxes.size === 0) {
    return;
  }

  applyLineJumpsToSvg(
    measure.groups.edgePaths,
    edgeGeometries,
    {
      enabled: lineHops !== false,
      jumpRadius: JUMP_RADIUS,
      jumpStyle: lineHops || 'arc',
    },
    titleGapBoxes,
    preResolved
  );
}
