import {
  BRUSH_META,
  BrushType,
  PaintBrushDynamics,
  PaintPoint,
  PaintStroke,
  createSeededRandom,
  hashString,
} from './paintModels';
import { evaluateTaperScale } from './strokeSmoother';

/**
 * Computes a silky, natural brush width multiplier (0.18..1.42) from stylus pressure
 * or drawing velocity when using finger/mouse.
 */
export function computeDynamicPointWidth(
  pressure: number,
  velocityPxPerMs: number,
  flexibility: number,
  prevWidth: number,
  hasRealPressure: boolean
): number {
  const flex = Math.max(0, Math.min(1, flexibility));
  if (flex < 0.02) return 1;

  let rawTarget = 1;
  if (hasRealPressure) {
    // Expressive stylus pressure curve (soft light touches taper gracefully, firm presses swell plushly)
    const p = Math.max(0.05, Math.min(1, pressure));
    const curved = Math.pow(p, 0.78);
    const minW = 1 - flex * 0.78;
    const maxW = 1 + flex * 0.36;
    rawTarget = minW + (maxW - minW) * curved;
  } else {
    // Velocity dynamics for touch / mouse: slow controlled lines stay full & rich, fast flicks taper smoothly
    const normSpeed = Math.max(0, Math.min(1, velocityPxPerMs / 2.8));
    const easedSpeed = normSpeed * normSpeed * (3 - 2 * normSpeed);
    const slowBoost = 1 + flex * 0.14;
    const fastSlim = 1 - flex * 0.62;
    rawTarget = slowBoost + (fastSlim - slowBoost) * easedSpeed;
  }

  // Smooth EMA damping so width never jumps abruptly
  const alpha = 0.28 + (1 - flex) * 0.22;
  return Math.max(0.16, Math.min(1.42, prevWidth + (rawTarget - prevWidth) * alpha));
}

/**
 * Applies Gaussian-like [0.25, 0.5, 0.25] smoothing across point.w values to eliminate thickness jitter.
 */
export function smoothPointWidths(points: PaintPoint[], passes = 3): PaintPoint[] {
  if (points.length < 3 || passes <= 0) return points;
  let widths = points.map((p) => p.w ?? 1);
  for (let pass = 0; pass < passes; pass++) {
    const next = new Array<number>(widths.length);
    next[0] = widths[0];
    next[widths.length - 1] = widths[widths.length - 1];
    for (let i = 1; i < widths.length - 1; i++) {
      next[i] = widths[i - 1] * 0.25 + widths[i] * 0.5 + widths[i + 1] * 0.25;
    }
    widths = next;
  }
  return points.map((p, i) => ({ ...p, w: widths[i] }));
}

function evalCatmullRomPointWithWidth(
  p0: PaintPoint,
  p1: PaintPoint,
  p2: PaintPoint,
  p3: PaintPoint,
  u: number
): { x: number; y: number; w: number } {
  const dt01 = Math.max(0.05, Math.sqrt(Math.hypot(p1.x - p0.x, p1.y - p0.y)));
  const dt12 = Math.max(0.05, Math.sqrt(Math.hypot(p2.x - p1.x, p2.y - p1.y)));
  const dt23 = Math.max(0.05, Math.sqrt(Math.hypot(p3.x - p2.x, p3.y - p2.y)));
  const t0 = 0;
  const t1 = dt01;
  const t2 = t1 + dt12;
  const t3 = t2 + dt23;
  const t = t1 + u * (t2 - t1);

  const lerp = (a: number, b: number, ta: number, tb: number) => {
    const denom = Math.max(1e-4, tb - ta);
    return (a * (tb - t) + b * (t - ta)) / denom;
  };

  const interp = (v0: number, v1: number, v2: number, v3: number) => {
    const a1 = lerp(v0, v1, t0, t1);
    const a2 = lerp(v1, v2, t1, t2);
    const a3 = lerp(v2, v3, t2, t3);
    const b1 = lerp(a1, a2, t0, t2);
    const b2 = lerp(a2, a3, t1, t3);
    return lerp(b1, b2, t1, t2);
  };

  return {
    x: interp(p0.x, p1.x, p2.x, p3.x),
    y: interp(p0.y, p1.y, p2.y, p3.y),
    w: Math.max(0.1, Math.min(1.8, interp(p0.w ?? 1, p1.w ?? 1, p2.w ?? 1, p3.w ?? 1))),
  };
}

