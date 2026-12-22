import { PaintPoint, PaintStroke, StrokeSmoothing, TextElement } from './paintModels';

export function distanceToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.0001) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function smoothStroke(points: PaintPoint[], smoothing: StrokeSmoothing): PaintPoint[] {
  if (points.length <= 2) return points;

  const cleaned = filterClosePoints(points, smoothing === StrokeSmoothing.RAW ? 3.5 : 2.8);
  if (cleaned.length <= 2) return points;

  if (smoothing === StrokeSmoothing.RAW) {
    return cleaned.length >= 4 ? smoothPoints(cleaned, 1) : cleaned;
  }

  if (cleaned.length >= 6) {
    const closedResult = trySmoothCompletedClosedLoop(cleaned, smoothing);
    if (closedResult) return closedResult;
  }

  const totalArc = computeArcLength(cleaned);
  if (totalArc < 12) return cleaned;

  const cornerIndices = detectTrueCornerIndices(cleaned, false);
  if (cornerIndices.length > 0) {
    const boundaries = [0, ...cornerIndices, cleaned.length - 1];
    const result: PaintPoint[] = [];
    for (let b = 0; b < boundaries.length - 1; b++) {
      const from = boundaries[b];
      const to = boundaries[b + 1];
      if (to <= from) continue;
      const subSpan = cleaned.slice(from, to + 1);
      const smoothedSpan = smoothOpenSpan(subSpan, smoothing);
      if (b === 0) {
        result.push(...smoothedSpan);
      } else if (smoothedSpan.length > 1) {
        result.push(...smoothedSpan.slice(1));
      }
    }
    return result.length >= 2 ? result : cleaned;
  }

  return smoothOpenSpan(cleaned, smoothing);
}

function smoothOpenSpan(span: PaintPoint[], smoothing: StrokeSmoothing): PaintPoint[] {
  if (span.length <= 2) return span;
  const totalArc = computeArcLength(span);
  if (totalArc < 10) return span;
  const diag = computeDiagonal(span);

  const endChord = Math.hypot(
    span[span.length - 1].x - span[0].x,
    span[span.length - 1].y - span[0].y
  );
  if (span.length >= 3 && endChord >= 16 && endChord / totalArc >= 0.996) {
    let maxDev = 0;
    for (const p of span) {
      const d = distanceToSegment(p.x, p.y, span[0].x, span[0].y, span[span.length - 1].x, span[span.length - 1].y);
      if (d > maxDev) maxDev = d;
    }
    if (maxDev <= 2.5) return span;
  }

  const preFaired =
    span.length >= 10
      ? (() => {
          const pinEnds = new Array<boolean>(span.length).fill(false);
          pinEnds[0] = true;
          pinEnds[span.length - 1] = true;
          return taubinFair(span, pinEnds, smoothing === StrokeSmoothing.STEADY ? 6 : 3, false);
        })()
      : span;

  const rdpEps =
    smoothing === StrokeSmoothing.STEADY
      ? Math.max(4.5, Math.min(16, diag * 0.018))
      : Math.max(2.8, Math.min(11, diag * 0.011));
  const anchors = simplifyForCurve(preFaired, rdpEps, false);

  const step = Math.max(4.5, Math.min(20, totalArc / 85));
  const splineDense = centripetalCatmullRomSubdivide(anchors, step, false);
  const uniform = resampleUniform(splineDense, step, false);
  if (uniform.length < 4) return smoothPoints(anchors, 2);

  const spikeThreshold = smoothing === StrokeSmoothing.STEADY ? 152 : 146;
  const pinned = detectSharpCorners(uniform, step * 2.5, spikeThreshold, false);

  const iterations = smoothing === StrokeSmoothing.STEADY ? 30 : 18;
  const faired = taubinFair(uniform, pinned, iterations, false);
  return polishOpenWithCorners(faired, pinned);
}

