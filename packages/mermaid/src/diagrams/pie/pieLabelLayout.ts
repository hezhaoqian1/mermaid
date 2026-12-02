export interface PieSliceLabelInput {
  startAngle: number;
  endAngle: number;
  defaultX: number;
  defaultY: number;
  /** Local SVG getBBox() offsets relative to the text element's origin. */
  bboxX: number;
  bboxY: number;
  labelW: number;
  labelH: number;
}

export interface PieSliceLeaderPoint {
  x: number;
  y: number;
}

export interface PieRectBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PieSliceLabelPlacement {
  x: number;
  y: number;
  moved: boolean;
  textAnchor?: 'start' | 'end';
  leaderPoints?: readonly [PieSliceLeaderPoint, PieSliceLeaderPoint, PieSliceLeaderPoint];
  calloutBox?: PieRectBox;
}

export interface PieSliceLayoutResult {
  placements: PieSliceLabelPlacement[];
  anyMoved: boolean;
  calloutBounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

const TWO_PI = Math.PI * 2;
const SLICE_COLLISION_HALF_PAD = 1;
const CALLOUT_RADIAL_LEN = 14;
const CALLOUT_RIM_CLEARANCE = 12;
const CALLOUT_KNEE_OFFSET = 10;
const CALLOUT_SHELF_LEN = 10;
const CALLOUT_TEXT_GAP = 4;
const CALLOUT_VERTICAL_GAP = 5;
const MIN_CENTER_CORRIDOR_X = 4;

interface SideCalloutItem {
  index: number;
  midAngle: number;
  sinA: number;
  cosA: number;
  labelW: number;
  labelH: number;
  slotH: number;
  idealY: number;
  y: number;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function normalizeAngle(rad: number): number {
  const m = rad % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

/**
 * Coordinate-compressed 1D interval segment tree supporting O(log M) add/remove
 * and O(log M) boolean overlap queries (`hasOverlap`) with zero per-node Sets.
 */
class YOverlapSegTree {
  private readonly n: number;
  private readonly coverCount: Int32Array;
  private readonly subCount: Int32Array;

  constructor(coordCount: number) {
    this.n = coordCount;
    const size = Math.max(1, coordCount * 4);
    this.coverCount = new Int32Array(size);
    this.subCount = new Int32Array(size);
  }

  add(ql: number, qr: number): void {
    if (this.n === 0 || ql > qr) {
      return;
    }
    this.update(1, 0, this.n - 1, ql, qr, 1);
  }

  remove(ql: number, qr: number): void {
    if (this.n === 0 || ql > qr) {
      return;
    }
    this.update(1, 0, this.n - 1, ql, qr, -1);
  }

  hasOverlap(ql: number, qr: number): boolean {
    if (this.n === 0 || ql > qr || this.subCount[1] === 0) {
      return false;
    }
    return this.queryNode(1, 0, this.n - 1, ql, qr);
  }

  private update(
    node: number,
    l: number,
    r: number,
    ql: number,
    qr: number,
    delta: number
  ): number {
    if (ql <= l && r <= qr) {
      this.coverCount[node] += delta;
      this.subCount[node] += delta;
      return delta;
    }
    const mid = (l + r) >> 1;
    let totalDelta = 0;
    if (ql <= mid) {
      totalDelta += this.update(node << 1, l, mid, ql, qr, delta);
    }
    if (qr > mid) {
      totalDelta += this.update((node << 1) | 1, mid + 1, r, ql, qr, delta);
    }
    this.subCount[node] += totalDelta;
    return totalDelta;
  }

  private queryNode(node: number, l: number, r: number, ql: number, qr: number): boolean {
    if (this.subCount[node] === 0) {
      return false;
    }
    if (this.coverCount[node] > 0 || (ql <= l && r <= qr)) {
      return true;
    }
    const mid = (l + r) >> 1;
    if (ql <= mid && this.queryNode(node << 1, l, mid, ql, qr)) {
      return true;
    }
    if (qr > mid && this.queryNode((node << 1) | 1, mid + 1, r, ql, qr)) {
      return true;
    }
    return false;
  }
}

/**
 * Coordinate-compressed 1D interval segment tree storing active non-colliding item IDs.
 * Every reported item is immediately removed by the caller, so amortized cost across
 * all N rectangles is strictly O(N log N) even when all N rectangles are coincident.
 */
class YIdSegTree {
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

  collectOverlaps(ql: number, qr: number, out: number[]): void {
    out.length = 0;
    if (this.n === 0 || ql > qr || this.subCount[1] === 0) {
      return;
    }
    this.stamp++;
    if (this.stamp >= 0x7fffffff) {
      this.seenStamp.fill(0);
      this.stamp = 1;
    }
    this.queryNode(1, 0, this.n - 1, ql, qr, out);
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
    out: number[]
  ): void {
    if (this.subCount[node] === 0) {
      return;
    }
    const bucket = this.cover[node];
    if (bucket) {
      for (const id of bucket) {
        if (this.seenStamp[id] !== this.stamp) {
          this.seenStamp[id] = this.stamp;
          out.push(id);
        }
      }
    }
    if (l === r) {
      return;
    }
    const mid = (l + r) >> 1;
    if (ql <= mid && this.subCount[node << 1] > 0) {
      this.queryNode(node << 1, l, mid, ql, qr, out);
    }
    if (qr > mid && this.subCount[(node << 1) | 1] > 0) {
      this.queryNode((node << 1) | 1, mid + 1, r, ql, qr, out);
    }
  }
}

/**
 * Exact 2D rectangle collision marker in strict O(N log N) worst-case time
 * (even when all N rectangles are identical/coincident): marks every index `i`
 * whose padded bounding box intersects at least one other index `j !== i`.
 */
function findCollidingBoxIndices(boxes: readonly (PieRectBox | null)[]): boolean[] {
  const n = boxes.length;
  const colliding: boolean[] = Array.from({ length: n }, () => false);

  interface XEvent {
    x: number;
    kind: 0 | 1; // 0 = start, 1 = end
    idx: number;
  }

  const events: XEvent[] = [];
  const rawYs: number[] = [];
  for (let i = 0; i < n; i++) {
    const b = boxes[i];
    if (!b) {
      continue;
    }
    events.push({ x: b.x1, kind: 0, idx: i });
    events.push({ x: b.x2, kind: 1, idx: i });
    rawYs.push(b.y1, b.y2);
  }
  if (events.length <= 2) {
    return colliding;
  }

  rawYs.sort((a, b) => a - b);
  const yToIdx = new Map<number, number>();
  let coordCount = 0;
  for (const y of rawYs) {
    if (!yToIdx.has(y)) {
      yToIdx.set(y, coordCount++);
    }
  }

  const yL = new Int32Array(n);
  const yR = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const b = boxes[i];
    if (b) {
      yL[i] = yToIdx.get(b.y1)!;
      yR[i] = yToIdx.get(b.y2)!;
    }
  }

  events.sort((a, b) => (a.x !== b.x ? a.x - b.x : a.kind - b.kind));

  const cleanTree = new YIdSegTree(coordCount, n);
  const collidedTree = new YOverlapSegTree(coordCount);
  const inCollided = new Uint8Array(n);
  const hitBuf: number[] = [];

  for (const ev of events) {
    const i = ev.idx;
    const yl = yL[i];
    const yr = yR[i];
    if (ev.kind === 0) {
      cleanTree.collectOverlaps(yl, yr, hitBuf);
      if (hitBuf.length > 0) {
        colliding[i] = true;
        for (const j of hitBuf) {
          colliding[j] = true;
          cleanTree.remove(j, yL[j], yR[j]);
          collidedTree.add(yL[j], yR[j]);
          inCollided[j] = 1;
        }
      }
      if (!colliding[i] && collidedTree.hasOverlap(yl, yr)) {
        colliding[i] = true;
      }
      if (colliding[i]) {
        collidedTree.add(yl, yr);
        inCollided[i] = 1;
      } else {
        cleanTree.add(i, yl, yr);
      }
    } else if (inCollided[i]) {
      collidedTree.remove(yl, yr);
      inCollided[i] = 0;
    } else {
      cleanTree.remove(i, yl, yr);
    }
  }

  return colliding;
}

/**
 * Detects overlapping pie-slice percentage labels in strict O(N log N) time and
 * relocates ONLY colliding slices to non-overlapping outer-rim callouts with
 * crisp 3-point leader lines.
 *
 * Strict zero-drift fast path: if no two slice labels collide (including all
 * jsdom renders where `labelW === 0` and well-spaced standard pie charts),
 * returns `anyMoved: false` with every slice left at its exact default position.
 */
export function resolvePieSliceLabels(
  slices: readonly PieSliceLabelInput[],
  radius: number
): PieSliceLayoutResult {
  const n = slices.length;
  const placements: PieSliceLabelPlacement[] = slices.map((s) => ({
    x: s.defaultX,
    y: s.defaultY,
    moved: false,
  }));

  if (n <= 1 || !Number.isFinite(radius) || radius <= 0) {
    return { placements, anyMoved: false, calloutBounds: null };
  }

  const paddedBoxes: (PieRectBox | null)[] = slices.map((s) => {
    if (
      !Number.isFinite(s.startAngle) ||
      !Number.isFinite(s.endAngle) ||
      !Number.isFinite(s.defaultX) ||
      !Number.isFinite(s.defaultY) ||
      !Number.isFinite(s.labelW) ||
      !Number.isFinite(s.labelH) ||
      s.labelW <= 0 ||
      s.labelH <= 0
    ) {
      return null;
    }
    const bx = Number.isFinite(s.bboxX) ? s.bboxX : -s.labelW / 2;
    const by = Number.isFinite(s.bboxY) ? s.bboxY : -s.labelH / 2;
    const x1 = s.defaultX + bx - SLICE_COLLISION_HALF_PAD;
    const y1 = s.defaultY + by - SLICE_COLLISION_HALF_PAD;
    const x2 = s.defaultX + bx + s.labelW + SLICE_COLLISION_HALF_PAD;
    const y2 = s.defaultY + by + s.labelH + SLICE_COLLISION_HALF_PAD;
    if (
      !Number.isFinite(x1) ||
      !Number.isFinite(y1) ||
      !Number.isFinite(x2) ||
      !Number.isFinite(y2)
    ) {
      return null;
    }
    return { x1, y1, x2, y2 };
  });

  const colliding = findCollidingBoxIndices(paddedBoxes);
  let hasAnyCollision = false;
  for (let i = 0; i < n; i++) {
    if (colliding[i]) {
      hasAnyCollision = true;
      break;
    }
  }
  if (!hasAnyCollision) {
    return { placements, anyMoved: false, calloutBounds: null };
  }

  const leftItems: SideCalloutItem[] = [];
  const rightItems: SideCalloutItem[] = [];
  const rElbow = radius + CALLOUT_RADIAL_LEN;

  for (let i = 0; i < n; i++) {
    if (!colliding[i]) {
      continue;
    }
    const s = slices[i];
    const rawMid = s.startAngle + (s.endAngle - s.startAngle) / 2;
    if (!Number.isFinite(rawMid)) {
      continue;
    }
    const midAngle = normalizeAngle(rawMid);
    const sinA = Math.sin(midAngle);
    const cosA = Math.cos(midAngle);
    const idealY = -rElbow * cosA;
    if (!Number.isFinite(idealY)) {
      continue;
    }
    const item: SideCalloutItem = {
      index: i,
      midAngle,
      sinA,
      cosA,
      labelW: s.labelW,
      labelH: s.labelH,
      slotH: Math.max(s.labelH, 16) + CALLOUT_VERTICAL_GAP,
      idealY,
      y: idealY,
    };
    if (sinA < -1e-9) {
      leftItems.push(item);
    } else {
      rightItems.push(item);
    }
  }

  // Sort each side strictly top-to-bottom by idealY (-rElbow * cosA) so leader lines never cross.
  // On the right side, wrap angles in [2pi - 1e-8, 2pi) to 0 for tie-breaking so a 12-o'clock
  // slice with tiny negative sinA >= -1e-9 stays at the very top of `upper`.
  const wrapRightAngle = (a: number): number => (a >= TWO_PI - 1e-8 ? 0 : a);
  rightItems.sort((a, b) =>
    a.idealY !== b.idealY
      ? a.idealY - b.idealY
      : wrapRightAngle(a.midAngle) - wrapRightAngle(b.midAngle)
  );
  leftItems.sort((a, b) => (a.idealY !== b.idealY ? a.idealY - b.idealY : b.midAngle - a.midAngle));

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const placeSide = (items: SideCalloutItem[], side: -1 | 1): void => {
    if (items.length === 0) {
      return;
    }
    // Split into upper half (cosA >= 0, pushed upward away from equator)
    // and lower half (cosA < 0, pushed downward away from equator) to preserve
    // radial monotonicity and keep every leader outside the pie rim.
    const upper = items.filter((it) => it.cosA >= 0);
    const lower = items.filter((it) => it.cosA < 0);

    // Ensure clearance across the horizontal equator if both halves have items nearby.
    if (upper.length > 0 && lower.length > 0) {
      const uLast = upper[upper.length - 1];
      const lFirst = lower[0];
      const req = (uLast.slotH + lFirst.slotH) / 2;
      const gap = lFirst.y - uLast.y;
      if (gap < req) {
        const push = (req - gap) / 2;
        uLast.y -= push;
        lFirst.y += push;
      }
    }

    // Upper half: sweep bottom-to-top, pushing crowded labels upward toward 12 o'clock.
    for (let k = upper.length - 2; k >= 0; k--) {
      const below = upper[k + 1];
      const cur = upper[k];
      const minDist = (cur.slotH + below.slotH) / 2;
      if (cur.y > below.y - minDist) {
        cur.y = below.y - minDist;
      }
    }

    // Lower half: sweep top-to-bottom, pushing crowded labels downward toward 6 o'clock.
    for (let k = 1; k < lower.length; k++) {
      const above = lower[k - 1];
      const cur = lower[k];
      const minDist = (above.slotH + cur.slotH) / 2;
      if (cur.y < above.y + minDist) {
        cur.y = above.y + minDist;
      }
    }

    const rRimClear = radius + CALLOUT_RIM_CLEARANCE;
    const rKnee = radius + CALLOUT_KNEE_OFFSET;

    for (const it of items) {
      const p0: PieSliceLeaderPoint = {
        x: round2(radius * it.sinA),
        y: round2(-radius * it.cosA),
      };
      const absY = Math.abs(it.y);
      const rawCircleClearX =
        absY < rRimClear ? Math.sqrt(Math.max(0, (rRimClear - absY) * (rRimClear + absY))) : 0;
      const circleClearX = Number.isFinite(rawCircleClearX) ? rawCircleClearX : 0;
      const kneeAbsX = Math.max(Math.abs(rKnee * it.sinA), circleClearX, MIN_CENTER_CORRIDOR_X);
      const p1: PieSliceLeaderPoint = {
        x: round2(side * kneeAbsX),
        y: round2(it.y),
      };
      const p2: PieSliceLeaderPoint = {
        x: round2(p1.x + side * CALLOUT_SHELF_LEN),
        y: p1.y,
      };
      const labelX = round2(p2.x + side * CALLOUT_TEXT_GAP);
      const labelY = p1.y;
      if (
        !Number.isFinite(p0.x) ||
        !Number.isFinite(p0.y) ||
        !Number.isFinite(p1.x) ||
        !Number.isFinite(p1.y) ||
        !Number.isFinite(p2.x) ||
        !Number.isFinite(labelX) ||
        !Number.isFinite(labelY)
      ) {
        continue;
      }
      const textAnchor: 'start' | 'end' = side === -1 ? 'end' : 'start';

      const calloutBox: PieRectBox =
        side === -1
          ? {
              x1: labelX - it.labelW,
              y1: labelY - it.labelH / 2,
              x2: labelX,
              y2: labelY + it.labelH / 2,
            }
          : {
              x1: labelX,
              y1: labelY - it.labelH / 2,
              x2: labelX + it.labelW,
              y2: labelY + it.labelH / 2,
            };

      placements[it.index] = {
        x: labelX,
        y: labelY,
        moved: true,
        textAnchor,
        leaderPoints: [p0, p1, p2],
        calloutBox,
      };

      minX = Math.min(minX, p0.x, p1.x, p2.x, calloutBox.x1);
      minY = Math.min(minY, p0.y, p1.y, p2.y, calloutBox.y1);
      maxX = Math.max(maxX, p0.x, p1.x, p2.x, calloutBox.x2);
      maxY = Math.max(maxY, p0.y, p1.y, p2.y, calloutBox.y2);
    }
  };

  placeSide(leftItems, -1);
  placeSide(rightItems, 1);

  const calloutBounds =
    Number.isFinite(minX) && Number.isFinite(minY) && Number.isFinite(maxX) && Number.isFinite(maxY)
      ? { minX, minY, maxX, maxY }
      : null;

  return { placements, anyMoved: calloutBounds !== null, calloutBounds };
}
