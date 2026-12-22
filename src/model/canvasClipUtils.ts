import { PaintPoint } from './paintModels';

export function isInsideCanvas(
  x: number,
  y: number,
  canvasW: number,
  canvasH: number,
  eps = 0.001
): boolean {
  return x >= -eps && x <= canvasW + eps && y >= -eps && y <= canvasH + eps;
}

/**
 * Liang-Barsky line-rectangle clipping so strokes starting outside the artboard
 * begin cleanly at the exact border entry point without smearing along the edge.
 */
export function clipSegmentToCanvas(
  a: PaintPoint,
  b: PaintPoint,
  canvasW: number,
  canvasH: number
): [PaintPoint, PaintPoint] | null {
  if (canvasW <= 0 || canvasH <= 0) return null;

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;

  const p = [-dx, dx, -dy, dy];
  const q = [a.x, canvasW - a.x, a.y, canvasH - a.y];

  for (let i = 0; i < 4; i++) {
    const pi = p[i];
    const qi = q[i];
    if (Math.abs(pi) < 1e-6) {
      if (qi < 0) return null;
    } else {
      const r = qi / pi;
      if (pi < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }

  if (t0 > t1) return null;

  const clampX = (v: number) => Math.max(0, Math.min(canvasW, v));
  const clampY = (v: number) => Math.max(0, Math.min(canvasH, v));
  const pa = a.pressure ?? 1;
  const pb = b.pressure ?? 1;

  const clippedStart: PaintPoint =
    t0 <= 0
      ? { x: clampX(a.x), y: clampY(a.y), pressure: pa, timestamp: a.timestamp }
      : {
          x: clampX(a.x + t0 * dx),
          y: clampY(a.y + t0 * dy),
          pressure: pa + t0 * (pb - pa),
          timestamp: a.timestamp,
        };

  const clippedEnd: PaintPoint =
    t1 >= 1
      ? { x: clampX(b.x), y: clampY(b.y), pressure: pb, timestamp: b.timestamp }
      : {
          x: clampX(a.x + t1 * dx),
          y: clampY(a.y + t1 * dy),
          pressure: pa + t1 * (pb - pa),
          timestamp: b.timestamp,
        };

  return [clippedStart, clippedEnd];
}
