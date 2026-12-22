import { BrushType, PaintPoint, PaintStroke, makeId } from './paintModels';
import { flattenStrokeCenterline } from './strokeSmoother';

export interface StrokeJunction {
  t: number;
  x: number;
  y: number;
}

export interface TrimResult {
  replacedStroke: PaintStroke;
  resultingStrokes: PaintStroke[];
}

interface PolyProjection {
  t: number;
  projX: number;
  projY: number;
  distance: number;
}

export function getGeometryPolyline(stroke: PaintStroke): PaintPoint[] {
  if (stroke.points.length <= 3) return stroke.points;
  return flattenStrokeCenterline(stroke.points);
}

export function findIntersectionsForStroke(
  target: PaintStroke,
  allStrokes: PaintStroke[]
): StrokeJunction[] {
  if (target.brushType === BrushType.ERASER || target.points.length < 2) return [];
  const polyA = getGeometryPolyline(target);
  if (polyA.length < 2) return [];

  const rawJunctions: StrokeJunction[] = [];

  for (const other of allStrokes) {
    if (other.id === target.id || other.brushType === BrushType.ERASER || other.points.length < 2) continue;
    const polyB = getGeometryPolyline(other);
    if (polyB.length < 2) continue;
    if (!boundingBoxesOverlap(polyA, polyB, 14)) continue;

    for (let i = 0; i < polyA.length - 1; i++) {
      const a1 = polyA[i];
      const a2 = polyA[i + 1];
      const aMinX = Math.min(a1.x, a2.x) - 1;
      const aMaxX = Math.max(a1.x, a2.x) + 1;
      const aMinY = Math.min(a1.y, a2.y) - 1;
      const aMaxY = Math.max(a1.y, a2.y) + 1;

      for (let j = 0; j < polyB.length - 1; j++) {
        const b1 = polyB[j];
        const b2 = polyB[j + 1];
        if (
          Math.max(b1.x, b2.x) < aMinX ||
          Math.min(b1.x, b2.x) > aMaxX ||
          Math.max(b1.y, b2.y) < aMinY ||
          Math.min(b1.y, b2.y) > aMaxY
        ) {
          continue;
        }
        const hit = segmentIntersection(a1, a2, b1, b2);
        if (hit) {
          rawJunctions.push({ t: i + hit[0], x: hit[1], y: hit[2] });
        }
      }
    }

    const tTol = Math.min(18, Math.max(10, Math.min(target.strokeWidth, other.strokeWidth) * 0.45));
    for (const endPt of [polyB[0], polyB[polyB.length - 1]]) {
      const proj = projectPointOntoPolyline(polyA, endPt.x, endPt.y);
      if (proj && proj.distance <= tTol) {
        rawJunctions.push({ t: proj.t, x: proj.projX, y: proj.projY });
      }
    }
  }

  const isClosed = Math.hypot(polyA[0].x - polyA[polyA.length - 1].x, polyA[0].y - polyA[polyA.length - 1].y) < 16;
  for (let i = 0; i < polyA.length - 1; i++) {
    const a1 = polyA[i];
    const a2 = polyA[i + 1];
    for (let j = i + 5; j < polyA.length - 1; j++) {
      if (isClosed && i <= 2 && j >= polyA.length - 4) continue;
      const b1 = polyA[j];
      const b2 = polyA[j + 1];
      const hit = segmentIntersection(a1, a2, b1, b2);
      if (hit) {
        rawJunctions.push({ t: i + hit[0], x: hit[1], y: hit[2] });
      }
    }
  }

  return deduplicateJunctions(rawJunctions, polyA);
}

export function findAllJunctionPoints(
  selectedStrokeIds: Set<string>,
  allStrokes: PaintStroke[]
): PaintPoint[] {
  if (selectedStrokeIds.size === 0) return [];
  const selected = allStrokes.filter((s) => selectedStrokeIds.has(s.id) && s.brushType !== BrushType.ERASER);
  const result: PaintPoint[] = [];
  for (const st of selected) {
    const junctions = findIntersectionsForStroke(st, allStrokes);
    for (const j of junctions) {
      if (!result.some((r) => Math.hypot(r.x - j.x, r.y - j.y) < 10)) {
        result.push({ x: j.x, y: j.y });
      }
    }
  }
  return result;
}

