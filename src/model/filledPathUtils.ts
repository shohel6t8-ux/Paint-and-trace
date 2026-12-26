import { PaintPoint } from './paintModels';

export function contourTurnAngleDeg(prev: PaintPoint, curr: PaintPoint, next: PaintPoint): number {
  const v1x = curr.x - prev.x;
  const v1y = curr.y - prev.y;
  const v2x = next.x - curr.x;
  const v2y = next.y - curr.y;
  const m1 = Math.hypot(v1x, v1y);
  const m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-4 || m2 < 1e-4) return 0;
  const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)));
  return (Math.acos(dot) * 180) / Math.PI;
}

/**
 * Identifies genuine sharp corners so smoothing keeps vertices crisp
 * without rounding intentional tips, right angles, or fine letter corners.
 */
export function detectClosedContourCorners(
  pts: PaintPoint[],
  windowStep = 3,
  minTurnDeg = 50
): boolean[] {
  const n = pts.length;
  const pinned = new Array<boolean>(n).fill(false);
  if (n < 5) return pinned;

  const win = Math.max(1, Math.min(windowStep, Math.floor(n / 4)));
  const scores = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const prev = pts[(i - win + n) % n];
    const curr = pts[i];
    const next = pts[(i + win) % n];
    const angleWide = contourTurnAngleDeg(prev, curr, next);
    const angleTight = contourTurnAngleDeg(pts[(i - 1 + n) % n], curr, pts[(i + 1) % n]);

    if (angleTight >= minTurnDeg * 0.78 && angleWide >= minTurnDeg) {
      scores[i] = Math.max(angleTight, angleWide);
    } else if (angleTight >= 80) {
      scores[i] = angleTight;
    }
  }

  // Non-maximum suppression so each corner pins only its exact apex
  const suppress = Math.max(1, Math.min(2, win));
  for (let i = 0; i < n; i++) {
    if (scores[i] <= 0) continue;
    let isPeak = true;
    for (let off = -suppress; off <= suppress; off++) {
      if (off === 0) continue;
      const j = (i + off + n) % n;
      if (scores[j] > scores[i] || (scores[j] === scores[i] && j < i)) {
        isPeak = false;
        break;
      }
    }
    if (isPeak) pinned[i] = true;
  }

  return pinned;
}

/**
 * Volume-preserving, corner-aware Taubin fairing for closed vector contours.
 * Eliminates pixel staircase ripples while keeping area, proportions, and sharp corners intact.
 */
export function taubinSmoothClosedContour(
  pts: PaintPoint[],
  iterations: number,
  pinned?: boolean[]
): PaintPoint[] {
  const n = pts.length;
  if (n < 4 || iterations <= 0) return pts;

  const corners = pinned ?? detectClosedContourCorners(pts, 3, 52);

  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const nextXs = new Float64Array(n);
  const nextYs = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    xs[i] = pts[i].x;
    ys[i] = pts[i].y;
  }

  // Balanced low-pass / inflate pair preserves area and eliminates shrinkage
  const lambda = 0.54;
  const mu = -0.56;

  const applyPass = (weight: number) => {
    for (let i = 0; i < n; i++) {
      if (corners[i]) {
        nextXs[i] = xs[i];
        nextYs[i] = ys[i];
        continue;
      }
      const pIdx = (i - 1 + n) % n;
      const nIdx = (i + 1) % n;
      const avgX = 0.5 * (xs[pIdx] + xs[nIdx]);
      const avgY = 0.5 * (ys[pIdx] + ys[nIdx]);
      nextXs[i] = xs[i] + weight * (avgX - xs[i]);
      nextYs[i] = ys[i] + weight * (avgY - ys[i]);
    }
    xs.set(nextXs);
    ys.set(nextYs);
  };

  for (let it = 0; it < iterations; it++) {
    applyPass(lambda);
    applyPass(mu);
  }

  return pts.map((p, i) => ({
    ...p,
    x: xs[i],
    y: ys[i],
  }));
}

/**
 * Computes corner flags strictly for curve emission so smooth spans become
 * silky Cubic Bezier curves (`C`) and sharp vertices remain razor-sharp corners.
 */
function getRenderCornerMask(loop: PaintPoint[]): boolean[] {
  const n = loop.length;
  const isCorner = new Array<boolean>(n).fill(false);
  // Keep small Marching Squares micro-dots & short dashes silky round
  if (n < 8) return isCorner;
  const win = Math.max(2, Math.min(4, Math.floor(n / 8)));
  for (let i = 0; i < n; i++) {
    const prev = loop[(i - 1 + n) % n];
    const curr = loop[i];
    const next = loop[(i + 1) % n];
    const tightAngle = contourTurnAngleDeg(prev, curr, next);
    if (tightAngle < 42) continue;

    const prevW = loop[(i - win + n) % n];
    const nextW = loop[(i + win) % n];
    const wideAngle = contourTurnAngleDeg(prevW, curr, nextW);

    // Require wide-span directional turn so pixel staircases along smooth diagonals
    // never get flagged as sharp corners, while real V-tips & caps stay razor sharp.
    if (wideAngle >= 52 || (tightAngle >= 78 && wideAngle >= 38)) {
      isCorner[i] = true;
    }
  }
  return isCorner;
}

