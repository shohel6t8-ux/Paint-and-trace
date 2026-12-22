import { BRUSH_META, PaintPoint, PaintStroke, StrokeSmoothing } from './paintModels';
import { distanceToSegment, rdpSimplify, smoothStroke } from './strokeSmoother';

export interface DetectedShapeSpec {
  id: string;
  label: string;
  isCrispGeometry: boolean;
}

export const DETECTED_SHAPES = {
  CIRCLE: { id: 'CIRCLE', label: 'Circle', isCrispGeometry: false },
  OVAL: { id: 'OVAL', label: 'Ellipse', isCrispGeometry: false },
  ARC: { id: 'ARC', label: 'Arc', isCrispGeometry: false },
  LINE: { id: 'LINE', label: 'Straight Line', isCrispGeometry: true },
  CURVED_LINE: { id: 'CURVED_LINE', label: 'Curved Line', isCrispGeometry: false },
  TRIANGLE: { id: 'TRIANGLE', label: 'Triangle', isCrispGeometry: true },
  SQUARE: { id: 'SQUARE', label: 'Square', isCrispGeometry: true },
  RECTANGLE: { id: 'RECTANGLE', label: 'Rectangle', isCrispGeometry: true },
  QUADRILATERAL: { id: 'QUADRILATERAL', label: 'Quadrilateral', isCrispGeometry: true },
  POLYGON: { id: 'POLYGON', label: 'Polygon', isCrispGeometry: true },
  STAR: { id: 'STAR', label: 'Star', isCrispGeometry: true },
  SPIRAL: { id: 'SPIRAL', label: 'Spiral', isCrispGeometry: false },
  WAVE: { id: 'WAVE', label: 'Wave', isCrispGeometry: false },
  ZIGZAG: { id: 'ZIGZAG', label: 'Zigzag', isCrispGeometry: true },
} as const;

export interface ShapeSuggestion {
  strokeId: string;
  shapeType: DetectedShapeSpec;
  suggestedPoints: PaintPoint[];
}

export function detectShape(stroke: PaintStroke): ShapeSuggestion | null {
  if (!BRUSH_META[stroke.brushType].supportsShapeAutoSmooth) return null;
  const pts = stroke.points;
  if (pts.length < 2) return null;

  const first = pts[0];
  const last = pts[pts.length - 1];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let totalArc = 0;

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if (i > 0) totalArc += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
  }

  const diag = Math.hypot(maxX - minX, maxY - minY);
  if (totalArc < 55) return null;

  // 1. Straight Line
  if (pts.length >= 2 && chord >= 65 && totalArc > 0 && chord / totalArc >= 0.945) {
    let maxDev = 0;
    for (const p of pts) {
      const dev = distanceToSegment(p.x, p.y, first.x, first.y, last.x, last.y);
      if (dev > maxDev) maxDev = dev;
    }
    if (maxDev <= Math.max(14, chord * 0.045)) {
      const mid: PaintPoint = {
        x: (first.x + last.x) * 0.5,
        y: (first.y + last.y) * 0.5,
        pressure: first.pressure,
        timestamp: first.timestamp,
      };
      return { strokeId: stroke.id, shapeType: DETECTED_SHAPES.LINE, suggestedPoints: [first, mid, last] };
    }
  }

  if (pts.length < 6 || diag < 55) return null;

  // 2. Closed Loop Shapes
  const closedGapLimit = Math.max(65, diag * 0.13);
  const isCompleteClosedLoop = chord <= closedGapLimit && totalArc >= diag * 2.1;

  if (isCompleteClosedLoop) {
    const circleOrOval = tryDetectCompleteCircleOrOval(stroke.id, pts);
    const star = detectStar(stroke.id, pts, diag);
    const polygon = tryDetectPolygon(stroke.id, pts, diag, false);

    if (star) {
      const starErr = meanDistanceToPolyline(pts, star.suggestedPoints);
      const curvedErr = circleOrOval ? meanDistanceToPolyline(pts, circleOrOval.suggestedPoints) : Infinity;
      if (starErr <= curvedErr * 0.78) return star;
    }

    if (polygon && circleOrOval) {
      const polyErr = meanDistanceToPolyline(pts, polygon.suggestedPoints);
      const curvedErr = meanDistanceToPolyline(pts, circleOrOval.suggestedPoints);
      const errRatio = polygon.shapeType.id === 'POLYGON' ? 0.7 : 0.78;
      return polyErr <= curvedErr * errRatio ? polygon : circleOrOval;
    }
    return polygon ?? circleOrOval;
  }

  // Nearly closed Quad / Polygon / Star
  const quadGapLimit = Math.max(85, diag * 0.22);
  if (chord <= quadGapLimit && totalArc >= diag * 2.15) {
    const star = detectStar(stroke.id, pts, diag);
    if (star) return star;
    const poly = tryDetectPolygon(stroke.id, pts, diag, true);
    if (poly) return poly;
  }

  // 3. Spiral
  const spiral = detectSpiral(stroke.id, pts, diag);
  if (spiral) return spiral;

  // 4. Wave / Zigzag
  const waveOrZigzag = detectWaveOrZigzag(stroke.id, pts, diag);
  if (waveOrZigzag) return waveOrZigzag;

  // 5. Open Arc
  const arc = tryDetectOpenArc(stroke.id, pts, first, last, chord);
  if (arc) return arc;

  // 6. Open Curved Line
  return detectCurvedLine(stroke.id, pts, diag, first, last, chord, totalArc);
}

