import {
  BRUSH_META,
  BrushType,
  CustomBrushDefinition,
  ElementShadow,
  PaintGradient,
  PaintPoint,
  PaintStroke,
  ReferenceLayer,
  ShadowDirection,
  TextElement,
  getShadowOffsets,
  hasVariableTaper,
  hexToRgba,
  smoothGradientColors,
} from './paintModels';
import {
  BristleStrand,
  StampPlacement,
  buildAirbrushDots,
  buildCalligraphyOutlinePoints,
  buildCharcoalGrains,
  buildCrayonGrains,
  buildMarkerStreaks,
  buildPencilGrains,
  buildProPaintBrushOutline,
  computeStampPlacements,
} from './brushTextureUtils';
import { buildTaperedOutlinePoints } from './strokeSmoother';
import {
  traceExactFilledContoursToCtx,
  traceSmoothFilledContoursToCtx,
} from './filledPathUtils';

export interface StrokeBoundsRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export class BrushRenderCache {
  outlineCache = new Map<string, { hash: number; outline: PaintPoint[] }>();
  dotsCache = new Map<string, { hash: number; dots: Float32Array }>();
  bristleCache = new Map<string, { hash: number; strands: BristleStrand[] }>();
  stampCache = new Map<string, { hash: number; stamps: StampPlacement[] }>();
}

function strokeGeometryHash(stroke: PaintStroke): number {
  let h = stroke.points.length * 31 + stroke.brushType.length;
  for (let i = 0; i < stroke.points.length; i += Math.max(1, Math.floor(stroke.points.length / 8))) {
    h = (Math.imul(h, 31) + Math.round(stroke.points[i].x * 10)) | 0;
    h = (Math.imul(h, 31) + Math.round(stroke.points[i].y * 10)) | 0;
    if (stroke.points[i].w !== undefined) {
      h = (Math.imul(h, 31) + Math.round((stroke.points[i].w ?? 1) * 100)) | 0;
    }
  }
  h = (Math.imul(h, 31) + Math.round(stroke.strokeWidth * 100)) | 0;
  h = (Math.imul(h, 31) + Math.round(stroke.startWidthScale * 100)) | 0;
  h = (Math.imul(h, 31) + Math.round(stroke.endWidthScale * 100)) | 0;
  if (stroke.paintDynamics) {
    const d = stroke.paintDynamics;
    h = (Math.imul(h, 31) + Math.round(d.taperStart * 100)) | 0;
    h = (Math.imul(h, 31) + Math.round(d.taperEnd * 100)) | 0;
    h = (Math.imul(h, 31) + Math.round(d.flexibility * 100)) | 0;
    h = (Math.imul(h, 31) + Math.round(d.hardness * 100)) | 0;
  }
  return h;
}

export function traceSmoothPath(ctx: CanvasRenderingContext2D, points: PaintPoint[]): void {
  ctx.beginPath();
  if (points.length === 0) return;

  if (
    points.length === 1 ||
    (points.length === 2 && Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y) < 0.25)
  ) {
    ctx.moveTo(points[0].x, points[0].y);
    ctx.lineTo(points[0].x + 0.15, points[0].y + 0.15);
    return;
  }

  const last = points[points.length - 1];
  if (points.length >= 4 && Math.hypot(points[0].x - last.x, points[0].y - last.y) < 3) {
    const n = Math.hypot(points[0].x - last.x, points[0].y - last.y) < 1.5 ? points.length - 1 : points.length;
    const m0x = (points[0].x + points[1].x) * 0.5;
    const m0y = (points[0].y + points[1].y) * 0.5;
    ctx.moveTo(m0x, m0y);
    for (let i = 1; i <= n; i++) {
      const p = points[i % n];
      const next = points[(i + 1) % n];
      ctx.quadraticCurveTo(p.x, p.y, (p.x + next.x) * 0.5, (p.y + next.y) * 0.5);
    }
    ctx.closePath();
    return;
  }

  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
  }
  ctx.lineTo(last.x, last.y);
}

export function traceOutlinePath(ctx: CanvasRenderingContext2D, outlinePts: PaintPoint[]): void {
  ctx.beginPath();
  if (outlinePts.length === 0) return;
  if (outlinePts.length < 4) {
    ctx.moveTo(outlinePts[0].x, outlinePts[0].y);
    for (let i = 1; i < outlinePts.length; i++) {
      ctx.lineTo(outlinePts[i].x, outlinePts[i].y);
    }
    ctx.closePath();
    return;
  }
  // Smooth closed midpoint quadratic curve so ribbon edges are razor-silky even at 600% zoom
  const n = outlinePts.length;
  const startMx = (outlinePts[n - 1].x + outlinePts[0].x) * 0.5;
  const startMy = (outlinePts[n - 1].y + outlinePts[0].y) * 0.5;
  ctx.moveTo(startMx, startMy);
  for (let i = 0; i < n; i++) {
    const curr = outlinePts[i];
    const next = outlinePts[(i + 1) % n];
    ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
  }
  ctx.closePath();
}

export function traceFilledContours(
  ctx: CanvasRenderingContext2D,
  paths: PaintPoint[][],
  exact = false
): void {
  if (exact) {
    traceExactFilledContoursToCtx(ctx, paths);
  } else {
    traceSmoothFilledContoursToCtx(ctx, paths);
  }
}

function isProPaintStroke(stroke: PaintStroke): boolean {
  return (
    stroke.brushType === BrushType.PAINT_BRUSH &&
    stroke.points.length >= 1 &&
    Boolean(stroke.paintDynamics)
  );
}

