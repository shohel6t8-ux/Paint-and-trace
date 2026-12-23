import { BrushType, PaintPoint, PaintStroke } from './paintModels';
import { renderSingleStroke } from './brushCanvasRenderer';
import { extractInteriorFillGroups } from './filledPathUtils';
import { extractSmoothIsoContours } from './imageTracer';
import { computeBounds } from './strokeSmoother';

export interface EnclosedFillResult {
  /** Groups of closed vector contours (evenodd fill) strictly inside the stroke(s) */
  fillGroups: PaintPoint[][][];
  /** True when at least one manual Fill Color stroke overlapped the interior and was preserved */
  preservedManualFill: boolean;
  /** True when manual Fill Color already covered the entire enclosed interior */
  fullyManuallyFilled: boolean;
}

function isManualFillStroke(stroke: PaintStroke): boolean {
  return (
    stroke.brushType === BrushType.FILL_BRUSH &&
    !stroke.autoFillSourceId &&
    !(stroke.filledPaths && stroke.filledPaths.length > 0)
  );
}

function boundsOverlap(
  a: [number, number, number, number],
  b: [number, number, number, number]
): boolean {
  return a[2] >= b[0] && a[0] <= b[2] && a[3] >= b[1] && a[1] <= b[3];
}

/**
 * Checks whether any manual Fill Color brush strokes overlap the target bounding box.
 */
function hasOverlappingManualFill(
  allStrokes: PaintStroke[],
  targetBounds: [number, number, number, number]
): boolean {
  for (const s of allStrokes) {
    if (!isManualFillStroke(s)) continue;
    const b = computeBounds([s]);
    if (b && boundsOverlap(b, targetBounds)) return true;
  }
  return false;
}

/**
 * Extracts every connected enclosed interior cavity strictly inside a single
 * stroke (or group of strokes enclosing a cavity together), excluding:
 *  1. The target stroke(s) themselves
 *  2. Any area already colored manually with the Fill Color brush (respecting subsequent Eraser strokes)
 */