function meanDistanceToPolyline(pts: PaintPoint[], poly: PaintPoint[]): number {
  if (pts.length === 0 || poly.length < 2) return Infinity;
  let sum = 0;
  for (const p of pts) {
    let best = Infinity;
    for (let i = 0; i < poly.length - 1; i++) {
      const a = poly[i];
      const b = poly[i + 1];
      const d = distanceToSegment(p.x, p.y, a.x, a.y, b.x, b.y);
      if (d < best) best = d;
    }
    sum += best;
  }
  return sum / pts.length;
}

function tryDetectCompleteCircleOrOval(strokeId: string, pts: PaintPoint[]): ShapeSuggestion | null {
  let sumWx = 0;
  let sumWy = 0;
  let sumW = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const segLen = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    sumWx += (a.x + b.x) * 0.5 * segLen;
    sumWy += (a.y + b.y) * 0.5 * segLen;
    sumW += segLen;
  }
  if (sumW <= 1) return null;

  const cx = sumWx / sumW;
  const cy = sumWy / sumW;
  const radii = new Float32Array(pts.length);
  let sumR = 0;
  let sweptAngle = 0;
  let prevAngle = Math.atan2(pts[0].y - cy, pts[0].x - cx);

  for (let i = 0; i < pts.length; i++) {
    const dx = pts[i].x - cx;
    const dy = pts[i].y - cy;
    const r = Math.sqrt(dx * dx + dy * dy);
    radii[i] = r;
    sumR += r;
    if (i > 0) {
      const curAngle = Math.atan2(dy, dx);
      let delta = curAngle - prevAngle;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      sweptAngle += delta;
      prevAngle = curAngle;
    }
  }

  const meanR = sumR / pts.length;
  if (meanR < 22 || Math.abs(sweptAngle) < 5.58) return null;

  let varSum = 0;
  for (let i = 0; i < radii.length; i++) {
    const d = radii[i] - meanR;
    varSum += d * d;
  }
  const cv = Math.sqrt(varSum / radii.length) / meanR;

  if (cv < 0.21) {
    const startAngle = Math.atan2(pts[0].y - cy, pts[0].x - cx);
    const dir = sweptAngle >= 0 ? 1 : -1;
    const steps = 72;
    const out: PaintPoint[] = [];
    for (let i = 0; i <= steps; i++) {
      const ang = startAngle + dir * ((2 * Math.PI * i) / steps);
      out.push({
        x: cx + meanR * Math.cos(ang),
        y: cy + meanR * Math.sin(ang),
        pressure: pts[0].pressure,
        timestamp: pts[0].timestamp,
      });
    }
    return { strokeId, shapeType: DETECTED_SHAPES.CIRCLE, suggestedPoints: out };
  }

  // Oval/Ellipse PCA orientation fit
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  let maxAbsU = 0;
  let maxAbsV = 0;
  for (const p of pts) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const u = Math.abs(dx * cosT + dy * sinT);
    const v = Math.abs(-dx * sinT + dy * cosT);
    if (u > maxAbsU) maxAbsU = u;
    if (v > maxAbsV) maxAbsV = v;
  }
  const rx = maxAbsU * 0.97;
  const ry = maxAbsV * 0.97;
  if (rx < 22 || ry < 22) return null;

  const ratio = Math.max(rx, ry) / Math.min(rx, ry);
  if (ratio < 1.15 || ratio > 3.8) return null;

  let ellipseErrSum = 0;
  for (const p of pts) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const u = (dx * cosT + dy * sinT) / rx;
    const v = (-dx * sinT + dy * cosT) / ry;
    ellipseErrSum += Math.abs(Math.sqrt(u * u + v * v) - 1);
  }
  if (ellipseErrSum / pts.length < 0.16) {
    const steps = 72;
    const dir = sweptAngle >= 0 ? 1 : -1;
    const out: PaintPoint[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = dir * ((2 * Math.PI * i) / steps);
      const lu = rx * Math.cos(t);
      const lv = ry * Math.sin(t);
      out.push({
        x: cx + (lu * cosT - lv * sinT),
        y: cy + (lu * sinT + lv * cosT),
        pressure: pts[0].pressure,
        timestamp: pts[0].timestamp,
      });
    }
    return { strokeId, shapeType: DETECTED_SHAPES.OVAL, suggestedPoints: out };
  }

  return null;
}

