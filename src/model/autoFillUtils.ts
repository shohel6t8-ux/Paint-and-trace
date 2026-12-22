import { PaintPoint, PaintStroke } from './paintModels';
import { renderSingleStroke } from './brushCanvasRenderer';
import { extractInteriorFillGroups } from './filledPathUtils';
import { extractSmoothIsoContours } from './imageTracer';
import { computeBounds } from './strokeSmoother';

export interface EnclosedFillResult {
  /** Groups of closed vector contours (evenodd fill) strictly inside the stroke(s) */
  fillGroups: PaintPoint[][][];
}

/**
 * Extracts every connected enclosed interior cavity strictly inside a single
 * stroke (or group of strokes enclosing a cavity together), excluding the strokes themselves.
 *
 * Uses exact vector contour hierarchy for multi-loop traced outlines, and a fast
 * bounded flood-fill + sub-pixel Marching Squares tracer as universal fallback so
 * hand-drawn circles, snapped shapes, overshot loops, and multi-stroke enclosures
 * all produce seamless, gap-free editable vector fills.
 */
export function extractEnclosedInteriorFills(targetStrokes: PaintStroke[]): EnclosedFillResult {
  if (targetStrokes.length === 0) return { fillGroups: [] };

  // Fast exact vector path for a single traced outline containing nested holes
  if (
    targetStrokes.length === 1 &&
    targetStrokes[0].filledPaths &&
    targetStrokes[0].filledPaths.length >= 2
  ) {
    const exact = extractInteriorFillGroups(targetStrokes[0].filledPaths);
    if (exact.length > 0) {
      return { fillGroups: exact };
    }
  }

  // Universal bounded raster flood-fill -> lossless sub-pixel vector contours
  if (typeof document === 'undefined') {
    return { fillGroups: [] };
  }

  const bounds = computeBounds(targetStrokes);
  if (!bounds) return { fillGroups: [] };

  const pad = 24;
  const minX = bounds[0] - pad;
  const minY = bounds[1] - pad;
  const bboxW = Math.max(16, bounds[2] + pad - minX);
  const bboxH = Math.max(16, bounds[3] + pad - minY);

  const maxDim = 560;
  const scale = Math.min(1, maxDim / Math.max(bboxW, bboxH));
  const w = Math.max(12, Math.ceil(bboxW * scale));
  const h = Math.max(12, Math.ceil(bboxH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { fillGroups: [] };

  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-minX, -minY);
  for (const st of targetStrokes) {
    renderSingleStroke(ctx, { ...st, shadow: null, alpha: 1 }, false, null, scale);
  }
  ctx.restore();

  const { data } = ctx.getImageData(0, 0, w, h);
  const total = w * h;
  const wall = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (data[i * 4 + 3] >= 36) wall[i] = 1;
  }

  // Iterative BFS from all 4 outer border edges marks every exterior pixel
  const outside = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const tryPush = (idx: number) => {
    if (outside[idx] || wall[idx]) return;
    outside[idx] = 1;
    queue[tail++] = idx;
  };

  for (let x = 0; x < w; x++) {
    tryPush(x);
    tryPush((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    tryPush(y * w);
    tryPush(y * w + (w - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) tryPush(idx - 1);
    if (x + 1 < w) tryPush(idx + 1);
    if (y > 0) tryPush(idx - w);
    if (y + 1 < h) tryPush(idx + w);
  }

  // Build padded scalar field: 1.0 strictly inside cavity, 0.72 on immediate inner edge
  // of the stroke wall so the fill tucks seamlessly underneath the stroke with ZERO white gap!
  const pw = w + 2;
  const ph = h + 2;
  const field = new Float32Array(pw * ph);
  let interiorCount = 0;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const fRow = (y + 1) * pw + 1;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      if (!wall[idx] && !outside[idx]) {
        field[fRow + x] = 1.0;
        interiorCount++;
      } else if (wall[idx]) {
        const touchesInterior =
          (x > 0 && !wall[idx - 1] && !outside[idx - 1]) ||
          (x + 1 < w && !wall[idx + 1] && !outside[idx + 1]) ||
          (y > 0 && !wall[idx - w] && !outside[idx - w]) ||
          (y + 1 < h && !wall[idx + w] && !outside[idx + w]);
        if (touchesInterior) {
          field[fRow + x] = 0.76;
        }
      }
    }
  }

  if (interiorCount < 4) {
    return { fillGroups: [] };
  }

  const loops = extractSmoothIsoContours(field, w, h, 0.5, 4, 6, 0.22);
  if (loops.length === 0) return { fillGroups: [] };

  const mapped: PaintPoint[][] = loops.map((loop) =>
    loop.map((pt) => ({
      x: minX + pt.x / scale,
      y: minY + pt.y / scale,
      pressure: 1,
    }))
  );

  // Return as a single evenodd group so inner islands inside multi-stroke cavities remain excluded
  return { fillGroups: [mapped] };
}