function detectTrueCornerIndices(points: PaintPoint[], isClosed: boolean): number[] {
  const n = points.length;
  if (n < 5) return [];

  const totalArc = computeArcLength(points);
  if (totalArc < 30) return [];

  const dts: number[] = [];
  for (let i = 1; i < n; i++) {
    const dt = (points[i].timestamp ?? 0) - (points[i - 1].timestamp ?? 0);
    if (dt > 0) dts.push(dt);
  }
  dts.sort((a, b) => a - b);
  const medianDt = dts.length > 0 ? Math.max(4, dts[Math.floor(dts.length / 2)]) : 16;

  const segLen = Math.max(1, totalArc / Math.max(1, isClosed ? n : n - 1));
  const winShort = Math.max(1, Math.min(Math.max(1, Math.floor(n / 5)), Math.floor(Math.max(16, totalArc * 0.055) / segLen)));
  const winWide = Math.max(winShort + 1, Math.min(Math.max(winShort + 1, Math.floor(n / 3)), Math.floor(winShort * 2.4)));

  const scores = new Float32Array(n);
  const start = isClosed ? 0 : winShort;
  const end = isClosed ? n - 1 : n - 1 - winShort;

  for (let i = start; i <= end; i++) {
    const pCurr = points[i];
    const idxBackS = isClosed ? (i - winShort + n) % n : Math.max(0, i - winShort);
    const idxFwdS = isClosed ? (i + winShort) % n : Math.min(n - 1, i + winShort);
    const turnShort = turnAngleDeg(points[idxBackS], pCurr, points[idxFwdS]);

    if (turnShort >= 140) {
      scores[i] = turnShort;
      continue;
    }
    if (turnShort < 58) continue;

    const idxBackW = isClosed ? (i - winWide + n) % n : Math.max(0, i - winWide);
    const idxFwdW = isClosed ? (i + winWide) % n : Math.min(n - 1, i + winWide);
    const turnWide = turnAngleDeg(points[idxBackW], pCurr, points[idxFwdW]);

    const legInCount = isClosed ? winWide : i - idxBackW;
    const legOutCount = isClosed ? winWide : idxFwdW - i;
    const hasMultiPointLegs = legInCount >= 2 && legOutCount >= 2;

    const devIn = legNormalizedDeviation(points, idxBackW, i, isClosed);
    const devOut = legNormalizedDeviation(points, i, idxFwdW, isClosed);

    const localDwell = (points[Math.min(n - 1, i + 1)].timestamp ?? 0) - (points[Math.max(0, i - 1)].timestamp ?? 0);
    const pausedAtVertex = dts.length >= 4 && localDwell > medianDt * 2.8;

    const isCrispStraightCorner =
      hasMultiPointLegs && devIn <= 0.065 && devOut <= 0.065 && turnShort >= turnWide * 0.75;
    const isDwellCorner = pausedAtVertex && devIn <= 0.11 && devOut <= 0.11 && turnShort >= 62;

    if (isCrispStraightCorner || isDwellCorner) {
      scores[i] = turnShort;
    }
  }

  const corners: number[] = [];
  const suppressionRadius = Math.max(2, winShort);
  for (let i = start; i <= end; i++) {
    if (scores[i] <= 0) continue;
    let isPeak = true;
    for (let off = -suppressionRadius; off <= suppressionRadius; off++) {
      if (off === 0) continue;
      const j = isClosed ? (i + off + n) % n : i + off;
      if (j >= 0 && j < n && scores[j] > scores[i]) {
        isPeak = false;
        break;
      }
    }
    if (isPeak) {
      if (corners.length === 0 || Math.abs(i - corners[corners.length - 1]) > suppressionRadius) {
        corners.push(i);
      }
    }
  }
  return corners;
}

function turnAngleDeg(prev: PaintPoint, curr: PaintPoint, next: PaintPoint): number {
  const v1x = curr.x - prev.x;
  const v1y = curr.y - prev.y;
  const v2x = next.x - curr.x;
  const v2y = next.y - curr.y;
  const m1 = Math.hypot(v1x, v1y);
  const m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-3 || m2 < 1e-3) return 0;
  const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)));
  return (Math.acos(dot) * 180) / Math.PI;
}

function legNormalizedDeviation(
  points: PaintPoint[],
  startIdx: number,
  endIdx: number,
  isClosed: boolean
): number {
  const n = points.length;
  const a = points[startIdx];
  const b = points[endIdx];
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  if (chord < 1e-2) return 1;
  let maxDev = 0;
  let steps = 0;
  let idx = startIdx;
  while (idx !== endIdx && steps < n) {
    idx = isClosed ? (idx + 1) % n : idx + 1;
    if (idx === endIdx) break;
    const d = distanceToSegment(points[idx].x, points[idx].y, a.x, a.y, b.x, b.y);
    if (d > maxDev) maxDev = d;
    steps++;
  }
  return maxDev / chord;
}

function computeArcLength(points: PaintPoint[]): number {
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  }
  return total;
}

function computeDiagonal(points: PaintPoint[]): number {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return Math.hypot(maxX - minX, maxY - minY);
}

function simplifyForCurve(points: PaintPoint[], eps: number, isClosed: boolean): PaintPoint[] {
  if (points.length <= 4) return points;
  let tolerance = eps;
  for (let attempt = 0; attempt < 3; attempt++) {
    const candidate = isClosed
      ? (() => {
          const loopClosed = rdpSimplify([...points, points[0]], tolerance);
          return loopClosed.length >= 2 ? loopClosed.slice(0, -1) : points;
        })()
      : rdpSimplify(points, tolerance);
    if (candidate.length >= (isClosed ? 6 : 4)) {
      return candidate;
    }
    tolerance *= 0.5;
  }
  return points;
}

export function rdpSimplify(points: PaintPoint[], epsilon: number): PaintPoint[] {
  if (points.length < 3) return points;
  let maxDist = 0;
  let index = 0;
  const start = points[0];
  const end = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = distanceToSegment(points[i].x, points[i].y, start.x, start.y, end.x, end.y);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > epsilon) {
    const left = rdpSimplify(points.slice(0, index + 1), epsilon);
    const right = rdpSimplify(points.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [start, end];
}

function filterClosePoints(points: PaintPoint[], minDist: number): PaintPoint[] {
  if (points.length <= 2) return points;
  const result: PaintPoint[] = [points[0]];
  let lastKept = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    const pt = points[i];
    if (Math.hypot(pt.x - lastKept.x, pt.y - lastKept.y) >= minDist) {
      result.push(pt);
      lastKept = pt;
    }
  }
  result.push(points[points.length - 1]);
  return result;
}