function tryDetectOpenArc(
  strokeId: string,
  pts: PaintPoint[],
  first: PaintPoint,
  last: PaintPoint,
  chord: number
): ShapeSuggestion | null {
  if (chord < 40 || pts.length < 6) return null;
  const mid = pts[Math.floor(pts.length / 2)];

  const ax = first.x;
  const ay = first.y;
  const bx = mid.x;
  const by = mid.y;
  const cx = last.x;
  const cy = last.y;

  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-3) return null;

  const aSq = ax * ax + ay * ay;
  const bSq = bx * bx + by * by;
  const cSq = cx * cx + cy * cy;

  const ux = (aSq * (by - cy) + bSq * (cy - ay) + cSq * (ay - by)) / d;
  const uy = (aSq * (cx - bx) + bSq * (ax - cx) + cSq * (bx - ax)) / d;
  const radius = Math.hypot(first.x - ux, first.y - uy);
  if (radius < 25 || radius > 2500) return null;

  const midDev = distanceToSegment(mid.x, mid.y, first.x, first.y, last.x, last.y);
  if (midDev < Math.max(18, chord * 0.08)) return null;

  let errSq = 0;
  let swept = 0;
  let prevAng = Math.atan2(pts[0].y - uy, pts[0].x - ux);
  for (let i = 0; i < pts.length; i++) {
    const r = Math.hypot(pts[i].x - ux, pts[i].y - uy);
    const diff = r - radius;
    errSq += diff * diff;
    if (i > 0) {
      const ang = Math.atan2(pts[i].y - uy, pts[i].x - ux);
      let delta = ang - prevAng;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      swept += delta;
      prevAng = ang;
    }
  }
  const rmsErr = Math.sqrt(errSq / pts.length);
  if (rmsErr / radius > 0.14) return null;
  if (Math.abs(swept) < 0.78 || Math.abs(swept) > 5.35) return null;

  const startAng = Math.atan2(first.y - uy, first.x - ux);
  const steps = 48;
  const out: PaintPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const ang = startAng + swept * (i / steps);
    out.push({
      x: ux + radius * Math.cos(ang),
      y: uy + radius * Math.sin(ang),
      pressure: first.pressure,
      timestamp: first.timestamp,
    });
  }
  return { strokeId, shapeType: DETECTED_SHAPES.ARC, suggestedPoints: out };
}

function tryDetectPolygon(
  strokeId: string,
  pts: PaintPoint[],
  diag: number,
  quadsOnly: boolean
): ShapeSuggestion | null {
  const rawOpen =
    Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < Math.max(36, diag * 0.12)
      ? pts.slice(0, -1)
      : pts;
  if (rawOpen.length < 4) return null;

  const cx = rawOpen.reduce((s, p) => s + p.x, 0) / rawOpen.length;
  const cy = rawOpen.reduce((s, p) => s + p.y, 0) / rawOpen.length;
  let cornerIdx = 0;
  let maxDistSq = -1;
  for (let i = 0; i < rawOpen.length; i++) {
    const dx = rawOpen[i].x - cx;
    const dy = rawOpen[i].y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 > maxDistSq) {
      maxDistSq = d2;
      cornerIdx = i;
    }
  }
  const openPts = cornerIdx === 0 ? rawOpen : [...rawOpen.slice(cornerIdx), ...rawOpen.slice(0, cornerIdx)];

  const candidateEpsRatios = [0.085, 0.065, 0.105, 0.125, 0.05];
  for (const ratio of candidateEpsRatios) {
    const eps = diag * ratio;
    const simplified = rdpSimplify([...openPts, openPts[0]], eps);
    let vertices =
      simplified.length >= 2 &&
      Math.hypot(simplified[0].x - simplified[simplified.length - 1].x, simplified[0].y - simplified[simplified.length - 1].y) <
        Math.max(eps, diag * 0.08)
        ? simplified.slice(0, -1)
        : simplified;

    vertices = pruneCollinearVertices(vertices, 158);
    if (vertices.length === 5) {
      vertices = mergeShortestEdge(vertices, diag * 0.14) ?? vertices;
    }

    if (vertices.length === 3 && !quadsOnly) {
      const angles = interiorAnglesDegrees(vertices);
      if (angles.every((a) => a >= 18 && a <= 145) && polygonFitError(pts, vertices) <= Math.max(22, diag * 0.085)) {
        return {
          strokeId,
          shapeType: DETECTED_SHAPES.TRIANGLE,
          suggestedPoints: buildCrispPolygonPoints(vertices),
        };
      }
    } else if (vertices.length === 4) {
      const angles = interiorAnglesDegrees(vertices);
      const sideLens = [0, 1, 2, 3].map((i) => {
        const a = vertices[i];
        const b = vertices[(i + 1) % 4];
        return Math.hypot(b.x - a.x, b.y - a.y);
      });
      const minSideOk = sideLens.every((s) => s >= diag * 0.1);
      const anglesOk = angles.every((a) => a >= 18 && a <= 162);
      const angleSum = angles.reduce((a, b) => a + b, 0);
      const fitErr = polygonFitError(pts, vertices);

      if (minSideOk && anglesOk && angleSum >= 320 && angleSum <= 395 && fitErr <= Math.max(24, diag * 0.09)) {
        const isRectangle = angles.every((a) => a >= 72 && a <= 108);
        if (isRectangle) {
          const rectVerts = rectifyQuadToRectangle(vertices);
          const w = Math.hypot(rectVerts[1].x - rectVerts[0].x, rectVerts[1].y - rectVerts[0].y);
          const h = Math.hypot(rectVerts[2].x - rectVerts[1].x, rectVerts[2].y - rectVerts[1].y);
          const isSquare = Math.min(w, h) / Math.max(1, Math.max(w, h)) >= 0.82;
          const finalVerts = isSquare ? rectifyQuadToSquare(rectVerts) : rectVerts;
          return {
            strokeId,
            shapeType: isSquare ? DETECTED_SHAPES.SQUARE : DETECTED_SHAPES.RECTANGLE,
            suggestedPoints: buildCrispPolygonPoints(finalVerts),
          };
        }
        return {
          strokeId,
          shapeType: DETECTED_SHAPES.QUADRILATERAL,
          suggestedPoints: buildCrispPolygonPoints(vertices),
        };
      }
    }
  }

  if (!quadsOnly) {
    return detectRegularOrGeneralPolygon(strokeId, openPts, pts, diag);
  }
  return null;
}

