/**
 * Line jumps ("hops") for edge crossings.
 *
 * Detects true segment crossings between edge polylines and rewrites the SVG
 * path of the later edge so the crossing renders as either a small arc
 * (`jumpStyle: 'arc'`) or a visible break (`jumpStyle: 'gap'`).
 *
 * The pure functions (`findEdgeIntersections`, `processEdgesWithJumps`) are
 * DOM-free. The DOM-side `applyLineJumpsToSvg` helper reads geometry from
 * layout data and leaves curved (non-`M`/`L`) rendered paths untouched.
 */

import type { D3Selection } from '../../types.js';
import { markerOffsets } from '../../utils/lineWithOffset.js';
import { resolveEdgeCornerRadius } from '../edgeCornerRadius.js';

/** Skip the jump if its clamped radius falls below this — avoids invisible
 * zero-length arcs on very crowded paths. */
const CORNER_EPSILON = 1e-5;

/**
 * Straight run kept between a hop and the bend next to it.
 *
 * Without it a hop may start exactly at the tangent point of a rounded corner,
 * so the path leaves the corner's quadratic and enters the arc with no straight
 * run between them. The two curves read as one malformed squiggle rather than
 * as a corner followed by a hop.
 */
const CORNER_JUMP_CLEARANCE = 2;

/**
 * Smallest share of the requested radius a hop may shrink to before it is
 * dropped instead of drawn.
 *
 * A hop close to a bend has little room, and the clamps below will happily fit
 * one into whatever is left. That is the wrong trade: an arc at half radius no
 * longer clears the stroke it is meant to hop, so the lines still touch and the
 * result looks like a rendering fault rather than a crossing. An undrawn hop is
 * just an ordinary crossing, which is what every diagram looked like before
 * hops existed — a much better failure than a broken-looking one.
 *
 * This happens for real: ELK routes subgraph-internal edges into lanes 10px
 * apart, and a 10px offset cannot hold a 7.07px corner cut plus a 6px hop, so
 * every crossing in such a lane was being drawn at 2.9px hard against the bend.
 */
const MIN_USEFUL_RADIUS_RATIO = 0.6;

export interface Point {
  x: number;
  y: number;
}

export interface GapBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Minimum drawn stub retained on an edge's first/last segment when a marker is attached. */
const MIN_MARKER_STUB = 6;

/**
 * Clips segment `a -> b` against axis-aligned box `box` using Liang-Barsky.
 * Returns `[t0, t1]` in `[0, 1]` with `t0 < t1`, or `null` if disjoint/tangent/invalid.
 */
export function clipSegmentToBox(a: Point, b: Point, box: GapBox): [number, number] | null {
  if (
    !Number.isFinite(a.x) ||
    !Number.isFinite(a.y) ||
    !Number.isFinite(b.x) ||
    !Number.isFinite(b.y) ||
    !Number.isFinite(box.x1) ||
    !Number.isFinite(box.y1) ||
    !Number.isFinite(box.x2) ||
    !Number.isFinite(box.y2) ||
    box.x1 > box.x2 ||
    box.y1 > box.y2
  ) {
    return null;
  }
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.hypot(dx, dy) <= ENDPOINT_EPSILON) {
    return null;
  }
  const checks: readonly [number, number][] = [
    [-dx, a.x - box.x1],
    [dx, box.x2 - a.x],
    [-dy, a.y - box.y1],
    [dy, box.y2 - a.y],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) {
        return null;
      }
    } else if (p < 0) {
      const r = q / p;
      if (r > t1) {
        return null;
      }
      if (r > t0) {
        t0 = r;
      }
    } else {
      const r = q / p;
      if (r < t0) {
        return null;
      }
      if (r < t1) {
        t1 = r;
      }
    }
  }
  return t0 < t1 - ENDPOINT_EPSILON ? [t0, t1] : null;
}

function pointInGapBox(x: number, y: number, box: GapBox): boolean {
  return (
    x >= box.x1 - ENDPOINT_EPSILON &&
    x <= box.x2 + ENDPOINT_EPSILON &&
    y >= box.y1 - ENDPOINT_EPSILON &&
    y <= box.y2 + ENDPOINT_EPSILON
  );
}

function pushMove(parts: string[], point: Point): void {
  const cmd = `M${pointToString(point)}`;
  if (parts.length > 0 && parts[parts.length - 1].startsWith('M')) {
    parts[parts.length - 1] = cmd;
  } else {
    parts.push(cmd);
  }
}

export interface EdgeGeom {
  id: string;
  points: Point[];
  /**
   * Optional curve hint matching `edge.curve` from the rendering layer.
   * When set, line jumps are only applied for orthogonal-friendly curves
   * (`'linear'`, `'rounded'`, `'step'`, `'stepBefore'`, `'stepAfter'`, or
   * undefined). Other curves (basis, monotoneX, …) are skipped to avoid
   * corrupting smoothed geometry.
   */
  curve?: string;
  /** Radius used by the original rounded path; rewrites must reproduce the same corner cuts. */
  cornerRadius?: number;
  /** Arrow type at the start (first point) — used to apply marker offset so
   * the rewritten path's endpoint matches the original rendered geometry and
   * the arrow marker orients correctly. */
  arrowTypeStart?: string;
  /** Arrow type at the end (last point). */
  arrowTypeEnd?: string;
}

export interface LineJumpConfig {
  enabled: boolean;
  jumpRadius: number;
  jumpStyle: 'arc' | 'gap';
}

export function normalizeLineHops(value: unknown): false | 'arc' | 'gap' {
  if (value === false) {
    return false;
  }
  return value === 'gap' ? 'gap' : 'arc';
}

export interface Crossing {
  jumpEdgeId: string;
  otherEdgeId: string;
  /** Index of the segment within the jumping edge's polyline. */
  segIndex: number;
  /** Position of the crossing along the jumping edge's segment, 0..1. */
  t: number;
  point: Point;
}

