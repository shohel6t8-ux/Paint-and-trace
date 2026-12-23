import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, RotateCw, Unlock } from 'lucide-react';
import {
  BrushRenderCache,
  drawReferenceLayer,
  drawTextToCanvas,
  renderSingleStroke,
} from '../model/brushCanvasRenderer';
import { computeDynamicPointWidth } from '../model/brushTextureUtils';
import { clipSegmentToCanvas, isInsideCanvas } from '../model/canvasClipUtils';
import {
  BrushType,
  PaintPoint,
  PaintStroke,
  TextElement,
  getVirtualDimensions,
} from '../model/paintModels';
import {
  buildProtractorArcPath,
  ccwDegFromClockwise,
  computeHorizontalAngleDeg,
  isCardinalAngle,
} from '../model/angleGuideUtils';
import { computeSelectionBounds, hitTestStroke, hitTestText } from '../model/strokeSmoother';
import { PaintStore } from '../state/usePaintStore';

interface CanvasViewProps {
  store: PaintStore;
}

type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate';

type GestureMode =
  | { kind: 'idle' }
  | { kind: 'pan'; startX: number; startY: number; baseOffX: number; baseOffY: number }
  | { kind: 'ref_drag'; lastVx: number; lastVy: number }
  | {
      kind: 'draw';
      lastRawPt: PaintPoint;
      startedStroke: boolean;
      downScreenX: number;
      downScreenY: number;
      longPressFired: boolean;
    }
  | {
      kind: 'move_selection';
      lastVx: number;
      lastVy: number;
      downVx: number;
      downVy: number;
      moved: boolean;
    }
  | {
      kind: 'resize_or_transform';
      handle: HandleId;
      pivotX: number;
      pivotY: number;
      anchorX: number;
      anchorY: number;
      baseW: number;
      baseH: number;
      baseAngleRad: number;
      baseStrokes: PaintStroke[];
      baseTexts: TextElement[];
      proportional: boolean;
    }
  | {
      kind: 'marquee';
      startVx: number;
      startVy: number;
      currVx: number;
      currVy: number;
    }
  | {
      kind: 'trim_tap';
      downVx: number;
      downVy: number;
      moved: boolean;
    };