function centripetalCatmullRomSubdivide(
  points: PaintPoint[],
  maxSegLen: number,
  isClosed: boolean
): PaintPoint[] {
  const n = points.length;
  if (n < 3) return points;
  const out: PaintPoint[] = [points[0]];
  const segCount = isClosed ? n : n - 1;

  for (let i = 0; i < segCount; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (d < 0.25) continue;

    const p0 = isClosed
      ? points[(i - 1 + n) % n]
      : i > 0
        ? points[i - 1]
        : { x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y, pressure: p1.pressure, timestamp: p1.timestamp };
    const p3 = isClosed
      ? points[(i + 2) % n]
      : i + 2 < n
        ? points[i + 2]
        : { x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y, pressure: p2.pressure, timestamp: p2.timestamp };

    const steps = Math.max(3, Math.min(24, Math.floor(d / maxSegLen)));
    for (let s = 1; s < steps; s++) {
      out.push(evalCentripetalCatmullRom(p0, p1, p2, p3, s / steps));
    }
    if (!isClosed || i < segCount - 1) {
      out.push(p2);
    }
  }
  return out;
}

function evalCentripetalCatmullRom(
  p0: PaintPoint,
  p1: PaintPoint,
  p2: PaintPoint,
  p3: PaintPoint,
  u: number
): PaintPoint {
  const dt01 = Math.max(0.05, Math.sqrt(Math.hypot(p1.x - p0.x, p1.y - p0.y)));
  const dt12 = Math.max(0.05, Math.sqrt(Math.hypot(p2.x - p1.x, p2.y - p1.y)));
  const dt23 = Math.max(0.05, Math.sqrt(Math.hypot(p3.x - p2.x, p3.y - p2.y)));

  const t0 = 0;
  const t1 = dt01;
  const t2 = t1 + dt12;
  const t3 = t2 + dt23;
  const t = t1 + u * (t2 - t1);

  const lerpPair = (a: [number, number], b: [number, number], ta: number, tb: number): [number, number] => {
    const denom = Math.max(1e-4, tb - ta);
    const w1 = (tb - t) / denom;
    const w2 = (t - ta) / denom;
    return [a[0] * w1 + b[0] * w2, a[1] * w1 + b[1] * w2];
  };

  const a1 = lerpPair([p0.x, p0.y], [p1.x, p1.y], t0, t1);
  const a2 = lerpPair([p1.x, p1.y], [p2.x, p2.y], t1, t2);
  const a3 = lerpPair([p2.x, p2.y], [p3.x, p3.y], t2, t3);
  const b1 = lerpPair(a1, a2, t0, t2);
  const b2 = lerpPair(a2, a3, t1, t3);
  const c = lerpPair(b1, b2, t1, t2);

  const pr1 = p1.pressure ?? 1;
  const pr2 = p2.pressure ?? 1;
  const w1 = p1.w;
  const w2 = p2.w;
  const w =
    w1 !== undefined || w2 !== undefined
      ? (w1 ?? 1) + ((w2 ?? 1) - (w1 ?? 1)) * u
      : undefined;
  return { x: c[0], y: c[1], pressure: pr1 + (pr2 - pr1) * u, timestamp: p1.timestamp, ...(w !== undefined ? { w } : {}) };
}

function resampleUniform(points: PaintPoint[], step: number, isClosed: boolean): PaintPoint[] {
  if (points.length < 2) return points;
  const loopSrc = isClosed ? [...points, points[0]] : points;
  const cum = new Float32Array(loopSrc.length);
  for (let i = 1; i < loopSrc.length; i++) {
    cum[i] = cum[i - 1] + Math.hypot(loopSrc[i].x - loopSrc[i - 1].x, loopSrc[i].y - loopSrc[i - 1].y);
  }
  const total = cum[cum.length - 1];
  if (total < step) return points;

  const count = Math.max(4, Math.min(120, Math.floor(total / step)));
  const out: PaintPoint[] = [];
  let segIdx = 0;
  const limit = isClosed ? count - 1 : count;

  for (let k = 0; k <= limit; k++) {
    const target = (total * k) / count;
    while (segIdx < cum.length - 2 && cum[segIdx + 1] < target) {
      segIdx++;
    }
    const a = loopSrc[segIdx];
    const b = loopSrc[segIdx + 1];
    const segLen = Math.max(0.0001, cum[segIdx + 1] - cum[segIdx]);
    const frac = Math.max(0, Math.min(1, (target - cum[segIdx]) / segLen));
    const hasW = a.w !== undefined || b.w !== undefined;
    out.push({
      x: a.x + (b.x - a.x) * frac,
      y: a.y + (b.y - a.y) * frac,
      pressure: (a.pressure ?? 1) + ((b.pressure ?? 1) - (a.pressure ?? 1)) * frac,
      timestamp: a.timestamp,
      ...(hasW ? { w: (a.w ?? 1) + ((b.w ?? 1) - (a.w ?? 1)) * frac } : {}),
    });
  }
  return out;
}