const ENDPOINT_EPSILON = 1e-6;

interface Segment {
  a: Point;
  b: Point;
}

function buildSegmentList(points: Point[]): Segment[] {
  const segments: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    segments.push({ a: points[i], b: points[i + 1] });
  }
  return segments;
}

interface SegmentIntersection {
  point: Point;
  tA: number;
  tB: number;
}

/**
 * Parametric segment-segment intersection. Returns null if the segments are
 * parallel, do not intersect, or only meet at one of their endpoints (within
 * `ENDPOINT_EPSILON`). Endpoint rejection prevents normal joins, T-junctions,
 * and shared-start edges from being treated as crossings.
 */
function segmentIntersection(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point
): SegmentIntersection | null {
  const dxA = a2.x - a1.x;
  const dyA = a2.y - a1.y;
  const dxB = b2.x - b1.x;
  const dyB = b2.y - b1.y;

  const denom = dxA * dyB - dyA * dxB;
  if (denom === 0) {
    return null;
  }

  const dx = b1.x - a1.x;
  const dy = b1.y - a1.y;

  const tA = (dx * dyB - dy * dxB) / denom;
  const tB = (dx * dyA - dy * dxA) / denom;

  if (
    tA <= ENDPOINT_EPSILON ||
    tA >= 1 - ENDPOINT_EPSILON ||
    tB <= ENDPOINT_EPSILON ||
    tB >= 1 - ENDPOINT_EPSILON
  ) {
    return null;
  }

  return {
    point: { x: a1.x + tA * dxA, y: a1.y + tA * dyA },
    tA,
    tB,
  };
}

/** True if the segment is horizontally dominant (abs(dx) is at least abs(dy)).
 * Ties go to horizontal to keep pure-diagonal edges grouped with the
 * horizontal bucket — they don't occur in orthogonal layouts anyway. */
function isHorizontalSeg(seg: Segment): boolean {
  return Math.abs(seg.b.x - seg.a.x) >= Math.abs(seg.b.y - seg.a.y);
}

/**
 * True if a crossing on `edge`'s segment `segIndex` at parameter `t` falls
 * inside the stretch where the drawn stroke has left the polyline to round a
 * bend.
 *
 * Crossings are found on polylines, but a `rounded` edge is not drawn as its
 * polyline: `generateRoundedPath` replaces each bend with a quadratic that
 * departs the line up to `cutLen` before the vertex and rejoins it `cutLen`
 * after. Inside that stretch the polyline says the stroke is somewhere it is
 * not, so a "crossing" computed there is at best mislocated and at worst
 * fictional — and a hop drawn for it arches over blank paper while the two
 * strokes still touch alongside it.
 *
 * Only `rounded` edges lie this way; every other supported curve is drawn as
 * the polyline it describes.
 */
function crossingSitsInRoundedCorner(edge: EdgeGeom, segIndex: number, t: number): boolean {
  if (edge.curve !== 'rounded') {
    return false;
  }
  const pts = edge.points;
  const a = pts[segIndex];
  const b = pts[segIndex + 1];
  if (!a || !b) {
    return false;
  }
  const segLen = Math.hypot(b.x - a.x, b.y - a.y);
  const d = t * segLen;
  const cornerRadius = resolveEdgeCornerRadius(edge.cornerRadius);

  const entering =
    segIndex > 0 ? computeRoundedCorner(pts[segIndex - 1], a, b, cornerRadius) : null;
  if (entering && d < entering.cutLen) {
    return true;
  }

  const leaving =
    segIndex + 2 < pts.length ? computeRoundedCorner(a, b, pts[segIndex + 2], cornerRadius) : null;
  return leaving !== null && segLen - d < leaving.cutLen;
}

interface IndexedSegment extends Segment {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface IndexedEdge {
  origIndex: number;
  edge: EdgeGeom;
  segments: IndexedSegment[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function buildIndexedEdge(edge: EdgeGeom, origIndex: number): IndexedEdge | null {
  const pts = edge.points;
  if (pts.length < 2) {
    return null;
  }
  const segments: IndexedSegment[] = [];
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const sMinX = Math.min(a.x, b.x);
    const sMaxX = Math.max(a.x, b.x);
    const sMinY = Math.min(a.y, b.y);
    const sMaxY = Math.max(a.y, b.y);
    segments.push({ a, b, minX: sMinX, maxX: sMaxX, minY: sMinY, maxY: sMaxY });
    if (sMinX < minX) {
      minX = sMinX;
    }
    if (sMaxX > maxX) {
      maxX = sMaxX;
    }
    if (sMinY < minY) {
      minY = sMinY;
    }
    if (sMaxY > maxY) {
      maxY = sMaxY;
    }
  }
  return { origIndex, edge, segments, minX, maxX, minY, maxY };
}

/**
 * Coordinate-compressed 1D closed-interval segment tree for 2D Y-sweep edge box
 * pairing in strict O(E log E + K log E) time in both TD and LR layouts.
 */
class EdgeIntervalSegTree {
  private readonly n: number;
  private readonly cover: (Set<number> | undefined)[];
  private readonly subCount: Int32Array;
  private readonly seenStamp: Int32Array;
  private stamp = 0;

  constructor(coordCount: number, maxId: number) {
    this.n = coordCount;
    const size = Math.max(1, coordCount * 4);
    this.cover = Array.from({ length: size }, () => undefined);
    this.subCount = new Int32Array(size);
    this.seenStamp = new Int32Array(Math.max(1, maxId + 1));
  }

  add(id: number, ql: number, qr: number): void {
    if (this.n === 0 || ql > qr) {
      return;
    }
    this.update(1, 0, this.n - 1, ql, qr, id, true);
  }