/**
 * Builds a silky, curvature-safe, rounded-cap variable-width ribbon polygon for the
 * pro Paint Brush. Interpolates position & width via centripetal Catmull-Rom, applies
 * smooth arc-length entry/exit tapering, and guards tight bends against self-pinching.
 */
export function buildProPaintBrushOutline(
  points: PaintPoint[],
  baseWidth: number,
  dynamics: PaintBrushDynamics,
  startScale = 1,
  endScale = 1,
  extraWidth = 0
): PaintPoint[] {
  if (points.length === 0) return [];

  const effWidth = Math.max(1, baseWidth + extraWidth);
  const tapStart = Math.max(0, Math.min(1, dynamics.taperStart));
  const tapEnd = Math.max(0, Math.min(1, dynamics.taperEnd));

  // Single tap dot -> smooth 24-vertex circle
  if (
    points.length === 1 ||
    (points.length === 2 && Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y) < 0.35)
  ) {
    const w0 = points[0].w ?? 1;
    const r = Math.max(0.6, effWidth * 0.5 * w0 * Math.max(0.45, (startScale + endScale) * 0.5));
    const c = points[0];
    return Array.from({ length: 24 }, (_, i) => {
      const a = (2 * Math.PI * i) / 24;
      return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
    });
  }

  // Deduplicate ultra-close points while preserving endpoints
  const clean: PaintPoint[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = clean[clean.length - 1];
    if (Math.hypot(points[i].x - prev.x, points[i].y - prev.y) >= 0.75) {
      clean.push(points[i]);
    }
  }
  clean.push(points[points.length - 1]);
  if (clean.length < 2) return [];

  // Smooth closed loop detection
  const first = clean[0];
  const last = clean[clean.length - 1];
  const isClosed = clean.length >= 6 && Math.hypot(first.x - last.x, first.y - last.y) < Math.max(4, effWidth * 0.25);

  // Centripetal Catmull-Rom dense sampling for ultra-smooth curves
  const dense: Array<{ x: number; y: number; w: number }> = [];
  const segTargetLen = Math.max(2.2, Math.min(9, effWidth * 0.24));
  const segCount = clean.length - 1;

  for (let i = 0; i < segCount; i++) {
    const p1 = clean[i];
    const p2 = clean[i + 1];
    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (segLen < 0.05) continue;

    const p0 =
      i > 0
        ? clean[i - 1]
        : isClosed
          ? clean[clean.length - 2]
          : {
              x: 2 * p1.x - p2.x,
              y: 2 * p1.y - p2.y,
              w: p1.w ?? 1,
            };
    const p3 =
      i + 2 < clean.length
        ? clean[i + 2]
        : isClosed
          ? clean[1]
          : {
              x: 2 * p2.x - p1.x,
              y: 2 * p2.y - p1.y,
              w: p2.w ?? 1,
            };

    const steps = Math.max(2, Math.min(18, Math.ceil(segLen / segTargetLen)));
    if (i === 0) {
      dense.push({ x: p1.x, y: p1.y, w: p1.w ?? 1 });
    }
    for (let s = 1; s <= steps; s++) {
      const pt = evalCatmullRomPointWithWidth(p0, p1, p2, p3, s / steps);
      const prev = dense[dense.length - 1];
      if (Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 0.45 || (i === segCount - 1 && s === steps)) {
        dense.push(pt);
      }
    }
  }

  if (dense.length < 2) return [];

  // Arc-length table
  const n = dense.length;
  const cumLen = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    cumLen[i] = cumLen[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].y - dense[i - 1].y);
  }
  const totalLen = Math.max(0.5, cumLen[n - 1]);

  // Compute smoothed tangent vectors so sharp corners don't cause normal spikes
  const rawTx = new Float32Array(n);
  const rawTy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = dense[Math.max(0, i - 1)];
    const b = dense[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) {
      rawTx[i] = i > 0 ? rawTx[i - 1] : 1;
      rawTy[i] = i > 0 ? rawTy[i - 1] : 0;
    } else {
      rawTx[i] = dx / len;
      rawTy[i] = dy / len;
    }
  }

  const smoothTx = new Float32Array(n);
  const smoothTy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - 1);
    const i2 = Math.min(n - 1, i + 1);
    const tx = rawTx[i0] * 0.25 + rawTx[i] * 0.5 + rawTx[i2] * 0.25;
    const ty = rawTy[i0] * 0.25 + rawTy[i] * 0.5 + rawTy[i2] * 0.25;
    const len = Math.hypot(tx, ty) || 1;
    smoothTx[i] = tx / len;
    smoothTy[i] = ty / len;
  }

  // Smooth entry & exit taper zones proportional to brush width & total length
  const startTaperDist = isClosed ? 0 : Math.min(totalLen * 0.42, effWidth * (1.2 + tapStart * 5.2) * tapStart);
  const endTaperDist = isClosed ? 0 : Math.min(totalLen * 0.46, effWidth * (1.4 + tapEnd * 6.0) * tapEnd);
  const minStartTipRatio = Math.max(0.08, 1 - tapStart * 0.9);
  const minEndTipRatio = Math.max(0.06, 1 - tapEnd * 0.92);

  const radii = new Float32Array(n);
  const leftPts: PaintPoint[] = [];
  const rightPts: PaintPoint[] = [];

  for (let i = 0; i < n; i++) {
    const s = cumLen[i];
    const t = s / totalLen;
    const manualTaper = evaluateTaperScale(t, startScale, endScale);

    let dynTaper = 1;
    if (startTaperDist > 0.5 && s < startTaperDist) {
      const u = s / startTaperDist;
      const ease = Math.sin((u * Math.PI) / 2);
      dynTaper = Math.min(dynTaper, minStartTipRatio + (1 - minStartTipRatio) * ease);
    }
    const rem = totalLen - s;
    if (endTaperDist > 0.5 && rem < endTaperDist) {
      const u = rem / endTaperDist;
      const ease = Math.sin((u * Math.PI) / 2);
      dynTaper = Math.min(dynTaper, minEndTipRatio + (1 - minEndTipRatio) * ease);
    }

    const r = Math.max(0.45, effWidth * 0.5 * dense[i].w * manualTaper * dynTaper);
    radii[i] = r;

    const nx = -smoothTy[i];
    const ny = smoothTx[i];
    leftPts.push({ x: dense[i].x + nx * r, y: dense[i].y + ny * r });
    rightPts.push({ x: dense[i].x - nx * r, y: dense[i].y - ny * r });
  }

  // Build closed outline with silky 12-step semicircular caps at both ends
  const outline: PaintPoint[] = [];
  const capSteps = 12;

  const startAngle = Math.atan2(rightPts[0].y - dense[0].y, rightPts[0].x - dense[0].x);
  for (let c = 0; c <= capSteps; c++) {
    const a = startAngle - Math.PI * (c / capSteps);
    outline.push({
      x: dense[0].x + radii[0] * Math.cos(a),
      y: dense[0].y + radii[0] * Math.sin(a),
    });
  }

  for (let i = 1; i < n - 1; i++) {
    outline.push(leftPts[i]);
  }

  const endIdx = n - 1;
  const endAngle = Math.atan2(leftPts[endIdx].y - dense[endIdx].y, leftPts[endIdx].x - dense[endIdx].x);
  for (let c = 0; c <= capSteps; c++) {
    const a = endAngle - Math.PI * (c / capSteps);
    outline.push({
      x: dense[endIdx].x + radii[endIdx] * Math.cos(a),
      y: dense[endIdx].y + radii[endIdx] * Math.sin(a),
    });
  }

  for (let i = n - 2; i >= 1; i--) {
    outline.push(rightPts[i]);
  }

  return outline;
}