/**
 * Computes tension-clamped Catmull-Rom Cubic Bezier control points for segment (p1 -> p2)
 * so arcs are silky smooth with zero ringing or overshoot near sharp corners.
 */
function computeCubicControls(
  p0: PaintPoint,
  p1: PaintPoint,
  p2: PaintPoint,
  p3: PaintPoint,
  c1Sharp: boolean,
  c2Sharp: boolean
): [number, number, number, number] {
  const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const maxHandle = segLen * 0.42;

  let tx1 = c1Sharp ? p2.x - p1.x : (p2.x - p0.x) * 0.5;
  let ty1 = c1Sharp ? p2.y - p1.y : (p2.y - p0.y) * 0.5;
  let tx2 = c2Sharp ? p2.x - p1.x : (p3.x - p1.x) * 0.5;
  let ty2 = c2Sharp ? p2.y - p1.y : (p3.y - p1.y) * 0.5;

  const tension = 1 / 3;
  tx1 *= tension;
  ty1 *= tension;
  tx2 *= tension;
  ty2 *= tension;

  const m1 = Math.hypot(tx1, ty1);
  if (m1 > maxHandle && m1 > 1e-6) {
    const s = maxHandle / m1;
    tx1 *= s;
    ty1 *= s;
  }
  const m2 = Math.hypot(tx2, ty2);
  if (m2 > maxHandle && m2 > 1e-6) {
    const s = maxHandle / m2;
    tx2 *= s;
    ty2 *= s;
  }

  return [p1.x + tx1, p1.y + ty1, p2.x - tx2, p2.y - ty2];
}

/**
 * Traces closed filled vector contours onto a Canvas 2D context using
 * corner-preserving smooth Cubic Bezier curves (`bezierCurveTo`).
 */
export function traceSmoothFilledContoursToCtx(
  ctx: CanvasRenderingContext2D,
  paths: PaintPoint[][]
): void {
  ctx.beginPath();
  for (const loop of paths) {
    const n = loop.length;
    if (n < 3) continue;

    const isCorner = getRenderCornerMask(loop);
    ctx.moveTo(loop[0].x, loop[0].y);

    for (let i = 0; i < n; i++) {
      const p1 = loop[i];
      const p2 = loop[(i + 1) % n];
      const c1 = isCorner[i];
      const c2 = isCorner[(i + 1) % n];

      if (c1 && c2) {
        ctx.lineTo(p2.x, p2.y);
      } else {
        const p0 = loop[(i - 1 + n) % n];
        const p3 = loop[(i + 2) % n];
        const [cp1x, cp1y, cp2x, cp2y] = computeCubicControls(p0, p1, p2, p3, c1, c2);
        ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
      }
    }
    ctx.closePath();
  }
}

/**
 * Converts closed filled vector contours into an Illustrator/Figma-grade editable SVG path
 * using smooth Cubic Bezier curves (`C`) and crisp corner lines (`L`).
 */
export function filledContoursToSmoothSvgPathD(paths: PaintPoint[][], decimals = 1): string {
  const f = (v: number) => Number(v.toFixed(decimals)).toString();
  const parts: string[] = [];

  for (const loop of paths) {
    const n = loop.length;
    if (n < 3) continue;

    const isCorner = getRenderCornerMask(loop);
    parts.push(`M ${f(loop[0].x)} ${f(loop[0].y)}`);

    for (let i = 0; i < n; i++) {
      const p1 = loop[i];
      const p2 = loop[(i + 1) % n];
      const c1 = isCorner[i];
      const c2 = isCorner[(i + 1) % n];

      if (c1 && c2) {
        parts.push(`L ${f(p2.x)} ${f(p2.y)}`);
      } else {
        const p0 = loop[(i - 1 + n) % n];
        const p3 = loop[(i + 2) % n];
        const [cp1x, cp1y, cp2x, cp2y] = computeCubicControls(p0, p1, p2, p3, c1, c2);
        parts.push(`C ${f(cp1x)} ${f(cp1y)} ${f(cp2x)} ${f(cp2y)} ${f(p2.x)} ${f(p2.y)}`);
      }
    }
    parts.push('Z');
  }

  return parts.join(' ');
}

/**
 * Traces closed filled vector contours onto a Canvas 2D context verbatim using
 * exact straight segments (`lineTo`) with zero curve-fitting rounding or overshoot.
 * Guarantees 100% lossless fidelity for pixel-locked black ink outlines.
 */
export function traceExactFilledContoursToCtx(
  ctx: CanvasRenderingContext2D,
  paths: PaintPoint[][]
): void {
  ctx.beginPath();
  for (const loop of paths) {
    const n = loop.length;
    if (n < 3) continue;
    ctx.moveTo(loop[0].x, loop[0].y);
    for (let i = 1; i < n; i++) {
      ctx.lineTo(loop[i].x, loop[i].y);
    }
    ctx.closePath();
  }
}