  remove(id: number, ql: number, qr: number): void {
    if (this.n === 0 || ql > qr) {
      return;
    }
    this.update(1, 0, this.n - 1, ql, qr, id, false);
  }

  query(ql: number, qr: number, cb: (id: number) => void): void {
    if (this.n === 0 || ql > qr || this.subCount[1] === 0) {
      return;
    }
    this.stamp++;
    if (this.stamp >= 0x7fffffff) {
      this.seenStamp.fill(0);
      this.stamp = 1;
    }
    this.queryNode(1, 0, this.n - 1, ql, qr, cb);
  }

  private update(
    node: number,
    l: number,
    r: number,
    ql: number,
    qr: number,
    id: number,
    inserting: boolean
  ): number {
    if (ql <= l && r <= qr) {
      let bucket = this.cover[node];
      if (inserting) {
        if (!bucket) {
          bucket = new Set<number>();
          this.cover[node] = bucket;
        }
        if (bucket.has(id)) {
          return 0;
        }
        bucket.add(id);
        this.subCount[node] += 1;
        return 1;
      }
      if (!bucket?.delete(id)) {
        return 0;
      }
      this.subCount[node] -= 1;
      return -1;
    }
    const mid = (l + r) >> 1;
    let delta = 0;
    if (ql <= mid) {
      delta += this.update(node << 1, l, mid, ql, qr, id, inserting);
    }
    if (qr > mid) {
      delta += this.update((node << 1) | 1, mid + 1, r, ql, qr, id, inserting);
    }
    this.subCount[node] += delta;
    return delta;
  }

  private queryNode(
    node: number,
    l: number,
    r: number,
    ql: number,
    qr: number,
    cb: (id: number) => void
  ): void {
    if (this.subCount[node] === 0) {
      return;
    }
    const bucket = this.cover[node];
    if (bucket) {
      for (const id of bucket) {
        if (this.seenStamp[id] !== this.stamp) {
          this.seenStamp[id] = this.stamp;
          cb(id);
        }
      }
    }
    if (l === r) {
      return;
    }
    const mid = (l + r) >> 1;
    if (ql <= mid && this.subCount[node << 1] > 0) {
      this.queryNode(node << 1, l, mid, ql, qr, cb);
    }
    if (qr > mid && this.subCount[(node << 1) | 1] > 0) {
      this.queryNode((node << 1) | 1, mid + 1, r, ql, qr, cb);
    }
  }
}

export function findEdgeIntersections(edges: EdgeGeom[]): Crossing[] {
  const crossings: Crossing[] = [];
  const indexed: IndexedEdge[] = [];
  for (const [i, edge] of edges.entries()) {
    const entry = buildIndexedEdge(edge, i);
    if (entry) {
      indexed.push(entry);
    }
  }
  if (indexed.length < 2) {
    return crossings;
  }

  // 2D Y-sweep paired with a coordinate-compressed X interval segment tree so
  // disjoint edge bounding boxes are pruned in strict O(E log E + K log E) time
  // in BOTH vertically stacked TD pipelines and horizontally laid out LR graphs,
  // then sorted by (origIndexA, origIndexB) to preserve exact emission order.
  const halfEps = ENDPOINT_EPSILON * 0.5;
  interface EdgeYSweepEvent {
    y: number;
    kind: 0 | 1; // 0 = start, 1 = end (starts before ends at identical Y)
    idx: number;
  }
  const events: EdgeYSweepEvent[] = [];
  const rawXs: number[] = [];
  for (const [idx, item] of indexed.entries()) {
    const x1 = item.minX - halfEps;
    const x2 = item.maxX + halfEps;
    const y1 = item.minY - halfEps;
    const y2 = item.maxY + halfEps;
    if (
      !Number.isFinite(x1) ||
      !Number.isFinite(x2) ||
      !Number.isFinite(y1) ||
      !Number.isFinite(y2)
    ) {
      continue;
    }
    rawXs.push(x1, x2);
    events.push({ y: y1, kind: 0, idx }, { y: y2, kind: 1, idx });
  }
  if (events.length < 4) {
    return crossings;
  }

  rawXs.sort((a, b) => a - b);
  const xToIdx = new Map<number, number>();
  let coordCount = 0;
  for (const x of rawXs) {
    if (!xToIdx.has(x)) {
      xToIdx.set(x, coordCount++);
    }
  }

  const xL = new Int32Array(indexed.length);
  const xR = new Int32Array(indexed.length);
  for (const [idx, item] of indexed.entries()) {
    const l = xToIdx.get(item.minX - halfEps);
    const r = xToIdx.get(item.maxX + halfEps);
    if (l !== undefined && r !== undefined) {
      xL[idx] = l;
      xR[idx] = r;
    }
  }

  events.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.kind - b.kind));

  const edgeTree = new EdgeIntervalSegTree(coordCount, indexed.length);
  const candidatePairs: [IndexedEdge, IndexedEdge][] = [];

  for (const ev of events) {
    const idx = ev.idx;
    const ql = xL[idx];
    const qr = xR[idx];
    if (ev.kind === 0) {
      const itemA = indexed[idx];
      edgeTree.query(ql, qr, (otherIdx) => {
        const itemB = indexed[otherIdx];
        if (itemA.origIndex < itemB.origIndex) {
          candidatePairs.push([itemA, itemB]);
        } else {
          candidatePairs.push([itemB, itemA]);
        }
      });
      edgeTree.add(idx, ql, qr);
    } else {
      edgeTree.remove(idx, ql, qr);
    }
  }

  candidatePairs.sort((p1, p2) =>
    p1[0].origIndex !== p2[0].origIndex
      ? p1[0].origIndex - p2[0].origIndex
      : p1[1].origIndex - p2[1].origIndex
  );