export interface BristleStrand {
  points: PaintPoint[];
  widthRatio: number;
  alphaScale: number;
}

export interface StampPlacement {
  x: number;
  y: number;
  size: number;
  rotationDeg: number;
  variant: number;
  alphaScale: number;
}

export function resampleByArcLength(points: PaintPoint[], stepDist: number): PaintPoint[] {
  if (points.length <= 1) return points;
  const safeStep = Math.max(1.5, stepDist);
  const out: PaintPoint[] = [points[0]];
  let accumulated = 0;
  let prev = points[0];

  for (let i = 1; i < points.length; i++) {
    const curr = points[i];
    const segLen = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    if (segLen < 0.01) continue;
    let cursor = safeStep - accumulated;
    while (cursor <= segLen) {
      const t = Math.max(0, Math.min(1, cursor / segLen));
      out.push({
        x: prev.x + (curr.x - prev.x) * t,
        y: prev.y + (curr.y - prev.y) * t,
        pressure: (prev.pressure ?? 1) + ((curr.pressure ?? 1) - (prev.pressure ?? 1)) * t,
      });
      cursor += safeStep;
    }
    accumulated = Math.max(0, segLen - (cursor - safeStep));
    prev = curr;
  }

  const last = points[points.length - 1];
  const lastOut = out[out.length - 1];
  if (Math.hypot(last.x - lastOut.x, last.y - lastOut.y) > 0.5) {
    out.push(last);
  }
  return out;
}