/**
 * Converts closed filled vector contours into an exact SVG path (`M ... L ... Z`)
 * with zero curve-fitting drift or corner rounding (100% lossless ink fidelity).
 */
export function filledContoursToExactSvgPathD(paths: PaintPoint[][], decimals = 2): string {
  const f = (v: number) => Number(v.toFixed(decimals)).toString();
  const parts: string[] = [];

  for (const loop of paths) {
    const n = loop.length;
    if (n < 3) continue;
    parts.push(`M ${f(loop[0].x)} ${f(loop[0].y)}`);
    for (let i = 1; i < n; i++) {
      parts.push(`L ${f(loop[i].x)} ${f(loop[i].y)}`);
    }
    parts.push('Z');
  }

  return parts.join(' ');
}

/** Shoelace signed area of a closed contour */
export function signedContourArea(loop: PaintPoint[]): number {
  let area = 0;
  const n = loop.length;
  for (let i = 0; i < n; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

/** Standard ray-casting point-in-polygon check for a single closed contour */
export function isPointInContour(x: number, y: number, poly: PaintPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function contourContainsContour(outer: PaintPoint[], inner: PaintPoint[]): boolean {
  if (outer.length < 3 || inner.length < 3) return false;
  // Sample up to 5 evenly spaced vertices from inner to be immune to grazing edges
  const step = Math.max(1, Math.floor(inner.length / 5));
  let hits = 0;
  let tested = 0;
  for (let i = 0; i < inner.length && tested < 5; i += step) {
    tested++;
    if (isPointInContour(inner[i].x, inner[i].y, outer)) hits++;
  }
  return tested > 0 && hits >= Math.ceil(tested * 0.6);
}

/**
 * Computes direct parent index (tightest enclosing larger contour) and nesting depth
 * for every contour in `paths`. Works identically regardless of Flip H / Flip V winding.
 */
function computeContourHierarchy(paths: PaintPoint[][]): {
  areas: number[];
  parent: number[];
  depth: number[];
} {
  const count = paths.length;
  const areas = paths.map((l) => Math.abs(signedContourArea(l)));
  const parent = new Array<number>(count).fill(-1);
  const depth = new Array<number>(count).fill(0);

  for (let j = 0; j < count; j++) {
    if (paths[j].length < 3 || areas[j] < 0.5) continue;
    let bestParent = -1;
    let bestArea = Infinity;
    for (let i = 0; i < count; i++) {
      if (i === j || paths[i].length < 3 || areas[i] <= areas[j] * 1.01) continue;
      if (contourContainsContour(paths[i], paths[j]) && areas[i] < bestArea) {
        bestArea = areas[i];
        bestParent = i;
      }
    }
    parent[j] = bestParent;
  }

  for (let j = 0; j < count; j++) {
    let d = 0;
    let cur = parent[j];
    let guard = 0;
    while (cur !== -1 && guard < count) {
      d++;
      cur = parent[cur];
      guard++;
    }
    depth[j] = d;
  }

  return { areas, parent, depth };
}

/**
 * Splits a multi-contour `filledPaths` array into independent connected shapes
 * (each depth-0 outer contour bundled with all holes/islands nested inside it).
 */
export function splitContoursIntoShapes(paths: PaintPoint[][]): PaintPoint[][][] {
  if (paths.length <= 1) return paths.length === 1 ? [paths] : [];
  const { parent, depth } = computeContourHierarchy(paths);

  const rootOf = (idx: number): number => {
    let cur = idx;
    let guard = 0;
    while (parent[cur] !== -1 && guard < paths.length) {
      cur = parent[cur];
      guard++;
    }
    return cur;
  };

  const groups = new Map<number, PaintPoint[][]>();
  for (let i = 0; i < paths.length; i++) {
    if (paths[i].length < 3) continue;
    const r = depth[i] === 0 ? i : rootOf(i);
    let bucket = groups.get(r);
    if (!bucket) {
      bucket = [];
      groups.set(r, bucket);
    }
    bucket.push(paths[i]);
  }
  return Array.from(groups.values());
}

/**
 * Extracts every enclosed interior cavity of a traced `filledPaths` outline element
 * (all odd-depth hole contours paired with any direct even-depth island contours inside them),
 * excluding the stroke itself so Auto Fill paints strictly inside the enclosed area.
 */
export function extractInteriorFillGroups(paths: PaintPoint[][]): PaintPoint[][][] {
  if (paths.length < 2) return [];
  const { parent, depth } = computeContourHierarchy(paths);
  const fillGroups: PaintPoint[][][] = [];

  for (let i = 0; i < paths.length; i++) {
    if (paths[i].length < 3 || depth[i] % 2 !== 1) continue;
    const group: PaintPoint[][] = [paths[i]];
    // Attach direct child contours (islands/inner strokes inside this cavity) so evenodd excludes them
    for (let j = 0; j < paths.length; j++) {
      if (parent[j] === i && paths[j].length >= 3) {
        group.push(paths[j]);
      }
    }
    fillGroups.push(group);
  }

  return fillGroups;
}