function usesFilledOutline(stroke: PaintStroke): boolean {
  if (isProPaintStroke(stroke)) return true;
  if (stroke.brushType === BrushType.CALLIGRAPHY && stroke.points.length >= 2) return true;
  return (
    hasVariableTaper(stroke) &&
    !BRUSH_META[stroke.brushType].isStampPattern &&
    stroke.brushType !== BrushType.AIRBRUSH &&
    stroke.brushType !== BrushType.CHARCOAL &&
    stroke.brushType !== BrushType.PENCIL &&
    stroke.brushType !== BrushType.CRAYON
  );
}

function getOrBuildOutlinePoints(
  stroke: PaintStroke,
  extraWidth: number,
  cache: BrushRenderCache | null
): PaintPoint[] | null {
  const hash = (strokeGeometryHash(stroke) * 31 + Math.round(extraWidth * 100)) | 0;
  if (cache && extraWidth === 0) {
    const existing = cache.outlineCache.get(stroke.id);
    if (existing && existing.hash === hash) return existing.outline;
  }

  let outline: PaintPoint[] | null = null;
  if (isProPaintStroke(stroke) && stroke.paintDynamics) {
    const pts = buildProPaintBrushOutline(
      stroke.points,
      stroke.strokeWidth,
      stroke.paintDynamics,
      stroke.startWidthScale,
      stroke.endWidthScale,
      extraWidth
    );
    if (pts.length >= 3) outline = pts;
  } else if (stroke.brushType === BrushType.CALLIGRAPHY && stroke.points.length >= 2) {
    const pts = buildCalligraphyOutlinePoints(
      stroke.points,
      stroke.strokeWidth,
      stroke.startWidthScale,
      stroke.endWidthScale,
      -40,
      extraWidth
    );
    if (pts.length >= 3) outline = pts;
  } else if (
    hasVariableTaper(stroke) &&
    !BRUSH_META[stroke.brushType].isStampPattern &&
    stroke.brushType !== BrushType.AIRBRUSH
  ) {
    const pts = buildTaperedOutlinePoints(
      stroke.points,
      stroke.strokeWidth,
      stroke.startWidthScale,
      stroke.endWidthScale,
      extraWidth
    );
    if (pts.length >= 3) outline = pts;
  }

  if (cache && extraWidth === 0 && outline) {
    cache.outlineCache.set(stroke.id, { hash, outline });
  }
  return outline;
}

function getOrBuildCachedDots(
  stroke: PaintStroke,
  suffix: string,
  cache: BrushRenderCache | null,
  builder: (s: PaintStroke) => Float32Array
): Float32Array {
  const key = `${stroke.id}_${suffix}`;
  const hash = strokeGeometryHash(stroke);
  if (cache) {
    const existing = cache.dotsCache.get(key);
    if (existing && existing.hash === hash) return existing.dots;
  }
  const built = builder(stroke);
  if (cache) cache.dotsCache.set(key, { hash, dots: built });
  return built;
}

function getOrBuildBristles(
  stroke: PaintStroke,
  suffix: string,
  cache: BrushRenderCache | null,
  builder: (s: PaintStroke) => BristleStrand[]
): BristleStrand[] {
  const key = `${stroke.id}_${suffix}`;
  const hash = strokeGeometryHash(stroke);
  if (cache) {
    const existing = cache.bristleCache.get(key);
    if (existing && existing.hash === hash) return existing.strands;
  }
  const built = builder(stroke);
  if (cache) cache.bristleCache.set(key, { hash, strands: built });
  return built;
}

function getOrBuildStamps(stroke: PaintStroke, cache: BrushRenderCache | null): StampPlacement[] {
  const hash = strokeGeometryHash(stroke);
  if (cache) {
    const existing = cache.stampCache.get(stroke.id);
    if (existing && existing.hash === hash) return existing.stamps;
  }
  const built = computeStampPlacements(stroke);
  if (cache) cache.stampCache.set(stroke.id, { hash, stamps: built });
  return built;
}