export const CanvasView: React.FC<CanvasViewProps> = ({ store }) => {
  const { state } = store;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const refCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const artworkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const textCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderCacheRef = useRef<BrushRenderCache>(new BrushRenderCache());

  // Zero-lag SVG protractor angle guide refs (updated imperatively without React re-renders)
  const angleGroupRef = useRef<SVGGElement | null>(null);
  const angleAxisRef = useRef<SVGLineElement | null>(null);
  const angleAxisLabelRef = useRef<SVGTextElement | null>(null);
  const angleRayRef = useRef<SVGLineElement | null>(null);
  const angleArcRef = useRef<SVGPathElement | null>(null);
  const anglePivotDotRef = useRef<SVGCircleElement | null>(null);
  const angleEndDotRef = useRef<SVGCircleElement | null>(null);
  const angleBadgeRef = useRef<HTMLDivElement | null>(null);
  const angleBadgeTextRef = useRef<HTMLSpanElement | null>(null);
  const angleHideTimerRef = useRef<number | null>(null);
  const showAngleGuideRef = useRef<boolean>(state.showAngleGuide);
  showAngleGuideRef.current = state.showAngleGuide;
  const viewportGeoRef = useRef<{ originX: number; originY: number; effectiveScale: number; w: number; h: number }>({
    originX: 0,
    originY: 0,
    effectiveScale: 1,
    w: 800,
    h: 600,
  });

  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 800, h: 600 });
  const [marqueeRect, setMarqueeRect] = useState<[number, number, number, number] | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
  } | null>(null);
  const gestureRef = useRef<GestureMode>({ kind: 'idle' });
  const longPressTimerRef = useRef<number | null>(null);
  const liveStrokeRef = useRef<{
    stroke: PaintStroke;
    lastRawX: number;
    lastRawY: number;
    lastRawTime: number;
    smoothVelocity: number;
    smoothW: number;
    startPressure: number;
    hasRealPressure: boolean;
    isInline: boolean;
    baseArtworkSnapshot: HTMLCanvasElement | null;
  } | null>(null);
  const snapshotCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [virtualW, virtualH] = useMemo(
    () => getVirtualDimensions(state.canvasSize),
    [state.canvasSize]
  );

  // Measure viewport container responsively
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ w: rect.width, h: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Track Spacebar for quick temporary canvas pan on desktop
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space' && !e.repeat) {
        setSpacePressed(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const viewportGeo = useMemo(() => {
    const pad = viewportSize.w < 640 ? 14 : 28;
    const availW = Math.max(80, viewportSize.w - pad * 2);
    const availH = Math.max(80, viewportSize.h - pad * 2);
    const fitScale = Math.max(0.04, Math.min(availW / virtualW, availH / virtualH));
    const effectiveScale = fitScale * state.canvasScale;
    const displayW = virtualW * effectiveScale;
    const displayH = virtualH * effectiveScale;
    const centerX = viewportSize.w * 0.5 + state.canvasOffsetX;
    const centerY = viewportSize.h * 0.5 + state.canvasOffsetY;
    const originX = centerX - displayW * 0.5;
    const originY = centerY - displayH * 0.5;
    return { fitScale, effectiveScale, displayW, displayH, originX, originY };
  }, [viewportSize, virtualW, virtualH, state.canvasScale, state.canvasOffsetX, state.canvasOffsetY]);

  const geoRef = useRef(viewportGeo);
  geoRef.current = viewportGeo;

  viewportGeoRef.current = {
    originX: viewportGeo.originX,
    originY: viewportGeo.originY,
    effectiveScale: viewportGeo.effectiveScale,
    w: viewportSize.w,
    h: viewportSize.h,
  };

  const clearAngleHideTimer = useCallback(() => {
    if (angleHideTimerRef.current !== null) {
      window.clearTimeout(angleHideTimerRef.current);
      angleHideTimerRef.current = null;
    }
  }, []);

  const hideAngleGuideDom = useCallback(
    (delayMs = 0) => {
      clearAngleHideTimer();
      const applyHide = () => {
        if (angleGroupRef.current) angleGroupRef.current.style.display = 'none';
        if (angleBadgeRef.current) angleBadgeRef.current.style.display = 'none';
      };
      if (delayMs > 0) {
        angleHideTimerRef.current = window.setTimeout(() => {
          applyHide();
          angleHideTimerRef.current = null;
        }, delayMs);
      } else {
        applyHide();
      }
    },
    [clearAngleHideTimer]
  );

  const updateAngleGuideDom = useCallback(
    (
      originVx: number,
      originVy: number,
      targetVx: number,
      targetVy: number,
      options?: { overrideDeg?: number; accent?: 'draw' | 'transform' }
    ) => {
      if (!showAngleGuideRef.current) {
        hideAngleGuideDom(0);
        return;
      }
      clearAngleHideTimer();
      const geo = viewportGeoRef.current;
      const sx1 = geo.originX + originVx * geo.effectiveScale;
      const sy1 = geo.originY + originVy * geo.effectiveScale;
      const sx2 = geo.originX + targetVx * geo.effectiveScale;
      const sy2 = geo.originY + targetVy * geo.effectiveScale;
      const dist = Math.hypot(sx2 - sx1, sy2 - sy1);

      if (dist < 10 && options?.overrideDeg === undefined) {
        hideAngleGuideDom(0);
        return;
      }

      const rawDeg =
        options?.overrideDeg !== undefined
          ? options.overrideDeg
          : computeHorizontalAngleDeg(originVx, originVy, targetVx, targetVy);
      const displayDeg = ((Math.round(rawDeg) % 360) + 360) % 360;
      const cardinal = isCardinalAngle(displayDeg);
      const accentHex = cardinal
        ? '#34D399'
        : options?.accent === 'transform'
          ? '#A78BFA'
          : '#22D3EE';

      const axisLen = Math.max(54, Math.min(140, Math.max(dist, 68)));
      const arcRadius = Math.max(26, Math.min(54, dist * 0.42 || 38));
      const arcPath = buildProtractorArcPath(sx1, sy1, arcRadius, displayDeg);

      if (angleGroupRef.current) angleGroupRef.current.style.display = 'inline';
      if (angleAxisRef.current) {
        angleAxisRef.current.setAttribute('x1', sx1.toFixed(1));
        angleAxisRef.current.setAttribute('y1', sy1.toFixed(1));
        angleAxisRef.current.setAttribute('x2', (sx1 + axisLen).toFixed(1));
        angleAxisRef.current.setAttribute('y2', sy1.toFixed(1));
      }
      if (angleAxisLabelRef.current) {
        angleAxisLabelRef.current.setAttribute('x', (sx1 + axisLen + 6).toFixed(1));
        angleAxisLabelRef.current.setAttribute('y', (sy1 + 4).toFixed(1));
      }
      if (angleRayRef.current) {
        angleRayRef.current.setAttribute('x1', sx1.toFixed(1));
        angleRayRef.current.setAttribute('y1', sy1.toFixed(1));
        angleRayRef.current.setAttribute('x2', sx2.toFixed(1));
        angleRayRef.current.setAttribute('y2', sy2.toFixed(1));
        angleRayRef.current.setAttribute('stroke', accentHex);
      }
      if (angleArcRef.current) {
        angleArcRef.current.setAttribute('d', arcPath);
        angleArcRef.current.setAttribute('stroke', accentHex);
      }
      if (anglePivotDotRef.current) {
        anglePivotDotRef.current.setAttribute('cx', sx1.toFixed(1));
        anglePivotDotRef.current.setAttribute('cy', sy1.toFixed(1));
        anglePivotDotRef.current.setAttribute('fill', accentHex);
      }
      if (angleEndDotRef.current) {
        angleEndDotRef.current.setAttribute('cx', sx2.toFixed(1));
        angleEndDotRef.current.setAttribute('cy', sy2.toFixed(1));
        angleEndDotRef.current.setAttribute('stroke', accentHex);
      }

      if (angleBadgeRef.current && angleBadgeTextRef.current) {
        angleBadgeTextRef.current.textContent = `${displayDeg}°`;
        angleBadgeRef.current.style.display = 'flex';
        angleBadgeRef.current.style.borderColor = cardinal
          ? 'rgba(52, 211, 153, 0.85)'
          : options?.accent === 'transform'
            ? 'rgba(167, 139, 250, 0.85)'
            : 'rgba(34, 211, 238, 0.85)';
        angleBadgeRef.current.style.color = cardinal ? '#A7F3D0' : '#F8FAFC';

        const bx = Math.max(40, Math.min(geo.w - 40, sx2 + (sx2 >= sx1 ? 26 : -26)));
        const by = Math.max(18, Math.min(geo.h - 32, sy2 - 36));
        angleBadgeRef.current.style.left = `${bx.toFixed(1)}px`;
        angleBadgeRef.current.style.top = `${by.toFixed(1)}px`;
      }
    },
    [clearAngleHideTimer, hideAngleGuideDom]
  );

  useEffect(() => {
    if (!state.showAngleGuide) {
      hideAngleGuideDom(0);
    }
  }, [hideAngleGuideDom, state.showAngleGuide]);

  useEffect(() => {
    return () => clearAngleHideTimer();
  }, [clearAngleHideTimer]);

  const screenToVirtual = useCallback(
    (clientX: number, clientY: number): { vx: number; vy: number; sx: number; sy: number } => {
      const rect = containerRef.current?.getBoundingClientRect();
      const sx = rect ? clientX - rect.left : clientX;
      const sy = rect ? clientY - rect.top : clientY;
      const g = geoRef.current;
      return {
        sx,
        sy,
        vx: (sx - g.originX) / g.effectiveScale,
        vy: (sy - g.originY) / g.effectiveScale,
      };
    },
    []
  );

  // Selected strokes & texts + bounds
  const selectedStrokes = useMemo(
    () => state.strokes.filter((s) => state.selectedElementIds.has(s.id)),
    [state.strokes, state.selectedElementIds]
  );
  const selectedTexts = useMemo(
    () => state.textElements.filter((t) => state.selectedElementIds.has(t.id)),
    [state.textElements, state.selectedElementIds]
  );
  const selectionBounds = useMemo(
    () => computeSelectionBounds(selectedStrokes, selectedTexts),
    [selectedStrokes, selectedTexts]
  );

  // Render Reference Layer Canvas
  useEffect(() => {
    const canvas = refCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pxW = Math.max(1, Math.round(viewportGeo.displayW * dpr));
    const pxH = Math.max(1, Math.round(viewportGeo.displayH * dpr));
    if (canvas.width !== pxW) canvas.width = pxW;
    if (canvas.height !== pxH) canvas.height = pxH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, pxW, pxH);
    if (state.referenceLayer && state.referenceLayer.isVisible) {
      const totalScale = viewportGeo.effectiveScale * dpr;
      ctx.save();
      ctx.scale(totalScale, totalScale);
      drawReferenceLayer(ctx, state.referenceLayer, virtualW, virtualH);
      ctx.restore();
    }
  }, [state.referenceLayer, viewportGeo.displayW, viewportGeo.displayH, viewportGeo.effectiveScale, virtualW, virtualH]);

  // Inline active stroke only when Eraser or drawBehind (needs compositing against existing artwork)
  const inlineActiveStroke =
    state.activeStroke &&
    (state.activeStroke.brushType === BrushType.ERASER || state.activeStroke.drawBehind)
      ? state.activeStroke
      : null;
  const overlayActiveStroke =
    state.activeStroke && !inlineActiveStroke ? state.activeStroke : null;

  // Render Artwork Strokes Canvas (isolated from Background + Reference so Eraser works cleanly!)
  useEffect(() => {
    const canvas = artworkCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pxW = Math.max(1, Math.round(viewportGeo.displayW * dpr));
    const pxH = Math.max(1, Math.round(viewportGeo.displayH * dpr));
    if (canvas.width !== pxW) canvas.width = pxW;
    if (canvas.height !== pxH) canvas.height = pxH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, pxW, pxH);

    const totalScale = viewportGeo.effectiveScale * dpr;
    ctx.save();
    ctx.scale(totalScale, totalScale);

    const cache = renderCacheRef.current;
    for (const stroke of state.strokes) {
      const isSelected = state.selectedElementIds.has(stroke.id);
      renderSingleStroke(ctx, stroke, isSelected, cache, totalScale);
    }
    if (inlineActiveStroke) {
      renderSingleStroke(ctx, inlineActiveStroke, false, null, totalScale);
    }

    ctx.restore();
    // Clear active overlay AFTER the finalized stroke has painted to artworkCanvasRef (zero blink!)
    if (!liveStrokeRef.current && !overlayActiveStroke) {
      const activeCanvas = activeCanvasRef.current;
      if (activeCanvas) {
        const actx = activeCanvas.getContext('2d');
        if (actx) actx.clearRect(0, 0, activeCanvas.width, activeCanvas.height);
      }
    }
  }, [
    state.strokes,
    inlineActiveStroke,
    overlayActiveStroke,
    state.selectedElementIds,
    viewportGeo.displayW,
    viewportGeo.displayH,
    viewportGeo.effectiveScale,
  ]);

  // Dedicated zero-lag Active Stroke Overlay Canvas (keeps React fallback in sync too)
  useEffect(() => {
    if (liveStrokeRef.current) return;
    const canvas = activeCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pxW = Math.max(1, Math.round(viewportGeo.displayW * dpr));
    const pxH = Math.max(1, Math.round(viewportGeo.displayH * dpr));
    if (canvas.width !== pxW) canvas.width = pxW;
    if (canvas.height !== pxH) canvas.height = pxH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, pxW, pxH);
    if (!overlayActiveStroke) return;

    const totalScale = viewportGeo.effectiveScale * dpr;
    ctx.save();
    ctx.scale(totalScale, totalScale);
    renderSingleStroke(ctx, overlayActiveStroke, false, null, totalScale);
    ctx.restore();
  }, [overlayActiveStroke, viewportGeo.displayW, viewportGeo.displayH, viewportGeo.effectiveScale]);

  // Synchronous 0ms imperative live stroke painter (bypasses React render queue entirely!)
  const paintLiveStrokeImmediate = useCallback(() => {
    const live = liveStrokeRef.current;
    if (!live) return;
    const g = geoRef.current;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pxW = Math.max(1, Math.round(g.displayW * dpr));
    const pxH = Math.max(1, Math.round(g.displayH * dpr));
    const totalScale = g.effectiveScale * dpr;

    if (live.isInline) {
      const canvas = artworkCanvasRef.current;
      if (!canvas) return;
      if (canvas.width !== pxW) canvas.width = pxW;
      if (canvas.height !== pxH) canvas.height = pxH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, pxW, pxH);
      if (live.baseArtworkSnapshot) {
        ctx.drawImage(live.baseArtworkSnapshot, 0, 0, pxW, pxH);
      }
      ctx.save();
      ctx.scale(totalScale, totalScale);
      renderSingleStroke(ctx, live.stroke, false, null, totalScale);
      ctx.restore();
    } else {
      const canvas = activeCanvasRef.current;
      if (!canvas) return;
      if (canvas.width !== pxW) canvas.width = pxW;
      if (canvas.height !== pxH) canvas.height = pxH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, pxW, pxH);
      ctx.save();
      ctx.scale(totalScale, totalScale);
      renderSingleStroke(ctx, live.stroke, false, null, totalScale);
      ctx.restore();
    }
  }, []);

  const beginImperativeStroke = useCallback(
    (x: number, y: number, pressure: number, pointerType: string, timestamp: number): boolean => {
      const stroke = store.createLiveStroke(x, y, pressure, pointerType);
      if (!stroke) return false;
      const isInline = stroke.brushType === BrushType.ERASER || stroke.drawBehind;
      let baseArtworkSnapshot: HTMLCanvasElement | null = null;
      if (isInline && artworkCanvasRef.current) {
        const src = artworkCanvasRef.current;
        if (!snapshotCanvasRef.current) {
          snapshotCanvasRef.current = document.createElement('canvas');
        }
        const snap = snapshotCanvasRef.current;
        snap.width = src.width;
        snap.height = src.height;
        const sctx = snap.getContext('2d');
        if (sctx) {
          sctx.clearRect(0, 0, snap.width, snap.height);
          sctx.drawImage(src, 0, 0);
          baseArtworkSnapshot = snap;
        }
      }

      liveStrokeRef.current = {
        stroke: {
          ...stroke,
          points: [{ ...stroke.points[0], timestamp }],
        },
        lastRawX: x,
        lastRawY: y,
        lastRawTime: timestamp,
        smoothVelocity: 0,
        smoothW: stroke.points[0].w ?? 1,
        startPressure: pressure,
        hasRealPressure: pointerType === 'pen',
        isInline,
        baseArtworkSnapshot,
      };
      paintLiveStrokeImmediate();
      return true;
    },
    [paintLiveStrokeImmediate, store]
  );

  const cancelImperativeStroke = useCallback(() => {
    const live = liveStrokeRef.current;
    liveStrokeRef.current = null;
    if (live?.isInline && artworkCanvasRef.current) {
      const canvas = artworkCanvasRef.current;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (live.baseArtworkSnapshot) {
          ctx.drawImage(live.baseArtworkSnapshot, 0, 0, canvas.width, canvas.height);
        }
      }
    }
    const activeCanvas = activeCanvasRef.current;
    if (activeCanvas) {
      const actx = activeCanvas.getContext('2d');
      if (actx) actx.clearRect(0, 0, activeCanvas.width, activeCanvas.height);
    }
    store.cancelActiveStroke();
  }, [store]);

  // Render Text Elements Canvas
  useEffect(() => {
    const canvas = textCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pxW = Math.max(1, Math.round(viewportGeo.displayW * dpr));
    const pxH = Math.max(1, Math.round(viewportGeo.displayH * dpr));
    if (canvas.width !== pxW) canvas.width = pxW;
    if (canvas.height !== pxH) canvas.height = pxH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, pxW, pxH);

    const totalScale = viewportGeo.effectiveScale * dpr;
    ctx.save();
    ctx.scale(totalScale, totalScale);
    for (const elem of state.textElements) {
      drawTextToCanvas(ctx, elem);
    }
    ctx.restore();
  }, [state.textElements, viewportGeo.displayW, viewportGeo.displayH, viewportGeo.effectiveScale]);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  // Compute screen coordinates of selection box & handles
  const screenSelBox = useMemo(() => {
    if (!selectionBounds) return null;
    const [minX, minY, maxX, maxY] = selectionBounds;
    const left = viewportGeo.originX + minX * viewportGeo.effectiveScale;
    const top = viewportGeo.originY + minY * viewportGeo.effectiveScale;
    const right = viewportGeo.originX + maxX * viewportGeo.effectiveScale;
    const bottom = viewportGeo.originY + maxY * viewportGeo.effectiveScale;
    return {
      left,
      top,
      right,
      bottom,
      width: Math.max(8, right - left),
      height: Math.max(8, bottom - top),
      cx: (left + right) * 0.5,
      cy: (top + bottom) * 0.5,
      vMinX: minX,
      vMinY: minY,
      vMaxX: maxX,
      vMaxY: maxY,
    };
  }, [selectionBounds, viewportGeo]);

  const startHandleDrag = useCallback(
    (e: React.PointerEvent, handle: HandleId) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      if (!selectionBounds) return;
      const [minX, minY, maxX, maxY] = selectionBounds;
      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5;
      const { vx, vy } = screenToVirtual(e.clientX, e.clientY);

      let anchorX = cx;
      let anchorY = cy;
      if (handle === 'nw') {
        anchorX = maxX;
        anchorY = maxY;
      } else if (handle === 'ne') {
        anchorX = minX;
        anchorY = maxY;
      } else if (handle === 'se') {
        anchorX = minX;
        anchorY = minY;
      } else if (handle === 'sw') {
        anchorX = maxX;
        anchorY = minY;
      } else if (handle === 'n') {
        anchorX = cx;
        anchorY = maxY;
      } else if (handle === 's') {
        anchorX = cx;
        anchorY = minY;
      } else if (handle === 'e') {
        anchorX = minX;
        anchorY = cy;
      } else if (handle === 'w') {
        anchorX = maxX;
        anchorY = cy;
      }

      store.beginDragBaseline();
      if (handle === 'rotate' && state.showAngleGuide) {
        store.setActiveRotationDeg(0);
      }
      gestureRef.current = {
        kind: 'resize_or_transform',
        handle,
        pivotX: cx,
        pivotY: cy,
        anchorX,
        anchorY,
        baseW: Math.max(20, maxX - minX),
        baseH: Math.max(20, maxY - minY),
        baseAngleRad: Math.atan2(vy - cy, vx - cx),
        baseStrokes: state.strokes,
        baseTexts: state.textElements,
        proportional: !state.isTransformMode && (handle === 'nw' || handle === 'ne' || handle === 'se' || handle === 'sw'),
      };
    },
    [screenToVirtual, selectionBounds, state.isTransformMode, state.showAngleGuide, state.strokes, state.textElements, store]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button === 2) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      activePointersRef.current.set(e.pointerId, { x: sx, y: sy });

      // Two-finger pinch zoom/pan
      if (activePointersRef.current.size === 2) {
        clearLongPressTimer();
        if (gestureRef.current.kind === 'draw' && gestureRef.current.startedStroke) {
          cancelImperativeStroke();
        }
        gestureRef.current = { kind: 'idle' };
        const pts = Array.from(activePointersRef.current.values());
        const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        pinchStateRef.current = {
          dist,
          midX: (pts[0].x + pts[1].x) * 0.5,
          midY: (pts[0].y + pts[1].y) * 0.5,
        };
        return;
      }

      if (activePointersRef.current.size > 2) return;

      const { vx, vy } = screenToVirtual(e.clientX, e.clientY);

      // Middle click or Spacebar or Zoom Mode -> Pan
      if (e.button === 1 || spacePressed || state.isZoomMode) {
        if (state.isCanvasLocked && !spacePressed && e.button !== 1) return;
        gestureRef.current = {
          kind: 'pan',
          startX: sx,
          startY: sy,
          baseOffX: state.canvasOffsetX,
          baseOffY: state.canvasOffsetY,
        };
        return;
      }

      // Unlocked Reference Layer alignment mode
      if (state.referenceLayer && state.referenceLayer.isVisible && !state.referenceLayer.isLocked) {
        gestureRef.current = { kind: 'ref_drag', lastVx: vx, lastVy: vy };
        return;
      }

      // Trim Side Mode
      if (state.isTrimMode) {
        gestureRef.current = { kind: 'trim_tap', downVx: vx, downVy: vy, moved: false };
        return;
      }

      // Active Selection or Select Mode
      if (state.isSelectMode || state.selectedElementIds.size > 0) {
        const hitText = hitTestText(state.textElements, vx, vy, 36);
        const drawable = state.strokes.filter((s) => s.brushType !== BrushType.ERASER);
        const hitStroke = hitTestStroke(drawable, vx, vy, 36);
        const hitId = hitText?.id ?? hitStroke?.id ?? null;

        const insideSelectionBox =
          selectionBounds !== null &&
          vx >= selectionBounds[0] - 24 &&
          vx <= selectionBounds[2] + 24 &&
          vy >= selectionBounds[1] - 24 &&
          vy <= selectionBounds[3] + 24;

        if (hitId && state.selectedElementIds.has(hitId)) {
          store.beginDragBaseline();
          gestureRef.current = {
            kind: 'move_selection',
            lastVx: vx,
            lastVy: vy,
            downVx: vx,
            downVy: vy,
            moved: false,
          };
          return;
        }

        if (insideSelectionBox && state.selectedElementIds.size > 0 && !state.isMultiSelectActive) {
          store.beginDragBaseline();
          gestureRef.current = {
            kind: 'move_selection',
            lastVx: vx,
            lastVy: vy,
            downVx: vx,
            downVy: vy,
            moved: false,
          };
          return;
        }

        if (hitId) {
          if (state.isMultiSelectActive) {
            store.tapWhileSelected(vx, vy);
          } else {
            store.tapWhileSelected(vx, vy);
            store.beginDragBaseline();
            gestureRef.current = {
              kind: 'move_selection',
              lastVx: vx,
              lastVy: vy,
              downVx: vx,
              downVy: vy,
              moved: false,
            };
          }
          return;
        }

        // Empty area in Select Mode -> Marquee selection drag
        if (state.isSelectMode) {
          gestureRef.current = {
            kind: 'marquee',
            startVx: vx,
            startVy: vy,
            currVx: vx,
            currVy: vy,
          };
          setMarqueeRect([vx, vy, vx, vy]);
          return;
        } else {
          store.clearSelection();
        }
      }

      // Draw Mode (with long-press element selection + Liang-Barsky boundary clipping)
      const inside = isInsideCanvas(vx, vy, virtualW, virtualH);
      const pressure = e.pressure > 0 && e.pressure <= 1 ? e.pressure : 1;
      const now =
        typeof e.nativeEvent.timeStamp === 'number' && e.nativeEvent.timeStamp > 0
          ? e.nativeEvent.timeStamp
          : typeof performance !== 'undefined'
            ? performance.now()
            : Date.now();
      const rawPt: PaintPoint = { x: vx, y: vy, pressure, timestamp: now };

      let startedStroke = false;
      if (inside) {
        startedStroke = beginImperativeStroke(vx, vy, pressure, e.pointerType, now);
      }

      gestureRef.current = {
        kind: 'draw',
        lastRawPt: rawPt,
        startedStroke,
        downScreenX: sx,
        downScreenY: sy,
        longPressFired: false,
      };

      clearLongPressTimer();
      if (inside) {
        longPressTimerRef.current = window.setTimeout(() => {
          const g = gestureRef.current;
          if (g.kind === 'draw' && !g.longPressFired) {
            const hit = store.longPressAt(rawPt.x, rawPt.y);
            if (hit) {
              g.longPressFired = true;
              g.startedStroke = false;
              cancelImperativeStroke();
              gestureRef.current = {
                kind: 'move_selection',
                lastVx: rawPt.x,
                lastVy: rawPt.y,
                downVx: rawPt.x,
                downVy: rawPt.y,
                moved: true,
              };
              store.beginDragBaseline();
            }
          }
        }, 680);
      }
    },
    [
      beginImperativeStroke,
      cancelImperativeStroke,
      clearLongPressTimer,
      screenToVirtual,
      selectionBounds,
      spacePressed,
      state.canvasOffsetX,
      state.canvasOffsetY,
      state.isCanvasLocked,
      state.isMultiSelectActive,
      state.isSelectMode,
      state.isTrimMode,
      state.isZoomMode,
      state.referenceLayer,
      state.selectedElementIds,
      state.strokes,
      state.textElements,
      store,
      virtualH,
      virtualW,
    ]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      if (activePointersRef.current.has(e.pointerId)) {
        activePointersRef.current.set(e.pointerId, { x: sx, y: sy });
      }

      // Multi-touch Pinch Zoom / Reference Align
      if (activePointersRef.current.size === 2 && pinchStateRef.current) {
        const pts = Array.from(activePointersRef.current.values());
        const dist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;

        const scaleFactor = dist / pinchStateRef.current.dist;
        const dMidX = midX - pinchStateRef.current.midX;
        const dMidY = midY - pinchStateRef.current.midY;

        if (state.referenceLayer && state.referenceLayer.isVisible && !state.referenceLayer.isLocked && !state.isZoomMode) {
          const g = geoRef.current;
          store.updateReferenceTransform(dMidX / g.effectiveScale, dMidY / g.effectiveScale, scaleFactor);
        } else if (!state.isCanvasLocked) {
          const oldScale = state.canvasScale;
          const newScale = Math.max(0.5, Math.min(6, oldScale * scaleFactor));
          const ratio = newScale / oldScale;
          const cx = viewportSize.w * 0.5;
          const cy = viewportSize.h * 0.5;
          const newOffX = (state.canvasOffsetX + cx - midX) * ratio + (midX - cx) + dMidX;
          const newOffY = (state.canvasOffsetY + cy - midY) * ratio + (midY - cy) + dMidY;
          store.setCanvasTransform(newScale, newOffX, newOffY);
        }

        pinchStateRef.current = { dist, midX, midY };
        return;
      }

      const g = gestureRef.current;
      const { vx, vy } = screenToVirtual(e.clientX, e.clientY);

      if (g.kind === 'pan') {
        if (state.isCanvasLocked && !spacePressed) return;
        const dx = sx - g.startX;
        const dy = sy - g.startY;
        store.setCanvasTransform(state.canvasScale, g.baseOffX + dx, g.baseOffY + dy);
        return;
      }

      if (g.kind === 'ref_drag') {
        store.updateReferenceTransform(vx - g.lastVx, vy - g.lastVy, 1);
        g.lastVx = vx;
        g.lastVy = vy;
        return;
      }

      if (g.kind === 'trim_tap') {
        if (Math.hypot(vx - g.downVx, vy - g.downVy) > 12) {
          g.moved = true;
        }
        return;
      }

      if (g.kind === 'move_selection') {
        const dx = vx - g.lastVx;
        const dy = vy - g.lastVy;
        if (Math.hypot(vx - g.downVx, vy - g.downVy) > 4) {
          g.moved = true;
        }
        store.moveSelectedElementsLive(dx, dy);
        g.lastVx = vx;
        g.lastVy = vy;
        return;
      }

      if (g.kind === 'resize_or_transform') {
        if (g.handle === 'rotate') {
          const curAngle = Math.atan2(vy - g.pivotY, vx - g.pivotX);
          let deltaDeg = ((curAngle - g.baseAngleRad) * 180) / Math.PI;
          if (e.shiftKey) {
            deltaDeg = Math.round(deltaDeg / 15) * 15;
          }
          const ccwDeg = ccwDegFromClockwise(deltaDeg);
          if (state.showAngleGuide) {
            store.setActiveRotationDeg(ccwDeg);
            updateAngleGuideDom(g.pivotX, g.pivotY, vx, vy, {
              overrideDeg: ccwDeg,
              accent: 'transform',
            });
          } else {
            store.setActiveRotationDeg(null);
          }
          store.applyFreeTransformLive(g.baseStrokes, g.baseTexts, g.pivotX, g.pivotY, 1, 1, deltaDeg, 0);
          return;
        }

        const dx = Math.abs(vx - g.anchorX);
        const dy = Math.abs(vy - g.anchorY);
        let scaleX = 1;
        let scaleY = 1;
        let pivotX = g.anchorX;
        let pivotY = g.anchorY;

        if (g.proportional) {
          const s = Math.max(0.15, Math.min(6, Math.max(dx / g.baseW, dy / g.baseH)));
          scaleX = s;
          scaleY = s;
        } else {
          if (g.handle === 'e' || g.handle === 'w' || g.handle === 'ne' || g.handle === 'nw' || g.handle === 'se' || g.handle === 'sw') {
            const signX =
              g.handle === 'e' || g.handle === 'ne' || g.handle === 'se'
                ? vx >= g.anchorX ? 1 : -1
                : vx <= g.anchorX ? 1 : -1;
            scaleX = Math.max(0.15, Math.min(6, dx / g.baseW)) * signX;
          }
          if (g.handle === 'n' || g.handle === 's' || g.handle === 'ne' || g.handle === 'nw' || g.handle === 'se' || g.handle === 'sw') {
            const signY =
              g.handle === 's' || g.handle === 'se' || g.handle === 'sw'
                ? vy >= g.anchorY ? 1 : -1
                : vy <= g.anchorY ? 1 : -1;
            scaleY = Math.max(0.15, Math.min(6, dy / g.baseH)) * signY;
          }
        }
        store.applyFreeTransformLive(g.baseStrokes, g.baseTexts, pivotX, pivotY, scaleX, scaleY, 0, 0);
        if (state.showAngleGuide) {
          const deg = computeHorizontalAngleDeg(pivotX, pivotY, vx, vy);
          updateAngleGuideDom(pivotX, pivotY, vx, vy, {
            overrideDeg: deg,
            accent: 'transform',
          });
        }
        return;
      }

      if (g.kind === 'marquee') {
        g.currVx = vx;
        g.currVy = vy;
        setMarqueeRect([
          Math.min(g.startVx, vx),
          Math.min(g.startVy, vy),
          Math.max(g.startVx, vx),
          Math.max(g.startVy, vy),
        ]);
        return;
      }

      if (g.kind === 'draw') {
        if (Math.hypot(sx - g.downScreenX, sy - g.downScreenY) > 10) {
          clearLongPressTimer();
        }
        const nativeEvt = e.nativeEvent as PointerEvent & {
          getCoalescedEvents?: () => PointerEvent[];
        };
        const coalesced =
          typeof nativeEvt.getCoalescedEvents === 'function' ? nativeEvt.getCoalescedEvents() : [];
        const events = coalesced.length > 0 ? coalesced : [e.nativeEvent];

        const baseNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
        let didAppend = false;

        for (let idx = 0; idx < events.length; idx++) {
          const ev = events[idx];
          const evCoords = screenToVirtual(ev.clientX, ev.clientY);
          const pressure = ev.pressure > 0 && ev.pressure <= 1 ? ev.pressure : 1;
          const evTime =
            typeof ev.timeStamp === 'number' && ev.timeStamp > 0
              ? ev.timeStamp
              : baseNow + idx;
          const currRaw: PaintPoint = {
            x: evCoords.vx,
            y: evCoords.vy,
            pressure,
            timestamp: evTime,
          };
          const clipped = clipSegmentToCanvas(g.lastRawPt, currRaw, virtualW, virtualH);
          if (clipped) {
            const [cStart, cEnd] = clipped;
            if (!g.startedStroke) {
              g.startedStroke = beginImperativeStroke(
                cStart.x,
                cStart.y,
                cStart.pressure ?? 1,
                ev.pointerType,
                evTime
              );
            }
            const live = liveStrokeRef.current;
            if (live) {
              const rawDist = Math.hypot(cEnd.x - live.lastRawX, cEnd.y - live.lastRawY);
              if (rawDist >= 0.45) {
                const dt = Math.max(1, Math.min(80, evTime - live.lastRawTime));
                const instVel = rawDist / dt;
                live.smoothVelocity = live.smoothVelocity * 0.65 + instVel * 0.35;
                if (
                  ev.pointerType === 'pen' ||
                  (pressure > 0 && pressure < 0.99 && Math.abs(pressure - live.startPressure) > 0.03)
                ) {
                  live.hasRealPressure = true;
                }

                let outW: number | undefined;
                if (live.stroke.paintDynamics) {
                  live.smoothW = computeDynamicPointWidth(
                    pressure,
                    live.smoothVelocity,
                    live.stroke.paintDynamics.flexibility,
                    live.smoothW,
                    live.hasRealPressure
                  );
                  outW = live.smoothW;
                }

                live.lastRawX = cEnd.x;
                live.lastRawY = cEnd.y;
                live.lastRawTime = evTime;

                const pts = live.stroke.points;
                const lastPt = pts[pts.length - 1];
                if (!lastPt || Math.hypot(cEnd.x - lastPt.x, cEnd.y - lastPt.y) >= 0.6) {
                  pts.push({
                    x: cEnd.x,
                    y: cEnd.y,
                    pressure: cEnd.pressure ?? 1,
                    timestamp: evTime,
                    ...(outW !== undefined ? { w: outW } : {}),
                  });
                  didAppend = true;
                }
              }
            }
          }
          g.lastRawPt = currRaw;
        }
        if (didAppend) {
          // Synchronous 0ms direct canvas paint — tracks finger 1:1 instantly!
          paintLiveStrokeImmediate();
          const live = liveStrokeRef.current;
          if (live && live.stroke.points.length >= 2 && showAngleGuideRef.current) {
            const p0 = live.stroke.points[0];
            const pN = live.stroke.points[live.stroke.points.length - 1];
            updateAngleGuideDom(p0.x, p0.y, pN.x, pN.y, { accent: 'draw' });
          }
        }
      }
    },
    [
      beginImperativeStroke,
      clearLongPressTimer,
      paintLiveStrokeImmediate,
      screenToVirtual,
      spacePressed,
      state.canvasOffsetX,
      state.canvasOffsetY,
      state.canvasScale,
      state.isCanvasLocked,
      state.isZoomMode,
      state.referenceLayer,
      state.showAngleGuide,
      store,
      updateAngleGuideDom,
      viewportSize.h,
      viewportSize.w,
      virtualH,
      virtualW,
    ]
  );

  const finishPointer = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      activePointersRef.current.delete(e.pointerId);
      if (activePointersRef.current.size < 2) {
        pinchStateRef.current = null;
      }
      clearLongPressTimer();

      const g = gestureRef.current;
      gestureRef.current = { kind: 'idle' };

      if (g.kind === 'draw') {
        if (g.startedStroke && liveStrokeRef.current) {
          const finished = liveStrokeRef.current.stroke;
          liveStrokeRef.current = null;
          store.commitLiveStroke(finished);
          if (finished.points.length >= 2 && showAngleGuideRef.current) {
            hideAngleGuideDom(1200);
          } else {
            hideAngleGuideDom(0);
          }
        } else {
          hideAngleGuideDom(0);
        }
      } else if (g.kind === 'move_selection') {
        if (!g.moved && state.isMultiSelectActive) {
          store.tapWhileSelected(g.downVx, g.downVy);
        }
        store.commitDragBaseline();
      } else if (g.kind === 'resize_or_transform') {
        hideAngleGuideDom(800);
        store.setActiveRotationDeg(null);
        store.commitDragBaseline();
      } else if (g.kind === 'marquee') {
        const minX = Math.min(g.startVx, g.currVx);
        const maxX = Math.max(g.startVx, g.currVx);
        const minY = Math.min(g.startVy, g.currVy);
        const maxY = Math.max(g.startVy, g.currVy);
        setMarqueeRect(null);
        if (Math.hypot(maxX - minX, maxY - minY) > 12) {
          store.selectElementsByMarquee(minX, minY, maxX, maxY, state.isMultiSelectActive || e.shiftKey);
        } else if (!state.isMultiSelectActive) {
          store.clearSelection();
        }
      } else if (g.kind === 'trim_tap') {
        if (!g.moved) {
          store.trimSelectedStrokeAt(g.downVx, g.downVy);
        }
      }
    },
    [clearLongPressTimer, hideAngleGuideDom, state.isMultiSelectActive, store]
  );

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (state.isCanvasLocked) return;
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      if (e.ctrlKey || state.isZoomMode || Math.abs(e.deltaY) > 0) {
        const zoomFactor = e.deltaY < 0 ? 1.1 : 0.91;
        const oldScale = state.canvasScale;
        const newScale = Math.max(0.5, Math.min(6, oldScale * zoomFactor));
        const ratio = newScale / oldScale;
        const cx = viewportSize.w * 0.5;
        const cy = viewportSize.h * 0.5;
        const newOffX = (state.canvasOffsetX + cx - mx) * ratio + (mx - cx);
        const newOffY = (state.canvasOffsetY + cy - my) * ratio + (my - cy);
        store.setCanvasTransform(newScale, newOffX, newOffY);
      }
    },
    [
      state.canvasOffsetX,
      state.canvasOffsetY,
      state.canvasScale,
      state.isCanvasLocked,
      state.isZoomMode,
      store,
      viewportSize.h,
      viewportSize.w,
    ]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const { vx, vy } = screenToVirtual(e.clientX, e.clientY);
      const hitText = hitTestText(state.textElements, vx, vy, 36);
      if (hitText) {
        store.openEditTextDialog(hitText);
      }
    },
    [screenToVirtual, state.textElements, store]
  );

  // Shape suggestion SVG path in screen coordinates
  const ghostPathD = useMemo(() => {
    const sug = state.shapeSuggestion;
    if (!sug || sug.suggestedPoints.length < 2) return '';
    const g = viewportGeo;
    const pts = sug.suggestedPoints;
    const parts = [`M ${(g.originX + pts[0].x * g.effectiveScale).toFixed(1)} ${(g.originY + pts[0].y * g.effectiveScale).toFixed(1)}`];
    for (let i = 1; i < pts.length; i++) {
      parts.push(`L ${(g.originX + pts[i].x * g.effectiveScale).toFixed(1)} ${(g.originY + pts[i].y * g.effectiveScale).toFixed(1)}`);
    }
    return parts.join(' ');
  }, [state.shapeSuggestion, viewportGeo]);

  const cursorClass = useMemo(() => {
    if (spacePressed || state.isZoomMode) return 'cursor-grab active:cursor-grabbing';
    if (state.referenceLayer && state.referenceLayer.isVisible && !state.referenceLayer.isLocked) {
      return 'cursor-move';
    }
    if (state.isTrimMode) return 'cursor-crosshair';
    if (state.isSelectMode) return 'cursor-default';
    return 'cursor-crosshair';
  }, [spacePressed, state.isSelectMode, state.isTrimMode, state.isZoomMode, state.referenceLayer]);

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      onWheel={handleWheel}
      onDoubleClick={handleDoubleClick}
      className={`relative flex-1 w-full h-full overflow-hidden select-none touch-none bg-[#11131D] ${cursorClass}`}
      style={{
        backgroundImage:
          'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.045) 1px, transparent 0)',
        backgroundSize: '22px 22px',
      }}
    >
      {/* Artboard Frame */}
      <div
        className="absolute overflow-hidden rounded-[4px] shadow-[0_24px_64px_rgba(0,0,0,0.65)] ring-1 ring-white/15"
        style={{
          left: viewportGeo.originX,
          top: viewportGeo.originY,
          width: viewportGeo.displayW,
          height: viewportGeo.displayH,
          backgroundColor: state.artboardBackground.isTransparent
            ? '#E5E7EB'
            : state.artboardBackground.color,
          backgroundImage: state.artboardBackground.isTransparent
            ? 'linear-gradient(45deg, #CBD5E1 25%, transparent 25%), linear-gradient(-45deg, #CBD5E1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #CBD5E1 75%), linear-gradient(-45deg, transparent 75%, #CBD5E1 75%)'
            : undefined,
          backgroundSize: state.artboardBackground.isTransparent ? '20px 20px' : undefined,
          backgroundPosition: state.artboardBackground.isTransparent
            ? '0 0, 0 10px, 10px -10px, -10px 0px'
            : undefined,
        }}
      >
        {/* Reference Tracing Layer */}
        <canvas
          ref={refCanvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none"
        />

        {/* Isolated Artwork Strokes Layer (preserves transparent Eraser) */}
        <canvas
          ref={artworkCanvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none"
        />

        {/* Zero-lag Live Active Stroke Overlay Layer */}
        <canvas
          ref={activeCanvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none"
        />

        {/* Text Elements Layer */}
        <canvas
          ref={textCanvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none"
        />
      </div>

      {/* Unlocked Reference Layer Border */}
      {state.referenceLayer && state.referenceLayer.isVisible && !state.referenceLayer.isLocked && (
        <div
          className="absolute pointer-events-none border-2 border-dashed border-violet-400/80 rounded-[4px]"
          style={{
            left: viewportGeo.originX,
            top: viewportGeo.originY,
            width: viewportGeo.displayW,
            height: viewportGeo.displayH,
          }}
        />
      )}

      {/* Vector Overlay SVG (Shape Preview Ghost, Marquee, Trim Junction Dots) */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible">
        {ghostPathD && (
          <path
            d={ghostPathD}
            fill="none"
            stroke="#22D3EE"
            strokeWidth={3}
            strokeDasharray="10 7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {marqueeRect && (
          <rect
            x={viewportGeo.originX + marqueeRect[0] * viewportGeo.effectiveScale}
            y={viewportGeo.originY + marqueeRect[1] * viewportGeo.effectiveScale}
            width={Math.max(1, (marqueeRect[2] - marqueeRect[0]) * viewportGeo.effectiveScale)}
            height={Math.max(1, (marqueeRect[3] - marqueeRect[1]) * viewportGeo.effectiveScale)}
            fill="rgba(34, 211, 238, 0.12)"
            stroke="#22D3EE"
            strokeWidth={1.5}
            strokeDasharray="6 4"
            rx={3}
          />
        )}

        {state.isTrimMode &&
          state.trimJunctionPoints.map((pt, idx) => {
            const jx = viewportGeo.originX + pt.x * viewportGeo.effectiveScale;
            const jy = viewportGeo.originY + pt.y * viewportGeo.effectiveScale;
            return (
              <g key={idx}>
                <circle cx={jx} cy={jy} r={9} fill="rgba(245, 158, 11, 0.25)" />
                <circle cx={jx} cy={jy} r={5} fill="#F59E0B" stroke="#FFFFFF" strokeWidth={1.8} />
              </g>
            );
          })}

        {/* Selection Protractor Overlay when using Size / Rotate sliders or quick-rotate */}
        {state.showAngleGuide && screenSelBox && state.activeRotationDeg !== null && (() => {
          const cx = screenSelBox.cx;
          const cy = screenSelBox.cy;
          const r = 38;
          const deg = ((Math.round(state.activeRotationDeg) % 360) + 360) % 360;
          const rad = (deg * Math.PI) / 180;
          const rayLen = 68;
          const accent = isCardinalAngle(deg) ? '#34D399' : '#A78BFA';
          const arcD = buildProtractorArcPath(cx, cy, r, deg);
          return (
            <g>
              <line
                x1={cx}
                y1={cy}
                x2={cx + rayLen}
                y2={cy}
                stroke="rgba(226,232,240,0.55)"
                strokeWidth={1.25}
                strokeDasharray="4 3"
              />
              <text
                x={cx + rayLen + 5}
                y={cy + 3.5}
                fill="rgba(226,232,240,0.75)"
                fontSize={10}
                fontWeight={700}
                fontFamily="ui-monospace, monospace"
              >
                0°
              </text>
              {arcD && (
                <path
                  d={arcD}
                  fill="none"
                  stroke={accent}
                  strokeWidth={2}
                  strokeLinecap="round"
                />
              )}
              <line
                x1={cx}
                y1={cy}
                x2={cx + Math.cos(rad) * rayLen}
                y2={cy - Math.sin(rad) * rayLen}
                stroke={accent}
                strokeWidth={1.75}
              />
              <circle cx={cx} cy={cy} r={3.5} fill={accent} stroke="#0F121D" strokeWidth={1.2} />
            </g>
          );
        })()}

        {/* Zero-lag Imperative Protractor Overlay (Draw, Rotate Handle, Corner/Edge Resize) */}
        <g ref={angleGroupRef} style={{ display: 'none' }}>
          <line
            ref={angleAxisRef}
            stroke="rgba(226,232,240,0.6)"
            strokeWidth={1.4}
            strokeDasharray="5 4"
          />
          <text
            ref={angleAxisLabelRef}
            fill="rgba(226,232,240,0.8)"
            fontSize={10}
            fontWeight={700}
            fontFamily="ui-monospace, monospace"
          >
            0°
          </text>
          <path
            ref={angleArcRef}
            fill="none"
            stroke="#22D3EE"
            strokeWidth={2.2}
            strokeLinecap="round"
          />
          <line
            ref={angleRayRef}
            stroke="#22D3EE"
            strokeWidth={1.8}
            strokeLinecap="round"
          />
          <circle ref={anglePivotDotRef} r={4} fill="#22D3EE" stroke="#0F121D" strokeWidth={1.4} />
          <circle ref={angleEndDotRef} r={4.5} fill="#0F121D" stroke="#22D3EE" strokeWidth={2} />
        </g>
      </svg>

      {/* Zero-lag Floating Live Angle Badge (Drawing & Handle Resize/Rotate) */}
      <div
        ref={angleBadgeRef}
        style={{ display: 'none' }}
        className="pointer-events-none absolute z-30 -translate-x-1/2 items-center gap-1 px-2.5 py-1 rounded-lg bg-[#141724]/95 border border-cyan-400/80 shadow-xl backdrop-blur-sm text-xs font-bold font-mono-tabular text-white whitespace-nowrap"
      >
        <span ref={angleBadgeTextRef}>0°</span>
      </div>

      {/* Interactive Selection Box & Transform Handles */}
      {screenSelBox && (
        <div
          className={`absolute pointer-events-none border-2 ${
            state.isTrimMode
              ? 'border-amber-400/80 border-dashed'
              : state.isTransformMode
                ? 'border-violet-400'
                : 'border-cyan-400'
          }`}
          style={{
            left: screenSelBox.left,
            top: screenSelBox.top,
            width: screenSelBox.width,
            height: screenSelBox.height,
          }}
        >
          {/* Rotation Handle (available in Select & Transform modes) */}
          {!state.isTrimMode && (
            <>
              <div
                className="absolute left-1/2 -translate-x-1/2 -top-8 w-0.5 h-8 bg-violet-400"
              />
              <button
                type="button"
                aria-label="Rotate selection 360 degrees"
                onPointerDown={(e) => startHandleDrag(e, 'rotate')}
                className="pointer-events-auto absolute left-1/2 -translate-x-1/2 -top-11 w-7 h-7 rounded-full bg-violet-500 text-white border-2 border-white shadow-lg flex items-center justify-center cursor-grab active:cursor-grabbing hover:scale-110 transition-transform"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {/* 4 Corner Handles (Proportional in Select mode, Free Scale in Transform mode) */}
          {!state.isTrimMode &&
            (['nw', 'ne', 'se', 'sw'] as HandleId[]).map((h) => {
              const posClass =
                h === 'nw'
                  ? '-left-2 -top-2 cursor-nwse-resize'
                  : h === 'ne'
                    ? '-right-2 -top-2 cursor-nesw-resize'
                    : h === 'se'
                      ? '-right-2 -bottom-2 cursor-nwse-resize'
                      : '-left-2 -bottom-2 cursor-nesw-resize';
              return (
                <div
                  key={h}
                  onPointerDown={(e) => startHandleDrag(e, h)}
                  className={`pointer-events-auto absolute w-4 h-4 rounded-sm bg-white border-2 ${
                    state.isTransformMode ? 'border-violet-500' : 'border-cyan-500'
                  } shadow-md hover:scale-125 transition-transform ${posClass}`}
                />
              );
            })}

          {/* 4 Mid-Edge Stretch Handles (only in Transform Mode) */}
          {state.isTransformMode &&
            (['n', 'e', 's', 'w'] as HandleId[]).map((h) => {
              const posClass =
                h === 'n'
                  ? 'left-1/2 -translate-x-1/2 -top-2 w-5 h-3 cursor-ns-resize'
                  : h === 's'
                    ? 'left-1/2 -translate-x-1/2 -bottom-2 w-5 h-3 cursor-ns-resize'
                    : h === 'e'
                      ? '-right-2 top-1/2 -translate-y-1/2 w-3 h-5 cursor-ew-resize'
                      : '-left-2 top-1/2 -translate-y-1/2 w-3 h-5 cursor-ew-resize';
              return (
                <div
                  key={h}
                  onPointerDown={(e) => startHandleDrag(e, h)}
                  className={`pointer-events-auto absolute rounded-sm bg-violet-400 border border-white shadow-md hover:scale-125 transition-transform ${posClass}`}
                />
              );
            })}
        </div>
      )}

      {/* Live Rotation Degree Badge (clamped inside viewport for handle, slider, size, or quick-rotate) */}
      {state.showAngleGuide && screenSelBox && state.activeRotationDeg !== null && (
        <div
          className="pointer-events-none absolute z-30 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#141724]/95 border border-violet-400/75 shadow-xl backdrop-blur-sm text-xs font-bold font-mono-tabular text-violet-100 whitespace-nowrap"
          style={{
            left: Math.max(48, Math.min(viewportSize.w - 48, screenSelBox.cx)),
            top:
              screenSelBox.top >= 88
                ? Math.max(10, screenSelBox.top - 78)
                : Math.min(viewportSize.h - 42, screenSelBox.bottom + 12),
          }}
        >
          <RotateCw className="w-3.5 h-3.5 text-violet-300" />
          <span>{state.activeRotationDeg}°</span>
        </div>
      )}

      {/* Floating Reference Photo HUD (when Unlocked) */}
      {state.referenceLayer && state.referenceLayer.isVisible && !state.referenceLayer.isLocked && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#1A1D2B]/95 border border-violet-500/40 shadow-xl backdrop-blur-md"
        >
          <Unlock className="w-3.5 h-3.5 text-violet-400 shrink-0" />
          <span className="text-xs font-medium text-slate-200 whitespace-nowrap">
            Drag &amp; Pinch Ref
          </span>
          <span className="text-xs font-mono-tabular text-violet-300 bg-violet-500/15 px-1.5 py-0.5 rounded whitespace-nowrap">
            {Math.round(state.referenceLayer.opacity * 100)}%
          </span>
          <button
            type="button"
            onClick={store.toggleReferenceVisibility}
            className="p-1 rounded-lg hover:bg-white/10 text-slate-300"
            title="Hide reference"
          >
            {state.referenceLayer.isVisible ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={store.toggleReferenceLock}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            <Lock className="w-3 h-3" />
            Lock &amp; Draw
          </button>
        </div>
      )}

      {/* Subtle Mode Helper Badges */}
      {state.isZoomMode && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-lg bg-[#1A1D2B]/90 border border-cyan-500/40 text-xs font-medium text-cyan-200 shadow-lg whitespace-nowrap">
          Zoom Mode — Drag to Pan, Pinch or Scroll to Zoom
        </div>
      )}

      {state.isTrimMode && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-lg bg-[#1A1D2B]/90 border border-amber-500/40 text-xs font-medium text-amber-200 shadow-lg whitespace-nowrap">
          {state.trimJunctionPoints.length > 0
            ? `Trim Mode — Tap any segment between ${state.trimJunctionPoints.length} amber junction${state.trimJunctionPoints.length > 1 ? 's' : ''}`
            : 'Trim Mode — Draw or select intersecting strokes to trim'}
        </div>
      )}

      {state.isCanvasLocked && (
        <div className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-[11px] font-semibold text-amber-300 flex items-center gap-1 whitespace-nowrap">
          <Lock className="w-3 h-3" />
          Canvas Locked
        </div>
      )}
    </div>
  );
};