function detectSharpCorners(
  points: PaintPoint[],
  windowArc: number,
  minCornerAngleDeg: number,
  isClosed: boolean
): boolean[] {
  const n = points.length;
  const pinned = new Array<boolean>(n).fill(false);
  if (!isClosed) {
    pinned[0] = true;
    pinned[n - 1] = true;
  }
  if (n < 5) return pinned;

  const segStep = Math.max(1, computeArcLength(points) / Math.max(1, isClosed ? n : n - 1));
  const win = Math.max(2, Math.min(Math.max(2, Math.floor(n / 6)), Math.floor(windowArc / segStep)));
  const turnDeg = new Float32Array(n);

  const startIdx = isClosed ? 0 : win;
  const endIdx = isClosed ? n - 1 : n - 1 - win;
  for (let i = startIdx; i <= endIdx; i++) {
    const prev = isClosed ? points[(i - win + n) % n] : points[i - win];
    const curr = points[i];
    const next = isClosed ? points[(i + win) % n] : points[i + win];
    turnDeg[i] = turnAngleDeg(prev, curr, next);
  }

  for (let i = startIdx; i <= endIdx; i++) {
    if (turnDeg[i] >= minCornerAngleDeg) {
      let isLocalPeak = true;
      for (let offset = -win; offset <= win; offset++) {
        if (offset === 0) continue;
        const j = isClosed ? (i + offset + n) % n : i + offset;
        if (j >= 0 && j < n && turnDeg[j] > turnDeg[i]) {
          isLocalPeak = false;
          break;
        }
      }
      if (isLocalPeak) pinned[i] = true;
    }
  }
  return pinned;
}

function taubinFair(
  points: PaintPoint[],
  pinned: boolean[],
  iterations: number,
  isClosed: boolean
): PaintPoint[] {
  const n = points.length;
  if (n < 3) return points;
  let xs = new Float32Array(points.map((p) => p.x));
  let ys = new Float32Array(points.map((p) => p.y));
  let nextXs = new Float32Array(n);
  let nextYs = new Float32Array(n);

  const lambda = 0.58;
  const mu = -0.595;

  const step = (weight: number) => {
    for (let i = 0; i < n; i++) {
      if (pinned[i]) {
        nextXs[i] = xs[i];
        nextYs[i] = ys[i];
      } else {
        const prevIdx = isClosed ? (i - 1 + n) % n : i - 1;
        const nextIdx = isClosed ? (i + 1) % n : i + 1;
        const avgX = 0.5 * (xs[prevIdx] + xs[nextIdx]);
        const avgY = 0.5 * (ys[prevIdx] + ys[nextIdx]);
        nextXs[i] = xs[i] + weight * (avgX - xs[i]);
        nextYs[i] = ys[i] + weight * (avgY - ys[i]);
      }
    }
    [xs, nextXs] = [nextXs, xs];
    [ys, nextYs] = [nextYs, ys];
  };

  for (let it = 0; it < iterations; it++) {
    step(lambda);
    step(mu);
  }

  return points.map((p, i) => ({
    x: xs[i],
    y: ys[i],
    pressure: p.pressure,
    timestamp: p.timestamp,
    ...(p.w !== undefined ? { w: p.w } : {}),
  }));
}

