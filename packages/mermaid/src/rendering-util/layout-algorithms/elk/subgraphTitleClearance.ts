import type { D3Selection } from '../../../types.js';
import type { LayoutData } from '../../types.js';
import { getSubGraphTitleMargins } from '../../../utils/subGraphTitleMargins.js';
import { clusterPaintsTitle } from '../../rendering-elements/clusters.js';
import {
  clipSegmentToBox,
  type EdgeGeom,
  type GapBox,
  type Point,
} from '../../rendering-elements/lineJump.js';

/** Padding around title text when detecting whether an edge pierces it. */
const TITLE_HIT_PAD_X = 6;
const TITLE_HIT_PAD_Y = 4;

/** Horizontal clearance kept between a shifted title and any crossing edge segment. */
const SHIFT_EDGE_CLEARANCE_X = 10;

/** Horizontal clearance kept between a shifted title and any edge label in the same band. */
const SHIFT_LABEL_CLEARANCE_X = 6;

/** Padding around title text when carving a transparent gap in an unavoidable crossing edge. */
const TITLE_GAP_PAD_X = 6;
const TITLE_GAP_PAD_Y = 4;

/** Cluster shapes whose title is painted freely along the top bar and may shift horizontally. */
const SHIFTABLE_TITLE_SHAPES = new Set<string | undefined>([
  undefined,
  '',
  'rect',
  'squareRect',
  'roundedWithTitle',
]);