export function trimAtTap(
  selectedStrokes: PaintStroke[],
  allStrokes: PaintStroke[],
  tapX: number,
  tapY: number
): TrimResult | null {
  if (selectedStrokes.length === 0) return null;

  let bestStroke: PaintStroke | null = null;
  let bestPoly: PaintPoint[] = [];
  let bestProj: PolyProjection | null = null;

  for (const stroke of selectedStrokes) {
    if (stroke.brushType === BrushType.ERASER || stroke.points.length < 2) continue;
    const poly = getGeometryPolyline(stroke);
    const proj = projectPointOntoPolyline(poly, tapX, tapY);
    if (!proj) continue;
    const hitThreshold = Math.max(44, stroke.strokeWidth * 0.65 + 26);
    if (proj.distance <= hitThreshold && (!bestProj || proj.distance < bestProj.distance)) {
      bestProj = proj;
      bestStroke = stroke;
      bestPoly = poly;
    }
  }

  if (!bestStroke || !bestProj) return null;
  const tapT = bestProj.t;
  const maxT = bestPoly.length - 1;

  const interiorJunctions = findIntersectionsForStroke(bestStroke, allStrokes)
    .filter((j) => j.t >= 0.03 && j.t <= maxT - 0.03)
    .sort((a, b) => a.t - b.t);

  if (interiorJunctions.length === 0) return null;

  const isClosed =
    Math.hypot(bestPoly[0].x - bestPoly[bestPoly.length - 1].x, bestPoly[0].y - bestPoly[bestPoly.length - 1].y) < 15;

  let resultingPointLists: PaintPoint[][];

  if (isClosed && interiorJunctions.length >= 2) {
    const k = interiorJunctions.length;
    let tappedSpanIdx = k - 1;
    for (let i = 0; i < k - 1; i++) {
      if (tapT >= interiorJunctions[i].t && tapT <= interiorJunctions[i + 1].t) {
        tappedSpanIdx = i;
        break;
      }
    }
    const startJ = interiorJunctions[(tappedSpanIdx + 1) % k];
    const endJ = interiorJunctions[tappedSpanIdx];
    const keptLoopPts =
      startJ.t <= endJ.t
        ? slicePolyline(bestPoly, startJ.t, endJ.t, startJ, endJ)
        : stitchWithoutDuplicateSeam(
            slicePolyline(bestPoly, startJ.t, maxT, startJ, null),
            slicePolyline(bestPoly, 0, endJ.t, null, endJ)
          );
    resultingPointLists = keptLoopPts.length >= 2 ? [keptLoopPts] : [];
  } else {
    const k = interiorJunctions.length;
    let spanIdx = k;
    for (let i = 0; i < k; i++) {
      if (tapT <= interiorJunctions[i].t) {
        spanIdx = i;
        break;
      }
    }
    if (spanIdx === 0) {
      const j0 = interiorJunctions[0];
      const kept = slicePolyline(bestPoly, j0.t, maxT, j0, null);
      resultingPointLists = kept.length >= 2 ? [kept] : [];
    } else if (spanIdx === k) {
      const jLast = interiorJunctions[interiorJunctions.length - 1];
      const kept = slicePolyline(bestPoly, 0, jLast.t, null, jLast);
      resultingPointLists = kept.length >= 2 ? [kept] : [];
    } else {
      const jLeft = interiorJunctions[spanIdx - 1];
      const jRight = interiorJunctions[spanIdx];
      const leftPts = slicePolyline(bestPoly, 0, jLeft.t, null, jLeft);
      const rightPts = slicePolyline(bestPoly, jRight.t, maxT, jRight, null);
      resultingPointLists = [leftPts, rightPts].filter((l) => l.length >= 2);
    }
  }

  const outStrokes = resultingPointLists.map((pts, idx) => ({
    ...bestStroke!,
    id: idx === 0 ? bestStroke!.id : makeId(),
    points: pts,
  }));

  return { replacedStroke: bestStroke, resultingStrokes: outStrokes };
}

function stitchWithoutDuplicateSeam(partA: PaintPoint[], partB: PaintPoint[]): PaintPoint[] {
  if (partA.length === 0) return partB;
  if (partB.length === 0) return partA;
  const out = [...partA];
  const lastA = partA[partA.length - 1];
  const startB = Math.hypot(lastA.x - partB[0].x, lastA.y - partB[0].y) < 1.5 ? 1 : 0;
  for (let i = startB; i < partB.length; i++) out.push(partB[i]);
  return out;
}

function slicePolyline(
  poly: PaintPoint[],
  startT: number,
  endT: number,
  exactStart: StrokeJunction | null,
  exactEnd: StrokeJunction | null
): PaintPoint[] {
  if (poly.length === 0 || endT < startT) return [];
  const out: PaintPoint[] = [];

  const firstPt: PaintPoint = exactStart
    ? {
        x: exactStart.x,
        y: exactStart.y,
        pressure: poly[Math.max(0, Math.min(poly.length - 1, Math.floor(startT)))].pressure,
      }
    : evalPolylineAt(poly, startT);
  out.push(firstPt);

  const firstInt = Math.floor(startT) + 1;
  const lastInt = Math.ceil(endT) - 1;
  for (let idx = firstInt; idx <= lastInt; idx++) {
    if (idx >= 0 && idx < poly.length) {
      const p = poly[idx];
      const lastOut = out[out.length - 1];
      if (Math.hypot(p.x - lastOut.x, p.y - lastOut.y) >= 0.75) out.push(p);
    }
  }

  const lastPt: PaintPoint = exactEnd
    ? {
        x: exactEnd.x,
        y: exactEnd.y,
        pressure: poly[Math.max(0, Math.min(poly.length - 1, Math.floor(endT)))].pressure,
      }
    : evalPolylineAt(poly, endT);
  const tail = out[out.length - 1];
  if (Math.hypot(lastPt.x - tail.x, lastPt.y - tail.y) >= 0.75 || out.length === 1) {
    out.push(lastPt);
  }
  return out;
}