  for (const [entryA, entryB] of candidatePairs) {
    const edgeA = entryA.edge;
    const edgeB = entryB.edge;
    const segmentsA = entryA.segments;
    const segmentsB = entryB.segments;

    for (const [si, segA] of segmentsA.entries()) {
      for (const [sj, segB] of segmentsB.entries()) {
        if (
          segA.maxX + ENDPOINT_EPSILON < segB.minX ||
          segB.maxX + ENDPOINT_EPSILON < segA.minX ||
          segA.maxY + ENDPOINT_EPSILON < segB.minY ||
          segB.maxY + ENDPOINT_EPSILON < segA.minY
        ) {
          continue;
        }
        const hit = segmentIntersection(segA.a, segA.b, segB.a, segB.b);
        if (!hit) {
          continue;
        }

        // Either edge rounding a bend here means the polyline is not where
        // the stroke is, so there is nothing trustworthy to hop over.
        if (
          crossingSitsInRoundedCorner(edgeA, si, hit.tA) ||
          crossingSitsInRoundedCorner(edgeB, sj, hit.tB)
        ) {
          continue;
        }

        // Orthogonal-orientation rule: when one segment is horizontal-
        // dominant and the other vertical-dominant, the HORIZONTAL one
        // gets the jump (classic line-hop convention — arcs arch upward
        // over the vertical line beneath). Falls back to later-index-wins
        // when both segments share an orientation.
        const aHoriz = isHorizontalSeg(segA);
        const bHoriz = isHorizontalSeg(segB);
        const orthogonalPair = aHoriz !== bHoriz;
        const jumpOnA = orthogonalPair ? aHoriz : false;

        if (jumpOnA) {
          crossings.push({
            jumpEdgeId: edgeA.id,
            otherEdgeId: edgeB.id,
            segIndex: si,
            t: hit.tA,
            point: hit.point,
          });
        } else {
          crossings.push({
            jumpEdgeId: edgeB.id,
            otherEdgeId: edgeA.id,
            segIndex: sj,
            t: hit.tB,
            point: hit.point,
          });
        }
      }
    }
  }

  return crossings;
}

function fmt(n: number): string {
  // Strip trailing zeros so "5.00" → "5"; keep up to 3 decimals otherwise.
  const rounded = Math.round(n * 1000) / 1000;
  return Number.isInteger(rounded) ? `${rounded}` : `${rounded}`;
}

function pointToString(p: Point): string {
  return `${fmt(p.x)},${fmt(p.y)}`;
}

/**
 * Determines the SVG arc sweep flag so the jump bumps in the conventional
 * direction: horizontal segments bump up (smaller y in SVG), vertical segments
 * bump right (larger x).
 */
function getArcSweepFlag(seg: Segment): 0 | 1 {
  const dx = seg.b.x - seg.a.x;
  const dy = seg.b.y - seg.a.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    // Horizontal-dominant: bump up (smaller y in SVG's y-down frame).
    // Going +x → sweep=1 sweeps through increasing angle 180°→270°→0°,
    //   which passes through (mid, y-r) = up.
    // Going -x → sweep=0 (reverse direction) also lands the bump above.
    return dx >= 0 ? 1 : 0;
  }
  // Vertical-dominant: bump right (positive x).
  // Going +y → sweep=1; going -y → sweep=0.
  return dy >= 0 ? 1 : 0;
}

interface JumpOnSegment {
  t: number;
  point: Point;
  /** Distance from segment start along the segment direction. */
  d: number;
  /** Effective radius after boundary + adjacency clamping. */
  r: number;
}

/**
 * Shifts the first/last point inward along the edge direction by the amount
 * required for their arrow markers, matching `applyMarkerOffsetsToPoints` in
 * edges.js so the rewritten path ends exactly where the original did.
 */
function applyMarkerOffsets(points: Point[], edge: EdgeGeom): Point[] {
  if (points.length < 2) {
    return points.map((p) => ({ ...p }));
  }
  const out = points.map((p) => ({ ...p }));
  const startOff =
    edge.arrowTypeStart && markerOffsets[edge.arrowTypeStart as keyof typeof markerOffsets];
  if (startOff) {
    const a = points[0];
    const b = points[1];
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    out[0].x = a.x + startOff * Math.cos(ang);
    out[0].y = a.y + startOff * Math.sin(ang);
  }
  const endOff =
    edge.arrowTypeEnd && markerOffsets[edge.arrowTypeEnd as keyof typeof markerOffsets];
  if (endOff) {
    const n = points.length;
    const a = points[n - 2];
    const b = points[n - 1];
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    out[n - 1].x = b.x - endOff * Math.cos(ang);
    out[n - 1].y = b.y - endOff * Math.sin(ang);
  }
  return out;
}

/**
 * Emits the arc or gap command for a crossing, in the segment's direction.
 * Returns the part strings; caller inserts them in order.
 */
function emitJump(
  jump: JumpOnSegment,
  ux: number,
  uy: number,
  sweep: 0 | 1,
  style: 'arc' | 'gap'
): string[] {
  const cx = jump.point.x;
  const cy = jump.point.y;
  const pre = { x: cx - ux * jump.r, y: cy - uy * jump.r };
  const post = { x: cx + ux * jump.r, y: cy + uy * jump.r };
  const out = [`L${pointToString(pre)}`];
  if (style === 'arc') {
    out.push(`A${fmt(jump.r)},${fmt(jump.r)} 0 0 ${sweep} ${pointToString(post)}`);
  } else {
    out.push(`M${pointToString(post)}`);
  }
  return out;
}

/**
 * Mirrors the corner-rounding logic of `generateRoundedPath` in edges.js:
 * given a bend at `curr` between segments `prev→curr` and `curr→next`,
 * computes (startX, startY) just before curr on the incoming segment and
 * (endX, endY) just after curr on the outgoing segment, plus the Q control
 * point (which is curr itself). Returns `null` if the angle is degenerate
 * and the caller should just emit a straight `L curr`.
 */