/** Strict O(L) translate(x, y) parser (no overlapping quantifiers). */
const TRANSLATE_REGEX =
  /^translate\(\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(?:\s*,\s*|\s+)([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*\)$/i;

export interface ClusterTitleGeometry {
  id: string;
  frameLeft: number;
  frameRight: number;
  titleLeft: number;
  titleRight: number;
  titleTop: number;
  titleBottom: number;
  canShift: boolean;
}

export interface ClearanceEdgeInput {
  id: string;
  start?: string;
  end?: string;
  points: readonly Point[];
}

export interface ClearanceEdgeLabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SubgraphTitleClearanceResult {
  /** Horizontal delta `dx` to add to each shifted cluster's `.cluster-label` translate X. */
  titleShifts: Map<string, number>;
  /** Padded title gap boxes per piercing edge id when no horizontal slot can clear the title. */
  gapBoxesByEdge: Map<string, GapBox[]>;
}

interface Interval1D {
  start: number;
  end: number;
}

function mergeIntervals(intervals: Interval1D[]): Interval1D[] {
  if (intervals.length <= 1) {
    return intervals;
  }
  intervals.sort((a, b) => a.start - b.start);
  const merged: Interval1D[] = [{ start: intervals[0].start, end: intervals[0].end }];
  for (let i = 1; i < intervals.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = intervals[i];
    if (cur.start <= prev.end) {
      if (cur.end > prev.end) {
        prev.end = cur.end;
      }
    } else {
      merged.push({ start: cur.start, end: cur.end });
    }
  }
  return merged;
}

/**
 * Finds the best horizontal `titleLeft` inside `[frameLeft + insetX, frameRight - insetX]`
 * that avoids every blocking interval. Centers the title symmetrically inside the chosen
 * free slot to maximize clearance on both sides, choosing the slot whose centered position
 * stays closest to `origTitleLeft` (breaking ties to the left).
 */
export function findFreeTitleSlot(
  frameLeft: number,
  frameRight: number,
  origTitleLeft: number,
  titleWidth: number,
  blockingIntervals: readonly Interval1D[],
  insetX?: number
): number | null {
  const frameWidth = frameRight - frameLeft;
  if (!Number.isFinite(frameWidth) || !Number.isFinite(titleWidth) || titleWidth <= 0) {
    return null;
  }
  const effectiveInset = insetX ?? Math.min(12, Math.max(4, (frameWidth - titleWidth) / 2));
  const usableLeft = frameLeft + effectiveInset;
  const usableRight = frameRight - effectiveInset;
  if (usableRight - usableLeft < titleWidth) {
    return null;
  }

  const clipped: Interval1D[] = [];
  for (const iv of blockingIntervals) {
    if (!Number.isFinite(iv.start) || !Number.isFinite(iv.end)) {
      continue;
    }
    const s = Math.max(usableLeft, iv.start);
    const e = Math.min(usableRight, iv.end);
    if (e > s) {
      clipped.push({ start: s, end: e });
    }
  }
  const blocked = mergeIntervals(clipped);

  const freeSlots: Interval1D[] = [];
  let cursor = usableLeft;
  for (const b of blocked) {
    if (b.start - cursor >= titleWidth) {
      freeSlots.push({ start: cursor, end: b.start });
    }
    if (b.end > cursor) {
      cursor = b.end;
    }
  }
  if (usableRight - cursor >= titleWidth) {
    freeSlots.push({ start: cursor, end: usableRight });
  }

  if (freeSlots.length === 0) {
    return null;
  }

  let bestLeft: number | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const slot of freeSlots) {
    const centeredLeft = (slot.start + slot.end - titleWidth) / 2;
    const dist = Math.abs(centeredLeft - origTitleLeft);
    if (
      bestLeft === null ||
      dist < bestDist - 1e-6 ||
      (Math.abs(dist - bestDist) <= 1e-6 && centeredLeft < bestLeft)
    ) {
      bestLeft = centeredLeft;
      bestDist = dist;
    }
  }
  return bestLeft;
}

function edgeHitsBox(points: readonly Point[], box: GapBox): boolean {
  for (let i = 0; i < points.length - 1; i++) {
    if (clipSegmentToBox(points[i], points[i + 1], box) !== null) {
      return true;
    }
  }
  return false;
}

function segmentBlockingIntervalInBand(
  a: Point,
  b: Point,
  bandBox: GapBox,
  clearanceX: number
): Interval1D | null {
  const clip = clipSegmentToBox(a, b, bandBox);
  if (!clip) {
    return null;
  }
  const x0 = a.x + clip[0] * (b.x - a.x);
  const x1 = a.x + clip[1] * (b.x - a.x);
  return {
    start: Math.min(x0, x1) - clearanceX,
    end: Math.max(x0, x1) + clearanceX,
  };
}

interface Bounds2D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function computeEdgeBounds(points: readonly Point[]): Bounds2D | null {
  if (points.length < 2) {
    return null;
  }
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      return null;
    }
    if (p.x < minX) {
      minX = p.x;
    }
    if (p.x > maxX) {
      maxX = p.x;
    }
    if (p.y < minY) {
      minY = p.y;
    }
    if (p.y > maxY) {
      maxY = p.y;
    }
  }
  return { minX, maxX, minY, maxY };
}

/**
 * Pure two-tier ELK subgraph title clearance solver:
 * - Tier 1: Shifts pierced top-bar titles horizontally into the nearest unobstructed
 *   free slot inside the subgraph frame (preserving continuous unbroken arrows).
 * - Tier 2: For any title that remains pierced (e.g. narrow single-column subgraphs
 *   or multi-edge fan-ins leaving no room), emits padded gap boxes for the crossing
 *   edge(s) so the stroke cleanly breaks across the title text without touching glyphs.
 *
 * Uses a 1D X-sweep line to find candidate cluster-edge pairs in
 * O((C + E) log(C + E) + overlaps) time instead of O(C * E).
 */