function evalPolylineAt(poly: PaintPoint[], t: number): PaintPoint {
  const clamped = Math.max(0, Math.min(poly.length - 1, t));
  const seg = Math.max(0, Math.min(Math.max(0, poly.length - 2), Math.floor(clamped)));
  const frac = Math.max(0, Math.min(1, clamped - seg));
  const a = poly[seg];
  const b = poly[Math.min(poly.length - 1, seg + 1)];
  return {
    x: a.x + (b.x - a.x) * frac,
    y: a.y + (b.y - a.y) * frac,
    pressure: (a.pressure ?? 1) + ((b.pressure ?? 1) - (a.pressure ?? 1)) * frac,
    timestamp: a.timestamp,
  };
}

function projectPointOntoPolyline(poly: PaintPoint[], px: number, py: number): PolyProjection | null {
  if (poly.length < 2) return null;
  let bestDist = Infinity;
  let bestT = 0;
  let bestX = poly[0].x;
  let bestY = poly[0].y;

  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const u = lenSq < 1e-4 ? 0 : Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / lenSq));
    const rx = a.x + u * dx;
    const ry = a.y + u * dy;
    const d = Math.hypot(px - rx, py - ry);
    if (d < bestDist) {
      bestDist = d;
      bestT = i + u;
      bestX = rx;
      bestY = ry;
    }
  }
  return { t: bestT, projX: bestX, projY: bestY, distance: bestDist };
}

function segmentIntersection(
  a1: PaintPoint,
  a2: PaintPoint,
  b1: PaintPoint,
  b2: PaintPoint
): [number, number, number] | null {
  const x1 = a1.x;
  const y1 = a1.y;
  const x2 = a2.x;
  const y2 = a2.y;
  const x3 = b1.x;
  const y3 = b1.y;
  const x4 = b2.x;
  const y4 = b2.y;

  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < 1e-5) return null;

  const u = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  const v = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;

  if (u >= -1e-4 && u <= 1.0001 && v >= -1e-4 && v <= 1.0001) {
    const uClamped = Math.max(0, Math.min(1, u));
    return [uClamped, x1 + uClamped * (x2 - x1), y1 + uClamped * (y2 - y1)];
  }
  return null;
}

function boundingBoxesOverlap(polyA: PaintPoint[], polyB: PaintPoint[], margin: number): boolean {
  let minAx = Infinity;
  let minAy = Infinity;
  let maxAx = -Infinity;
  let maxAy = -Infinity;
  for (const p of polyA) {
    if (p.x < minAx) minAx = p.x;
    if (p.x > maxAx) maxAx = p.x;
    if (p.y < minAy) minAy = p.y;
    if (p.y > maxAy) maxAy = p.y;
  }

  let minBx = Infinity;
  let minBy = Infinity;
  let maxBx = -Infinity;
  let maxBy = -Infinity;
  for (const p of polyB) {
    if (p.x < minBx) minBx = p.x;
    if (p.x > maxBx) maxBx = p.x;
    if (p.y < minBy) minBy = p.y;
    if (p.y > maxBy) maxBy = p.y;
  }

  return (
    maxAx + margin >= minBx &&
    minAx - margin <= maxBx &&
    maxAy + margin >= minBy &&
    minAy - margin <= maxBy
  );
}

function deduplicateJunctions(raw: StrokeJunction[], poly: PaintPoint[]): StrokeJunction[] {
  if (raw.length === 0) return [];
  const sorted = [...raw].sort((a, b) => a.t - b.t);
  const result: StrokeJunction[] = [];
  for (const j of sorted) {
    const prev = result[result.length - 1];
    if (!prev || Math.hypot(j.x - prev.x, j.y - prev.y) > 8 || Math.abs(j.t - prev.t) > 0.35) {
      result.push(j);
    }
  }
  if (
    result.length >= 2 &&
    Math.hypot(poly[0].x - poly[poly.length - 1].x, poly[0].y - poly[poly.length - 1].y) < 12
  ) {
    if (Math.hypot(result[0].x - result[result.length - 1].x, result[0].y - result[result.length - 1].y) < 8) {
      result.pop();
    }
  }
  return result;
}