interface RoundedCorner {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  ctrlX: number;
  ctrlY: number;
  /** How much the start of the rounded corner eats into the incoming segment. */
  cutLen: number;
}
function computeRoundedCorner(
  prev: Point,
  curr: Point,
  next: Point,
  radius: number
): RoundedCorner | null {
  const dx1 = curr.x - prev.x;
  const dy1 = curr.y - prev.y;
  const dx2 = next.x - curr.x;
  const dy2 = next.y - curr.y;
  const len1 = Math.hypot(dx1, dy1);
  const len2 = Math.hypot(dx2, dy2);
  if (len1 < CORNER_EPSILON || len2 < CORNER_EPSILON) {
    return null;
  }
  const nx1 = dx1 / len1;
  const ny1 = dy1 / len1;
  const nx2 = dx2 / len2;
  const ny2 = dy2 / len2;
  const dot = nx1 * nx2 + ny1 * ny2;
  const clamped = Math.max(-1, Math.min(1, dot));
  const angle = Math.acos(clamped);
  if (angle < CORNER_EPSILON || Math.abs(Math.PI - angle) < CORNER_EPSILON) {
    return null;
  }
  const cutLen = Math.min(radius / Math.sin(angle / 2), len1 / 2, len2 / 2);
  return {
    startX: curr.x - nx1 * cutLen,
    startY: curr.y - ny1 * cutLen,
    endX: curr.x + nx2 * cutLen,
    endY: curr.y + ny2 * cutLen,
    ctrlX: curr.x,
    ctrlY: curr.y,
    cutLen,
  };
}

interface SegmentGap {
  dStart: number;
  dEnd: number;
}