export function computeSubgraphTitleClearance(
  clusters: readonly ClusterTitleGeometry[],
  edges: readonly ClearanceEdgeInput[],
  edgeLabelBoxes: readonly ClearanceEdgeLabelBox[] = []
): SubgraphTitleClearanceResult {
  const titleShifts = new Map<string, number>();
  const gapBoxesByEdge = new Map<string, GapBox[]>();
  if (clusters.length === 0 || edges.length === 0) {
    return { titleShifts, gapBoxesByEdge };
  }

  const edgeBounds: (Bounds2D | null)[] = edges.map((e) => computeEdgeBounds(e.points));
  const clusterStripBoxes: GapBox[] = clusters.map((c) => ({
    x1: Math.min(c.frameLeft, c.titleLeft) - SHIFT_EDGE_CLEARANCE_X,
    y1: c.titleTop - TITLE_HIT_PAD_Y,
    x2: Math.max(c.frameRight, c.titleRight) + SHIFT_EDGE_CLEARANCE_X,
    y2: c.titleBottom + TITLE_HIT_PAD_Y,
  }));

  // 1D sweep-line along X to pair only horizontally overlapping (clusterStrip, edge)
  // and (clusterStrip, edgeLabel) entries in O((C + E + L) log(C + E + L) + overlaps).
  interface SweepEvent {
    x: number;
    kind: 0 | 1; // 0 = start, 1 = end (process starts before ends at identical X)
    itemType: 'cluster' | 'edge' | 'label';
    idx: number;
  }

  const events: SweepEvent[] = [];
  for (const [i, cluster] of clusters.entries()) {
    const box = clusterStripBoxes[i];
    if (
      Number.isFinite(box.x1) &&
      Number.isFinite(box.x2) &&
      Number.isFinite(box.y1) &&
      Number.isFinite(box.y2) &&
      cluster.titleRight > cluster.titleLeft &&
      cluster.titleBottom > cluster.titleTop
    ) {
      events.push({ x: box.x1, kind: 0, itemType: 'cluster', idx: i });
      events.push({ x: box.x2, kind: 1, itemType: 'cluster', idx: i });
    }
  }
  for (const [i, b] of edgeBounds.entries()) {
    if (b) {
      events.push({ x: b.minX, kind: 0, itemType: 'edge', idx: i });
      events.push({ x: b.maxX, kind: 1, itemType: 'edge', idx: i });
    }
  }
  for (const [i, lbl] of edgeLabelBoxes.entries()) {
    if (
      Number.isFinite(lbl.x1) &&
      Number.isFinite(lbl.x2) &&
      Number.isFinite(lbl.y1) &&
      Number.isFinite(lbl.y2) &&
      lbl.x2 >= lbl.x1 &&
      lbl.y2 >= lbl.y1
    ) {
      events.push({ x: lbl.x1 - SHIFT_LABEL_CLEARANCE_X, kind: 0, itemType: 'label', idx: i });
      events.push({ x: lbl.x2 + SHIFT_LABEL_CLEARANCE_X, kind: 1, itemType: 'label', idx: i });
    }
  }

  events.sort((a, b) => (a.x !== b.x ? a.x - b.x : a.kind - b.kind));

  const activeClusters = new Set<number>();
  const activeEdges = new Set<number>();
  const activeLabels = new Set<number>();
  const candidateEdgesByCluster = new Map<number, number[]>();
  const candidateLabelsByCluster = new Map<number, number[]>();

  const recordEdgeCandidate = (cIdx: number, eIdx: number) => {
    const edge = edges[eIdx];
    const cluster = clusters[cIdx];
    // Edges terminating on the cluster's own frame stop at the border and never pierce its title.
    if (edge.start === cluster.id || edge.end === cluster.id) {
      return;
    }
    const eb = edgeBounds[eIdx]!;
    const cb = clusterStripBoxes[cIdx];
    if (eb.maxY < cb.y1 || eb.minY > cb.y2) {
      return;
    }
    let list = candidateEdgesByCluster.get(cIdx);
    if (!list) {
      list = [];
      candidateEdgesByCluster.set(cIdx, list);
    }
    list.push(eIdx);
  };

  const recordLabelCandidate = (cIdx: number, lIdx: number) => {
    const lbl = edgeLabelBoxes[lIdx];
    const cb = clusterStripBoxes[cIdx];
    if (lbl.y2 < cb.y1 || lbl.y1 > cb.y2) {
      return;
    }
    let list = candidateLabelsByCluster.get(cIdx);
    if (!list) {
      list = [];
      candidateLabelsByCluster.set(cIdx, list);
    }
    list.push(lIdx);
  };

  for (const ev of events) {
    if (ev.itemType === 'cluster') {
      if (ev.kind === 0) {
        for (const eIdx of activeEdges) {
          recordEdgeCandidate(ev.idx, eIdx);
        }
        for (const lIdx of activeLabels) {
          recordLabelCandidate(ev.idx, lIdx);
        }
        activeClusters.add(ev.idx);
      } else {
        activeClusters.delete(ev.idx);
      }
    } else if (ev.itemType === 'edge') {
      if (ev.kind === 0) {
        for (const cIdx of activeClusters) {
          recordEdgeCandidate(cIdx, ev.idx);
        }
        activeEdges.add(ev.idx);
      } else {
        activeEdges.delete(ev.idx);
      }
    } else {
      if (ev.kind === 0) {
        for (const cIdx of activeClusters) {
          recordLabelCandidate(cIdx, ev.idx);
        }
        activeLabels.add(ev.idx);
      } else {
        activeLabels.delete(ev.idx);
      }
    }
  }

  for (const [cIdx, edgeIndices] of candidateEdgesByCluster) {
    const c = clusters[cIdx];
    const titleW = c.titleRight - c.titleLeft;
    const hitBox: GapBox = {
      x1: c.titleLeft - TITLE_HIT_PAD_X,
      y1: c.titleTop - TITLE_HIT_PAD_Y,
      x2: c.titleRight + TITLE_HIT_PAD_X,
      y2: c.titleBottom + TITLE_HIT_PAD_Y,
    };

    const initiallyPiercing: number[] = [];
    for (const eIdx of edgeIndices) {
      if (edgeHitsBox(edges[eIdx].points, hitBox)) {
        initiallyPiercing.push(eIdx);
      }
    }
    if (initiallyPiercing.length === 0) {
      continue;
    }

    let finalTitleLeft = c.titleLeft;
    let finalTitleRight = c.titleRight;

    // Tier 1: Try shifting the title horizontally into an unobstructed free slot.
    if (c.canShift) {
      const bandBox: GapBox = {
        x1: c.frameLeft,
        y1: c.titleTop - TITLE_HIT_PAD_Y,
        x2: c.frameRight,
        y2: c.titleBottom + TITLE_HIT_PAD_Y,
      };
      const blocking: Interval1D[] = [];
      for (const eIdx of edgeIndices) {
        const pts = edges[eIdx].points;
        for (let i = 0; i < pts.length - 1; i++) {
          const iv = segmentBlockingIntervalInBand(
            pts[i],
            pts[i + 1],
            bandBox,
            SHIFT_EDGE_CLEARANCE_X
          );
          if (iv) {
            blocking.push(iv);
          }
        }
      }
      const labelIndices = candidateLabelsByCluster.get(cIdx);
      if (labelIndices) {
        for (const lIdx of labelIndices) {
          const lbl = edgeLabelBoxes[lIdx];
          blocking.push({
            start: lbl.x1 - SHIFT_LABEL_CLEARANCE_X,
            end: lbl.x2 + SHIFT_LABEL_CLEARANCE_X,
          });
        }
      }

      const newTitleLeft = findFreeTitleSlot(
        c.frameLeft,
        c.frameRight,
        c.titleLeft,
        titleW,
        blocking
      );
      if (newTitleLeft !== null) {
        const dx = newTitleLeft - c.titleLeft;
        if (Math.abs(dx) > 0.5) {
          titleShifts.set(c.id, dx);
        }
        finalTitleLeft = newTitleLeft;
        finalTitleRight = newTitleLeft + titleW;
      }
    }

    // Tier 2: Any edge still piercing the final title box gets a clean transparent gap.
    const finalGapBox: GapBox = {
      x1: finalTitleLeft - TITLE_GAP_PAD_X,
      y1: c.titleTop - TITLE_GAP_PAD_Y,
      x2: finalTitleRight + TITLE_GAP_PAD_X,
      y2: c.titleBottom + TITLE_GAP_PAD_Y,
    };

    for (const eIdx of edgeIndices) {
      if (edgeHitsBox(edges[eIdx].points, finalGapBox)) {
        const edgeId = edges[eIdx].id;
        let list = gapBoxesByEdge.get(edgeId);
        if (!list) {
          list = [];
          gapBoxesByEdge.set(edgeId, list);
        }
        list.push(finalGapBox);
      }
    }
  }

  return { titleShifts, gapBoxesByEdge };
}