export function computeStrokeBounds(stroke: PaintStroke): StrokeBoundsRect {
  if (stroke.filledPaths && stroke.filledPaths.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let hasPt = false;
    for (const loop of stroke.filledPaths) {
      for (const p of loop) {
        hasPt = true;
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
    }
    if (hasPt) {
      return {
        left: minX,
        top: minY,
        right: maxX,
        bottom: maxY,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
        centerX: (minX + maxX) * 0.5,
        centerY: (minY + maxY) * 0.5,
      };
    }
  }
  if (stroke.points.length === 0) {
    return { left: 0, top: 0, right: 120, bottom: 120, width: 120, height: 120, centerX: 60, centerY: 60 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of stroke.points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const halfW = stroke.strokeWidth * 0.65;
  const left = minX - halfW;
  const top = minY - halfW;
  const right = maxX + halfW;
  const bottom = maxY + halfW;
  return {
    left,
    top,
    right,
    bottom,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
    centerX: (left + right) * 0.5,
    centerY: (top + bottom) * 0.5,
  };
}

export function buildGradientFill(
  ctx: CanvasRenderingContext2D,
  gradient: PaintGradient,
  bounds: StrokeBoundsRect
): CanvasGradient {
  const smoothed = smoothGradientColors(gradient, 6);
  const cx = bounds.centerX;
  const cy = bounds.centerY;
  const spanW = Math.max(120, bounds.width);
  const spanH = Math.max(120, bounds.height);

  let grad: CanvasGradient;
  if (gradient.isRadial) {
    const radius = Math.max(60, Math.hypot(spanW, spanH) * 0.52);
    grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  } else {
    const rad = (gradient.angleDeg * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    const halfSpan = Math.max(60, (Math.abs(ux) * spanW + Math.abs(uy) * spanH) * 0.5);
    grad = ctx.createLinearGradient(
      cx - ux * halfSpan,
      cy - uy * halfSpan,
      cx + ux * halfSpan,
      cy + uy * halfSpan
    );
  }

  const denom = Math.max(1, smoothed.length - 1);
  smoothed.forEach((hex, idx) => {
    grad.addColorStop(idx / denom, hex);
  });
  return grad;
}

let scratchCanvas: HTMLCanvasElement | null = null;
function getScratchCanvas(w: number, h: number): HTMLCanvasElement {
  if (!scratchCanvas) scratchCanvas = document.createElement('canvas');
  if (scratchCanvas.width !== w) scratchCanvas.width = w;
  if (scratchCanvas.height !== h) scratchCanvas.height = h;
  return scratchCanvas;
}

export function renderSingleStroke(
  ctx: CanvasRenderingContext2D,
  stroke: PaintStroke,
  isSelected = false,
  cache: BrushRenderCache | null = null,
  viewportScale = 1
): void {
  const hasFilledPaths = !!(stroke.filledPaths && stroke.filledPaths.length > 0);
  if (stroke.points.length === 0 && !hasFilledPaths) return;

  const activeShadow =
    stroke.shadow && stroke.shadow.enabled && stroke.shadow.opacity > 0 && stroke.brushType !== BrushType.ERASER
      ? stroke.shadow
      : null;

  const outlinePts =
    !hasFilledPaths &&
    !BRUSH_META[stroke.brushType].isStampPattern &&
    stroke.brushType !== BrushType.AIRBRUSH
      ? getOrBuildOutlinePoints(stroke, 0, cache)
      : null;

  const strokeBounds =
    stroke.gradient || activeShadow?.isInner ? computeStrokeBounds(stroke) : null;

  const isFilledOutline = !hasFilledPaths && outlinePts !== null && usesFilledOutline(stroke);

  ctx.save();

  if (isSelected) {
    ctx.save();
    ctx.strokeStyle = 'rgba(6, 182, 212, 0.55)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = hasFilledPaths ? Math.max(2.5, 4 / Math.max(0.25, viewportScale)) : isFilledOutline ? 8 : stroke.strokeWidth + 10;
    if (hasFilledPaths && stroke.filledPaths) {
      traceFilledContours(ctx, stroke.filledPaths, Boolean(stroke.exactContours));
    } else if (outlinePts) {
      traceOutlinePath(ctx, outlinePts);
    } else {
      traceSmoothPath(ctx, stroke.points);
    }
    ctx.stroke();
    ctx.restore();
  }

  if (activeShadow && !activeShadow.isInner && !stroke.drawBehind) {
    drawStrokeShadowPass(ctx, stroke, activeShadow, outlinePts, cache, viewportScale);
  }

  if (stroke.drawBehind && stroke.brushType !== BrushType.ERASER) {
    ctx.globalCompositeOperation = 'destination-over';
  }

  const fillStyle: string | CanvasGradient =
    stroke.gradient && strokeBounds && stroke.brushType !== BrushType.ERASER
      ? buildGradientFill(ctx, stroke.gradient, strokeBounds)
      : stroke.color;

  drawStrokeGeometry(
    ctx,
    stroke,
    fillStyle,
    stroke.alpha,
    false,
    0,
    outlinePts,
    cache,
    isFilledOutline,
    viewportScale
  );

  ctx.restore();

  if (activeShadow) {
    if (activeShadow.isInner && strokeBounds) {
      drawInnerStrokeShadowPass(ctx, stroke, activeShadow, strokeBounds, outlinePts, cache);
    } else if (!activeShadow.isInner && stroke.drawBehind) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-over';
      drawStrokeShadowPass(ctx, stroke, activeShadow, outlinePts, cache, viewportScale);
      ctx.restore();
    }
  }
}

function drawStrokeShadowPass(
  ctx: CanvasRenderingContext2D,
  stroke: PaintStroke,
  shadow: ElementShadow,
  outlinePts: PaintPoint[] | null,
  cache: BrushRenderCache | null,
  viewportScale: number
): void {
  const [dx, dy] = getShadowOffsets(shadow);
  const blur = Math.max(2, shadow.blurRadius);
  const extraSpread = shadow.direction === ShadowDirection.ALL_AROUND ? Math.min(24, blur * 0.28) : 0;
  const isFilledOutline = usesFilledOutline(stroke);
  const shadowOutline =
    isFilledOutline && extraSpread > 0.5 ? getOrBuildOutlinePoints(stroke, extraSpread, null) : outlinePts;

  ctx.save();
  ctx.translate(dx, dy);
  ctx.filter = `blur(${(blur * viewportScale * 0.5).toFixed(1)}px)`;
  drawStrokeGeometry(
    ctx,
    stroke,
    shadow.color,
    shadow.opacity * stroke.alpha,
    true,
    extraSpread,
    shadowOutline,
    cache,
    shadowOutline !== null && isFilledOutline,
    viewportScale
  );
  ctx.restore();
}

function drawInnerStrokeShadowPass(
  ctx: CanvasRenderingContext2D,
  stroke: PaintStroke,
  shadow: ElementShadow,
  bounds: StrokeBoundsRect,
  outlinePts: PaintPoint[] | null,
  cache: BrushRenderCache | null
): void {
  const [dx, dy] = getShadowOffsets(shadow);
  const blur = Math.max(2, shadow.blurRadius);
  const pad = stroke.strokeWidth + blur + shadow.distance + 32;
  const layerW = Math.max(4, Math.min(2048, Math.ceil(bounds.width + pad * 2)));
  const layerH = Math.max(4, Math.min(2048, Math.ceil(bounds.height + pad * 2)));
  const offX = bounds.left - pad;
  const offY = bounds.top - pad;

  const sc = getScratchCanvas(layerW, layerH);
  const sctx = sc.getContext('2d');
  if (!sctx) return;
  sctx.clearRect(0, 0, layerW, layerH);
  sctx.save();
  sctx.translate(-offX, -offY);

  const isFilledOutline = outlinePts !== null && usesFilledOutline(stroke);

  // 1. Silhouette mask
  drawStrokeGeometry(
    sctx,
    stroke,
    '#FFFFFF',
    stroke.alpha,
    true,
    0,
    outlinePts,
    cache,
    isFilledOutline,
    1
  );

  // 2. Flood shadow inside silhouette via source-in
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = hexToRgba(shadow.color, shadow.opacity);
  sctx.fillRect(offX, offY, layerW, layerH);

  // 3. Punch out shifted blurred interior via destination-out
  sctx.globalCompositeOperation = 'destination-out';
  const isCentered = shadow.direction === ShadowDirection.ALL_AROUND;
  const cutoutExtra = isCentered ? -Math.min(blur * 0.65, stroke.strokeWidth * 0.3) : 0;
  const cutoutOutline =
    isFilledOutline && cutoutExtra < -0.5 ? getOrBuildOutlinePoints(stroke, cutoutExtra, null) : outlinePts;

  sctx.save();
  sctx.translate(dx, dy);
  sctx.filter = `blur(${(isCentered ? blur * 0.85 : blur).toFixed(1)}px)`;
  drawStrokeGeometry(
    sctx,
    stroke,
    '#000000',
    1,
    true,
    cutoutExtra,
    cutoutOutline,
    cache,
    cutoutOutline !== null && isFilledOutline,
    1
  );
  sctx.restore();
  sctx.restore();

  ctx.save();
  ctx.drawImage(sc, offX, offY, layerW, layerH);
  ctx.restore();
}

function drawStrokeGeometry(
  ctx: CanvasRenderingContext2D,
  stroke: PaintStroke,
  paintStyle: string | CanvasGradient,
  baseAlpha: number,
  isShadowPass: boolean,
  extraWidth: number,
  outlinePts: PaintPoint[] | null,
  cache: BrushRenderCache | null,
  isFilledOutline: boolean,
  viewportScale: number
): void {
  const safeAlpha = Math.max(0, Math.min(1, baseAlpha));
  ctx.fillStyle = paintStyle;
  ctx.strokeStyle = paintStyle;
  ctx.lineWidth = Math.max(1, stroke.strokeWidth + extraWidth);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.filledPaths && stroke.filledPaths.length > 0) {
    ctx.globalAlpha = safeAlpha;
    traceFilledContours(ctx, stroke.filledPaths, Boolean(stroke.exactContours));
    ctx.fill('evenodd');
    if (extraWidth > 0.5) {
      ctx.lineWidth = extraWidth;
      ctx.stroke();
    }
    return;
  }

  switch (stroke.brushType) {
    case BrushType.ERASER: {
      if (!isShadowPass) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.globalAlpha = safeAlpha;
        if (isFilledOutline && outlinePts) {
          traceOutlinePath(ctx, outlinePts);
          ctx.fill();
        } else {
          traceSmoothPath(ctx, stroke.points);
          ctx.stroke();
        }
      }
      break;
    }

    case BrushType.PAINT_BRUSH: {
      const dyn = stroke.paintDynamics;
      if (!dyn || !isFilledOutline || !outlinePts) {
        ctx.globalAlpha = safeAlpha;
        if (isFilledOutline && outlinePts) {
          traceOutlinePath(ctx, outlinePts);
          ctx.fill();
        } else {
          traceSmoothPath(ctx, stroke.points);
          ctx.stroke();
        }
        break;
      }

      const flow = Math.max(0.15, Math.min(1, dyn.flow));
      const hardness = Math.max(0, Math.min(1, dyn.hardness));
      const adhesion = Math.max(0, Math.min(1, dyn.adhesion));
      const effAlpha = Math.max(0, Math.min(1, safeAlpha * flow));

      if (hardness < 0.96) {
        // Soft velvety feathered brush edge + cohesive pigment core
        const softness = 1 - hardness;
        const blurPx = Math.max(0.6, stroke.strokeWidth * softness * 0.32 * Math.max(0.3, viewportScale));
        ctx.save();
        ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
        ctx.globalAlpha = isShadowPass ? safeAlpha * 0.85 : effAlpha;
        traceOutlinePath(ctx, outlinePts);
        ctx.fill();
        ctx.restore();

        // Inner adhesion core binds paint crisply onto the canvas without losing softness
        if (!isShadowPass && adhesion > 0.05) {
          const coreScale = Math.max(0.28, 0.72 - softness * 0.32);
          const coreExtra = -stroke.strokeWidth * (1 - coreScale) * 0.75;
          const coreOutline = buildProPaintBrushOutline(
            stroke.points,
            stroke.strokeWidth,
            dyn,
            stroke.startWidthScale,
            stroke.endWidthScale,
            coreExtra
          );
          if (coreOutline.length >= 3) {
            ctx.save();
            ctx.globalAlpha = Math.min(1, effAlpha * (0.35 + adhesion * 0.55));
            if (softness > 0.25) {
              ctx.filter = `blur(${(blurPx * 0.35).toFixed(1)}px)`;
            }
            traceOutlinePath(ctx, coreOutline);
            ctx.fill();
            ctx.restore();
          }
        }
      } else {
        // Ultra-crisp silky vector paint ribbon
        ctx.globalAlpha = effAlpha;
        traceOutlinePath(ctx, outlinePts);
        ctx.fill();

        // Wet-paint adhesion spine when using translucent flow so pigment feels richly bound
        if (!isShadowPass && flow < 0.98 && adhesion > 0.05) {
          const coreOutline = buildProPaintBrushOutline(
            stroke.points,
            stroke.strokeWidth,
            dyn,
            stroke.startWidthScale,
            stroke.endWidthScale,
            -stroke.strokeWidth * 0.32
          );
          if (coreOutline.length >= 3) {
            ctx.save();
            ctx.globalAlpha = Math.min(1, safeAlpha * adhesion * (1 - flow * 0.55) * 0.65);
            traceOutlinePath(ctx, coreOutline);
            ctx.fill();
            ctx.restore();
          }
        }
      }
      break;
    }

    case BrushType.FILL_BRUSH:
    case BrushType.INK_PEN:
    case BrushType.CALLIGRAPHY: {
      ctx.globalAlpha = safeAlpha;
      if (isFilledOutline && outlinePts) {
        traceOutlinePath(ctx, outlinePts);
        ctx.fill();
      } else {
        traceSmoothPath(ctx, stroke.points);
        ctx.stroke();
      }
      break;
    }

    case BrushType.NEON: {
      if (!isShadowPass) {
        ctx.save();
        ctx.globalAlpha = safeAlpha * 0.34;
        ctx.lineWidth = stroke.strokeWidth * 1.75;
        ctx.filter = `blur(${Math.max(4, stroke.strokeWidth * 0.55) * viewportScale * 0.6}px)`;
        traceSmoothPath(ctx, stroke.points);
        ctx.stroke();
        ctx.restore();
      }
      ctx.globalAlpha = safeAlpha;
      if (isFilledOutline && outlinePts) {
        traceOutlinePath(ctx, outlinePts);
        ctx.fill();
      } else {
        traceSmoothPath(ctx, stroke.points);
        ctx.stroke();
      }
      break;
    }

    case BrushType.CHARCOAL: {
      ctx.save();
      ctx.globalAlpha = safeAlpha * 0.16;
      if (!isFilledOutline) {
        ctx.lineWidth = Math.max(1, stroke.strokeWidth * 0.72 + extraWidth);
        traceSmoothPath(ctx, stroke.points);
        ctx.stroke();
      } else if (outlinePts) {
        traceOutlinePath(ctx, outlinePts);
        ctx.fill();
      }
      const grains = getOrBuildCachedDots(stroke, 'charcoal', cache, buildCharcoalGrains);
      const extraDot = extraWidth * 0.08;
      for (let i = 0; i + 3 < grains.length; i += 4) {
        ctx.globalAlpha = Math.max(0, Math.min(1, safeAlpha * grains[i + 3]));
        ctx.beginPath();
        ctx.arc(grains[i], grains[i + 1], Math.max(0.4, grains[i + 2] + extraDot), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case BrushType.PENCIL: {
      ctx.save();
      ctx.globalAlpha = safeAlpha * 0.44;
      if (!isFilledOutline) {
        ctx.lineWidth = Math.max(0.9, stroke.strokeWidth * 0.45 + extraWidth);
        traceSmoothPath(ctx, stroke.points);
        ctx.stroke();
      } else if (outlinePts) {
        traceOutlinePath(ctx, outlinePts);
        ctx.fill();
      }
      const grains = getOrBuildCachedDots(stroke, 'pencil', cache, buildPencilGrains);
      const extraDot = extraWidth * 0.06;
      for (let i = 0; i + 3 < grains.length; i += 4) {
        ctx.globalAlpha = Math.max(0, Math.min(1, safeAlpha * grains[i + 3]));
        ctx.beginPath();
        ctx.arc(grains[i], grains[i + 1], Math.max(0.35, grains[i + 2] + extraDot), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case BrushType.CRAYON: {
      ctx.save();
      ctx.globalAlpha = safeAlpha * 0.34;
      if (!isFilledOutline) {
        ctx.lineWidth = Math.max(1.2, stroke.strokeWidth * 0.84 + extraWidth);
        traceSmoothPath(ctx, stroke.points);
        ctx.stroke();
      } else if (outlinePts) {
        traceOutlinePath(ctx, outlinePts);
        ctx.fill();
      }
      const grains = getOrBuildCachedDots(stroke, 'crayon', cache, buildCrayonGrains);
      const extraDot = extraWidth * 0.08;
      for (let i = 0; i + 3 < grains.length; i += 4) {
        ctx.globalAlpha = Math.max(0, Math.min(1, safeAlpha * grains[i + 3]));
        ctx.beginPath();
        ctx.arc(grains[i], grains[i + 1], Math.max(0.45, grains[i + 2] + extraDot), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case BrushType.MARKER: {
      ctx.save();
      if (!isFilledOutline) {
        ctx.lineCap = 'square';
        ctx.lineJoin = 'round';
      }
      ctx.globalAlpha = isShadowPass ? safeAlpha * 0.85 : safeAlpha * (188 / 255);
      if (isFilledOutline && outlinePts) {
        traceOutlinePath(ctx, outlinePts);
        ctx.fill();
      } else {
        traceSmoothPath(ctx, stroke.points);
        ctx.stroke();
      }

      const streaks = getOrBuildBristles(stroke, 'marker', cache, buildMarkerStreaks);
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      for (const strand of streaks) {
        ctx.lineWidth = Math.max(0.8, stroke.strokeWidth * strand.widthRatio);
        ctx.globalAlpha = Math.max(0, Math.min(1, safeAlpha * strand.alphaScale));
        traceSmoothPath(ctx, strand.points);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case BrushType.HIGHLIGHTER: {
      ctx.save();
      if (!isFilledOutline) ctx.lineCap = 'square';
      ctx.globalAlpha = isShadowPass ? safeAlpha * 0.65 : safeAlpha * (110 / 255);
      if (isFilledOutline && outlinePts) {
        traceOutlinePath(ctx, outlinePts);
        ctx.fill();
      } else {
        traceSmoothPath(ctx, stroke.points);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case BrushType.AIRBRUSH: {
      ctx.save();
      const dots = getOrBuildCachedDots(stroke, 'airbrush', cache, buildAirbrushDots);
      ctx.globalAlpha = isShadowPass ? safeAlpha * 0.4 : safeAlpha * (70 / 255);
      const extraDot = extraWidth * 0.1;
      for (let i = 0; i + 2 < dots.length; i += 3) {
        ctx.beginPath();
        ctx.arc(dots[i], dots[i + 1], Math.max(0.5, dots[i + 2] + extraDot), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case BrushType.PATTERN_LOVE:
    case BrushType.PATTERN_SPACE:
    case BrushType.PATTERN_BUBBLE:
    case BrushType.PATTERN_SPARKLE:
    case BrushType.PATTERN_FLOWER:
    case BrushType.PATTERN_LEAF: {
      const stamps = getOrBuildStamps(stroke, cache);
      drawStamps(ctx, stroke.brushType, stamps, paintStyle, safeAlpha, isShadowPass, extraWidth);
      break;
    }

    case BrushType.CUSTOM_PATTERN: {
      const snapshot = stroke.customBrushSnapshot;
      if (snapshot) {
        const stamps = getOrBuildStamps(stroke, cache);
        drawCustomBrushStamps(
          ctx,
          stroke,
          snapshot,
          stamps,
          paintStyle,
          safeAlpha,
          isShadowPass,
          extraWidth,
          cache,
          viewportScale
        );
      }
      break;
    }
  }
}

function drawCustomBrushStamps(
  ctx: CanvasRenderingContext2D,
  parentStroke: PaintStroke,
  snapshot: CustomBrushDefinition,
  stamps: StampPlacement[],
  paintStyle: string | CanvasGradient,
  baseAlpha: number,
  isShadowPass: boolean,
  extraWidth: number,
  cache: BrushRenderCache | null,
  viewportScale: number
): void {
  const shadowColor = typeof paintStyle === 'string' ? paintStyle : parentStroke.color;
  for (const stamp of stamps) {
    const sz = stamp.size + extraWidth * 0.5;
    const unitScale = Math.max(0.02, sz / 100);
    const stampAlpha = Math.max(0, Math.min(1, baseAlpha * stamp.alphaScale));

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.translate(stamp.x, stamp.y);
    ctx.rotate((stamp.rotationDeg * Math.PI) / 180);
    ctx.scale(unitScale, unitScale);

    for (const sub of snapshot.strokes) {
      if (sub.brushType === BrushType.ERASER || sub.points.length === 0) continue;
      const effectiveSub: PaintStroke = {
        ...sub,
        drawBehind: false,
        strokeWidth: Math.max(1.8, sub.strokeWidth),
        alpha: Math.max(0, Math.min(1, sub.alpha * stampAlpha)),
        shadow: isShadowPass ? null : sub.shadow,
        color: isShadowPass
          ? shadowColor
          : snapshot.colorMode === 'tint'
            ? parentStroke.color
            : sub.color,
        gradient: isShadowPass
          ? null
          : snapshot.colorMode === 'tint'
            ? parentStroke.gradient ?? null
            : sub.gradient ?? null,
        customBrushSnapshot: sub.brushType === BrushType.CUSTOM_PATTERN ? null : sub.customBrushSnapshot,
      };
      renderSingleStroke(ctx, effectiveSub, false, cache, viewportScale * unitScale);
    }

    for (const tx of snapshot.texts) {
      ctx.save();
      ctx.globalAlpha *= stampAlpha;
      const effectiveText: TextElement = {
        ...tx,
        shadow: isShadowPass ? null : tx.shadow,
        backgroundColor: isShadowPass ? null : tx.backgroundColor,
        color: isShadowPass
          ? shadowColor
          : snapshot.colorMode === 'tint'
            ? parentStroke.color
            : tx.color,
        gradient: isShadowPass
          ? null
          : snapshot.colorMode === 'tint'
            ? parentStroke.gradient ?? null
            : tx.gradient ?? null,
      };
      drawTextToCanvas(ctx, effectiveText);
      ctx.restore();
    }

    ctx.restore();
  }
}

function drawStamps(
  ctx: CanvasRenderingContext2D,
  brushType: BrushType,
  stamps: StampPlacement[],
  paintStyle: string | CanvasGradient,
  baseAlpha: number,
  isShadowPass: boolean,
  extraWidth: number
): void {
  for (const stamp of stamps) {
    const sz = stamp.size + extraWidth * 0.5;
    const alpha = Math.max(0, Math.min(1, baseAlpha * stamp.alphaScale));

    ctx.save();
    ctx.translate(stamp.x, stamp.y);
    ctx.rotate((stamp.rotationDeg * Math.PI) / 180);
    ctx.fillStyle = paintStyle;
    ctx.strokeStyle = paintStyle;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = alpha;

    if (brushType === BrushType.PATTERN_LOVE) {
      traceHeartPath(ctx, sz * 0.56);
      ctx.fill();
      if (!isShadowPass && sz >= 12) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1.2, sz * 0.08);
        ctx.globalAlpha = alpha * 0.45;
        ctx.beginPath();
        ctx.moveTo(-sz * 0.25, -sz * 0.1);
        ctx.quadraticCurveTo(-sz * 0.26, -sz * 0.24, -sz * 0.14, -sz * 0.26);
        ctx.stroke();
      }
    } else if (brushType === BrushType.PATTERN_SPACE) {
      if (stamp.variant === 0) {
        ctx.beginPath();
        ctx.arc(0, 0, sz * 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.rotate((-24 * Math.PI) / 180);
        ctx.lineWidth = Math.max(1.2, sz * 0.09);
        ctx.beginPath();
        ctx.ellipse(0, 0, sz * 0.62, sz * 0.17, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        if (!isShadowPass) {
          ctx.globalAlpha = alpha * 0.72;
          ctx.beginPath();
          ctx.arc(sz * 0.52, -sz * 0.38, Math.max(1, sz * 0.07), 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (stamp.variant === 1) {
        tracePolygonStarPath(ctx, 5, sz * 0.52, sz * 0.22);
        ctx.fill();
      } else {
        traceSparklePath(ctx, sz * 0.4);
        ctx.fill();
        ctx.globalAlpha = alpha * 0.75;
        ctx.beginPath();
        ctx.arc(-sz * 0.38, sz * 0.24, Math.max(1, sz * 0.09), 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(sz * 0.34, -sz * 0.28, Math.max(0.9, sz * 0.07), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (brushType === BrushType.PATTERN_BUBBLE) {
      const r = sz * 0.48;
      if (!isShadowPass) {
        ctx.globalAlpha = alpha * 0.14;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = alpha * 0.9;
      ctx.lineWidth = Math.max(1.3, sz * 0.1);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      if (!isShadowPass && r >= 5) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.fillStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1.1, sz * 0.08);
        ctx.globalAlpha = alpha * 0.72;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.68, (-155 * Math.PI) / 180, (-90 * Math.PI) / 180);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(r * 0.34, r * 0.34, Math.max(0.9, r * 0.11), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (brushType === BrushType.PATTERN_SPARKLE) {
      traceSparklePath(ctx, sz * 0.54);
      ctx.fill();
      if (!isShadowPass) {
        ctx.globalAlpha = alpha * 0.72;
        ctx.beginPath();
        ctx.arc(-sz * 0.38, -sz * 0.34, Math.max(1, sz * 0.08), 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(sz * 0.4, sz * 0.32, Math.max(0.9, sz * 0.06), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (brushType === BrushType.PATTERN_FLOWER) {
      const petalDist = sz * 0.23;
      const petalR = sz * 0.22;
      ctx.globalAlpha = alpha * 0.92;
      for (let p = 0; p < 5; p++) {
        const a = ((p * 72 - 90) * Math.PI) / 180;
        ctx.beginPath();
        ctx.arc(petalDist * Math.cos(a), petalDist * Math.sin(a), petalR, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!isShadowPass) {
        ctx.fillStyle = '#FFFFFF';
        ctx.globalAlpha = alpha * 0.85;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1.5, sz * 0.14), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (brushType === BrushType.PATTERN_LEAF) {
      traceLeafPath(ctx, sz * 0.56);
      ctx.fill();
      if (!isShadowPass && sz >= 10) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1, sz * 0.065);
        ctx.globalAlpha = alpha * 0.48;
        ctx.beginPath();
        ctx.moveTo(0, sz * 0.42);
        ctx.lineTo(0, -sz * 0.32);
        ctx.stroke();
      }
    }

    ctx.restore();
  }
}

function traceHeartPath(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  ctx.moveTo(0, r * 0.82);
  ctx.bezierCurveTo(-r * 1.15, r * 0.12, -r * 0.95, -r * 0.86, 0, -r * 0.28);
  ctx.bezierCurveTo(r * 0.95, -r * 0.86, r * 1.15, r * 0.12, 0, r * 0.82);
  ctx.closePath();
}

function tracePolygonStarPath(ctx: CanvasRenderingContext2D, points: number, outerR: number, innerR: number): void {
  const total = points * 2;
  ctx.beginPath();
  for (let i = 0; i < total; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = -Math.PI / 2 + (2 * Math.PI * i) / total;
    const x = r * Math.cos(a);
    const y = r * Math.sin(a);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function traceSparklePath(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.quadraticCurveTo(0, 0, 0, r);
  ctx.quadraticCurveTo(0, 0, -r, 0);
  ctx.quadraticCurveTo(0, 0, 0, -r);
  ctx.closePath();
}

function traceLeafPath(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.bezierCurveTo(r * 0.65, -r * 0.3, r * 0.58, r * 0.55, 0, r * 0.88);
  ctx.bezierCurveTo(-r * 0.58, r * 0.55, -r * 0.65, -r * 0.3, 0, -r);
  ctx.closePath();
}

export function drawTextToCanvas(ctx: CanvasRenderingContext2D, textElem: TextElement): void {
  const fontStyle = [textElem.isItalic ? 'italic' : '', textElem.isBold ? '700' : '400']
    .filter(Boolean)
    .join(' ');
  const fontStr = `${fontStyle} ${textElem.fontSize}px 'Plus Jakarta Sans', sans-serif`.trim();

  ctx.save();
  ctx.font = fontStr;
  ctx.textBaseline = 'top';

  const textWidth = Math.max(1, ctx.measureText(textElem.text).width);
  const textHeight = Math.max(1, textElem.fontSize * 1.2);
  const centerX = textElem.x + textWidth * 0.5;
  const centerY = textElem.y + textHeight * 0.5;

  if (textElem.rotation !== 0 || textElem.scaleX !== 1 || textElem.scaleY !== 1 || textElem.skewX !== 0) {
    ctx.translate(centerX, centerY);
    if (textElem.rotation !== 0) ctx.rotate((textElem.rotation * Math.PI) / 180);
    if (textElem.skewX !== 0) ctx.transform(1, 0, textElem.skewX, 1, 0, 0);
    if (textElem.scaleX !== 1 || textElem.scaleY !== 1) ctx.scale(textElem.scaleX, textElem.scaleY);
    ctx.translate(-centerX, -centerY);
  }

  const activeShadow =
    textElem.shadow && textElem.shadow.enabled && textElem.shadow.opacity > 0 ? textElem.shadow : null;

  if (activeShadow && !activeShadow.isInner) {
    const [dx, dy] = getShadowOffsets(activeShadow);
    const blur = Math.max(2, activeShadow.blurRadius);
    ctx.save();
    ctx.translate(dx, dy);
    ctx.filter = `blur(${(blur * 0.5).toFixed(1)}px)`;
    ctx.fillStyle = hexToRgba(activeShadow.color, activeShadow.opacity);
    ctx.fillText(textElem.text, textElem.x, textElem.y);
    ctx.restore();
  }

  if (textElem.backgroundColor) {
    const paddingH = textElem.fontSize * 0.35;
    const paddingV = textElem.fontSize * 0.2;
    const rx = textElem.x - paddingH;
    const ry = textElem.y - paddingV;
    const rw = textWidth + paddingH * 2;
    const rh = textHeight + paddingV * 2;
    const rad = textElem.fontSize * 0.25;
    ctx.fillStyle = textElem.backgroundColor;
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, rad);
    ctx.fill();
  }

  if (textElem.gradient) {
    const tBounds: StrokeBoundsRect = {
      left: textElem.x,
      top: textElem.y,
      right: textElem.x + textWidth,
      bottom: textElem.y + textHeight,
      width: textWidth,
      height: textHeight,
      centerX,
      centerY,
    };
    ctx.fillStyle = buildGradientFill(ctx, textElem.gradient, tBounds);
  } else {
    ctx.fillStyle = textElem.color;
  }

  ctx.fillText(textElem.text, textElem.x, textElem.y);

  if (activeShadow && activeShadow.isInner) {
    const [dx, dy] = getShadowOffsets(activeShadow);
    const blur = Math.max(2, Math.min(textElem.fontSize * 0.45, activeShadow.blurRadius * 0.55));
    const pad = blur + activeShadow.distance + 24;
    const layerW = Math.max(4, Math.min(2048, Math.ceil(textWidth + pad * 2)));
    const layerH = Math.max(4, Math.min(2048, Math.ceil(textHeight + pad * 2)));
    const offX = textElem.x - pad;
    const offY = textElem.y - pad;
    const sc = getScratchCanvas(layerW, layerH);
    const sctx = sc.getContext('2d');
    if (sctx) {
      sctx.clearRect(0, 0, layerW, layerH);
      sctx.save();
      sctx.translate(-offX, -offY);
      sctx.font = fontStr;
      sctx.textBaseline = 'top';
      sctx.fillStyle = '#FFFFFF';
      sctx.fillText(textElem.text, textElem.x, textElem.y);

      sctx.globalCompositeOperation = 'source-in';
      sctx.fillStyle = hexToRgba(activeShadow.color, activeShadow.opacity);
      sctx.fillRect(offX, offY, layerW, layerH);

      sctx.globalCompositeOperation = 'destination-out';
      sctx.filter = `blur(${blur.toFixed(1)}px)`;
      sctx.fillStyle = '#000000';
      if (activeShadow.direction === ShadowDirection.ALL_AROUND) {
        sctx.fillText(textElem.text, textElem.x, textElem.y);
      } else {
        sctx.fillText(textElem.text, textElem.x + dx, textElem.y + dy);
      }
      sctx.restore();

      ctx.drawImage(sc, offX, offY, layerW, layerH);
    }
  }

  ctx.restore();
}

export function drawReferenceLayer(
  ctx: CanvasRenderingContext2D,
  referenceLayer: ReferenceLayer,
  virtualW: number,
  virtualH: number
): void {
  const img = referenceLayer.image;
  if (!img || !referenceLayer.isVisible) return;

  const bmpW = Math.max(1, img.naturalWidth || img.width);
  const bmpH = Math.max(1, img.naturalHeight || img.height);
  const fitScale = Math.min(virtualW / bmpW, virtualH / bmpH);
  const drawW = bmpW * fitScale;
  const drawH = bmpH * fitScale;
  const left = (virtualW - drawW) * 0.5;
  const top = (virtualH - drawH) * 0.5;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, referenceLayer.opacity));
  ctx.translate(referenceLayer.offsetX, referenceLayer.offsetY);
  ctx.translate(virtualW * 0.5, virtualH * 0.5);
  ctx.scale(referenceLayer.scale, referenceLayer.scale);
  ctx.translate(-virtualW * 0.5, -virtualH * 0.5);
  ctx.drawImage(img, left, top, drawW, drawH);
  ctx.restore();
}