export function buildMarkerStreaks(stroke: PaintStroke): BristleStrand[] {
  if (stroke.points.length < 2) return [];
  const sampled = resampleByArcLength(
    stroke.points,
    Math.max(5, Math.min(18, stroke.strokeWidth * 0.55))
  );
  if (sampled.length < 2) return [];

  const laneOffsets = [-0.34, -0.11, 0.12, 0.34];
  const n = sampled.length;
  const denom = Math.max(1, n - 1);

  return laneOffsets.map((baseOffset, idx) => {
    const pts: PaintPoint[] = [];
    for (let i = 0; i < n; i++) {
      const pPrev = sampled[Math.max(0, i - 1)];
      const pNext = sampled[Math.min(n - 1, i + 1)];
      const dx = pNext.x - pPrev.x;
      const dy = pNext.y - pPrev.y;
      const len = Math.max(0.001, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;
      const taper = evaluateTaperScale(i / denom, stroke.startWidthScale, stroke.endWidthScale);
      const dist = baseOffset * stroke.strokeWidth * taper;
      pts.push({ x: sampled[i].x + nx * dist, y: sampled[i].y + ny * dist });
    }
    return {
      points: pts,
      widthRatio: 0.09,
      alphaScale: idx === 0 || idx === 3 ? 0.26 : 0.18,
    };
  });
}

export function buildCalligraphyOutlinePoints(
  points: PaintPoint[],
  baseWidth: number,
  startScale: number,
  endScale: number,
  nibAngleDeg = -40,
  extraWidth = 0
): PaintPoint[] {
  if (points.length === 0) return [];
  const sampled = resampleByArcLength(points, Math.max(2.5, Math.min(10, baseWidth * 0.28)));
  if (sampled.length < 2) return [];

  const rad = (nibAngleDeg * Math.PI) / 180;
  const nibX = Math.cos(rad);
  const nibY = Math.sin(rad);

  const n = sampled.length;
  const rawFactors = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const pPrev = sampled[Math.max(0, i - 1)];
    const pNext = sampled[Math.min(n - 1, i + 1)];
    const dx = pNext.x - pPrev.x;
    const dy = pNext.y - pPrev.y;
    const len = Math.max(0.001, Math.hypot(dx, dy));
    const tx = dx / len;
    const ty = dy / len;
    const perp = Math.max(0, Math.min(1, Math.abs(tx * nibY - ty * nibX)));
    rawFactors[i] = 0.2 + 0.88 * perp;
  }

  const smoothFactors = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const f0 = rawFactors[Math.max(0, i - 1)];
    const f1 = rawFactors[i];
    const f2 = rawFactors[Math.min(n - 1, i + 1)];
    smoothFactors[i] = f0 * 0.25 + f1 * 0.5 + f2 * 0.25;
  }

  const leftPts: PaintPoint[] = [];
  const rightPts: PaintPoint[] = [];
  const denom = Math.max(1, n - 1);

  for (let i = 0; i < n; i++) {
    const pPrev = sampled[Math.max(0, i - 1)];
    const pNext = sampled[Math.min(n - 1, i + 1)];
    const dx = pNext.x - pPrev.x;
    const dy = pNext.y - pPrev.y;
    const len = Math.max(0.001, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;

    const t = i / denom;
    const taperScale = evaluateTaperScale(t, startScale, endScale);
    const endCap =
      t < 0.04 ? 0.65 + 0.35 * (t / 0.04) : t > 0.96 ? 0.65 + 0.35 * ((1 - t) / 0.04) : 1;
    const halfW = (baseWidth * taperScale * smoothFactors[i] * endCap + extraWidth) * 0.5;
    leftPts.push({ x: sampled[i].x + nx * halfW, y: sampled[i].y + ny * halfW });
    rightPts.push({ x: sampled[i].x - nx * halfW, y: sampled[i].y - ny * halfW });
  }

  return [...leftPts, ...rightPts.reverse()];
}