export function parseTranslateTransform(transform: string | null): { x: number; y: number } | null {
  if (!transform) {
    return null;
  }
  const match = TRANSLATE_REGEX.exec(transform.trim());
  if (!match) {
    return null;
  }
  const x = Number.parseFloat(match[1]);
  const y = Number.parseFloat(match[2]);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

function readLocalLabelBox(
  labelEl: Element,
  fallback?: { width?: number; height?: number }
): { x: number; y: number; width: number; height: number } | null {
  const fo = labelEl.querySelector('foreignObject');
  if (fo) {
    const w = Number.parseFloat(fo.getAttribute('width') ?? '');
    const h = Number.parseFloat(fo.getAttribute('height') ?? '');
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { x: 0, y: 0, width: w, height: h };
    }
  }

  const graphicsEl = labelEl as unknown as { getBBox?: () => DOMRect };
  if (typeof graphicsEl.getBBox === 'function') {
    try {
      const bbox = graphicsEl.getBBox();
      if (
        bbox &&
        Number.isFinite(bbox.x) &&
        Number.isFinite(bbox.y) &&
        Number.isFinite(bbox.width) &&
        Number.isFinite(bbox.height) &&
        bbox.width > 0 &&
        bbox.height > 0
      ) {
        return { x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height };
      }
    } catch {
      // Hidden SVG / jsdom fallback below
    }
  }

  const fw = fallback?.width;
  const fh = fallback?.height;
  if (
    typeof fw === 'number' &&
    typeof fh === 'number' &&
    Number.isFinite(fw) &&
    Number.isFinite(fh) &&
    fw > 0 &&
    fh > 0
  ) {
    const isCenteredText = labelEl.querySelector('text')?.getAttribute('text-anchor') === 'middle';
    return { x: isCenteredText ? -fw / 2 : 0, y: 0, width: fw, height: fh };
  }

  return null;
}