function pruneCollinearVertices(vertices: PaintPoint[], maxStraightAngleDeg: number): PaintPoint[] {
  let current = vertices;
  while (current.length > 4) {
    const angles = interiorAnglesDegrees(current);
    let flatIdx = 0;
    for (let i = 1; i < angles.length; i++) {
      if (angles[i] > angles[flatIdx]) flatIdx = i;
    }
    if (angles[flatIdx] < maxStraightAngleDeg) break;
    current = current.filter((_, idx) => idx !== flatIdx);
  }
  return current;
}

function mergeShortestEdge(vertices: PaintPoint[], maxMergeLen: number): PaintPoint[] | null {
  const n = vertices.length;
  if (n < 4) return null;
  let minLen = Infinity;
  let minIdx = -1;
  for (let i = 0; i < n; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d < minLen) {
      minLen = d;
      minIdx = i;
    }
  }
  if (minIdx < 0 || minLen > maxMergeLen) return null;
  const a = vertices[minIdx];
  const b = vertices[(minIdx + 1) % n];
  const merged: PaintPoint = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5, pressure: a.pressure, timestamp: a.timestamp };
  const nextIdx = (minIdx + 1) % n;
  const result: PaintPoint[] = [];
  for (let i = 0; i < n; i++) {
    if (i === minIdx) result.push(merged);
    else if (i !== nextIdx) result.push(vertices[i]);
  }
  return result;
}

function polygonFitError(pts: PaintPoint[], vertices: PaintPoint[]): number {
  if (pts.length === 0 || vertices.length < 3) return Infinity;
  const n = vertices.length;
  let sumDist = 0;
  for (const p of pts) {
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const a = vertices[i];
      const b = vertices[(i + 1) % n];
      const d = distanceToSegment(p.x, p.y, a.x, a.y, b.x, b.y);
      if (d < best) best = d;
    }
    sumDist += best;
  }
  return sumDist / pts.length;
}

function rectifyQuadToRectangle(v: PaintPoint[]): PaintPoint[] {
  const cx = v.reduce((s, p) => s + p.x, 0) / v.length;
  const cy = v.reduce((s, p) => s + p.y, 0) / v.length;
  let ang = Math.atan2(v[1].y - v[0].y, v[1].x - v[0].x);
  const quarterTurn = Math.PI / 2;
  const nearestQuarter = Math.round(ang / quarterTurn) * quarterTurn;
  if (Math.abs(ang - nearestQuarter) < (12 * Math.PI) / 180) {
    ang = nearestQuarter;
  }
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  const vx = -uy;
  const vy = ux;

  let maxU = 0;
  let maxV = 0;
  for (const p of v) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    maxU += Math.abs(dx * ux + dy * uy);
    maxV += Math.abs(dx * vx + dy * vy);
  }
  const halfU = Math.max(10, maxU / 4);
  const halfV = Math.max(10, maxV / 4);

  const corners: PaintPoint[] = [
    { x: cx - ux * halfU - vx * halfV, y: cy - uy * halfU - vy * halfV, pressure: v[0].pressure, timestamp: v[0].timestamp },
    { x: cx + ux * halfU - vx * halfV, y: cy + uy * halfU - vy * halfV, pressure: v[0].pressure, timestamp: v[0].timestamp },
    { x: cx + ux * halfU + vx * halfV, y: cy + uy * halfU + vy * halfV, pressure: v[0].pressure, timestamp: v[0].timestamp },
    { x: cx - ux * halfU + vx * halfV, y: cy - uy * halfU + vy * halfV, pressure: v[0].pressure, timestamp: v[0].timestamp },
  ];

  let startIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < 4; i++) {
    const d = Math.hypot(corners[i].x - v[0].x, corners[i].y - v[0].y);
    if (d < bestDist) {
      bestDist = d;
      startIdx = i;
    }
  }
  return [0, 1, 2, 3].map((off) => corners[(startIdx + off) % 4]);
}

function rectifyQuadToSquare(rectVerts: PaintPoint[]): PaintPoint[] {
  const cx = rectVerts.reduce((s, p) => s + p.x, 0) / rectVerts.length;
  const cy = rectVerts.reduce((s, p) => s + p.y, 0) / rectVerts.length;
  const w = Math.hypot(rectVerts[1].x - rectVerts[0].x, rectVerts[1].y - rectVerts[0].y);
  const h = Math.hypot(rectVerts[2].x - rectVerts[1].x, rectVerts[2].y - rectVerts[1].y);
  const half = Math.max(10, (w + h) * 0.25);
  const ang = Math.atan2(rectVerts[1].y - rectVerts[0].y, rectVerts[1].x - rectVerts[0].x);
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  const vx = -uy;
  const vy = ux;
  const side1Sign = (rectVerts[2].x - rectVerts[1].x) * vx + (rectVerts[2].y - rectVerts[1].y) * vy;
  const sV = side1Sign >= 0 ? 1 : -1;

  return [
    { x: cx - ux * half - vx * half * sV, y: cy - uy * half - vy * half * sV, pressure: rectVerts[0].pressure, timestamp: rectVerts[0].timestamp },
    { x: cx + ux * half - vx * half * sV, y: cy + uy * half - vy * half * sV, pressure: rectVerts[0].pressure, timestamp: rectVerts[0].timestamp },
    { x: cx + ux * half + vx * half * sV, y: cy + uy * half + vy * half * sV, pressure: rectVerts[0].pressure, timestamp: rectVerts[0].timestamp },
    { x: cx - ux * half + vx * half * sV, y: cy - uy * half + vy * half * sV, pressure: rectVerts[0].pressure, timestamp: rectVerts[0].timestamp },
  ];
}