function mergeSegmentGaps(gaps: SegmentGap[]): SegmentGap[] {
  if (gaps.length <= 1) {
    return gaps;
  }
  gaps.sort((a, b) => a.dStart - b.dStart);
  const merged: SegmentGap[] = [gaps[0]];
  for (let i = 1; i < gaps.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = gaps[i];
    if (cur.dStart <= prev.dEnd + 1e-3) {
      if (cur.dEnd > prev.dEnd) {
        prev.dEnd = cur.dEnd;
      }
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

function rewriteEdgePath(
  edge: EdgeGeom,
  jumps: Crossing[],
  config: LineJumpConfig,
  gapBoxes?: readonly GapBox[]
): string {
  const rawPoints = edge.points;
  if (rawPoints.length < 2) {
    return '';
  }

  // Match edges.js: shift the first/last point inward so arrow markers line up.
  const points = applyMarkerOffsets(rawPoints, edge);
  const rounded = edge.curve === 'rounded';
  // A hop replaces the rendered path, so it must use the renderer's exact corner contract.
  const cornerRadius = resolveEdgeCornerRadius(edge.cornerRadius);
  const hasStartMarker = Boolean(edge.arrowTypeStart && edge.arrowTypeStart !== 'none');
  const hasEndMarker = Boolean(edge.arrowTypeEnd && edge.arrowTypeEnd !== 'none');

  // Jumps are indexed into the ORIGINAL (un-offset) segment list. For mid-
  // segments (i > 0 and i < n-2) the offsets don't change anything, and for
  // the first/last segment the shift is tiny compared to jump radius so
  // reusing the same (segIndex, t) is fine.
  const segments = buildSegmentList(points);
  const bySeg = new Map<number, JumpOnSegment[]>();
  for (const j of jumps) {
    const seg = segments[j.segIndex];
    if (!seg) {
      continue;
    }
    const segLen = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y);
    const list = bySeg.get(j.segIndex) ?? [];
    list.push({
      t: j.t,
      point: j.point,
      d: j.t * segLen,
      r: config.jumpRadius,
    });
    bySeg.set(j.segIndex, list);
  }

  const parts: string[] = [`M${pointToString(points[0])}`];
  // Running cursor along the current segment measured from seg.a.
  // Consumed at the front by the previous corner's cutLen (for rounded) and
  // after that by mid-segment jumps and title-clearance gaps.
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const segLen = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y);
    const ux = segLen === 0 ? 0 : (seg.b.x - seg.a.x) / segLen;
    const uy = segLen === 0 ? 0 : (seg.b.y - seg.a.y) / segLen;
    const sweep = getArcSweepFlag(seg);

    // How much of the front of this segment was consumed by the previous
    // corner's Q end-point (endX,endY). Default 0.
    let segStartConsumed = 0;
    if (rounded && i > 0) {
      const corner = computeRoundedCorner(
        points[i - 1],
        points[i],
        points[i + 1] ?? points[i],
        cornerRadius
      );
      if (corner) {
        segStartConsumed = corner.cutLen;
      }
    }

    // Rounded: if there's a next corner ahead, we stop short of it by cutLen.
    let segEndStop = segLen;
    let upcomingCorner: RoundedCorner | null = null;
    if (rounded && i < segments.length - 1) {
      upcomingCorner = computeRoundedCorner(
        points[i],
        points[i + 1],
        points[i + 2] ?? points[i + 1],
        cornerRadius
      );
      if (upcomingCorner) {
        segEndStop = segLen - upcomingCorner.cutLen;
      }
    }

    // Compute any title-clearance gap intervals intersecting this segment.
    const rawSegGaps: SegmentGap[] = [];
    if (gapBoxes && gapBoxes.length > 0 && segLen > CORNER_EPSILON) {
      const minGapStart =
        i === 0 && hasStartMarker ? Math.max(segStartConsumed, MIN_MARKER_STUB) : segStartConsumed;
      const maxGapEnd =
        i === segments.length - 1 && hasEndMarker
          ? Math.min(segEndStop, segLen - MIN_MARKER_STUB)
          : segEndStop;
      if (maxGapEnd > minGapStart + 1e-3) {
        for (const box of gapBoxes) {
          const clip = clipSegmentToBox(seg.a, seg.b, box);
          if (!clip) {
            continue;
          }
          const dStart = Math.max(minGapStart, clip[0] * segLen);
          const dEnd = Math.min(maxGapEnd, clip[1] * segLen);
          if (dEnd > dStart + 1e-3) {
            rawSegGaps.push({ dStart, dEnd });
          }
        }
      }
    }
    const segGaps = mergeSegmentGaps(rawSegGaps);

    // Clamp each jump to the room between the bends at either end of the
    // segment, then drop the ones with too little room to be worth drawing.
    // Dropping happens BEFORE the adjacency pass below so that a hop being
    // squeezed out by a corner does not also shrink its neighbours.
    const minUsefulRadius = config.jumpRadius * MIN_USEFUL_RADIUS_RATIO;
    const segJumps = [...(bySeg.get(i) ?? [])]
      .sort((a, b) => a.t - b.t)
      .filter((j) => {
        const room = Math.min(j.d - segStartConsumed, segEndStop - j.d) - CORNER_JUMP_CLEARANCE;
        j.r = Math.min(j.r, room);
        return j.r >= minUsefulRadius;
      });
    for (let k = 0; k < segJumps.length - 1; k++) {
      const gap = segJumps[k + 1].d - segJumps[k].d;
      if (segJumps[k].r + segJumps[k + 1].r > gap) {
        const half = gap / 2;
        segJumps[k].r = Math.min(segJumps[k].r, half);
        segJumps[k + 1].r = Math.min(segJumps[k + 1].r, half);
      }
    }

    const activeJumps = segJumps.filter((j) => {
      if (j.r < minUsefulRadius) {
        return false;
      }
      // Drop any line hop that would land inside an erased title-clearance gap.
      for (const g of segGaps) {
        if (j.d + j.r >= g.dStart - 1e-3 && j.d - j.r <= g.dEnd + 1e-3) {
          return false;
        }
      }
      return true;
    });

    type SegEvent =
      | { kind: 'jump'; orderD: number; jump: JumpOnSegment }
      | { kind: 'gap'; orderD: number; gap: SegmentGap };

    const segEvents: SegEvent[] = [];
    for (const jump of activeJumps) {
      segEvents.push({ kind: 'jump', orderD: jump.d - jump.r, jump });
    }
    for (const gap of segGaps) {
      segEvents.push({ kind: 'gap', orderD: gap.dStart, gap });
    }
    if (segEvents.length > 1) {
      segEvents.sort((a, b) => a.orderD - b.orderD);
    }

    let cursor = segStartConsumed;
    for (const ev of segEvents) {
      if (ev.kind === 'jump') {
        parts.push(...emitJump(ev.jump, ux, uy, sweep, config.jumpStyle));
        cursor = ev.jump.d + ev.jump.r;
      } else {
        const startD = Math.max(ev.gap.dStart, cursor);
        if (ev.gap.dEnd <= startD + 1e-3) {
          continue;
        }
        if (startD > cursor + 1e-4) {
          const pre = { x: seg.a.x + ux * startD, y: seg.a.y + uy * startD };
          parts.push(`L${pointToString(pre)}`);
        }
        const post = { x: seg.a.x + ux * ev.gap.dEnd, y: seg.a.y + uy * ev.gap.dEnd };
        pushMove(parts, post);
        cursor = ev.gap.dEnd;
      }
    }

    // End of segment: either a straight L to seg.b (last segment or linear),
    // or a Q-corner into seg.b's neighborhood (rounded, middle). If the bend
    // vertex itself sits inside a title gap box, skip the Q curve so no
    // disconnected corner arc is stranded over the title glyphs.
    if (rounded && upcomingCorner) {
      if (segEndStop > cursor + 1e-4) {
        parts.push(`L${fmt(upcomingCorner.startX)},${fmt(upcomingCorner.startY)}`);
      }
      const cornerMidX =
        0.25 * upcomingCorner.startX + 0.5 * upcomingCorner.ctrlX + 0.25 * upcomingCorner.endX;
      const cornerMidY =
        0.25 * upcomingCorner.startY + 0.5 * upcomingCorner.ctrlY + 0.25 * upcomingCorner.endY;
      const cornerCoveredByGap = Boolean(
        gapBoxes?.some(
          (box) =>
            pointInGapBox(upcomingCorner.ctrlX, upcomingCorner.ctrlY, box) ||
            pointInGapBox(cornerMidX, cornerMidY, box) ||
            pointInGapBox(upcomingCorner.startX, upcomingCorner.startY, box) ||
            pointInGapBox(upcomingCorner.endX, upcomingCorner.endY, box)
        )
      );
      if (cornerCoveredByGap) {
        pushMove(parts, { x: upcomingCorner.endX, y: upcomingCorner.endY });
      } else {
        parts.push(
          `Q${fmt(upcomingCorner.ctrlX)},${fmt(upcomingCorner.ctrlY)} ${fmt(upcomingCorner.endX)},${fmt(upcomingCorner.endY)}`
        );
      }
    } else if (segLen > cursor + 1e-4 || segEvents.length === 0) {
      parts.push(`L${pointToString(seg.b)}`);
    }
  }

  // Drop any dangling trailing M command when a gap reached the end of an unmarked path.
  while (parts.length > 1 && parts[parts.length - 1].startsWith('M')) {
    parts.pop();
  }

  return parts.join(' ');
}

function plainPath(points: Point[]): string {
  if (points.length === 0) {
    return '';
  }
  const parts = [`M${pointToString(points[0])}`];
  for (let i = 1; i < points.length; i++) {
    parts.push(`L${pointToString(points[i])}`);
  }
  return parts.join(' ');
}