function findDirectClusterLabel(clusterEl: Element): Element | null {
  for (const child of [...clusterEl.children]) {
    if (child.tagName.toLowerCase() === 'g' && child.classList.contains('cluster-label')) {
      return child;
    }
  }
  return null;
}

function readClusterFrameHorizontal(
  clusterEl: Element,
  fallbackX: number | undefined,
  fallbackWidth: number | undefined
): { left: number; right: number } | null {
  for (const child of [...clusterEl.children]) {
    if (child.tagName.toLowerCase() === 'rect' && !child.classList.contains('inner')) {
      const rx = Number.parseFloat(child.getAttribute('x') ?? '');
      const rw = Number.parseFloat(child.getAttribute('width') ?? '');
      if (Number.isFinite(rx) && Number.isFinite(rw) && rw > 0) {
        return { left: rx, right: rx + rw };
      }
    }
  }
  if (
    typeof fallbackX === 'number' &&
    typeof fallbackWidth === 'number' &&
    Number.isFinite(fallbackX) &&
    Number.isFinite(fallbackWidth) &&
    fallbackWidth > 0
  ) {
    return { left: fallbackX - fallbackWidth / 2, right: fallbackX + fallbackWidth / 2 };
  }
  return null;
}

/**
 * DOM coordinator for ELK `afterPaint`: reads rendered cluster title positions,
 * shifts pierced titles into free horizontal slots when possible (Tier 1), and
 * returns remaining title gap boxes per edge for unified path rewriting (Tier 2).
 */