function buildCrispPolygonPoints(vertices: PaintPoint[]): PaintPoint[] {
  const out: PaintPoint[] = [];
  const n = vertices.length;
  const lerp = (a: PaintPoint, b: PaintPoint, t: number): PaintPoint => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    pressure: a.pressure,
    timestamp: a.timestamp,
  });
  for (let i = 0; i < n; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    out.push(a, lerp(a, b, 0.04), lerp(a, b, 0.16), lerp(a, b, 0.5), lerp(a, b, 0.84), lerp(a, b, 0.96));
  }
  out.push(vertices[0]);
  return out;
}

function interiorAnglesDegrees(vertices: PaintPoint[]): number[] {
  const n = vertices.length;
  const angles: number[] = [];
  for (let i = 0; i < n; i++) {
    const prev = vertices[(i - 1 + n) % n];
    const curr = vertices[i];
    const next = vertices[(i + 1) % n];
    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const mag1 = Math.hypot(v1x, v1y);
    const mag2 = Math.hypot(v2x, v2y);
    if (mag1 < 1e-3 || mag2 < 1e-3) {
      angles.push(0);
    } else {
      const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (mag1 * mag2)));
      angles.push((Math.acos(dot) * 180) / Math.PI);
    }
  }
  return angles;
}

function detectStar(strokeId: string, pts: PaintPoint[], diag: number): ShapeSuggestion | null {
  if (pts.length < 14 || diag < 70) return null;
  const loop =
    Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < Math.max(36, diag * 0.14)
      ? pts.slice(0, -1)
      : pts;
  const n = loop.length;
  if (n < 12) return null;

  const cx = loop.reduce((s, p) => s + p.x, 0) / n;
  const cy = loop.reduce((s, p) => s + p.y, 0) / n;
  const rawRadii = loop.map((p) => Math.hypot(p.x - cx, p.y - cy));
  const radii = smoothPeriodic1D(rawRadii, 2);
  const meanR = radii.reduce((a, b) => a + b, 0) / n;
  if (meanR < 24) return null;

  const outerPeaks: number[] = [];
  const innerValleys: number[] = [];
  const win = Math.max(1, Math.floor(n / 20));

  for (let i = 0; i < n; i++) {
    let isPeak = true;
    let isValley = true;
    for (let d = 1; d <= win; d++) {
      const rPrev = radii[(i - d + n) % n];
      const rNext = radii[(i + d) % n];
      if (radii[i] < rPrev || radii[i] <= rNext) isPeak = false;
      if (radii[i] > rPrev || radii[i] >= rNext) isValley = false;
    }
    if (isPeak && radii[i] > meanR * 1.12) outerPeaks.push(i);
    if (isValley && radii[i] < meanR * 0.88) innerValleys.push(i);
  }

  if (outerPeaks.length < 4 || outerPeaks.length > 8 || Math.abs(outerPeaks.length - innerValleys.length) > 1) {
    return null;
  }
  const pointCount = outerPeaks.length;
  const meanOuter = outerPeaks.reduce((s, idx) => s + radii[idx], 0) / outerPeaks.length;
  const meanInner = innerValleys.reduce((s, idx) => s + radii[idx], 0) / Math.max(1, innerValleys.length);
  if (meanInner <= 4 || meanOuter / meanInner < 1.42) return null;

  const peakAngles = outerPeaks.map((idx) => Math.atan2(loop[idx].y - cy, loop[idx].x - cx));
  const sortedAngles = [...peakAngles].sort((a, b) => a - b);
  const expectedStep = (2 * Math.PI) / pointCount;
  for (let i = 0; i < sortedAngles.length; i++) {
    const next = i === sortedAngles.length - 1 ? sortedAngles[0] + 2 * Math.PI : sortedAngles[i + 1];
    if (Math.abs(next - sortedAngles[i] - expectedStep) > expectedStep * 0.42) return null;
  }

  const phaseAngle = peakAngles[0];
  const verts: PaintPoint[] = [];
  for (let k = 0; k < pointCount; k++) {
    const outerAng = phaseAngle + k * expectedStep;
    const innerAng = outerAng + expectedStep * 0.5;
    verts.push({
      x: cx + meanOuter * Math.cos(outerAng),
      y: cy + meanOuter * Math.sin(outerAng),
      pressure: pts[0].pressure,
      timestamp: pts[0].timestamp,
    });
    verts.push({
      x: cx + meanInner * Math.cos(innerAng),
      y: cy + meanInner * Math.sin(innerAng),
      pressure: pts[0].pressure,
      timestamp: pts[0].timestamp,
    });
  }

  const crispStar = buildCrispPolygonPoints(verts);
  if (meanDistanceToPolyline(pts, crispStar) > Math.max(26, diag * 0.11)) return null;
  return { strokeId, shapeType: DETECTED_SHAPES.STAR, suggestedPoints: crispStar };
}