export function processEdgesWithJumps(
  edges: EdgeGeom[],
  config: LineJumpConfig
): Map<string, string> {
  const result = new Map<string, string>();

  if (!config.enabled) {
    for (const edge of edges) {
      result.set(edge.id, plainPath(edge.points));
    }
    return result;
  }

  const crossings = findEdgeIntersections(edges);
  const jumpsByEdge = new Map<string, Crossing[]>();
  for (const c of crossings) {
    const list = jumpsByEdge.get(c.jumpEdgeId) ?? [];
    list.push(c);
    jumpsByEdge.set(c.jumpEdgeId, list);
  }

  for (const edge of edges) {
    const jumps = jumpsByEdge.get(edge.id);
    if (!jumps || jumps.length === 0) {
      result.set(edge.id, plainPath(edge.points));
    } else {
      result.set(edge.id, rewriteEdgePath(edge, jumps, config));
    }
  }

  return result;
}

/**
 * Returns true iff the SVG path `d` is a straight-line path — only `M`/`L`/`m`/`l`
 * move/line commands plus their numeric coordinates (digits, sign, decimal point,
 * scientific-notation `e`, and `,`/space separators). Curved paths are skipped by
 * the caller.
 */
export function isStraightPath(d: string): boolean {
  return /^[\d\s+,.LMelm-]*$/.test(d);
}

/**
 * Returns true iff the named curve produces orthogonal-friendly segments that
 * can be safely re-emitted with line jumps. Includes `'rounded'` even though
 * its rendered `d` contains `Q` corner-rounding commands — when an edge with
 * a jump is rewritten the corner rounding is dropped in exchange for visible
 * arc hops at crossings, which is the desired trade-off.
 */
export function curveSupportsLineHops(curve: string | undefined): boolean {
  if (!curve) {
    return true;
  }
  return (
    curve === 'linear' ||
    curve === 'rounded' ||
    curve === 'step' ||
    curve === 'stepBefore' ||
    curve === 'stepAfter'
  );
}

/**
 * Decodes the `data-points` attribute set by edges.js at render time. This
 * gives us the exact point list edges.js used to emit the rendered path —
 * i.e. after node-boundary `intersect()` clipping and any orthogonalization,
 * but BEFORE `applyMarkerOffsetsToPoints`. Using these points guarantees the
 * rewrite's endpoints match the original rendered endpoints.
 */
function decodeDataPoints(raw: string | null): Point[] | null {
  if (!raw) {
    return null;
  }
  try {
    const json = typeof atob === 'function' ? atob(raw) : Buffer.from(raw, 'base64').toString();
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) {
      return null;
    }
    const pts: Point[] = [];
    for (const p of parsed) {
      if (p && typeof p.x === 'number' && typeof p.y === 'number') {
        pts.push({ x: p.x, y: p.y });
      }
    }
    return pts.length >= 2 ? pts : null;
  } catch {
    return null;
  }
}

/**
 * Reads each rendered edge's actual path points from `data-points` (falling back
 * to layout points) and returns both the rendered geometry list and a safe
 * `data-id -> pathElement` lookup map (no selector interpolation / CSS.escape).
 */
export function resolveRenderedEdges(
  edgePathsGroup: D3Selection<SVGGElement>,
  edges: EdgeGeom[]
): { renderedEdges: EdgeGeom[]; pathByDataId: Map<string, Element> } {
  const pathByDataId = new Map<string, Element>();
  const renderedEdges: EdgeGeom[] = [];
  const groupNode = edgePathsGroup.node();
  if (!groupNode) {
    return { renderedEdges, pathByDataId };
  }

  for (const el of groupNode.querySelectorAll('path[data-id]')) {
    const id = el.getAttribute('data-id');
    if (id !== null && !pathByDataId.has(id)) {
      pathByDataId.set(id, el);
    }
  }

  for (const e of edges) {
    const pathEl = pathByDataId.get(e.id);
    if (!pathEl) {
      continue;
    }
    const decoded = decodeDataPoints(pathEl.getAttribute('data-points'));
    const points = decoded ?? e.points;
    renderedEdges.push({ ...e, points });
  }

  return { renderedEdges, pathByDataId };
}

/**
 * Patches the rendered SVG paths in `edgePathsGroup` for any edges that
 * cross or have explicit clearance gap boxes (e.g. subgraph titles). The true
 * geometry is read from each path's `data-points` attribute (written by edges.js
 * at render time) so the rewrite's endpoints match exactly what was originally
 * rendered. Edges whose curve is a true smoothing curve (`basis`, `monotoneX`, …)
 * are skipped.
 */