export function extractEnclosedInteriorFills(
  targetStrokes: PaintStroke[],
  allStrokes: PaintStroke[] = []
): EnclosedFillResult {
  if (targetStrokes.length === 0) {
    return { fillGroups: [], preservedManualFill: false, fullyManuallyFilled: false };
  }

  const targetBounds = computeBounds(targetStrokes);
  const manualOverlap =
    targetBounds !== null &&
    allStrokes.length > 0 &&
    hasOverlappingManualFill(allStrokes, targetBounds);

  // Fast exact vector path for a single traced outline when no manual Fill Color overlaps it
  if (
    !manualOverlap &&
    targetStrokes.length === 1 &&
    targetStrokes[0].filledPaths &&
    targetStrokes[0].filledPaths.length >= 2
  ) {
    const exact = extractInteriorFillGroups(targetStrokes[0].filledPaths);
    if (exact.length > 0) {
      return { fillGroups: exact, preservedManualFill: false, fullyManuallyFilled: false };
    }
  }

  // Universal bounded raster flood-fill -> lossless sub-pixel vector contours
  if (typeof document === 'undefined' || !targetBounds) {
    return { fillGroups: [], preservedManualFill: false, fullyManuallyFilled: false };
  }

  const pad = 24;
  const minX = targetBounds[0] - pad;
  const minY = targetBounds[1] - pad;
  const bboxW = Math.max(16, targetBounds[2] + pad - minX);
  const bboxH = Math.max(16, targetBounds[3] + pad - minY);

  const maxDim = 760;
  const scale = Math.min(1, maxDim / Math.max(bboxW, bboxH));
  const w = Math.max(12, Math.ceil(bboxW * scale));
  const h = Math.max(12, Math.ceil(bboxH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { fillGroups: [], preservedManualFill: false, fullyManuallyFilled: false };
  }

  // 1. Rasterize target stroke(s) as cavity walls
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-minX, -minY);
  for (const st of targetStrokes) {
    renderSingleStroke(ctx, { ...st, shadow: null, alpha: 1 }, false, null, scale);
  }
  ctx.restore();

  const { data: wallData } = ctx.getImageData(0, 0, w, h);
  const total = w * h;
  const wall = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (wallData[i * 4 + 3] >= 36) wall[i] = 1;
  }

  // 2. Iterative BFS from all 4 outer border edges marks every exterior pixel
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

  // 3. Rasterize manual Fill Color brush mask (replaying subsequent Eraser strokes so erased areas stay fillable)
  const manualMask = new Uint8Array(total);
  let preservedManualFill = false;

  if (manualOverlap) {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(-minX, -minY);
    let sawManualFill = false;
    for (const s of allStrokes) {
      if (isManualFillStroke(s)) {
        sawManualFill = true;
        renderSingleStroke(
          ctx,
          { ...s, drawBehind: false, shadow: null, alpha: 1 },
          false,
          null,
          scale
        );
      } else if (sawManualFill && s.brushType === BrushType.ERASER) {
        renderSingleStroke(ctx, { ...s, shadow: null }, false, null, scale);
      }
    }
    ctx.restore();

    const { data: manualData } = ctx.getImageData(0, 0, w, h);
    for (let i = 0; i < total; i++) {
      // Protect solid silhouette of manual Fill Color strokes (even translucent ones, since rendered with alpha=1)
      if (manualData[i * 4 + 3] >= 120) {
        manualMask[i] = 1;
      }
    }
  }

  // 4. Build padded scalar field:
  //    - 1.0 strictly inside cavity AND not manually filled
  //    - 0.76 on immediate inner edge of outline wall touching unfilled interior (zero white gap)
  //    - 0.0 on any manually filled pixel so Auto Fill NEVER covers manual Fill Color
  const pw = w + 2;
  const ph = h + 2;
  const field = new Float32Array(pw * ph);
  let rawInteriorCount = 0;
  let unfilledInteriorCount = 0;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const fRow = (y + 1) * pw + 1;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const isInterior = !wall[idx] && !outside[idx];
      if (isInterior) {
        rawInteriorCount++;
        if (manualMask[idx]) {
          preservedManualFill = true;
        } else {
          field[fRow + x] = 1.0;
          unfilledInteriorCount++;
        }
      } else if (wall[idx] && !manualMask[idx]) {
        const touchesUnfilledInterior =
          (x > 0 && !wall[idx - 1] && !outside[idx - 1] && !manualMask[idx - 1]) ||
          (x + 1 < w && !wall[idx + 1] && !outside[idx + 1] && !manualMask[idx + 1]) ||
          (y > 0 && !wall[idx - w] && !outside[idx - w] && !manualMask[idx - w]) ||
          (y + 1 < h && !wall[idx + w] && !outside[idx + w] && !manualMask[idx + w]);
        if (touchesUnfilledInterior) {
          field[fRow + x] = 0.76;
        }
      }
    }
  }

  if (unfilledInteriorCount < 4) {
    return {
      fillGroups: [],
      preservedManualFill,
      fullyManuallyFilled: rawInteriorCount >= 4 && preservedManualFill,
    };
  }

  const loops = extractSmoothIsoContours(field, w, h, 0.5, 4, 6, 0.22);
  if (loops.length === 0) {
    return { fillGroups: [], preservedManualFill, fullyManuallyFilled: false };
  }

  const mapped: PaintPoint[][] = loops.map((loop) =>
    loop.map((pt) => ({
      x: minX + pt.x / scale,
      y: minY + pt.y / scale,
      pressure: 1,
    }))
  );

  // Return as a single evenodd group so inner islands (manual fills or hollow shapes) remain cleanly cut out
  return { fillGroups: [mapped], preservedManualFill, fullyManuallyFilled: false };
}