function detectRegularOrGeneralPolygon(
  strokeId: string,
  openPts: PaintPoint[],
  origPts: PaintPoint[],
  diag: number
): ShapeSuggestion | null {
  if (openPts.length < 8 || diag < 60) return null;
  for (const ratio of [0.055, 0.042, 0.072]) {
    const eps = diag * ratio;
    const simplified = rdpSimplify([...openPts, openPts[0]], eps);
    let verts =
      simplified.length >= 2 &&
      Math.hypot(simplified[0].x - simplified[simplified.length - 1].x, simplified[0].y - simplified[simplified.length - 1].y) <
        Math.max(eps, diag * 0.08)
        ? simplified.slice(0, -1)
        : simplified;
    verts = pruneCollinearVertices(verts, 160);
    if (verts.length < 5 || verts.length > 8) continue;

    const n = verts.length;
    const angles = interiorAnglesDegrees(verts);
    const sideLens = verts.map((a, i) => {
      const b = verts[(i + 1) % n];
      return Math.hypot(b.x - a.x, b.y - a.y);
    });
    if (!sideLens.every((s) => s >= diag * 0.12)) continue;
    const expectedAngleSum = (n - 2) * 180;
    const angleSum = angles.reduce((a, b) => a + b, 0);
    if (Math.abs(angleSum - expectedAngleSum) > n * 12) continue;
    if (!angles.every((a) => a >= 45 && a <= 158)) continue;

    if (polygonFitError(origPts, verts) > Math.max(20, diag * 0.075)) continue;

    const cx = verts.reduce((s, p) => s + p.x, 0) / n;
    const cy = verts.reduce((s, p) => s + p.y, 0) / n;
    const rList = verts.map((p) => Math.hypot(p.x - cx, p.y - cy));
    const meanR = rList.reduce((a, b) => a + b, 0) / n;
    const rCv = Math.sqrt(rList.reduce((s, r) => s + (r - meanR) ** 2, 0) / n) / Math.max(1, meanR);
    const meanSide = sideLens.reduce((a, b) => a + b, 0) / n;
    const sideCv = Math.sqrt(sideLens.reduce((s, sl) => s + (sl - meanSide) ** 2, 0) / n) / Math.max(1, meanSide);

    const finalVerts =
      rCv < 0.18 && sideCv < 0.22
        ? (() => {
            const baseAng = Math.atan2(verts[0].y - cy, verts[0].x - cx);
            const a1 = Math.atan2(verts[1].y - cy, verts[1].x - cx);
            let stepDiff = a1 - baseAng;
            while (stepDiff > Math.PI) stepDiff -= 2 * Math.PI;
            while (stepDiff < -Math.PI) stepDiff += 2 * Math.PI;
            const dir = stepDiff >= 0 ? 1 : -1;
            return Array.from({ length: n }, (_, k) => {
              const ang = baseAng + dir * ((2 * Math.PI * k) / n);
              return {
                x: cx + meanR * Math.cos(ang),
                y: cy + meanR * Math.sin(ang),
                pressure: origPts[0].pressure,
                timestamp: origPts[0].timestamp,
              };
            });
          })()
        : verts;

    return { strokeId, shapeType: DETECTED_SHAPES.POLYGON, suggestedPoints: buildCrispPolygonPoints(finalVerts) };
  }
  return null;
}