export function applyLineJumpsToSvg(
  edgePathsGroup: D3Selection<SVGGElement>,
  edges: EdgeGeom[],
  config: LineJumpConfig,
  gapBoxesByEdge?: ReadonlyMap<string, readonly GapBox[]>,
  preResolved?: { renderedEdges: EdgeGeom[]; pathByDataId: Map<string, Element> }
): void {
  const hasGaps = Boolean(gapBoxesByEdge && gapBoxesByEdge.size > 0);
  if (!config.enabled && !hasGaps) {
    return;
  }

  const { renderedEdges, pathByDataId } =
    preResolved ?? resolveRenderedEdges(edgePathsGroup, edges);
  if (renderedEdges.length === 0) {
    return;
  }

  // Build a metadata lookup so per-edge properties (curve, arrow types)
  // survive the DOM round-trip.
  const edgeMeta = new Map<string, EdgeGeom>();
  for (const e of edges) {
    edgeMeta.set(e.id, e);
  }

  const jumpsByEdge = new Map<string, Crossing[]>();
  if (config.enabled) {
    const crossings = findEdgeIntersections(renderedEdges);
    for (const c of crossings) {
      const list = jumpsByEdge.get(c.jumpEdgeId) ?? [];
      list.push(c);
      jumpsByEdge.set(c.jumpEdgeId, list);
    }
  }
  if (jumpsByEdge.size === 0 && !hasGaps) {
    return;
  }

  interface PendingNeoDashUpdate {
    pathEl: SVGPathElement;
    originalStyle: string;
    neoDashSpec: NeoStrokeDashSpec;
  }
  const pendingNeoDashUpdates: PendingNeoDashUpdate[] = [];

  // Phase 1 (write-only): rewrite all edge `d` attributes first without triggering
  // interleaved SVG layout flushes via `getTotalLength()`.
  for (const renderedEdge of renderedEdges) {
    const jumps = jumpsByEdge.get(renderedEdge.id) ?? [];
    const gapBoxes = gapBoxesByEdge?.get(renderedEdge.id);
    if (jumps.length === 0 && (!gapBoxes || gapBoxes.length === 0)) {
      continue;
    }
    const meta = edgeMeta.get(renderedEdge.id);
    const curveHint = meta?.curve;
    if (curveHint !== undefined && !curveSupportsLineHops(curveHint)) {
      continue;
    }

    const pathEl = pathByDataId.get(renderedEdge.id);
    if (!pathEl) {
      continue;
    }

    if (curveHint === undefined) {
      const currentD = pathEl.getAttribute('d') ?? '';
      if (!isStraightPath(currentD)) {
        continue;
      }
    }

    // Read the ORIGINAL stroke-dasharray before rewriting so we can
    // recompute it against the new total length. The `neo` look emits:
    //   solid:  stroke-dasharray: 0 <oValueS> <len - oValueS - oValueE> <oValueE>;
    //   dashed: stroke-dasharray: 0 <oValueS> <dash> <gap> ... <dash> <gap> <oValueE>;
    // which hides the first oValueS and last oValueE pixels of the stroke
    // so it does not poke into the arrow marker body. Parse the full
    // property value so dashed/dotted neo strokes are never flattened into solid.
    const originalStyle = pathEl.getAttribute('style') ?? '';
    const neoDashSpec = parseNeoStrokeDasharray(originalStyle);

    const newD = rewriteEdgePath(renderedEdge, jumps, config, gapBoxes);
    pathEl.setAttribute('d', newD);

    if (neoDashSpec && typeof (pathEl as SVGPathElement).getTotalLength === 'function') {
      pendingNeoDashUpdates.push({
        pathEl: pathEl as SVGPathElement,
        originalStyle,
        neoDashSpec,
      });
    }
  }

  // Phase 2 (read-only): batch all `getTotalLength()` reads into a single layout pass.
  const measuredLengths = pendingNeoDashUpdates.map((entry) => entry.pathEl.getTotalLength());

  // Phase 3 (write-only): apply all recomputed `neo` `stroke-dasharray` styles.
  for (const [idx, entry] of pendingNeoDashUpdates.entries()) {
    const newLen = measuredLengths[idx];
    if (Number.isFinite(newLen) && newLen >= 0) {
      const newDasharray = formatNeoStrokeDasharray(entry.neoDashSpec, newLen);
      const cleaned = entry.originalStyle
        .replace(/stroke-dasharray\s*:[^;]*;?/g, `stroke-dasharray: ${newDasharray};`)
        .replace(/;\s*;+/g, ';');
      entry.pathEl.setAttribute('style', cleaned);
    }
  }
}

interface NeoStrokeDashSpec {
  kind: 'solid' | 'dashed';
  oValueS: number;
  oValueE: number;
  dashLen: number;
  gapLen: number;
}

const NUMERIC_TOKEN_RE = /^\d+(?:\.\d+)?$/;

function parseNeoStrokeDasharray(styleAttr: string): NeoStrokeDashSpec | null {
  const match = /stroke-dasharray\s*:\s*([^;]+)/.exec(styleAttr);
  if (!match) {
    return null;
  }
  const tokens = match[1].trim().split(/\s+/);
  // Solid neo:  "0 <oValueS> <onLen> <oValueE>" (4 tokens)
  // Dashed neo: "0 <oValueS> (<dash> <gap>)*k <oValueE>" (3 + 2k tokens, odd >= 5)
  const isSolidLen = tokens.length === 4;
  const isDashedLen = tokens.length >= 5 && tokens.length % 2 === 1;
  if (!isSolidLen && !isDashedLen) {
    return null;
  }
  for (const tok of tokens) {
    if (!NUMERIC_TOKEN_RE.test(tok)) {
      return null;
    }
  }
  const values = tokens.map(Number);
  if (values[0] !== 0) {
    return null;
  }
  const oValueS = values[1];
  const oValueE = values[values.length - 1];
  if (isSolidLen) {
    return { kind: 'solid', oValueS, oValueE, dashLen: 0, gapLen: 0 };
  }
  const dashLen = values[2];
  const gapLen = values[3];
  if (dashLen <= 0 || gapLen <= 0) {
    return null;
  }
  for (let k = 2; k < values.length - 2; k += 2) {
    if (values[k] !== dashLen || values[k + 1] !== gapLen) {
      return null;
    }
  }
  return { kind: 'dashed', oValueS, oValueE, dashLen, gapLen };
}

function formatNeoStrokeDasharray(spec: NeoStrokeDashSpec, newLen: number): string {
  const middleLen = Math.max(0, newLen - spec.oValueS - spec.oValueE);
  if (spec.kind === 'solid') {
    return `0 ${spec.oValueS} ${middleLen} ${spec.oValueE}`;
  }
  const pairLen = spec.dashLen + spec.gapLen;
  const pairs = Math.max(0, Math.floor(middleLen / pairLen));
  if (pairs === 0) {
    return `0 ${spec.oValueS} ${spec.oValueE}`;
  }
  const middle = Array<string>(pairs).fill(`${spec.dashLen} ${spec.gapLen}`).join(' ');
  return `0 ${spec.oValueS} ${middle} ${spec.oValueE}`;
}