export function buildInkPenOutlinePoints(
  _strokeId: string,
  points: PaintPoint[],
  baseWidth: number,
  startScale: number,
  endScale: number,
  extraWidth = 0
): PaintPoint[] {
  if (points.length < 2) return [];
  const sampled = resampleByArcLength(points, Math.max(2.5, Math.min(10, baseWidth * 0.32)));
  if (sampled.length < 2) return [];

  const n = sampled.length;
  const denom = Math.max(1, n - 1);
  const leftPts: PaintPoint[] = [];
  const rightPts: PaintPoint[] = [];

  for (let i = 0; i < n; i++) {
    const pPrev = sampled[Math.max(0, i - 1)];
    const pNext = sampled[Math.min(n - 1, i + 1)];
    const dx = pNext.x - pPrev.x;
    const dy = pNext.y - pPrev.y;
    const len = Math.max(0.001, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;

    const t = i / denom;
    const taper = evaluateTaperScale(t, startScale, endScale);
    const halfW = (baseWidth * taper + extraWidth) * 0.5;

    leftPts.push({ x: sampled[i].x + nx * halfW, y: sampled[i].y + ny * halfW });
    rightPts.push({ x: sampled[i].x - nx * halfW, y: sampled[i].y - ny * halfW });
  }

  return [...leftPts, ...rightPts.reverse()];
}

/**
 * Packed [x, y, r, alpha] quads for dry-media Charcoal cotton-paper tooth.
 */
export function buildCharcoalGrains(stroke: PaintStroke): Float32Array {
  if (stroke.points.length === 0) return new Float32Array(0);
  const sampled = resampleByArcLength(
    stroke.points,
    Math.max(2.5, Math.min(8, stroke.strokeWidth * 0.24))
  );
  const rand = createSeededRandom(hashString(stroke.id) ^ 0x5a3c);
  const halfSpread = Math.max(2.2, stroke.strokeWidth * 0.56);
  const perStepCount = Math.max(5, Math.min(22, Math.floor(stroke.strokeWidth * 0.72)));
  const baseDotR = Math.max(0.9, stroke.strokeWidth * 0.1);

  const out: number[] = [];
  const n = sampled.length;
  const denom = Math.max(1, n - 1);
  const toothPhase = rand() * 6.28;

  for (let i = 0; i < n; i++) {
    const pPrev = sampled[Math.max(0, i - 1)];
    const pNext = sampled[Math.min(n - 1, i + 1)];
    const dx = pNext.x - pPrev.x;
    const dy = pNext.y - pPrev.y;
    const len = Math.max(0.001, Math.hypot(dx, dy));
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;

    const t = i / denom;
    const tScale = evaluateTaperScale(t, stroke.startWidthScale, stroke.endWidthScale);
    const spread = halfSpread * tScale;
    const toothDensity = 0.65 + 0.35 * Math.sin(i * 0.75 + toothPhase);

    for (let g = 0; g < perStepCount; g++) {
      if (rand() > toothDensity && g > 1) continue;
      const u = rand() + rand() - 1;
      const along = (rand() - 0.5) * (stroke.strokeWidth * 0.35);
      const lat = u * spread;
      const gx = sampled[i].x + tx * along + nx * lat;
      const gy = sampled[i].y + ty * along + ny * lat;
      const edgeFade = Math.max(0.22, Math.min(1, 1 - Math.abs(u) * 0.65));
      const r = Math.max(0.6, (0.45 + rand() * 0.95) * baseDotR * tScale);
      const alpha = (0.24 + rand() * 0.56) * edgeFade;
      out.push(gx, gy, r, alpha);
    }
  }
  return new Float32Array(out);
}

/**
 * Packed [x, y, r, alpha] quads for 2B Graphite Pencil tooth.
 */
export function buildPencilGrains(stroke: PaintStroke): Float32Array {
  if (stroke.points.length === 0) return new Float32Array(0);
  const sampled = resampleByArcLength(
    stroke.points,
    Math.max(2.0, Math.min(7, stroke.strokeWidth * 0.22))
  );
  const rand = createSeededRandom(hashString(stroke.id) ^ 0x2b91);
  const halfSpread = Math.max(1.6, stroke.strokeWidth * 0.44);
  const perStepCount = Math.max(4, Math.min(15, Math.floor(stroke.strokeWidth * 0.55)));
  const baseDotR = Math.max(0.75, stroke.strokeWidth * 0.068);

  const out: number[] = [];
  const n = sampled.length;
  const denom = Math.max(1, n - 1);

  for (let i = 0; i < n; i++) {
    const pPrev = sampled[Math.max(0, i - 1)];
    const pNext = sampled[Math.min(n - 1, i + 1)];
    const dx = pNext.x - pPrev.x;
    const dy = pNext.y - pPrev.y;
    const len = Math.max(0.001, Math.hypot(dx, dy));
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;

    const tScale = evaluateTaperScale(i / denom, stroke.startWidthScale, stroke.endWidthScale);
    const spread = halfSpread * tScale;

    for (let g = 0; g < perStepCount; g++) {
      const u = rand() * 2 - 1;
      const lat = u * spread * 0.9;
      const along = (rand() - 0.5) * stroke.strokeWidth * 0.25;
      const gx = sampled[i].x + tx * along + nx * lat;
      const gy = sampled[i].y + ty * along + ny * lat;
      const r = Math.max(0.55, (0.4 + rand() * 0.75) * baseDotR * tScale);
      const alpha = (0.25 + rand() * 0.5) * Math.max(0.25, Math.min(1, 1 - Math.abs(u) * 0.55));
      out.push(gx, gy, r, alpha);
    }
  }
  return new Float32Array(out);
}

/**
 * Packed [x, y, r, alpha] quads for waxy textured Crayon strokes.
 */
export function buildCrayonGrains(stroke: PaintStroke): Float32Array {
  if (stroke.points.length === 0) return new Float32Array(0);
  const sampled = resampleByArcLength(
    stroke.points,
    Math.max(2.0, Math.min(7.5, stroke.strokeWidth * 0.22))
  );
  const rand = createSeededRandom(hashString(stroke.id) ^ 0x7c41);
  const halfSpread = Math.max(2.0, stroke.strokeWidth * 0.52);
  const perStepCount = Math.max(7, Math.min(26, Math.floor(stroke.strokeWidth * 0.85)));
  const baseDotR = Math.max(1.0, stroke.strokeWidth * 0.11);

  const out: number[] = [];
  const n = sampled.length;
  const denom = Math.max(1, n - 1);
  const waxPhase = rand() * 6.28;

  for (let i = 0; i < n; i++) {
    const pPrev = sampled[Math.max(0, i - 1)];
    const pNext = sampled[Math.min(n - 1, i + 1)];
    const dx = pNext.x - pPrev.x;
    const dy = pNext.y - pPrev.y;
    const len = Math.max(0.001, Math.hypot(dx, dy));
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;

    const tScale = evaluateTaperScale(i / denom, stroke.startWidthScale, stroke.endWidthScale);
    const spread = halfSpread * tScale;
    const paperWave = 0.72 + 0.28 * Math.sin(i * 0.9 + waxPhase);

    for (let g = 0; g < perStepCount; g++) {
      if (rand() > paperWave && g > 2) continue;
      // Uniform-ish wax nib distribution with subtle edge grit
      const u = rand() * 2 - 1;
      const lat = u * spread * (0.86 + rand() * 0.2);
      const along = (rand() - 0.5) * stroke.strokeWidth * 0.34;
      const gx = sampled[i].x + tx * along + nx * lat;
      const gy = sampled[i].y + ty * along + ny * lat;
      const tooth = Math.sin(gx * 0.24) * Math.cos(gy * 0.24);
      if (tooth < -0.52 && Math.abs(u) > 0.42) continue;
      const r = Math.max(0.7, (0.55 + rand() * 0.85) * baseDotR * tScale);
      const alpha = (0.38 + rand() * 0.52) * Math.max(0.32, 1 - Math.abs(u) * 0.48);
      out.push(gx, gy, r, alpha);
    }
  }
  return new Float32Array(out);
}

/**
 * Packed [x, y, r] triplets for Airbrush mist particles.
 */
export function buildAirbrushDots(stroke: PaintStroke): Float32Array {
  if (stroke.points.length === 0) return new Float32Array(0);
  const baseRadius = stroke.strokeWidth * 1.25;
  const rand = createSeededRandom(hashString(stroke.id));
  const count = Math.max(4, Math.min(22, Math.floor(stroke.strokeWidth * 0.55)));
  const stepDist = Math.max(8, stroke.strokeWidth * 0.45);
  const sampled = resampleByArcLength(stroke.points, stepDist);
  const baseDotRadius = Math.max(1.4, stroke.strokeWidth * 0.07);

  const out = new Float32Array(sampled.length * count * 3);
  let outIdx = 0;
  const denom = Math.max(1, sampled.length - 1);

  for (let idx = 0; idx < sampled.length; idx++) {
    const point = sampled[idx];
    const tScale = evaluateTaperScale(idx / denom, stroke.startWidthScale, stroke.endWidthScale);
    const radius = baseRadius * tScale;
    const dotR = Math.max(0.8, baseDotRadius * tScale);
    for (let i = 0; i < count; i++) {
      const angle = rand() * 2 * Math.PI;
      const dist = (rand() * 0.65 + rand() * 0.35) * radius;
      out[outIdx++] = point.x + dist * Math.cos(angle);
      out[outIdx++] = point.y + dist * Math.sin(angle);
      out[outIdx++] = dotR;
    }
  }
  return out;
}

export function computeStampPlacements(stroke: PaintStroke): StampPlacement[] {
  if (stroke.points.length === 0 || !BRUSH_META[stroke.brushType].isStampPattern) return [];

  const rand = createSeededRandom(hashString(stroke.id) ^ 0x3f7a);
  const spacing = (() => {
    switch (stroke.brushType) {
      case BrushType.PATTERN_LOVE:
        return Math.max(16, stroke.strokeWidth * 1.45);
      case BrushType.PATTERN_SPACE:
        return Math.max(20, stroke.strokeWidth * 1.7);
      case BrushType.PATTERN_BUBBLE:
        return Math.max(15, stroke.strokeWidth * 1.32);
      case BrushType.PATTERN_SPARKLE:
        return Math.max(16, stroke.strokeWidth * 1.42);
      case BrushType.PATTERN_FLOWER:
        return Math.max(18, stroke.strokeWidth * 1.55);
      case BrushType.PATTERN_LEAF:
        return Math.max(16, stroke.strokeWidth * 1.35);
      case BrushType.CUSTOM_PATTERN:
        return Math.max(26, stroke.strokeWidth * 3.2);
      default:
        return stroke.strokeWidth * 1.4;
    }
  })();

  const sampled = stroke.points.length === 1 ? stroke.points : resampleByArcLength(stroke.points, spacing);
  const out: StampPlacement[] = [];
  const n = sampled.length;
  const denom = Math.max(1, n - 1);

  for (let i = 0; i < n; i++) {
    const pt = sampled[i];
    const pPrev = sampled[Math.max(0, i - 1)];
    const pNext = sampled[Math.min(n - 1, i + 1)];
    const dx = pNext.x - pPrev.x;
    const dy = pNext.y - pPrev.y;
    const len = Math.max(0.001, Math.hypot(dx, dy));
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;
    const tangentDeg = (Math.atan2(ty, tx) * 180) / Math.PI;

    const t = i / denom;
    const taperScale = evaluateTaperScale(t, stroke.startWidthScale, stroke.endWidthScale);
    const baseSize = stroke.strokeWidth * 1.15 * taperScale;

    if (stroke.brushType === BrushType.PATTERN_LEAF) {
      const side = i % 2 === 0 ? 1 : -1;
      const latOffset = side * stroke.strokeWidth * 0.42 * taperScale;
      const rot = tangentDeg + side * (36 + rand() * 16);
      const sz = baseSize * (0.85 + rand() * 0.35);
      out.push({
        x: pt.x + nx * latOffset,
        y: pt.y + ny * latOffset,
        size: Math.max(6, sz),
        rotationDeg: rot,
        variant: i % 2,
        alphaScale: 0.88 + rand() * 0.12,
      });
    } else if (stroke.brushType === BrushType.PATTERN_SPACE) {
      const scatter = (rand() - 0.5) * stroke.strokeWidth * 0.55 * taperScale;
      const variant = i % 3;
      const sz =
        baseSize *
        (variant === 0 ? 1.08 + rand() * 0.25 : variant === 1 ? 0.86 + rand() * 0.3 : 0.72 + rand() * 0.26);
      const rot = variant === 0 ? -22 + rand() * 26 : (rand() - 0.5) * 40;
      out.push({
        x: pt.x + nx * scatter,
        y: pt.y + ny * scatter,
        size: Math.max(7, sz),
        rotationDeg: rot,
        variant,
        alphaScale: 0.85 + rand() * 0.15,
      });
    } else if (stroke.brushType === BrushType.PATTERN_BUBBLE) {
      const scatter = (rand() - 0.5) * stroke.strokeWidth * 0.5 * taperScale;
      const sz = baseSize * (0.7 + rand() * 0.65);
      out.push({
        x: pt.x + nx * scatter,
        y: pt.y + ny * scatter,
        size: Math.max(6, sz),
        rotationDeg: 0,
        variant: i % 3,
        alphaScale: 0.8 + rand() * 0.2,
      });
    } else if (stroke.brushType === BrushType.PATTERN_LOVE) {
      const scatter = (rand() - 0.5) * stroke.strokeWidth * 0.35 * taperScale;
      const rot = (rand() - 0.5) * 34;
      const sz = baseSize * (0.8 + rand() * 0.42);
      out.push({
        x: pt.x + nx * scatter,
        y: pt.y + ny * scatter,
        size: Math.max(7, sz),
        rotationDeg: rot,
        variant: i % 2,
        alphaScale: 0.86 + rand() * 0.14,
      });
    } else if (stroke.brushType === BrushType.PATTERN_SPARKLE || stroke.brushType === BrushType.PATTERN_FLOWER) {
      const scatter = (rand() - 0.5) * stroke.strokeWidth * 0.36 * taperScale;
      const rot = rand() * 60;
      const sz = baseSize * (0.82 + rand() * 0.42);
      out.push({
        x: pt.x + nx * scatter,
        y: pt.y + ny * scatter,
        size: Math.max(7, sz),
        rotationDeg: rot,
        variant: i % 2,
        alphaScale: 0.85 + rand() * 0.15,
      });
    } else if (stroke.brushType === BrushType.CUSTOM_PATTERN) {
      const isSingleTap = n === 1;
      const scatter = isSingleTap ? 0 : (rand() - 0.5) * stroke.strokeWidth * 0.3 * taperScale;
      const rot = isSingleTap ? 0 : (rand() - 0.5) * 18;
      const sz = Math.max(
        40,
        stroke.strokeWidth * 4.8 * taperScale * (isSingleTap ? 1 : 0.9 + rand() * 0.2)
      );
      out.push({
        x: pt.x + nx * scatter,
        y: pt.y + ny * scatter,
        size: sz,
        rotationDeg: rot,
        variant: 0,
        alphaScale: isSingleTap ? 1 : 0.92 + rand() * 0.08,
      });
    }
  }
  return out;
}