function detectSpiral(strokeId: string, pts: PaintPoint[], diag: number): ShapeSuggestion | null {
  if (pts.length < 16 || diag < 75) return null;
  const dFirstMean =
    pts.slice(1).reduce((s, p) => s + Math.hypot(p.x - pts[0].x, p.y - pts[0].y), 0) / (pts.length - 1);
  const lastPt = pts[pts.length - 1];
  const dLastMean =
    pts.slice(0, -1).reduce((s, p) => s + Math.hypot(p.x - lastPt.x, p.y - lastPt.y), 0) / (pts.length - 1);
  const startIsCore = dFirstMean < dLastMean;
  const ordered = startIsCore ? pts : [...pts].reverse();

  const cx = ordered[0].x;
  const cy = ordered[0].y;
  const radii = new Float32Array(ordered.length);
  const angles = new Float64Array(ordered.length);
  let prevAng = Math.atan2(ordered[1].y - cy, ordered[1].x - cx);
  angles[0] = prevAng;
  angles[1] = prevAng;

  let swept = 0;
  for (let i = 1; i < ordered.length; i++) {
    const dx = ordered[i].x - cx;
    const dy = ordered[i].y - cy;
    radii[i] = Math.sqrt(dx * dx + dy * dy);
    if (i > 1) {
      const cur = Math.atan2(dy, dx);
      let delta = cur - prevAng;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      swept += delta;
      angles[i] = angles[i - 1] + delta;
      prevAng = cur;
    }
  }

  if (Math.abs(swept) < 8.4) return null;
  const maxR = Math.max(...radii);
  if (maxR < 35) return null;

  const dir = swept >= 0 ? 1 : -1;
  const uAngles = Array.from(angles, (a) => Math.abs(a - angles[0]));
  let backwardsCount = 0;
  for (let i = 2; i < uAngles.length; i++) {
    if ((angles[i] - angles[i - 1]) * dir < -0.35) backwardsCount++;
  }
  if (backwardsCount > ordered.length * 0.08) return null;

  let num = 0;
  let den = 0;
  for (let i = 1; i < ordered.length; i++) {
    num += uAngles[i] * radii[i];
    den += uAngles[i] * uAngles[i];
  }
  if (den < 1e-3) return null;
  const b = Math.max(1.5, num / den);

  let errSum = 0;
  for (let i = 1; i < ordered.length; i++) {
    errSum += Math.abs(radii[i] - b * uAngles[i]);
  }
  if (errSum / (ordered.length - 1) > Math.max(24, maxR * 0.24)) return null;

  const totalTheta = Math.abs(swept);
  const steps = Math.max(48, Math.min(160, Math.floor(totalTheta * 16)));
  const out: PaintPoint[] = [];
  const startAng = angles[0];
  for (let s = 0; s <= steps; s++) {
    const thetaMag = totalTheta * (s / steps);
    const ang = startAng + dir * thetaMag;
    const r = b * thetaMag;
    out.push({
      x: cx + r * Math.cos(ang),
      y: cy + r * Math.sin(ang),
      pressure: pts[0].pressure,
      timestamp: pts[0].timestamp,
    });
  }
  return { strokeId, shapeType: DETECTED_SHAPES.SPIRAL, suggestedPoints: startIsCore ? out : out.reverse() };
}

function detectWaveOrZigzag(strokeId: string, pts: PaintPoint[], diag: number): ShapeSuggestion | null {
  if (pts.length < 8 || diag < 90) return null;
  const meanX = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const meanY = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let ux = Math.cos(theta);
  let uy = Math.sin(theta);
  const netVecX = pts[pts.length - 1].x - pts[0].x;
  const netVecY = pts[pts.length - 1].y - pts[0].y;
  if (netVecX * ux + netVecY * uy < 0) {
    ux = -ux;
    uy = -uy;
  }
  const vx = -uy;
  const vy = ux;

  const u = pts.map((p) => (p.x - meanX) * ux + (p.y - meanY) * uy);
  const v = pts.map((p) => (p.x - meanX) * vx + (p.y - meanY) * vy);
  const uSpan = Math.max(...u) - Math.min(...u);
  const vMean = v.reduce((a, b) => a + b, 0) / v.length;
  const vCentered = smoothOpen1D(v.map((val) => val - vMean), 2);
  const vAmp = Math.max(Math.abs(Math.max(...vCentered)), Math.abs(Math.min(...vCentered)));

  if (uSpan < 80 || vAmp < Math.max(14, uSpan * 0.06) || vAmp > uSpan * 0.65) return null;

  let backStep = 0;
  for (let i = 1; i < u.length; i++) {
    if (u[i] < u[i - 1] - 4) backStep += u[i - 1] - u[i];
  }
  if (backStep > uSpan * 0.22) return null;

  const extrema: number[] = [];
  const minAmpThresh = vAmp * 0.35;
  for (let i = 1; i < pts.length - 1; i++) {
    const isPeak = vCentered[i] >= vCentered[i - 1] && vCentered[i] > vCentered[i + 1] && vCentered[i] >= minAmpThresh;
    const isValley = vCentered[i] <= vCentered[i - 1] && vCentered[i] < vCentered[i + 1] && vCentered[i] <= -minAmpThresh;
    if (isPeak || isValley) {
      if (extrema.length === 0) {
        extrema.push(i);
      } else {
        const prevIdx = extrema[extrema.length - 1];
        const sameSign = (vCentered[i] > 0) === (vCentered[prevIdx] > 0);
        if (sameSign) {
          if (Math.abs(vCentered[i]) > Math.abs(vCentered[prevIdx])) extrema[extrema.length - 1] = i;
        } else if (Math.abs(u[i] - u[prevIdx]) >= uSpan * 0.06) {
          extrema.push(i);
        }
      }
    }
  }
  if (extrema.length < 3) return null;

  const uStart = u[0];
  const uEnd = u[u.length - 1];
  if (Math.abs(uEnd - uStart) < uSpan * 0.65) return null;

  const meanAbsV = extrema.reduce((s, idx) => s + Math.abs(vCentered[idx]), 0) / extrema.length;
  const firstSign = vCentered[extrema[0]] >= 0 ? 1 : -1;
  const firstExtU = u[extrema[0]];
  const lastExtU = u[extrema[extrema.length - 1]];

  const zigNodesU: number[] = [u[0]];
  const zigNodesV: number[] = [v[0]];
  const extSpan = Math.max(10, lastExtU - firstExtU);
  for (let k = 0; k < extrema.length; k++) {
    const sign = k % 2 === 0 ? firstSign : -firstSign;
    zigNodesU.push(firstExtU + extSpan * (k / Math.max(1, extrema.length - 1)));
    zigNodesV.push(vMean + sign * meanAbsV);
  }
  zigNodesU.push(u[u.length - 1]);
  zigNodesV.push(v[v.length - 1]);

  const zigWorldVerts: PaintPoint[] = zigNodesU.map((nu, idx) => ({
    x: meanX + nu * ux + zigNodesV[idx] * vx,
    y: meanY + nu * uy + zigNodesV[idx] * vy,
    pressure: pts[0].pressure,
    timestamp: pts[0].timestamp,
  }));
  const zigErr = meanDistanceToPolyline(pts, zigWorldVerts);

  const halfPeriods: number[] = [];
  for (let k = 1; k < extrema.length; k++) {
    halfPeriods.push(Math.abs(u[extrema[k]] - u[extrema[k - 1]]));
  }
  const meanHalfPeriod = Math.max(12, halfPeriods.reduce((a, b) => a + b, 0) / halfPeriods.length);
  const omega = Math.PI / meanHalfPeriod;
  const targetPhase = firstSign > 0 ? Math.PI / 2 : -Math.PI / 2;
  const phi = targetPhase - omega * firstExtU;

  const waveSteps = Math.max(36, Math.min(120, extrema.length * 14));
  const waveOut: PaintPoint[] = [];
  for (let s = 0; s <= waveSteps; s++) {
    const frac = s / waveSteps;
    const us = uStart + (uEnd - uStart) * frac;
    const vs = vMean + meanAbsV * Math.sin(omega * us + phi);
    waveOut.push({
      x: meanX + us * ux + vs * vx,
      y: meanY + us * uy + vs * vy,
      pressure: pts[0].pressure,
      timestamp: pts[0].timestamp,
    });
  }
  const sineErr = meanDistanceToPolyline(pts, waveOut);

  const maxAllowedErr = Math.max(22, meanAbsV * 0.42);
  if (zigErr > maxAllowedErr && sineErr > maxAllowedErr) return null;

  if (zigErr < sineErr * 0.88) {
    const crispZigzag: PaintPoint[] = [];
    for (let k = 0; k < zigWorldVerts.length - 1; k++) {
      const a = zigWorldVerts[k];
      const b = zigWorldVerts[k + 1];
      crispZigzag.push(
        a,
        { x: a.x + (b.x - a.x) * 0.05, y: a.y + (b.y - a.y) * 0.05, pressure: a.pressure, timestamp: a.timestamp },
        { x: a.x + (b.x - a.x) * 0.5, y: a.y + (b.y - a.y) * 0.5, pressure: a.pressure, timestamp: a.timestamp },
        { x: a.x + (b.x - a.x) * 0.95, y: a.y + (b.y - a.y) * 0.95, pressure: a.pressure, timestamp: a.timestamp }
      );
    }
    crispZigzag.push(zigWorldVerts[zigWorldVerts.length - 1]);
    return { strokeId, shapeType: DETECTED_SHAPES.ZIGZAG, suggestedPoints: crispZigzag };
  }

  return { strokeId, shapeType: DETECTED_SHAPES.WAVE, suggestedPoints: waveOut };
}