function polishOpenWithCorners(points: PaintPoint[], pinned: boolean[]): PaintPoint[] {
  if (points.length < 4) return points;
  const out: PaintPoint[] = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const pa = a.pressure ?? 1;
    const pb = b.pressure ?? 1;

    const wa = a.w;
    const wb = b.w;
    const hasW = wa !== undefined || wb !== undefined;
    const lerpW = (t: number) => (hasW ? { w: (wa ?? 1) * (1 - t) + (wb ?? 1) * t } : {});

    if (pinned[i]) {
      if (i > 0) out.push(a);
      out.push({ x: a.x * 0.8 + b.x * 0.2, y: a.y * 0.8 + b.y * 0.2, pressure: pa, timestamp: a.timestamp, ...lerpW(0.2) });
    } else {
      out.push({
        x: a.x * 0.75 + b.x * 0.25,
        y: a.y * 0.75 + b.y * 0.25,
        pressure: pa * 0.75 + pb * 0.25,
        timestamp: a.timestamp,
        ...lerpW(0.25),
      });
    }

    if (!pinned[i + 1] && i + 1 < points.length - 1) {
      out.push({
        x: a.x * 0.25 + b.x * 0.75,
        y: a.y * 0.25 + b.y * 0.75,
        pressure: pa * 0.25 + pb * 0.75,
        timestamp: b.timestamp,
        ...lerpW(0.75),
      });
    } else if (pinned[i + 1] && i + 1 < points.length - 1) {
      out.push({ x: a.x * 0.2 + b.x * 0.8, y: a.y * 0.2 + b.y * 0.8, pressure: pb, timestamp: b.timestamp, ...lerpW(0.8) });
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

function trySmoothCompletedClosedLoop(
  points: PaintPoint[],
  smoothing: StrokeSmoothing
): PaintPoint[] | null {
  const first = points[0];
  const last = points[points.length - 1];
  const closeGap = Math.hypot(last.x - first.x, last.y - first.y);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let totalArc = 0;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if (i > 0) totalArc += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
  }

  const diag = Math.hypot(maxX - minX, maxY - minY);
  if (diag < 50 || totalArc < 160) return null;

  const maxAllowedGap = Math.max(42, diag * 0.08);
  if (closeGap > maxAllowedGap) return null;

  const loop = closeGap < 12 ? points.slice(0, -1) : points;
  if (loop.length < 4) return null;

  const loopCorners = detectTrueCornerIndices(loop, true);
  if (loopCorners.length >= 3) {
    const out: PaintPoint[] = [];
    for (let k = 0; k < loopCorners.length; k++) {
      const cStart = loopCorners[k];
      const cEnd = loopCorners[(k + 1) % loopCorners.length];
      const span: PaintPoint[] = [];
      let idx = cStart;
      let guard = 0;
      while (guard <= loop.length) {
        span.push(loop[idx]);
        if (idx === cEnd && guard > 0) break;
        idx = (idx + 1) % loop.length;
        guard++;
      }
      const smoothedEdge = smoothOpenSpan(span, smoothing);
      if (k === 0) out.push(...smoothedEdge);
      else if (smoothedEdge.length > 1) out.push(...smoothedEdge.slice(1));
    }
    if (out.length >= 6) {
      if (Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) > 1) {
        out.push(out[0]);
      }
      return out;
    }
  }

  const preFaired =
    loop.length >= 10
      ? taubinFair(loop, new Array<boolean>(loop.length).fill(false), smoothing === StrokeSmoothing.STEADY ? 6 : 3, true)
      : loop;
  const rdpEps =
    smoothing === StrokeSmoothing.STEADY
      ? Math.max(4.5, Math.min(16, diag * 0.018))
      : Math.max(2.8, Math.min(11, diag * 0.011));
  const anchors = simplifyForCurve(preFaired, rdpEps, true);
  const step = Math.max(4.5, Math.min(20, totalArc / 85));
  const curved = centripetalCatmullRomSubdivide(anchors, step, true);
  const uniform = resampleUniform(curved, step, true);
  if (uniform.length < 6) return smoothClosedLoop(points, 3);

  const spikeThreshold = smoothing === StrokeSmoothing.STEADY ? 152 : 146;
  const pinned = detectSharpCorners(uniform, step * 2.5, spikeThreshold, true);
  const iterations = smoothing === StrokeSmoothing.STEADY ? 30 : 18;
  const faired = taubinFair(uniform, pinned, iterations, true);
  return [...faired, faired[0]];
}

export function smoothClosedLoop(points: PaintPoint[], passes = 4): PaintPoint[] {
  if (points.length < 4) return points;
  let loop =
    Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y) < 12
      ? points.slice(0, -1)
      : points;
  if (loop.length < 3) return points;

  for (let pass = 0; pass < passes; pass++) {
    if (loop.length >= 160) break;
    const next: PaintPoint[] = [];
    const n = loop.length;
    for (let i = 0; i < n; i++) {
      const p0 = loop[i];
      const p1 = loop[(i + 1) % n];
      const pa = p0.pressure ?? 1;
      const pb = p1.pressure ?? 1;
      const hasW = p0.w !== undefined || p1.w !== undefined;
      const w0 = p0.w ?? 1;
      const w1 = p1.w ?? 1;
      next.push({
        x: p0.x * 0.75 + p1.x * 0.25,
        y: p0.y * 0.75 + p1.y * 0.25,
        pressure: pa * 0.75 + pb * 0.25,
        timestamp: p0.timestamp,
        ...(hasW ? { w: w0 * 0.75 + w1 * 0.25 } : {}),
      });
      next.push({
        x: p0.x * 0.25 + p1.x * 0.75,
        y: p0.y * 0.25 + p1.y * 0.75,
        pressure: pa * 0.25 + pb * 0.75,
        timestamp: p1.timestamp,
        ...(hasW ? { w: w0 * 0.25 + w1 * 0.75 } : {}),
      });
    }
    loop = next;
  }
  return [...loop, loop[0]];
}