export function applyElkSubgraphTitleClearance(
  data4Layout: LayoutData,
  clustersGroup: D3Selection<SVGGElement> | undefined,
  renderedEdges: readonly EdgeGeom[]
): Map<string, GapBox[]> {
  const clustersNode = clustersGroup?.node();
  if (!clustersNode || renderedEdges.length === 0) {
    return new Map();
  }

  // Index cluster elements by `id` without interpolating author ids into selectors.
  const clusterElById = new Map<string, Element>();
  for (const child of [...clustersNode.children]) {
    const cid = child.getAttribute('id');
    if (cid !== null && !clusterElById.has(cid)) {
      clusterElById.set(cid, child);
    }
  }

  const clusterEntries: ClusterTitleGeometry[] = [];
  const labelDomById = new Map<string, { labelEl: Element; tx: number; ty: number }>();

  for (const node of data4Layout.nodes) {
    if (!node?.isGroup || !clusterPaintsTitle(node.shape) || !node.label) {
      continue;
    }
    const domKey = node.domId ?? node.id;
    const clusterEl = clusterElById.get(domKey) ?? clusterElById.get(node.id);
    if (!clusterEl) {
      continue;
    }
    const labelEl = findDirectClusterLabel(clusterEl);
    if (!labelEl) {
      continue;
    }
    const tr = parseTranslateTransform(labelEl.getAttribute('transform'));
    if (!tr) {
      continue;
    }
    const localBox = readLocalLabelBox(labelEl, node.labelBBox);
    if (!localBox) {
      continue;
    }
    const frameH = readClusterFrameHorizontal(clusterEl, node.x, node.width);
    if (!frameH) {
      continue;
    }

    clusterEntries.push({
      id: node.id,
      frameLeft: frameH.left,
      frameRight: frameH.right,
      titleLeft: tr.x + localBox.x,
      titleRight: tr.x + localBox.x + localBox.width,
      titleTop: tr.y + localBox.y,
      titleBottom: tr.y + localBox.y + localBox.height,
      canShift: SHIFTABLE_TITLE_SHAPES.has(node.shape),
    });
    labelDomById.set(node.id, { labelEl, tx: tr.x, ty: tr.y });
  }

  if (clusterEntries.length === 0) {
    return new Map();
  }

  // Pair each rendered edge geometry with its layout `start`/`end` endpoints.
  const { subGraphTitleTotalMargin } = getSubGraphTitleMargins({
    flowchart: data4Layout.config?.flowchart ?? {},
  });
  const edgeLabelYOffset = subGraphTitleTotalMargin / 2;
  const layoutEdgeById = new Map<string, LayoutData['edges'][number]>();
  const edgeLabelBoxes: ClearanceEdgeLabelBox[] = [];
  for (const edge of data4Layout.edges) {
    layoutEdgeById.set(edge.id, edge);
    if (
      edge.label &&
      typeof edge.x === 'number' &&
      typeof edge.y === 'number' &&
      typeof edge.width === 'number' &&
      typeof edge.height === 'number' &&
      Number.isFinite(edge.x) &&
      Number.isFinite(edge.y) &&
      edge.width > 0 &&
      edge.height > 0
    ) {
      const labelCenterY = edge.y + edgeLabelYOffset;
      edgeLabelBoxes.push({
        x1: edge.x - edge.width / 2,
        y1: labelCenterY - edge.height / 2,
        x2: edge.x + edge.width / 2,
        y2: labelCenterY + edge.height / 2,
      });
    }
  }

  const clearanceEdges: ClearanceEdgeInput[] = renderedEdges.map((re) => {
    const meta = layoutEdgeById.get(re.id);
    return {
      id: re.id,
      start: meta?.start,
      end: meta?.end,
      points: re.points,
    };
  });

  const { titleShifts, gapBoxesByEdge } = computeSubgraphTitleClearance(
    clusterEntries,
    clearanceEdges,
    edgeLabelBoxes
  );

  for (const [clusterId, dx] of titleShifts) {
    const dom = labelDomById.get(clusterId);
    if (dom) {
      const nextX = Math.round((dom.tx + dx) * 1000) / 1000;
      dom.labelEl.setAttribute('transform', `translate(${nextX}, ${dom.ty})`);
    }
  }

  return gapBoxesByEdge;
}