function detectCurvedLine(
  strokeId: string,
  pts: PaintPoint[],
  diag: number,
  first: PaintPoint,
  last: PaintPoint,
  chord: number,
  totalArc: number
): ShapeSuggestion | null {
  if (pts.length < 6 || chord < 120 || totalArc < 140) return null;
  const ratio = chord / totalArc;
  if (ratio < 0.5 || ratio > 0.944) return null;

  let maxDev = 0;
  for (const p of pts) {
    const d = distanceToSegment(p.x, p.y, first.x, first.y, last.x, last.y);
    if (d > maxDev) maxDev = d;
  }
  if (maxDev < Math.max(22, chord * 0.09)) return null;

  const smoothCurve = smoothStroke(pts, StrokeSmoothing.STEADY);
  if (smoothCurve.length < 6) return null;

  for (let i = 0; i < smoothCurve.length - 12; i += 4) {
    const a = smoothCurve[i];
    for (let j = i + 12; j < smoothCurve.length; j += 4) {
      const b = smoothCurve[j];
      if (Math.hypot(b.x - a.x, b.y - a.y) < Math.max(14, diag * 0.04)) return null;
    }
  }

  if (meanDistanceToPolyline(pts, smoothCurve) > Math.max(18, diag * 0.065)) return null;
  return { strokeId, shapeType: DETECTED_SHAPES.CURVED_LINE, suggestedPoints: smoothCurve };
}

function smoothPeriodic1D(arr: number[], passes: number): number[] {
  const n = arr.length;
  if (n < 4) return arr;
  let cur = [...arr];
  let next = new Array<number>(n);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n; i++) {
      next[i] = 0.25 * cur[(i - 1 + n) % n] + 0.5 * cur[i] + 0.25 * cur[(i + 1) % n];
    }
    [cur, next] = [next, cur];
  }
  return cur;
}

function smoothOpen1D(arr: number[], passes: number): number[] {
  const n = arr.length;
  if (n < 4) return arr;
  let cur = [...arr];
  let next = new Array<number>(n);
  for (let p = 0; p < passes; p++) {
    next[0] = cur[0];
    next[n - 1] = cur[n - 1];
    for (let i = 1; i < n - 1; i++) {
      next[i] = 0.25 * cur[i - 1] + 0.5 * cur[i] + 0.25 * cur[i + 1];
    }
    [cur, next] = [next, cur];
  }
  return cur;
}