export function smoothPoints(points: PaintPoint[], passes = 2): PaintPoint[] {
  if (points.length < 3 || passes <= 0) return points;
  let current = points;
  for (let pass = 0; pass < passes; pass++) {
    if (current.length < 3) break;
    const next: PaintPoint[] = [current[0]];
    for (let i = 0; i < current.length - 1; i++) {
      const p0 = current[i];
      const p1 = current[i + 1];
      if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 0.5) continue;
      const pa = p0.pressure ?? 1;
      const pb = p1.pressure ?? 1;
      const hasW = p0.w !== undefined || p1.w !== undefined;
      const w0 = p0.w ?? 1;
      const w1 = p1.w ?? 1;
      if (i > 0) {
        next.push({
          x: p0.x * 0.75 + p1.x * 0.25,
          y: p0.y * 0.75 + p1.y * 0.25,
          pressure: pa * 0.75 + pb * 0.25,
          timestamp: p0.timestamp,
          ...(hasW ? { w: w0 * 0.75 + w1 * 0.25 } : {}),
        });
      }
      if (i < current.length - 2) {
        next.push({
          x: p0.x * 0.25 + p1.x * 0.75,
          y: p0.y * 0.25 + p1.y * 0.75,
          pressure: pa * 0.25 + pb * 0.75,
          timestamp: p1.timestamp,
          ...(hasW ? { w: w0 * 0.25 + w1 * 0.75 } : {}),
        });
      }
    }
    next.push(current[current.length - 1]);
    current = next;
  }
  return current;
}

function isPointInFilledContours(x: number, y: number, paths: PaintPoint[][]): boolean {
  let inside = false;
  for (const loop of paths) {
    if (loop.length < 3) continue;
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const xi = loop[i].x;
      const yi = loop[i].y;
      const xj = loop[j].x;
      const yj = loop[j].y;
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) {
        inside = !inside;
      }
    }
  }
  return inside;
}

export function hitTestStroke(
  strokes: PaintStroke[],
  vx: number,
  vy: number,
  extraTolerance = 36
): PaintStroke | null {
  // Pass 1: Direct hit on solid filled area, outline edge, or normal stroke
  for (let sIdx = strokes.length - 1; sIdx >= 0; sIdx--) {
    const stroke = strokes[sIdx];
    if (stroke.filledPaths && stroke.filledPaths.length > 0) {
      if (isPointInFilledContours(vx, vy, stroke.filledPaths)) {
        return stroke;
      }
      const edgeTol = Math.max(24, extraTolerance * 0.7);
      for (const loop of stroke.filledPaths) {
        if (loop.length < 2) continue;
        for (let i = 0; i < loop.length; i++) {
          const a = loop[i];
          const b = loop[(i + 1) % loop.length];
          if (distanceToSegment(vx, vy, a.x, a.y, b.x, b.y) <= edgeTol) return stroke;
        }
      }
      continue;
    }
    if (stroke.points.length === 0) continue;
    const threshold = stroke.strokeWidth / 2 + extraTolerance;
    if (stroke.points.length === 1) {
      const p = stroke.points[0];
      if (Math.hypot(p.x - vx, p.y - vy) <= threshold) return stroke;
      continue;
    }
    for (let i = 0; i < stroke.points.length - 1; i++) {
      const a = stroke.points[i];
      const b = stroke.points[i + 1];
      if (distanceToSegment(vx, vy, a.x, a.y, b.x, b.y) <= threshold) return stroke;
    }
  }

  // Pass 2: Fallback for tapping inside the hollow interior of a traced outline shape
  for (let sIdx = strokes.length - 1; sIdx >= 0; sIdx--) {
    const stroke = strokes[sIdx];
    if (!stroke.filledPaths || stroke.filledPaths.length < 2) continue;
    for (const loop of stroke.filledPaths) {
      if (loop.length < 3) continue;
      let inside = false;
      for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
        const xi = loop[i].x;
        const yi = loop[i].y;
        const xj = loop[j].x;
        const yj = loop[j].y;
        if ((yi > vy) !== (yj > vy) && vx < ((xj - xi) * (vy - yi)) / (yj - yi + 1e-12) + xi) {
          inside = !inside;
        }
      }
      if (inside) return stroke;
    }
  }

  return null;
}

export function computeBounds(strokes: PaintStroke[]): [number, number, number, number] | null {
  if (strokes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasPoint = false;

  for (const st of strokes) {
    if (st.filledPaths && st.filledPaths.length > 0) {
      for (const loop of st.filledPaths) {
        for (const p of loop) {
          hasPoint = true;
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
      }
      continue;
    }
    const maxTipScale = Math.max(1, st.startWidthScale, st.endWidthScale);
    const halfW = (st.strokeWidth * maxTipScale) / 2;
    for (const p of st.points) {
      hasPoint = true;
      if (p.x - halfW < minX) minX = p.x - halfW;
      if (p.x + halfW > maxX) maxX = p.x + halfW;
      if (p.y - halfW < minY) minY = p.y - halfW;
      if (p.y + halfW > maxY) maxY = p.y + halfW;
    }
  }
  return hasPoint ? [minX, minY, maxX, maxY] : null;
}

export function estimateTextBounds(elem: TextElement): [number, number, number, number] {
  const rawW = Math.max(60, elem.text.length * elem.fontSize * 0.56) + elem.fontSize * 0.35;
  const rawH = Math.max(42, elem.fontSize * 1.25);
  const cx = elem.x + rawW / 2;
  const cy = elem.y + rawH / 2;
  const hw = (rawW * Math.abs(elem.scaleX)) / 2;
  const hh = (rawH * Math.abs(elem.scaleY)) / 2;
  const rad = (elem.rotation * Math.PI) / 180;
  const cosA = Math.abs(Math.cos(rad));
  const sinA = Math.abs(Math.sin(rad));
  const rotHalfW = hw * cosA + hh * sinA + Math.abs(elem.skewX) * hh;
  const rotHalfH = hw * sinA + hh * cosA;
  return [cx - rotHalfW, cy - rotHalfH, cx + rotHalfW, cy + rotHalfH];
}

export function hitTestText(
  texts: TextElement[],
  vx: number,
  vy: number,
  extraTolerance = 36
): TextElement | null {
  for (let i = texts.length - 1; i >= 0; i--) {
    const elem = texts[i];
    const b = estimateTextBounds(elem);
    if (
      vx >= b[0] - extraTolerance &&
      vx <= b[2] + extraTolerance &&
      vy >= b[1] - extraTolerance &&
      vy <= b[3] + extraTolerance
    ) {
      return elem;
    }
  }
  return null;
}

export function computeSelectionBounds(
  strokes: PaintStroke[],
  texts: TextElement[]
): [number, number, number, number] | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasAny = false;

  const sb = computeBounds(strokes);
  if (sb) {
    hasAny = true;
    minX = Math.min(minX, sb[0]);
    minY = Math.min(minY, sb[1]);
    maxX = Math.max(maxX, sb[2]);
    maxY = Math.max(maxY, sb[3]);
  }

  for (const tx of texts) {
    const tb = estimateTextBounds(tx);
    hasAny = true;
    minX = Math.min(minX, tb[0]);
    minY = Math.min(minY, tb[1]);
    maxX = Math.max(maxX, tb[2]);
    maxY = Math.max(maxY, tb[3]);
  }

  return hasAny ? [minX, minY, maxX, maxY] : null;
}

export function transformStrokesAffine(
  baseStrokes: PaintStroke[],
  pivotX: number,
  pivotY: number,
  scaleX: number,
  scaleY: number,
  rotationDegrees: number,
  skewX = 0
): PaintStroke[] {
  const rad = (rotationDegrees * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const avgScale = Math.max(0.1, Math.min(8, Math.sqrt(Math.abs(scaleX * scaleY))));

  const transformPt = (p: PaintPoint): PaintPoint => {
    const dx = (p.x - pivotX) * scaleX;
    const dy = (p.y - pivotY) * scaleY;
    const skewedX = dx + skewX * dy;
    const rx = skewedX * cosA - dy * sinA;
    const ry = skewedX * sinA + dy * cosA;
    return { ...p, x: pivotX + rx, y: pivotY + ry };
  };

  return baseStrokes.map((stroke) => ({
    ...stroke,
    points: stroke.points.map(transformPt),
    filledPaths: stroke.filledPaths ? stroke.filledPaths.map((loop) => loop.map(transformPt)) : stroke.filledPaths,
    strokeWidth: Math.max(1, Math.min(220, stroke.strokeWidth * avgScale)),
  }));
}

export function transformTextsAffine(
  baseTexts: TextElement[],
  pivotX: number,
  pivotY: number,
  scaleX: number,
  scaleY: number,
  rotationDegrees: number,
  skewX = 0
): TextElement[] {
  const rad = (rotationDegrees * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  return baseTexts.map((elem) => {
    const rawW = Math.max(60, elem.text.length * elem.fontSize * 0.56) + elem.fontSize * 0.35;
    const rawH = Math.max(42, elem.fontSize * 1.25);
    const cx = elem.x + rawW / 2;
    const cy = elem.y + rawH / 2;

    const dx = (cx - pivotX) * scaleX;
    const dy = (cy - pivotY) * scaleY;
    const skewedX = dx + skewX * dy;
    const newCx = pivotX + (skewedX * cosA - dy * sinA);
    const newCy = pivotY + (skewedX * sinA + dy * cosA);

    return {
      ...elem,
      x: newCx - rawW / 2,
      y: newCy - rawH / 2,
      scaleX: Math.max(-6, Math.min(6, elem.scaleX * scaleX)),
      scaleY: Math.max(-6, Math.min(6, elem.scaleY * scaleY)),
      rotation: elem.rotation + rotationDegrees,
      skewX: Math.max(-1.5, Math.min(1.5, elem.skewX + skewX)),
    };
  });
}

export function evaluateTaperScale(t: number, startScale: number, endScale: number): number {
  const clampedT = Math.max(0, Math.min(1, t));
  const raw =
    clampedT <= 0.5
      ? (() => {
          const u = clampedT * 2;
          const smooth = u * u * (3 - 2 * u);
          return startScale + (1 - startScale) * smooth;
        })()
      : (() => {
          const u = (clampedT - 0.5) * 2;
          const smooth = u * u * (3 - 2 * u);
          return 1 + (endScale - 1) * smooth;
        })();
  return Math.max(0.04, Math.min(3.0, raw));
}

export function buildTaperedOutlinePoints(
  points: PaintPoint[],
  baseWidth: number,
  startScale: number,
  endScale: number,
  extraWidth = 0
): PaintPoint[] {
  if (points.length === 0) return [];

  if (
    points.length === 1 ||
    (points.length === 2 && Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y) < 0.25)
  ) {
    const r = Math.max(0.5, (baseWidth * Math.max(startScale, endScale) + extraWidth) * 0.5);
    const c = points[0];
    return Array.from({ length: 16 }, (_, i) => {
      const a = (2 * Math.PI * i) / 16;
      return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
    });
  }

  const samples = flattenStrokeCenterline(points);
  if (samples.length < 2) return [];

  const n = samples.length;
  const cumLen = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    cumLen[i] = cumLen[i - 1] + Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
  }
  const totalLen = Math.max(0.001, cumLen[n - 1]);

  const radii = new Float32Array(n);
  const leftPts: PaintPoint[] = [];
  const rightPts: PaintPoint[] = [];

  for (let i = 0; i < n; i++) {
    const t = cumLen[i] / totalLen;
    const wScale = evaluateTaperScale(t, startScale, endScale);
    const r = Math.max(0.5, (baseWidth * wScale + extraWidth) * 0.5);
    radii[i] = r;

    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const tLen = Math.hypot(tx, ty);
    if (tLen < 0.001) {
      tx = 1;
      ty = 0;
    } else {
      tx /= tLen;
      ty /= tLen;
    }
    const nx = -ty;
    const ny = tx;
    leftPts.push({ x: samples[i].x + nx * r, y: samples[i].y + ny * r });
    rightPts.push({ x: samples[i].x - nx * r, y: samples[i].y - ny * r });
  }

  const outline: PaintPoint[] = [];
  const capSteps = 8;

  const startAngle = Math.atan2(rightPts[0].y - samples[0].y, rightPts[0].x - samples[0].x);
  for (let s = 0; s <= capSteps; s++) {
    const a = startAngle - Math.PI * (s / capSteps);
    outline.push({ x: samples[0].x + radii[0] * Math.cos(a), y: samples[0].y + radii[0] * Math.sin(a) });
  }

  for (let i = 1; i < n - 1; i++) outline.push(leftPts[i]);

  const endIdx = n - 1;
  const endAngle = Math.atan2(leftPts[endIdx].y - samples[endIdx].y, leftPts[endIdx].x - samples[endIdx].x);
  for (let s = 0; s <= capSteps; s++) {
    const a = endAngle - Math.PI * (s / capSteps);
    outline.push({ x: samples[endIdx].x + radii[endIdx] * Math.cos(a), y: samples[endIdx].y + radii[endIdx] * Math.sin(a) });
  }

  for (let i = n - 2; i >= 1; i--) outline.push(rightPts[i]);
  return outline;
}

export function flattenStrokeCenterline(points: PaintPoint[]): PaintPoint[] {
  if (points.length === 0) return [];
  const out: PaintPoint[] = [points[0]];

  const evalQuad = (p0: PaintPoint, p1: PaintPoint, p2: PaintPoint, steps: number) => {
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const inv = 1 - t;
      const x = inv * inv * p0.x + 2 * inv * t * p1.x + t * t * p2.x;
      const y = inv * inv * p0.y + 2 * inv * t * p1.y + t * t * p2.y;
      const last = out[out.length - 1];
      if (Math.hypot(x - last.x, y - last.y) >= 3.5 || s === steps) {
        out.push({ x, y });
      }
    }
  };

  if (
    points.length >= 4 &&
    Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y) < 3
  ) {
    const n =
      Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y) < 1.5
        ? points.length - 1
        : points.length;
    let cur: PaintPoint = { x: (points[0].x + points[1].x) * 0.5, y: (points[0].y + points[1].y) * 0.5 };
    out[0] = cur;
    for (let i = 1; i <= n; i++) {
      const ctrl = points[i % n];
      const next = points[(i + 1) % n];
      const end: PaintPoint = { x: (ctrl.x + next.x) * 0.5, y: (ctrl.y + next.y) * 0.5 };
      const segLen = Math.hypot(ctrl.x - cur.x, ctrl.y - cur.y) + Math.hypot(end.x - ctrl.x, end.y - ctrl.y);
      const steps = Math.max(2, Math.min(12, Math.floor(segLen / 8)));
      evalQuad(cur, ctrl, end, steps);
      cur = end;
    }
    return out;
  }

  let cur = points[0];
  for (let i = 1; i < points.length; i++) {
    const ctrl = points[i - 1];
    const curr = points[i];
    const mid: PaintPoint = { x: (ctrl.x + curr.x) * 0.5, y: (ctrl.y + curr.y) * 0.5 };
    const segLen = Math.hypot(ctrl.x - cur.x, ctrl.y - cur.y) + Math.hypot(mid.x - ctrl.x, mid.y - ctrl.y);
    const steps = Math.max(2, Math.min(10, Math.floor(segLen / 8)));
    evalQuad(cur, ctrl, mid, steps);
    cur = mid;
  }
  const last = points[points.length - 1];
  if (Math.hypot(last.x - cur.x, last.y - cur.y) >= 0.5) {
    out.push(last);
  }
  return out;
}
