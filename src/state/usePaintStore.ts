import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ARTBOARD_BACKGROUNDS,
  ASPECT_RATIOS,
  ArtboardBackground,
  AspectRatioSpec,
  BRUSH_META,
  BrushType,
  CanvasSize,
  CustomBrushDefinition,
  DEFAULT_CANVAS_SIZE,
  DEFAULT_PAINT_BRUSH_DYNAMICS,
  ElementShadow,
  ExportBackgroundMode,
  ExportConfig,
  ExportFormat,
  FillBrushPlacement,
  PALETTE_COLORS,
  PaintBrushDynamics,
  PaintGradient,
  PaintPoint,
  PaintStroke,
  ReferenceLayer,
  SAVED_ELEMENT_CATEGORIES,
  SavedElementItem,
  ShadowDirection,
  StrokeSmoothing,
  TextElement,
  canvasSizeFromAspectRatio,
  defaultShadow,
  getVirtualDimensions,
  makeId,
} from '../model/paintModels';
import { drawTextToCanvas, renderSingleStroke } from '../model/brushCanvasRenderer';
import {
  computeDynamicPointWidth,
  computeStampPlacements,
  smoothPointWidths,
} from '../model/brushTextureUtils';
import {
  detectClosedContourCorners,
  splitContoursIntoShapes,
  taubinSmoothClosedContour,
} from '../model/filledPathUtils';
import { extractEnclosedInteriorFills } from '../model/autoFillUtils';
import { TracedColorLayer } from '../model/imageTracer';
import { ShapeSuggestion, detectShape } from '../model/shapeDetector';
import {
  computeSelectionBounds,
  hitTestStroke,
  hitTestText,
  smoothStroke,
  transformStrokesAffine,
  transformTextsAffine,
} from '../model/strokeSmoother';
import { findAllJunctionPoints, trimAtTap } from '../model/strokeTrimUtils';
import {
  buildSavedElementFromSelection,
  cloneStrokeShifted,
  cloneTextShifted,
  deleteSavedElementById,
  loadAllSavedElements,
  putSavedElement,
} from '../model/savedElementsDb';
import { exportArtwork, shareExportedFile, triggerDownload } from '../export/artExporter';

export interface PaintUiState {
  strokes: PaintStroke[];
  activeStroke: PaintStroke | null;
  textElements: TextElement[];
  selectedElementIds: Set<string>;
  selectedTextId: string | null;
  selectedStrokeId: string | null;
  isSelectMode: boolean;
  isMultiSelectActive: boolean;
  isTransformMode: boolean;
  isTrimMode: boolean;
  trimJunctionPoints: PaintPoint[];
  activeBrush: BrushType;
  customBrushes: CustomBrushDefinition[];
  activeCustomBrushId: string | null;
  fillBrushPlacement: FillBrushPlacement;
  strokeWidth: number;
  strokeAlpha: number;
  strokeSmoothing: StrokeSmoothing;
  paintBrushDynamics: PaintBrushDynamics;
  currentColor: string;
  activeGradient: PaintGradient | null;
  paletteColors: string[];
  aspectRatio: AspectRatioSpec;
  canvasSize: CanvasSize;
  artboardBackground: ArtboardBackground;
  canvasScale: number;
  canvasOffsetX: number;
  canvasOffsetY: number;
  isZoomMode: boolean;
  isCanvasLocked: boolean;
  referenceLayer: ReferenceLayer | null;
  shapeSuggestion: ShapeSuggestion | null;
  canUndo: boolean;
  canRedo: boolean;
  isExporting: boolean;
  toastMessage: string | null;
  showBrushSettings: boolean;
  showColorPicker: boolean;
  showArtboardSettings: boolean;
  showExportDialog: boolean;
  showReferenceSheet: boolean;
  showTextEditor: boolean;
  showCustomBrushModal: boolean;
  showImageTraceModal: boolean;
  showSaveElementModal: boolean;
  showElementsLibraryModal: boolean;
  savedElements: SavedElementItem[];
  editingTextElement: TextElement | null;
  activeRotationDeg: number | null;
  showAngleGuide: boolean;
}

interface CanvasSnapshot {
  strokes: PaintStroke[];
  textElements: TextElement[];
}

const MAX_HISTORY = 60;
const CUSTOM_BRUSH_STORAGE_KEY = 'paintStudio.customBrushes.v1';
const PAINT_DYNAMICS_STORAGE_KEY = 'paintStudio.paintBrushDynamics.v1';
const ANGLE_GUIDE_STORAGE_KEY = 'paintStudio.showAngleGuide.v1';

function loadSavedPaintBrushDynamics(): PaintBrushDynamics {
  try {
    const raw = window.localStorage.getItem(PAINT_DYNAMICS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PAINT_BRUSH_DYNAMICS };
    const p = JSON.parse(raw);
    const clamp01 = (v: unknown, fallback: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;
    return {
      stabilization: clamp01(p?.stabilization, DEFAULT_PAINT_BRUSH_DYNAMICS.stabilization),
      flow: clamp01(p?.flow, DEFAULT_PAINT_BRUSH_DYNAMICS.flow),
      adhesion: clamp01(p?.adhesion, DEFAULT_PAINT_BRUSH_DYNAMICS.adhesion),
      hardness: clamp01(p?.hardness, DEFAULT_PAINT_BRUSH_DYNAMICS.hardness),
      flexibility: clamp01(p?.flexibility, DEFAULT_PAINT_BRUSH_DYNAMICS.flexibility),
      taperStart: clamp01(p?.taperStart, DEFAULT_PAINT_BRUSH_DYNAMICS.taperStart),
      taperEnd: clamp01(p?.taperEnd, DEFAULT_PAINT_BRUSH_DYNAMICS.taperEnd),
    };
  } catch {
    return { ...DEFAULT_PAINT_BRUSH_DYNAMICS };
  }
}

function loadSavedCustomBrushes(): CustomBrushDefinition[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_BRUSH_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is CustomBrushDefinition =>
          item &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          Array.isArray(item.strokes) &&
          Array.isArray(item.texts)
      )
      .map((item) => ({
        ...item,
        colorMode: item.colorMode === 'original' ? 'original' : 'tint',
        strokes: item.strokes.map((st) => ({
          ...st,
          drawBehind: false,
          strokeWidth: Math.max(1.8, Number(st.strokeWidth) || 2),
        })),
      }));
  } catch {
    return [];
  }
}

const initialAspect = ASPECT_RATIOS[3]; // 16:9
const initialCustomBrushes = typeof window !== 'undefined' ? loadSavedCustomBrushes() : [];
const initialPaintDynamics =
  typeof window !== 'undefined' ? loadSavedPaintBrushDynamics() : { ...DEFAULT_PAINT_BRUSH_DYNAMICS };
const initialShowAngleGuide =
  typeof window !== 'undefined'
    ? window.localStorage.getItem(ANGLE_GUIDE_STORAGE_KEY) !== 'false'
    : true;

const INITIAL_STATE: PaintUiState = {
  strokes: [],
  activeStroke: null,
  textElements: [],
  selectedElementIds: new Set<string>(),
  selectedTextId: null,
  selectedStrokeId: null,
  isSelectMode: false,
  isMultiSelectActive: false,
  isTransformMode: false,
  isTrimMode: false,
  trimJunctionPoints: [],
  activeBrush: BrushType.PAINT_BRUSH,
  customBrushes: initialCustomBrushes,
  activeCustomBrushId: initialCustomBrushes[0]?.id ?? null,
  fillBrushPlacement: FillBrushPlacement.BEHIND,
  strokeWidth: 14,
  strokeAlpha: 1,
  strokeSmoothing: StrokeSmoothing.SMOOTH,
  paintBrushDynamics: initialPaintDynamics,
  currentColor: '#000000',
  activeGradient: null,
  paletteColors: PALETTE_COLORS,
  aspectRatio: initialAspect,
  canvasSize: DEFAULT_CANVAS_SIZE,
  artboardBackground: ARTBOARD_BACKGROUNDS[1], // Pure White
  canvasScale: 1,
  canvasOffsetX: 0,
  canvasOffsetY: 0,
  isZoomMode: false,
  isCanvasLocked: false,
  referenceLayer: null,
  shapeSuggestion: null,
  canUndo: false,
  canRedo: false,
  isExporting: false,
  toastMessage: null,
  showBrushSettings: false,
  showColorPicker: false,
  showArtboardSettings: false,
  showExportDialog: false,
  showReferenceSheet: false,
  showTextEditor: false,
  showCustomBrushModal: false,
  showImageTraceModal: false,
  showSaveElementModal: false,
  showElementsLibraryModal: false,
  savedElements: [],
  editingTextElement: null,
  activeRotationDeg: null,
  showAngleGuide: initialShowAngleGuide,
};

function expandIdsWithGroups(
  ids: Set<string>,
  strokes: PaintStroke[],
  texts: TextElement[]
): Set<string> {
  if (ids.size === 0) return new Set<string>();
  const groupIds = new Set<string>();
  for (const s of strokes) {
    if (ids.has(s.id) && s.groupId) groupIds.add(s.groupId);
  }
  for (const t of texts) {
    if (ids.has(t.id) && t.groupId) groupIds.add(t.groupId);
  }
  if (groupIds.size === 0) return new Set<string>(ids);

  const expanded = new Set<string>(ids);
  for (const s of strokes) {
    if (s.groupId && groupIds.has(s.groupId) && s.brushType !== BrushType.ERASER) {
      expanded.add(s.id);
    }
  }
  for (const t of texts) {
    if (t.groupId && groupIds.has(t.groupId)) {
      expanded.add(t.id);
    }
  }
  return expanded;
}

function syncSelectionDerived(
  ids: Set<string>,
  strokes: PaintStroke[],
  texts: TextElement[]
): { selectedStrokeId: string | null; selectedTextId: string | null } {
  const strokeIds = new Set(strokes.map((s) => s.id));
  const textIds = new Set(texts.map((t) => t.id));
  let firstStroke: string | null = null;
  let firstText: string | null = null;
  for (const id of ids) {
    if (!firstStroke && strokeIds.has(id)) firstStroke = id;
    if (!firstText && textIds.has(id)) firstText = id;
  }
  return { selectedStrokeId: firstStroke, selectedTextId: firstText };
}

function getSelectedStrokeIdSet(ids: Set<string>, strokes: PaintStroke[]): Set<string> {
  const strokeIds = new Set(strokes.map((s) => s.id));
  const out = new Set<string>();
  for (const id of ids) {
    if (strokeIds.has(id)) out.add(id);
  }
  return out;
}

export function usePaintStore() {
  const [state, setState] = useState<PaintUiState>(INITIAL_STATE);
  const stateRef = useRef<PaintUiState>(state);
  stateRef.current = state;

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_BRUSH_STORAGE_KEY, JSON.stringify(state.customBrushes));
    } catch {
      // Ignore storage quota errors
    }
  }, [state.customBrushes]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PAINT_DYNAMICS_STORAGE_KEY,
        JSON.stringify(state.paintBrushDynamics)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [state.paintBrushDynamics]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ANGLE_GUIDE_STORAGE_KEY, String(state.showAngleGuide));
    } catch {
      // Ignore storage errors
    }
  }, [state.showAngleGuide]);

  useEffect(() => {
    let active = true;
    loadAllSavedElements()
      .then((items) => {
        if (!active) return;
        setState((prev) => ({ ...prev, savedElements: items }));
      })
      .catch(() => {
        // Ignore read errors
      });
    return () => {
      active = false;
    };
  }, []);

  const undoStackRef = useRef<CanvasSnapshot[]>([]);
  const redoStackRef = useRef<CanvasSnapshot[]>([]);
  const dragBaselineRef = useRef<CanvasSnapshot | null>(null);
  const streamlineRef = useRef<{
    smoothX: number;
    smoothY: number;
    lastRawX: number;
    lastRawY: number;
    lastRawTime: number;
    smoothVelocity: number;
    smoothW: number;
    startPressure: number;
    hasRealPressure: boolean;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const rotationFlashTimerRef = useRef<number | null>(null);

  const setActiveRotationDeg = useCallback((deg: number | null) => {
    if (rotationFlashTimerRef.current !== null) {
      window.clearTimeout(rotationFlashTimerRef.current);
      rotationFlashTimerRef.current = null;
    }
    setState((prev) => (prev.activeRotationDeg === deg ? prev : { ...prev, activeRotationDeg: deg }));
  }, []);

  const flashActiveRotationDeg = useCallback((deg: number, durationMs = 1100) => {
    if (!stateRef.current.showAngleGuide) return;
    if (rotationFlashTimerRef.current !== null) {
      window.clearTimeout(rotationFlashTimerRef.current);
    }
    setState((prev) => (prev.activeRotationDeg === deg ? prev : { ...prev, activeRotationDeg: deg }));
    rotationFlashTimerRef.current = window.setTimeout(() => {
      setState((prev) => ({ ...prev, activeRotationDeg: null }));
      rotationFlashTimerRef.current = null;
    }, durationMs);
  }, []);

  const toggleAngleGuide = useCallback(() => {
    setState((prev) => {
      const next = !prev.showAngleGuide;
      return {
        ...prev,
        showAngleGuide: next,
        activeRotationDeg: next ? prev.activeRotationDeg : null,
      };
    });
  }, []);

  const showToast = useCallback((message: string, duration = 2600) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setState((prev) => ({ ...prev, toastMessage: message }));
    toastTimerRef.current = window.setTimeout(() => {
      setState((prev) => ({ ...prev, toastMessage: null }));
      toastTimerRef.current = null;
    }, duration);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setState((prev) => ({ ...prev, toastMessage: null }));
  }, []);

  const pushHistory = useCallback((snapshot: CanvasSnapshot) => {
    const stack = undoStackRef.current;
    stack.push(snapshot);
    if (stack.length > MAX_HISTORY) stack.shift();
    redoStackRef.current = [];
  }, []);

  const undo = useCallback(() => {
    const prevSnapshot = undoStackRef.current.pop();
    if (!prevSnapshot) return;
    const cur = stateRef.current;
    redoStackRef.current.push({ strokes: cur.strokes, textElements: cur.textElements });
    dragBaselineRef.current = null;
    setState((prev) => ({
      ...prev,
      strokes: prevSnapshot.strokes,
      textElements: prevSnapshot.textElements,
      activeStroke: null,
      selectedElementIds: new Set<string>(),
      selectedStrokeId: null,
      selectedTextId: null,
      isTransformMode: false,
      isTrimMode: false,
      trimJunctionPoints: [],
      shapeSuggestion: null,
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    }));
  }, []);

  const redo = useCallback(() => {
    const nextSnapshot = redoStackRef.current.pop();
    if (!nextSnapshot) return;
    const cur = stateRef.current;
    undoStackRef.current.push({ strokes: cur.strokes, textElements: cur.textElements });
    dragBaselineRef.current = null;
    setState((prev) => ({
      ...prev,
      strokes: nextSnapshot.strokes,
      textElements: nextSnapshot.textElements,
      activeStroke: null,
      selectedElementIds: new Set<string>(),
      selectedStrokeId: null,
      selectedTextId: null,
      isTransformMode: false,
      isTrimMode: false,
      trimJunctionPoints: [],
      shapeSuggestion: null,
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    }));
  }, []);

  const clearCanvas = useCallback(() => {
    const cur = stateRef.current;
    if (cur.strokes.length === 0 && cur.textElements.length === 0) return;
    pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
    setState((prev) => ({
      ...prev,
      strokes: [],
      textElements: [],
      activeStroke: null,
      selectedElementIds: new Set<string>(),
      selectedStrokeId: null,
      selectedTextId: null,
      isSelectMode: false,
      isMultiSelectActive: false,
      isTransformMode: false,
      isTrimMode: false,
      trimJunctionPoints: [],
      shapeSuggestion: null,
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    }));
  }, [pushHistory]);

  // --- Artboard & Settings ---
  const setAspectRatio = useCallback((spec: AspectRatioSpec) => {
    setState((prev) => ({
      ...prev,
      aspectRatio: spec,
      canvasSize: canvasSizeFromAspectRatio(spec),
      canvasScale: 1,
      canvasOffsetX: 0,
      canvasOffsetY: 0,
    }));
  }, []);

  const setCustomCanvasSize = useCallback((widthPx: number, heightPx: number) => {
    const w = Math.max(100, Math.min(8192, Math.round(widthPx)));
    const h = Math.max(100, Math.min(8192, Math.round(heightPx)));
    setState((prev) => ({
      ...prev,
      canvasSize: { widthPx: w, heightPx: h, isCustom: true },
      canvasScale: 1,
      canvasOffsetX: 0,
      canvasOffsetY: 0,
    }));
  }, []);

  const setArtboardBackground = useCallback((bg: ArtboardBackground) => {
    setState((prev) => ({ ...prev, artboardBackground: bg }));
  }, []);

  // --- Brushes & Color ---
  const selectBrush = useCallback((brush: BrushType, customBrushId?: string) => {
    setState((prev) => ({
      ...prev,
      activeBrush: brush,
      activeCustomBrushId:
        brush === BrushType.CUSTOM_PATTERN
          ? customBrushId ?? prev.activeCustomBrushId ?? prev.customBrushes[0]?.id ?? null
          : prev.activeCustomBrushId,
      isZoomMode: false,
      isSelectMode: false,
      isMultiSelectActive: false,
      isTransformMode: false,
      isTrimMode: false,
      trimJunctionPoints: [],
      selectedElementIds: new Set<string>(),
      selectedStrokeId: null,
      selectedTextId: null,
      shapeSuggestion: null,
    }));
  }, []);

  const selectColor = useCallback((color: string) => {
    setState((prev) => ({
      ...prev,
      currentColor: color,
      activeGradient: null,
      activeBrush: prev.activeBrush === BrushType.ERASER ? BrushType.PAINT_BRUSH : prev.activeBrush,
    }));
  }, []);

  const selectGradient = useCallback((gradient: PaintGradient | null) => {
    setState((prev) => ({
      ...prev,
      activeGradient: gradient,
      currentColor: gradient?.colors[0] ?? prev.currentColor,
      activeBrush: prev.activeBrush === BrushType.ERASER ? BrushType.PAINT_BRUSH : prev.activeBrush,
    }));
  }, []);

  const setStrokeWidth = useCallback((w: number) => {
    setState((prev) => ({ ...prev, strokeWidth: Math.max(1, Math.min(300, w)) }));
  }, []);

  const setStrokeAlpha = useCallback((alpha: number) => {
    setState((prev) => ({ ...prev, strokeAlpha: Math.max(0.05, Math.min(1, alpha)) }));
  }, []);

  const setStrokeSmoothing = useCallback((smoothing: StrokeSmoothing) => {
    setState((prev) => ({ ...prev, strokeSmoothing: smoothing }));
  }, []);

  const setPaintBrushDynamics = useCallback((patch: Partial<PaintBrushDynamics>) => {
    setState((prev) => {
      const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
      const next: PaintBrushDynamics = {
        stabilization:
          patch.stabilization !== undefined
            ? clamp01(patch.stabilization)
            : prev.paintBrushDynamics.stabilization,
        flow: patch.flow !== undefined ? clamp01(patch.flow) : prev.paintBrushDynamics.flow,
        adhesion:
          patch.adhesion !== undefined ? clamp01(patch.adhesion) : prev.paintBrushDynamics.adhesion,
        hardness:
          patch.hardness !== undefined ? clamp01(patch.hardness) : prev.paintBrushDynamics.hardness,
        flexibility:
          patch.flexibility !== undefined
            ? clamp01(patch.flexibility)
            : prev.paintBrushDynamics.flexibility,
        taperStart:
          patch.taperStart !== undefined
            ? clamp01(patch.taperStart)
            : prev.paintBrushDynamics.taperStart,
        taperEnd:
          patch.taperEnd !== undefined ? clamp01(patch.taperEnd) : prev.paintBrushDynamics.taperEnd,
      };
      return { ...prev, paintBrushDynamics: next };
    });
  }, []);

  const applyPaintBrushPreset = useCallback((dynamics: PaintBrushDynamics) => {
    setState((prev) => ({
      ...prev,
      paintBrushDynamics: { ...dynamics },
    }));
  }, []);

  const setFillBrushPlacement = useCallback((placement: FillBrushPlacement) => {
    setState((prev) => ({ ...prev, fillBrushPlacement: placement }));
  }, []);

  // --- Viewport Zoom & Lock ---
  const setCanvasTransform = useCallback((scale: number, offsetX: number, offsetY: number) => {
    setState((prev) => ({
      ...prev,
      canvasScale: Math.max(0.5, Math.min(6, scale)),
      canvasOffsetX: offsetX,
      canvasOffsetY: offsetY,
    }));
  }, []);

  const zoomCanvasIn = useCallback(() => {
    setState((prev) => ({ ...prev, canvasScale: Math.min(6, Number((prev.canvasScale * 1.25).toFixed(2))) }));
  }, []);

  const zoomCanvasOut = useCallback(() => {
    setState((prev) => ({ ...prev, canvasScale: Math.max(0.5, Number((prev.canvasScale / 1.25).toFixed(2))) }));
  }, []);

  const resetCanvasZoom = useCallback(() => {
    setState((prev) => ({ ...prev, canvasScale: 1, canvasOffsetX: 0, canvasOffsetY: 0 }));
  }, []);

  const setCanvasZoomMode = useCallback((zoomMode: boolean) => {
    setState((prev) => ({
      ...prev,
      isZoomMode: zoomMode,
      isSelectMode: zoomMode ? false : prev.isSelectMode,
      activeStroke: null,
    }));
  }, []);

  const setCanvasLocked = useCallback((locked: boolean) => {
    setState((prev) => ({
      ...prev,
      isCanvasLocked: locked,
      canvasScale: locked ? prev.canvasScale : prev.canvasScale,
    }));
  }, []);

  // --- Selection, Transform, Trim, Marquee ---
  const toggleSelectMode = useCallback(() => {
    setState((prev) => {
      const nextMode = !prev.isSelectMode;
      return {
        ...prev,
        isSelectMode: nextMode,
        isZoomMode: nextMode ? false : prev.isZoomMode,
        isMultiSelectActive: nextMode ? prev.isMultiSelectActive : false,
        isTransformMode: nextMode ? prev.isTransformMode : false,
        isTrimMode: nextMode ? prev.isTrimMode : false,
        trimJunctionPoints: nextMode ? prev.trimJunctionPoints : [],
        selectedElementIds: nextMode ? prev.selectedElementIds : new Set<string>(),
        selectedStrokeId: nextMode ? prev.selectedStrokeId : null,
        selectedTextId: nextMode ? prev.selectedTextId : null,
        shapeSuggestion: null,
      };
    });
  }, []);

  const toggleMultiSelectActive = useCallback(() => {
    setState((prev) => ({ ...prev, isMultiSelectActive: !prev.isMultiSelectActive }));
  }, []);

  const selectAllElements = useCallback(() => {
    setState((prev) => {
      const allIds = new Set<string>([
        ...prev.strokes.filter((s) => s.brushType !== BrushType.ERASER).map((s) => s.id),
        ...prev.textElements.map((t) => t.id),
      ]);
      if (allIds.size === 0) return prev;
      const derived = syncSelectionDerived(allIds, prev.strokes, prev.textElements);
      const selectedStrokeIds = getSelectedStrokeIdSet(allIds, prev.strokes);
      const junctions = prev.isTrimMode ? findAllJunctionPoints(selectedStrokeIds, prev.strokes) : [];
      return {
        ...prev,
        selectedElementIds: allIds,
        ...derived,
        isSelectMode: true,
        isMultiSelectActive: allIds.size > 1,
        trimJunctionPoints: junctions,
      };
    });
  }, []);

  const clearSelection = useCallback(() => {
    setState((prev) => ({
      ...prev,
      selectedElementIds: new Set<string>(),
      selectedStrokeId: null,
      selectedTextId: null,
      isSelectMode: false,
      isMultiSelectActive: false,
      isTransformMode: false,
      isTrimMode: false,
      trimJunctionPoints: [],
    }));
  }, []);

  const setTransformMode = useCallback((enabled: boolean) => {
    setState((prev) => ({
      ...prev,
      isTransformMode: enabled,
      isTrimMode: enabled ? false : prev.isTrimMode,
      trimJunctionPoints: enabled ? [] : prev.trimJunctionPoints,
    }));
  }, []);

  const setTrimMode = useCallback((enabled: boolean) => {
    setState((prev) => {
      const selectedStrokeIds = getSelectedStrokeIdSet(prev.selectedElementIds, prev.strokes);
      const junctions = enabled ? findAllJunctionPoints(selectedStrokeIds, prev.strokes) : [];
      return {
        ...prev,
        isTrimMode: enabled,
        isTransformMode: enabled ? false : prev.isTransformMode,
        trimJunctionPoints: junctions,
      };
    });
  }, []);

  const selectElementsByMarquee = useCallback(
    (minX: number, minY: number, maxX: number, maxY: number, additive: boolean) => {
      setState((prev) => {
        const rawIds = new Set<string>(additive ? prev.selectedElementIds : []);
        for (const stroke of prev.strokes) {
          if (stroke.brushType === BrushType.ERASER) continue;
          const b = computeSelectionBounds([stroke], []);
          if (!b) continue;
          if (b[2] >= minX && b[0] <= maxX && b[3] >= minY && b[1] <= maxY) {
            rawIds.add(stroke.id);
          }
        }
        for (const txt of prev.textElements) {
          const b = computeSelectionBounds([], [txt]);
          if (!b) continue;
          if (b[2] >= minX && b[0] <= maxX && b[3] >= minY && b[1] <= maxY) {
            rawIds.add(txt.id);
          }
        }
        const nextIds = expandIdsWithGroups(rawIds, prev.strokes, prev.textElements);
        const derived = syncSelectionDerived(nextIds, prev.strokes, prev.textElements);
        const selectedStrokeIds = getSelectedStrokeIdSet(nextIds, prev.strokes);
        const junctions = prev.isTrimMode ? findAllJunctionPoints(selectedStrokeIds, prev.strokes) : [];
        return {
          ...prev,
          selectedElementIds: nextIds,
          ...derived,
          isMultiSelectActive: nextIds.size > 1 || prev.isMultiSelectActive,
          trimJunctionPoints: junctions,
        };
      });
    },
    []
  );

  const selectText = useCallback((id: string | null) => {
    setState((prev) => {
      if (!id) {
        return {
          ...prev,
          selectedElementIds: new Set<string>(),
          selectedTextId: null,
          selectedStrokeId: null,
          isTransformMode: false,
          isTrimMode: false,
          trimJunctionPoints: [],
        };
      }
      const next = expandIdsWithGroups(new Set<string>([id]), prev.strokes, prev.textElements);
      const derived = syncSelectionDerived(next, prev.strokes, prev.textElements);
      return {
        ...prev,
        selectedElementIds: next,
        ...derived,
        isSelectMode: true,
        isTrimMode: false,
        trimJunctionPoints: [],
        shapeSuggestion: null,
      };
    });
  }, []);

  const longPressAt = useCallback((vx: number, vy: number): boolean => {
    const cur = stateRef.current;
    const hitText = hitTestText(cur.textElements, vx, vy, 40);
    const drawableStrokes = cur.strokes.filter((s) => s.brushType !== BrushType.ERASER);
    const hitStroke = hitTestStroke(drawableStrokes, vx, vy, 40);
    const hitId = hitText?.id ?? hitStroke?.id ?? null;
    const hitGroupId = hitText?.groupId ?? hitStroke?.groupId ?? null;
    if (!hitId) return false;

    setState((prev) => {
      let nextIds = new Set<string>(prev.isMultiSelectActive ? prev.selectedElementIds : []);
      if (prev.isMultiSelectActive && nextIds.has(hitId) && nextIds.size > 1) {
        const candidate = new Set<string>(nextIds);
        if (hitGroupId) {
          for (const s of prev.strokes) if (s.groupId === hitGroupId) candidate.delete(s.id);
          for (const t of prev.textElements) if (t.groupId === hitGroupId) candidate.delete(t.id);
        } else {
          candidate.delete(hitId);
        }
        if (candidate.size > 0) nextIds = candidate;
      } else {
        nextIds.add(hitId);
        nextIds = expandIdsWithGroups(nextIds, prev.strokes, prev.textElements);
      }
      const derived = syncSelectionDerived(nextIds, prev.strokes, prev.textElements);
      const selectedStrokeIds = getSelectedStrokeIdSet(nextIds, prev.strokes);
      const junctions = prev.isTrimMode ? findAllJunctionPoints(selectedStrokeIds, prev.strokes) : [];
      return {
        ...prev,
        activeStroke: null,
        selectedElementIds: nextIds,
        ...derived,
        isSelectMode: true,
        shapeSuggestion: null,
        trimJunctionPoints: junctions,
      };
    });
    return true;
  }, []);

  const tapWhileSelected = useCallback((vx: number, vy: number): boolean => {
    const cur = stateRef.current;
    const hitText = hitTestText(cur.textElements, vx, vy, 40);
    const drawableStrokes = cur.strokes.filter((s) => s.brushType !== BrushType.ERASER);
    const hitStroke = hitTestStroke(drawableStrokes, vx, vy, 40);
    const hitId = hitText?.id ?? hitStroke?.id ?? null;
    const hitGroupId = hitText?.groupId ?? hitStroke?.groupId ?? null;
    if (!hitId) {
      if (!cur.isMultiSelectActive && !cur.isSelectMode) {
        clearSelection();
      }
      return false;
    }

    setState((prev) => {
      let nextIds = new Set<string>(prev.isMultiSelectActive ? prev.selectedElementIds : []);
      if (prev.isMultiSelectActive) {
        if (nextIds.has(hitId)) {
          if (hitGroupId) {
            for (const s of prev.strokes) if (s.groupId === hitGroupId) nextIds.delete(s.id);
            for (const t of prev.textElements) if (t.groupId === hitGroupId) nextIds.delete(t.id);
          } else {
            nextIds.delete(hitId);
          }
        } else {
          nextIds.add(hitId);
          nextIds = expandIdsWithGroups(nextIds, prev.strokes, prev.textElements);
        }
      } else {
        nextIds = expandIdsWithGroups(new Set<string>([hitId]), prev.strokes, prev.textElements);
      }
      const derived = syncSelectionDerived(nextIds, prev.strokes, prev.textElements);
      const selectedStrokeIds = getSelectedStrokeIdSet(nextIds, prev.strokes);
      const junctions = prev.isTrimMode ? findAllJunctionPoints(selectedStrokeIds, prev.strokes) : [];
      return {
        ...prev,
        selectedElementIds: nextIds,
        ...derived,
        trimJunctionPoints: junctions,
      };
    });
    return true;
  }, [clearSelection]);

  const trimSelectedStrokeAt = useCallback(
    (vx: number, vy: number): boolean => {
      const cur = stateRef.current;
      const selectedStrokes = cur.strokes.filter(
        (s) => cur.selectedElementIds.has(s.id) && s.brushType !== BrushType.ERASER
      );
      if (selectedStrokes.length === 0) return false;
      const res = trimAtTap(selectedStrokes, cur.strokes, vx, vy);
      if (!res) {
        showToast('No crossing intersection on that segment to trim');
        return false;
      }

      pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
      const idx = cur.strokes.findIndex((s) => s.id === res.replacedStroke.id);
      const nextStrokes = [...cur.strokes];
      if (idx >= 0) {
        nextStrokes.splice(idx, 1, ...res.resultingStrokes);
      }
      const nextIds = new Set<string>(cur.selectedElementIds);
      nextIds.delete(res.replacedStroke.id);
      for (const s of res.resultingStrokes) nextIds.add(s.id);

      const derived = syncSelectionDerived(nextIds, nextStrokes, cur.textElements);
      const selectedStrokeIds = getSelectedStrokeIdSet(nextIds, nextStrokes);
      const junctions = findAllJunctionPoints(selectedStrokeIds, nextStrokes);

      setState((prev) => ({
        ...prev,
        strokes: nextStrokes,
        selectedElementIds: nextIds,
        ...derived,
        trimJunctionPoints: junctions,
        canUndo: undoStackRef.current.length > 0,
        canRedo: redoStackRef.current.length > 0,
      }));
      return true;
    },
    [pushHistory, showToast]
  );

  // --- Live Drag & Transform Helpers ---
  const beginDragBaseline = useCallback(() => {
    const cur = stateRef.current;
    dragBaselineRef.current = {
      strokes: cur.strokes,
      textElements: cur.textElements,
    };
  }, []);

  const commitDragBaseline = useCallback(() => {
    const base = dragBaselineRef.current;
    dragBaselineRef.current = null;
    if (!base) return;
    const cur = stateRef.current;
    if (base.strokes !== cur.strokes || base.textElements !== cur.textElements) {
      pushHistory(base);
      setState((prev) => ({
        ...prev,
        canUndo: undoStackRef.current.length > 0,
        canRedo: redoStackRef.current.length > 0,
      }));
    }
  }, [pushHistory]);

  const moveSelectedElementsLive = useCallback((dx: number, dy: number) => {
    setState((prev) => {
      if (prev.selectedElementIds.size === 0) return prev;
      const ids = prev.selectedElementIds;
      const nextStrokes = prev.strokes.map((st) =>
        ids.has(st.id)
          ? {
              ...st,
              points: st.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })),
              filledPaths: st.filledPaths
                ? st.filledPaths.map((loop) => loop.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })))
                : st.filledPaths,
            }
          : st
      );
      const nextTexts = prev.textElements.map((tx) =>
        ids.has(tx.id) ? { ...tx, x: tx.x + dx, y: tx.y + dy } : tx
      );
      const selectedStrokeIds = getSelectedStrokeIdSet(ids, nextStrokes);
      return {
        ...prev,
        strokes: nextStrokes,
        textElements: nextTexts,
        trimJunctionPoints: prev.isTrimMode ? findAllJunctionPoints(selectedStrokeIds, nextStrokes) : [],
      };
    });
  }, []);

  const applyFreeTransformLive = useCallback(
    (
      baseStrokes: PaintStroke[],
      baseTexts: TextElement[],
      pivotX: number,
      pivotY: number,
      scaleX: number,
      scaleY: number,
      rotationDeg: number,
      skewX = 0
    ) => {
      setState((prev) => {
        const ids = prev.selectedElementIds;
        if (ids.size === 0) return prev;
        const selectedBaseStrokes = baseStrokes.filter((s) => ids.has(s.id));
        const selectedBaseTexts = baseTexts.filter((t) => ids.has(t.id));

        const transformedS = transformStrokesAffine(
          selectedBaseStrokes,
          pivotX,
          pivotY,
          scaleX,
          scaleY,
          rotationDeg,
          skewX
        );
        const transformedT = transformTextsAffine(
          selectedBaseTexts,
          pivotX,
          pivotY,
          scaleX,
          scaleY,
          rotationDeg,
          skewX
        );

        const sMap = new Map(transformedS.map((s) => [s.id, s]));
        const tMap = new Map(transformedT.map((t) => [t.id, t]));

        const nextStrokes = prev.strokes.map((s) => sMap.get(s.id) ?? s);
        const nextTexts = prev.textElements.map((t) => tMap.get(t.id) ?? t);

        return {
          ...prev,
          strokes: nextStrokes,
          textElements: nextTexts,
        };
      });
    },
    []
  );

  const flipSelectedElements = useCallback(
    (horizontal: boolean) => {
      const cur = stateRef.current;
      const ids = cur.selectedElementIds;
      if (ids.size === 0) return;
      const selS = cur.strokes.filter((s) => ids.has(s.id));
      const selT = cur.textElements.filter((t) => ids.has(t.id));
      const bounds = computeSelectionBounds(selS, selT);
      if (!bounds) return;
      const cx = (bounds[0] + bounds[2]) * 0.5;
      const cy = (bounds[1] + bounds[3]) * 0.5;
      const sx = horizontal ? -1 : 1;
      const sy = horizontal ? 1 : -1;

      pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
      const tS = new Map(transformStrokesAffine(selS, cx, cy, sx, sy, 0, 0).map((s) => [s.id, s]));
      const tT = new Map(transformTextsAffine(selT, cx, cy, sx, sy, 0, 0).map((t) => [t.id, t]));

      setState((prev) => ({
        ...prev,
        strokes: prev.strokes.map((s) => tS.get(s.id) ?? s),
        textElements: prev.textElements.map((t) => tT.get(t.id) ?? t),
        canUndo: undoStackRef.current.length > 0,
        canRedo: redoStackRef.current.length > 0,
      }));
    },
    [pushHistory]
  );

  const rotateSelectedBy = useCallback(
    (deltaDeg: number) => {
      const cur = stateRef.current;
      const ids = cur.selectedElementIds;
      if (ids.size === 0) return;
      const selS = cur.strokes.filter((s) => ids.has(s.id));
      const selT = cur.textElements.filter((t) => ids.has(t.id));
      const bounds = computeSelectionBounds(selS, selT);
      if (!bounds) return;
      const cx = (bounds[0] + bounds[2]) * 0.5;
      const cy = (bounds[1] + bounds[3]) * 0.5;

      pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
      const tS = new Map(transformStrokesAffine(selS, cx, cy, 1, 1, deltaDeg, 0).map((s) => [s.id, s]));
      const tT = new Map(transformTextsAffine(selT, cx, cy, 1, 1, deltaDeg, 0).map((t) => [t.id, t]));
      const displayDeg = ((Math.round(-deltaDeg) % 360) + 360) % 360;

      if (cur.showAngleGuide) {
        if (rotationFlashTimerRef.current !== null) {
          window.clearTimeout(rotationFlashTimerRef.current);
        }
        rotationFlashTimerRef.current = window.setTimeout(() => {
          setState((prev) => ({ ...prev, activeRotationDeg: null }));
          rotationFlashTimerRef.current = null;
        }, 1100);
      }

      setState((prev) => ({
        ...prev,
        strokes: prev.strokes.map((s) => tS.get(s.id) ?? s),
        textElements: prev.textElements.map((t) => tT.get(t.id) ?? t),
        activeRotationDeg: cur.showAngleGuide ? displayDeg : null,
        canUndo: undoStackRef.current.length > 0,
        canRedo: redoStackRef.current.length > 0,
      }));
    },
    [pushHistory]
  );

  const scaleOrSkewSelectedImmediate = useCallback(
    (scaleX: number, scaleY: number, skewX: number) => {
      const cur = stateRef.current;
      const ids = cur.selectedElementIds;
      if (ids.size === 0) return;
      const selS = cur.strokes.filter((s) => ids.has(s.id));
      const selT = cur.textElements.filter((t) => ids.has(t.id));
      const bounds = computeSelectionBounds(selS, selT);
      if (!bounds) return;
      const cx = (bounds[0] + bounds[2]) * 0.5;
      const cy = (bounds[1] + bounds[3]) * 0.5;

      pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
      const tS = new Map(transformStrokesAffine(selS, cx, cy, scaleX, scaleY, 0, skewX).map((s) => [s.id, s]));
      const tT = new Map(transformTextsAffine(selT, cx, cy, scaleX, scaleY, 0, skewX).map((t) => [t.id, t]));

      setState((prev) => ({
        ...prev,
        strokes: prev.strokes.map((s) => tS.get(s.id) ?? s),
        textElements: prev.textElements.map((t) => tT.get(t.id) ?? t),
        canUndo: undoStackRef.current.length > 0,
        canRedo: redoStackRef.current.length > 0,
      }));
    },
    [pushHistory]
  );

  // --- Selected Element Styling (Size, Color, Gradient, Taper, Shadow) ---
  const updateSelectedStrokeWidthLive = useCallback((width: number) => {
    const safeW = Math.max(1, Math.min(300, width));
    setState((prev) => {
      const ids = prev.selectedElementIds;
      if (ids.size === 0) return prev;
      return {
        ...prev,
        strokes: prev.strokes.map((s) => (ids.has(s.id) ? { ...s, strokeWidth: safeW } : s)),
      };
    });
  }, []);

  const updateSelectedStrokeTaperLive = useCallback((startScale: number, endScale: number) => {
    const s = Math.max(0.05, Math.min(3, startScale));
    const e = Math.max(0.05, Math.min(3, endScale));
    setState((prev) => {
      const ids = prev.selectedElementIds;
      if (ids.size === 0) return prev;
      return {
        ...prev,
        strokes: prev.strokes.map((st) =>
          ids.has(st.id) ? { ...st, startWidthScale: s, endWidthScale: e } : st
        ),
      };
    });
  }, []);

  const applySelectedStrokeTaperImmediate = useCallback(
    (startScale: number, endScale: number) => {
      const cur = stateRef.current;
      if (cur.selectedElementIds.size === 0) return;
      pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
      const s = Math.max(0.05, Math.min(3, startScale));
      const e = Math.max(0.05, Math.min(3, endScale));
      setState((prev) => ({
        ...prev,
        strokes: prev.strokes.map((st) =>
          prev.selectedElementIds.has(st.id) ? { ...st, startWidthScale: s, endWidthScale: e } : st
        ),
        canUndo: undoStackRef.current.length > 0,
        canRedo: redoStackRef.current.length > 0,
      }));
    },
    [pushHistory]
  );

  const updateSelectedElementColor = useCallback(
    (color: string) => {
      const cur = stateRef.current;
      if (cur.selectedElementIds.size === 0) return;
      pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
      const ids = cur.selectedElementIds;
      setState((prev) => ({
        ...prev,
        strokes: prev.strokes.map((st) =>
          ids.has(st.id) ? { ...st, color, gradient: null } : st
        ),
        textElements: prev.textElements.map((tx) =>
          ids.has(tx.id) ? { ...tx, color, gradient: null } : tx
        ),
        canUndo: undoStackRef.current.length > 0,
        canRedo: redoStackRef.current.length > 0,
      }));
    },
    [pushHistory]
  );

  const updateSelectedElementGradient = useCallback(
    (gradient: PaintGradient | null) => {
      const cur = stateRef.current;
      if (cur.selectedElementIds.size === 0) return;
      pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
      const ids = cur.selectedElementIds;
      setState((prev) => ({
        ...prev,
        strokes: prev.strokes.map((st) =>
          ids.has(st.id)
            ? { ...st, gradient, color: gradient?.colors[0] ?? st.color }
            : st
        ),
        textElements: prev.textElements.map((tx) =>
          ids.has(tx.id)
            ? { ...tx, gradient, color: gradient?.colors[0] ?? tx.color }
            : tx
        ),
        canUndo: undoStackRef.current.length > 0,
        canRedo: redoStackRef.current.length > 0,
      }));
    },
    [pushHistory]
  );

  const updateSelectedElementShadowLive = useCallback((shadow: ElementShadow | null) => {
    setState((prev) => {
      const ids = prev.selectedElementIds;
      if (ids.size === 0) return prev;
      return {
        ...prev,
        strokes: prev.strokes.map((st) => (ids.has(st.id) ? { ...st, shadow } : st)),
        textElements: prev.textElements.map((tx) => (ids.has(tx.id) ? { ...tx, shadow } : tx)),
      };
    });
  }, []);

  const applySelectedElementShadow = useCallback(
    (shadow: ElementShadow | null) => {
      const cur = stateRef.current;
      if (cur.selectedElementIds.size === 0) return;
      pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
      const ids = cur.selectedElementIds;
      setState((prev) => ({
        ...prev,
        strokes: prev.strokes.map((st) => (ids.has(st.id) ? { ...st, shadow } : st)),
        textElements: prev.textElements.map((tx) => (ids.has(tx.id) ? { ...tx, shadow } : tx)),
        canUndo: undoStackRef.current.length > 0,
        canRedo: redoStackRef.current.length > 0,
      }));
    },
    [pushHistory]
  );

  const duplicateSelectedElement = useCallback(() => {
    const cur = stateRef.current;
    const ids = cur.selectedElementIds;
    if (ids.size === 0) return;

    pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
    const newIds = new Set<string>();
    const dupStrokes: PaintStroke[] = [];
    const dupTexts: TextElement[] = [];
    const groupRemap = new Map<string, string>();
    const remapGroupId = (oldGid?: string | null): string | null => {
      if (!oldGid) return null;
      let nextGid = groupRemap.get(oldGid);
      if (!nextGid) {
        nextGid = makeId();
        groupRemap.set(oldGid, nextGid);
      }
      return nextGid;
    };

    for (const st of cur.strokes) {
      if (ids.has(st.id)) {
        const nid = makeId();
        newIds.add(nid);
        dupStrokes.push({
          ...st,
          id: nid,
          groupId: remapGroupId(st.groupId),
          points: st.points.map((p) => ({ ...p, x: p.x + 40, y: p.y + 40 })),
          filledPaths: st.filledPaths
            ? st.filledPaths.map((loop) => loop.map((p) => ({ ...p, x: p.x + 40, y: p.y + 40 })))
            : st.filledPaths,
        });
      }
    }
    for (const tx of cur.textElements) {
      if (ids.has(tx.id)) {
        const nid = makeId();
        newIds.add(nid);
        dupTexts.push({
          ...tx,
          id: nid,
          groupId: remapGroupId(tx.groupId),
          x: tx.x + 40,
          y: tx.y + 40,
        });
      }
    }

    const nextStrokes = [...cur.strokes, ...dupStrokes];
    const nextTexts = [...cur.textElements, ...dupTexts];
    const derived = syncSelectionDerived(newIds, nextStrokes, nextTexts);

    setState((prev) => ({
      ...prev,
      strokes: nextStrokes,
      textElements: nextTexts,
      selectedElementIds: newIds,
      ...derived,
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    }));
  }, [pushHistory]);

  const groupSelectedElements = useCallback(() => {
    const cur = stateRef.current;
    const ids = cur.selectedElementIds;
    if (ids.size === 0) return;
    pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
    const newGroupId = makeId();
    setState((prev) => ({
      ...prev,
      strokes: prev.strokes.map((s) => (ids.has(s.id) ? { ...s, groupId: newGroupId } : s)),
      textElements: prev.textElements.map((t) => (ids.has(t.id) ? { ...t, groupId: newGroupId } : t)),
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    }));
    showToast(`Grouped ${ids.size} element${ids.size > 1 ? 's' : ''}`);
  }, [pushHistory, showToast]);

  const ungroupSelectedElements = useCallback(() => {
    const cur = stateRef.current;
    const ids = cur.selectedElementIds;
    if (ids.size === 0) return;
    const hasAnyGroup =
      cur.strokes.some((s) => ids.has(s.id) && Boolean(s.groupId)) ||
      cur.textElements.some((t) => ids.has(t.id) && Boolean(t.groupId));
    if (!hasAnyGroup) return;

    pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
    setState((prev) => ({
      ...prev,
      strokes: prev.strokes.map((s) => (ids.has(s.id) ? { ...s, groupId: null } : s)),
      textElements: prev.textElements.map((t) => (ids.has(t.id) ? { ...t, groupId: null } : t)),
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    }));
    showToast('Group ungrouped');
  }, [pushHistory, showToast]);

  const insertCountRef = useRef<number>(0);

  const saveSelectedElementToLibrary = useCallback(
    async (name: string, category: string) => {
      const cur = stateRef.current;
      const ids = cur.selectedElementIds;
      const selStrokes = cur.strokes.filter(
        (s) => ids.has(s.id) && s.brushType !== BrushType.ERASER
      );
      const selTexts = cur.textElements.filter((t) => ids.has(t.id));

      const newItem = buildSavedElementFromSelection(
        selStrokes,
        selTexts,
        name,
        category || SAVED_ELEMENT_CATEGORIES[0]
      );
      if (!newItem) {
        showToast('Select at least one element to save');
        return;
      }

      setState((prev) => ({
        ...prev,
        savedElements: [newItem, ...prev.savedElements],
        showSaveElementModal: false,
      }));
      await putSavedElement(newItem);
      showToast(`Saved "${newItem.name}" to My Elements`);
    },
    [showToast]
  );

  const insertSavedElementToCanvas = useCallback(
    (elementId: string) => {
      const cur = stateRef.current;
      const item = cur.savedElements.find((e) => e.id === elementId);
      if (!item) return;

      const [vw, vh] = getVirtualDimensions(cur.canvasSize);
      const maxFitW = vw * 0.82;
      const maxFitH = vh * 0.82;
      const itemW = Math.max(10, item.width);
      const itemH = Math.max(10, item.height);
      const fitScale = Math.min(1, maxFitW / itemW, maxFitH / itemH);

      // Gentle stagger offset when inserting repeatedly so copies don't stack invisibly
      const step = insertCountRef.current % 5;
      insertCountRef.current += 1;
      const stagger = step === 0 ? 0 : (step - 2) * 28;
      const cx = vw * 0.5 + stagger;
      const cy = vh * 0.5 + stagger;

      pushHistory({ strokes: cur.strokes, textElements: cur.textElements });

      const idMap = new Map<string, string>();
      for (const s of item.strokes) idMap.set(s.id, makeId());
      for (const t of item.texts) idMap.set(t.id, makeId());

      const insertGroupId = item.isGrouped && item.strokes.length + item.texts.length > 1 ? makeId() : null;
      const newIds = new Set<string>();

      const nextInsertedStrokes = item.strokes.map((s) => {
        const nid = idMap.get(s.id) ?? makeId();
        newIds.add(nid);
        return cloneStrokeShifted(
          s,
          cx,
          cy,
          nid,
          insertGroupId,
          s.autoFillSourceId ? idMap.get(s.autoFillSourceId) ?? null : null,
          fitScale
        );
      });

      const nextInsertedTexts = item.texts.map((t) => {
        const nid = idMap.get(t.id) ?? makeId();
        newIds.add(nid);
        return cloneTextShifted(t, cx, cy, nid, insertGroupId, fitScale);
      });

      const nextStrokes = [...cur.strokes, ...nextInsertedStrokes];
      const nextTexts = [...cur.textElements, ...nextInsertedTexts];
      const derived = syncSelectionDerived(newIds, nextStrokes, nextTexts);

      setState((prev) => ({
        ...prev,
        strokes: nextStrokes,
        textElements: nextTexts,
        selectedElementIds: newIds,
        isSelectMode: true,
        isTransformMode: false,
        isTrimMode: false,
        trimJunctionPoints: [],
        showElementsLibraryModal: false,
        ...derived,
        canUndo: undoStackRef.current.length > 0,
        canRedo: redoStackRef.current.length > 0,
      }));
      showToast(`Added "${item.name}" to canvas`);
    },
    [pushHistory, showToast]
  );

  const renameSavedElement = useCallback(
    async (elementId: string, newName: string, newCategory?: string) => {
      const trimmed = newName.trim().slice(0, 48);
      if (!trimmed) return;
      let updated: SavedElementItem | null = null;
      setState((prev) => ({
        ...prev,
        savedElements: prev.savedElements.map((item) => {
          if (item.id !== elementId) return item;
          updated = {
            ...item,
            name: trimmed,
            category: newCategory ? newCategory.trim().slice(0, 24) || item.category : item.category,
          };
          return updated;
        }),
      }));
      if (updated) {
        await putSavedElement(updated);
        showToast(`Renamed to "${trimmed}"`);
      }
    },
    [showToast]
  );

  const deleteSavedElement = useCallback(
    async (elementId: string) => {
      const target = stateRef.current.savedElements.find((e) => e.id === elementId);
      setState((prev) => ({
        ...prev,
        savedElements: prev.savedElements.filter((e) => e.id !== elementId),
      }));
      await deleteSavedElementById(elementId);
      showToast(target ? `Deleted "${target.name}"` : 'Element deleted');
    },
    [showToast]
  );

  const importSavedElementsBackup = useCallback(
    async (incoming: SavedElementItem[]) => {
      if (incoming.length === 0) {
        showToast('No valid elements found in backup file');
        return;
      }
      const existingIds = new Set(stateRef.current.savedElements.map((e) => e.id));
      const cloned: SavedElementItem[] = incoming.map((item) => ({
        ...item,
        id: existingIds.has(item.id) ? makeId() : item.id,
        createdAt: item.createdAt || Date.now(),
      }));
      for (const item of cloned) {
        await putSavedElement(item);
      }
      setState((prev) => {
        const merged = [...cloned, ...prev.savedElements];
        merged.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
        return { ...prev, savedElements: merged };
      });
      showToast(`Imported ${cloned.length} element${cloned.length > 1 ? 's' : ''}`);
    },
    [showToast]
  );

  const createCustomBrushFromSelection = useCallback(
    (name?: string, colorMode?: 'tint' | 'original') => {
      const cur = stateRef.current;
      const ids = cur.selectedElementIds;
      const rawSelStrokes = cur.strokes.filter(
        (s) => ids.has(s.id) && s.brushType !== BrushType.ERASER
      );
      const rawSelTexts = cur.textElements.filter((t) => ids.has(t.id));

      // Flatten 1 level of any selected CUSTOM_PATTERN strokes so composite stamps can also become brushes
      const selStrokes: PaintStroke[] = [];
      const selTexts: TextElement[] = [...rawSelTexts];
      for (const s of rawSelStrokes) {
        if (s.brushType === BrushType.CUSTOM_PATTERN && s.customBrushSnapshot) {
          const snap = s.customBrushSnapshot;
          const stamps = computeStampPlacements(s);
          for (const st of stamps) {
            const unitScale = Math.max(0.02, st.size / 100);
            const rad = (st.rotationDeg * Math.PI) / 180;
            const cosA = Math.cos(rad);
            const sinA = Math.sin(rad);
            for (const sub of snap.strokes) {
              if (sub.brushType === BrushType.ERASER || sub.brushType === BrushType.CUSTOM_PATTERN) continue;
              selStrokes.push({
                ...sub,
                id: makeId(),
                groupId: null,
                drawBehind: false,
                strokeWidth: Math.max(1.2, sub.strokeWidth * unitScale),
                alpha: Math.max(0, Math.min(1, sub.alpha * s.alpha * st.alphaScale)),
                color: snap.colorMode === 'tint' ? s.color : sub.color,
                gradient: snap.colorMode === 'tint' ? s.gradient ?? null : sub.gradient ?? null,
                points: sub.points.map((p) => {
                  const sx = p.x * unitScale;
                  const sy = p.y * unitScale;
                  return {
                    ...p,
                    x: st.x + (sx * cosA - sy * sinA),
                    y: st.y + (sx * sinA + sy * cosA),
                  };
                }),
                filledPaths: sub.filledPaths
                  ? sub.filledPaths.map((loop) =>
                      loop.map((p) => {
                        const sx = p.x * unitScale;
                        const sy = p.y * unitScale;
                        return {
                          ...p,
                          x: st.x + (sx * cosA - sy * sinA),
                          y: st.y + (sx * sinA + sy * cosA),
                        };
                      })
                    )
                  : sub.filledPaths,
              });
            }
            for (const tx of snap.texts) {
              const sx = tx.x * unitScale;
              const sy = tx.y * unitScale;
              selTexts.push({
                ...tx,
                id: makeId(),
                groupId: null,
                x: st.x + (sx * cosA - sy * sinA),
                y: st.y + (sx * sinA + sy * cosA),
                fontSize: Math.max(6, tx.fontSize * unitScale),
                rotation: tx.rotation + st.rotationDeg,
                color: snap.colorMode === 'tint' ? s.color : tx.color,
                gradient: snap.colorMode === 'tint' ? s.gradient ?? null : tx.gradient ?? null,
              });
            }
          }
        } else if (s.brushType !== BrushType.CUSTOM_PATTERN) {
          selStrokes.push(s);
        }
      }

      if (selStrokes.length === 0 && selTexts.length === 0) {
        showToast('Select at least one stroke or text element to add to brushes');
        return;
      }

      const distinctColors = new Set<string>();
      let hasGradient = false;
      for (const s of selStrokes) {
        if (s.gradient) hasGradient = true;
        distinctColors.add(s.color.toUpperCase());
      }
      for (const t of selTexts) {
        if (t.gradient) hasGradient = true;
        distinctColors.add(t.color.toUpperCase());
      }
      const resolvedColorMode: 'tint' | 'original' =
        colorMode ?? (!hasGradient && distinctColors.size === 1 ? 'tint' : 'original');
      const singleColor =
        !hasGradient && distinctColors.size === 1 ? Array.from(distinctColors)[0] : null;

      const bounds = computeSelectionBounds(selStrokes, selTexts);
      if (!bounds) return;
      const cx = (bounds[0] + bounds[2]) * 0.5;
      const cy = (bounds[1] + bounds[3]) * 0.5;
      const span = Math.max(12, bounds[2] - bounds[0], bounds[3] - bounds[1]);
      const normScale = 86 / span;

      const scaleShadow = (sh?: ElementShadow | null): ElementShadow | null =>
        sh
          ? {
              ...sh,
              blurRadius: Math.max(1, sh.blurRadius * normScale),
              distance: sh.distance * normScale,
            }
          : null;

      // Sort drawBehind strokes first and flatten drawBehind=false so stamps always paint visibly on top
      const orderedStrokes = [
        ...selStrokes.filter((s) => s.drawBehind),
        ...selStrokes.filter((s) => !s.drawBehind),
      ];

      const normStrokes: PaintStroke[] = orderedStrokes.map((s) => {
        const isGrainBrush =
          s.brushType === BrushType.CHARCOAL ||
          s.brushType === BrushType.PENCIL ||
          s.brushType === BrushType.CRAYON ||
          s.brushType === BrushType.AIRBRUSH;
        return {
          ...s,
          id: makeId(),
          groupId: null,
          drawBehind: false,
          strokeWidth: Math.max(isGrainBrush ? 3.2 : 2.2, s.strokeWidth * normScale),
          shadow: scaleShadow(s.shadow),
          points: s.points.map((p) => ({
            ...p,
            x: (p.x - cx) * normScale,
            y: (p.y - cy) * normScale,
          })),
          filledPaths: s.filledPaths
            ? s.filledPaths.map((loop) =>
                loop.map((p) => ({
                  ...p,
                  x: (p.x - cx) * normScale,
                  y: (p.y - cy) * normScale,
                }))
              )
            : s.filledPaths,
        };
      });

      const normTexts: TextElement[] = selTexts.map((t) => ({
        ...t,
        id: makeId(),
        groupId: null,
        x: (t.x - cx) * normScale,
        y: (t.y - cy) * normScale,
        fontSize: Math.max(8, t.fontSize * normScale),
        shadow: scaleShadow(t.shadow),
      }));

      let previewUrl = '';
      try {
        const previewCanvas = document.createElement('canvas');
        previewCanvas.width = 64;
        previewCanvas.height = 64;
        const pctx = previewCanvas.getContext('2d');
        if (pctx) {
          pctx.clearRect(0, 0, 64, 64);
          pctx.save();
          pctx.translate(32, 32);
          pctx.scale(64 / 100, 64 / 100);
          for (const st of normStrokes) {
            renderSingleStroke(pctx, st, false, null, 1);
          }
          for (const tx of normTexts) {
            drawTextToCanvas(pctx, tx);
          }
          pctx.restore();
          previewUrl = previewCanvas.toDataURL('image/png');
        }
      } catch {
        previewUrl = '';
      }

      const trimmedName = (name ?? '').trim() || `Brush ${cur.customBrushes.length + 1}`;
      const newBrush: CustomBrushDefinition = {
        id: makeId(),
        name: trimmedName,
        strokes: normStrokes,
        texts: normTexts,
        colorMode: resolvedColorMode,
        previewUrl,
      };

      setState((prev) => ({
        ...prev,
        customBrushes: [...prev.customBrushes, newBrush],
        activeBrush: BrushType.CUSTOM_PATTERN,
        activeCustomBrushId: newBrush.id,
        currentColor: resolvedColorMode === 'tint' && singleColor ? singleColor : prev.currentColor,
        activeGradient: resolvedColorMode === 'tint' && singleColor ? null : prev.activeGradient,
        showCustomBrushModal: false,
        isZoomMode: false,
        isSelectMode: false,
        isMultiSelectActive: false,
        isTransformMode: false,
        isTrimMode: false,
        trimJunctionPoints: [],
        selectedElementIds: new Set<string>(),
        selectedStrokeId: null,
        selectedTextId: null,
        activeRotationDeg: null,
      }));
      showToast(`"${trimmedName}" saved & active — tap or drag on canvas to paint`);
    },
    [showToast]
  );

  const toggleCustomBrushColorMode = useCallback((brushId: string) => {
    setState((prev) => ({
      ...prev,
      customBrushes: prev.customBrushes.map((b) =>
        b.id === brushId
          ? { ...b, colorMode: b.colorMode === 'tint' ? 'original' : 'tint' }
          : b
      ),
    }));
  }, []);

  const deleteCustomBrush = useCallback((brushId: string) => {
    setState((prev) => {
      const remaining = prev.customBrushes.filter((b) => b.id !== brushId);
      const deletingActive =
        prev.activeBrush === BrushType.CUSTOM_PATTERN && prev.activeCustomBrushId === brushId;
      return {
        ...prev,
        customBrushes: remaining,
        activeCustomBrushId:
          prev.activeCustomBrushId === brushId ? remaining[0]?.id ?? null : prev.activeCustomBrushId,
        activeBrush:
          deletingActive && remaining.length === 0 ? BrushType.PAINT_BRUSH : prev.activeBrush,
      };
    });
  }, []);

  const deleteSelectedElement = useCallback(() => {
    const cur = stateRef.current;
    const ids = cur.selectedElementIds;
    if (ids.size === 0) return;

    pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
    setState((prev) => ({
      ...prev,
      strokes: prev.strokes.filter((s) => !ids.has(s.id)),
      textElements: prev.textElements.filter((t) => !ids.has(t.id)),
      selectedElementIds: new Set<string>(),
      selectedStrokeId: null,
      selectedTextId: null,
      isTransformMode: false,
      isTrimMode: false,
      trimJunctionPoints: [],
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    }));
  }, [pushHistory]);

  // --- Drawing Lifecycle ---
  const createLiveStroke = useCallback(
    (x: number, y: number, pressure = 1, pointerType = 'mouse'): PaintStroke | null => {
      const cur = stateRef.current;
      if (cur.isZoomMode || cur.isSelectMode) return null;
      if (cur.selectedElementIds.size > 0 && !cur.isMultiSelectActive) {
        setState((prev) => ({
          ...prev,
          selectedElementIds: new Set<string>(),
          selectedStrokeId: null,
          selectedTextId: null,
          isTransformMode: false,
          isTrimMode: false,
          trimJunctionPoints: [],
          shapeSuggestion: null,
        }));
      } else if (cur.shapeSuggestion) {
        setState((prev) => ({ ...prev, shapeSuggestion: null }));
      }

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const isPen = pointerType === 'pen';
      const startDyn = cur.activeBrush === BrushType.PAINT_BRUSH ? { ...cur.paintBrushDynamics } : null;
      const initW =
        startDyn && startDyn.flexibility > 0.02 && isPen
          ? computeDynamicPointWidth(pressure, 0, startDyn.flexibility, 0.85, true)
          : 1;

      const customBrush =
        cur.activeBrush === BrushType.CUSTOM_PATTERN
          ? cur.customBrushes.find((b) => b.id === cur.activeCustomBrushId) ?? cur.customBrushes[0] ?? null
          : null;

      return {
        id: makeId(),
        brushType: cur.activeBrush,
        color: cur.currentColor,
        strokeWidth: cur.strokeWidth,
        alpha: cur.strokeAlpha,
        points: [{ x, y, pressure, timestamp: now, ...(startDyn ? { w: initW } : {}) }],
        drawBehind:
          cur.activeBrush === BrushType.FILL_BRUSH &&
          cur.fillBrushPlacement === FillBrushPlacement.BEHIND,
        shadow: null,
        startWidthScale: 1,
        endWidthScale: 1,
        gradient: cur.activeBrush === BrushType.ERASER ? null : cur.activeGradient,
        customBrushId: customBrush?.id ?? null,
        customBrushSnapshot: customBrush,
        paintDynamics: startDyn,
      };
    },
    []
  );

  const commitLiveStroke = useCallback(
    (stroke: PaintStroke) => {
      const cur = stateRef.current;
      if (stroke.points.length === 0) return;

      const meta = BRUSH_META[stroke.brushType];
      const shouldSmooth = meta.supportsAutoSmooth && stroke.points.length >= 3;
      const effectiveSmoothing = stroke.paintDynamics
        ? stroke.paintDynamics.stabilization >= 0.65
          ? StrokeSmoothing.STEADY
          : stroke.paintDynamics.stabilization >= 0.2
            ? StrokeSmoothing.SMOOTH
            : StrokeSmoothing.RAW
        : cur.strokeSmoothing;

      let finalPoints = shouldSmooth ? smoothStroke(stroke.points, effectiveSmoothing) : stroke.points;
      if (stroke.paintDynamics && finalPoints.length >= 3) {
        finalPoints = smoothPointWidths(finalPoints, 3);
      }

      const finalized: PaintStroke = {
        ...stroke,
        points: finalPoints,
      };

      pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
      const suggestion = meta.supportsShapeAutoSmooth ? detectShape(finalized) : null;

      setState((prev) => ({
        ...prev,
        strokes: [...prev.strokes, finalized],
        activeStroke: null,
        shapeSuggestion: suggestion,
        canUndo: undoStackRef.current.length > 0,
        canRedo: redoStackRef.current.length > 0,
      }));
    },
    [pushHistory]
  );

  const onTouchStart = useCallback(
    (x: number, y: number, pressure = 1, pointerType = 'mouse') => {
      const newStroke = createLiveStroke(x, y, pressure, pointerType);
      if (!newStroke) return;
      const now = newStroke.points[0].timestamp ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
      streamlineRef.current = {
        smoothX: x,
        smoothY: y,
        lastRawX: x,
        lastRawY: y,
        lastRawTime: now,
        smoothVelocity: 0,
        smoothW: newStroke.points[0].w ?? 1,
        startPressure: pressure,
        hasRealPressure: pointerType === 'pen',
      };
      setState((prev) => ({
        ...prev,
        activeStroke: newStroke,
        shapeSuggestion: null,
      }));
    },
    [createLiveStroke]
  );

  const onTouchMoveBatch = useCallback(
    (
      samples: Array<{
        x: number;
        y: number;
        pressure: number;
        timestamp: number;
        pointerType?: string;
      }>
    ) => {
      if (samples.length === 0) return;
      setState((prev) => {
        if (!prev.activeStroke) return prev;
        const active = prev.activeStroke;
        const dyn = active.paintDynamics;
        const st = streamlineRef.current;

        const appended: PaintPoint[] = [];
        let lastPt = active.points[active.points.length - 1];

        for (const s of samples) {
          if (!st) {
            if (!lastPt || Math.hypot(s.x - lastPt.x, s.y - lastPt.y) >= 1.2) {
              const p: PaintPoint = { x: s.x, y: s.y, pressure: s.pressure, timestamp: s.timestamp };
              appended.push(p);
              lastPt = p;
            }
            continue;
          }

          const rawDist = Math.hypot(s.x - st.lastRawX, s.y - st.lastRawY);
          if (rawDist < 0.45) continue;
          const dt = Math.max(1, Math.min(80, s.timestamp - st.lastRawTime));
          const instVel = rawDist / dt;
          st.smoothVelocity = st.smoothVelocity * 0.65 + instVel * 0.35;

          if (
            s.pointerType === 'pen' ||
            (s.pressure > 0 && s.pressure < 0.99 && Math.abs(s.pressure - st.startPressure) > 0.03)
          ) {
            st.hasRealPressure = true;
          }

          // Instant 1:1 touch tracking for ALL brushes — zero rubber-band lag behind finger/pen
          const outX = s.x;
          let outY = s.y;
          let outW: number | undefined;
          st.smoothX = outX;
          st.smoothY = outY;

          if (dyn) {
            st.smoothW = computeDynamicPointWidth(
              s.pressure,
              st.smoothVelocity,
              dyn.flexibility,
              st.smoothW,
              st.hasRealPressure
            );
            outW = st.smoothW;
          }

          st.lastRawX = s.x;
          st.lastRawY = s.y;
          st.lastRawTime = s.timestamp;

          if (!lastPt || Math.hypot(outX - lastPt.x, outY - lastPt.y) >= 0.6) {
            const p: PaintPoint = {
              x: outX,
              y: outY,
              pressure: s.pressure,
              timestamp: s.timestamp,
              ...(outW !== undefined ? { w: outW } : {}),
            };
            appended.push(p);
            lastPt = p;
          }
        }

        if (appended.length === 0) return prev;
        return {
          ...prev,
          activeStroke: {
            ...active,
            points: [...active.points, ...appended],
          },
        };
      });
    },
    []
  );

  const onTouchMove = useCallback(
    (x: number, y: number, pressure = 1, pointerType?: string) => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      onTouchMoveBatch([{ x, y, pressure, timestamp: now, pointerType }]);
    },
    [onTouchMoveBatch]
  );

  const onTouchEnd = useCallback(() => {
    const cur = stateRef.current;
    const active = cur.activeStroke;
    const st = streamlineRef.current;
    streamlineRef.current = null;
    if (!active) return;

    // Catch-up tail so stabilized strokes always end precisely where the user lifted
    let basePoints = active.points;
    if (st && active.paintDynamics && basePoints.length >= 1) {
      const last = basePoints[basePoints.length - 1];
      const gap = Math.hypot(st.lastRawX - last.x, st.lastRawY - last.y);
      if (gap > 2.2) {
        const tailSteps = Math.min(4, Math.max(1, Math.ceil(gap / 10)));
        const tail: PaintPoint[] = [];
        const endW = Math.max(0.25, st.smoothW * (1 - active.paintDynamics.taperEnd * 0.25));
        for (let k = 1; k <= tailSteps; k++) {
          const t = k / tailSteps;
          tail.push({
            x: last.x + (st.lastRawX - last.x) * t,
            y: last.y + (st.lastRawY - last.y) * t,
            pressure: last.pressure,
            timestamp: st.lastRawTime,
            w: (last.w ?? 1) + (endW - (last.w ?? 1)) * t,
          });
        }
        basePoints = [...basePoints, ...tail];
      }
    }

    const meta = BRUSH_META[active.brushType];
    const shouldSmooth = meta.supportsAutoSmooth && basePoints.length >= 3;
    const effectiveSmoothing = active.paintDynamics
      ? active.paintDynamics.stabilization >= 0.65
        ? StrokeSmoothing.STEADY
        : active.paintDynamics.stabilization >= 0.22
          ? StrokeSmoothing.SMOOTH
          : StrokeSmoothing.RAW
      : cur.strokeSmoothing;

    let finalPoints = shouldSmooth ? smoothStroke(basePoints, effectiveSmoothing) : basePoints;
    if (active.paintDynamics && finalPoints.length >= 3) {
      finalPoints = smoothPointWidths(finalPoints, 3);
    }

    const finalized: PaintStroke = {
      ...active,
      points: finalPoints,
    };

    pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
    const suggestion = meta.supportsShapeAutoSmooth ? detectShape(finalized) : null;

    setState((prev) => ({
      ...prev,
      strokes: [...prev.strokes, finalized],
      activeStroke: null,
      shapeSuggestion: suggestion,
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    }));
  }, [pushHistory]);

  const cancelActiveStroke = useCallback(() => {
    streamlineRef.current = null;
    setState((prev) => ({ ...prev, activeStroke: null }));
  }, []);

  const confirmShapeSuggestion = useCallback(() => {
    const cur = stateRef.current;
    const sug = cur.shapeSuggestion;
    if (!sug) return;

    const target = cur.strokes.find((s) => s.id === sug.strokeId);
    if (!target) {
      setState((prev) => ({ ...prev, shapeSuggestion: null }));
      return;
    }

    pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
    const replacement: PaintStroke = {
      ...target,
      points: sug.suggestedPoints,
    };

    setState((prev) => ({
      ...prev,
      strokes: prev.strokes.map((s) => (s.id === sug.strokeId ? replacement : s)),
      shapeSuggestion: null,
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    }));
  }, [pushHistory]);

  const dismissShapeSuggestion = useCallback(() => {
    setState((prev) => ({ ...prev, shapeSuggestion: null }));
  }, []);

  // --- Reference Photo Layer ---
  const loadReferenceImage = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const url = typeof reader.result === 'string' ? reader.result : null;
        if (!url) {
          showToast('Could not read the selected photo');
          return;
        }
        const img = new Image();
        img.onload = () => {
          setState((prev) => ({
            ...prev,
            referenceLayer: {
              url,
              image: img,
              opacity: 0.45,
              isLocked: false,
              isVisible: true,
              includeInExport: false,
              offsetX: 0,
              offsetY: 0,
              scale: 1,
            },
            showReferenceSheet: false,
          }));
          showToast('Reference photo loaded — drag or pinch to align, then lock to trace');
        };
        img.onerror = () => {
          showToast('Unsupported image file');
        };
        img.src = url;
      };
      reader.readAsDataURL(file);
    },
    [showToast]
  );

  const setReferenceOpacity = useCallback((opacity: number) => {
    setState((prev) =>
      prev.referenceLayer
        ? { ...prev, referenceLayer: { ...prev.referenceLayer, opacity: Math.max(0.05, Math.min(1, opacity)) } }
        : prev
    );
  }, []);

  const setReferenceScale = useCallback((scale: number) => {
    setState((prev) =>
      prev.referenceLayer
        ? { ...prev, referenceLayer: { ...prev.referenceLayer, scale: Math.max(0.25, Math.min(5, scale)) } }
        : prev
    );
  }, []);

  const updateReferenceTransform = useCallback((dx: number, dy: number, scaleFactor = 1) => {
    setState((prev) => {
      if (!prev.referenceLayer || prev.referenceLayer.isLocked) return prev;
      return {
        ...prev,
        referenceLayer: {
          ...prev.referenceLayer,
          offsetX: prev.referenceLayer.offsetX + dx,
          offsetY: prev.referenceLayer.offsetY + dy,
          scale: Math.max(0.25, Math.min(5, prev.referenceLayer.scale * scaleFactor)),
        },
      };
    });
  }, []);

  const resetReferenceTransform = useCallback(() => {
    setState((prev) =>
      prev.referenceLayer
        ? { ...prev, referenceLayer: { ...prev.referenceLayer, offsetX: 0, offsetY: 0, scale: 1 } }
        : prev
    );
  }, []);

  const toggleReferenceLock = useCallback(() => {
    setState((prev) =>
      prev.referenceLayer
        ? { ...prev, referenceLayer: { ...prev.referenceLayer, isLocked: !prev.referenceLayer.isLocked } }
        : prev
    );
  }, []);

  const toggleReferenceVisibility = useCallback(() => {
    setState((prev) =>
      prev.referenceLayer
        ? { ...prev, referenceLayer: { ...prev.referenceLayer, isVisible: !prev.referenceLayer.isVisible } }
        : prev
    );
  }, []);

  const removeReferenceImage = useCallback(() => {
    setState((prev) => ({ ...prev, referenceLayer: null, showReferenceSheet: false }));
  }, []);

  // --- Text Elements ---
  const openNewTextDialog = useCallback(() => {
    setState((prev) => ({
      ...prev,
      editingTextElement: null,
      showTextEditor: true,
    }));
  }, []);

  const openEditTextDialog = useCallback((elem: TextElement) => {
    setState((prev) => ({
      ...prev,
      editingTextElement: elem,
      showTextEditor: true,
    }));
  }, []);

  const saveTextElement = useCallback(
    (params: {
      text: string;
      fontSize: number;
      color: string;
      backgroundColor: string | null;
      isBold: boolean;
      isItalic: boolean;
    }) => {
      const trimmed = params.text.trim();
      if (!trimmed) return;
      const cur = stateRef.current;
      pushHistory({ strokes: cur.strokes, textElements: cur.textElements });

      if (cur.editingTextElement) {
        const updated: TextElement = {
          ...cur.editingTextElement,
          text: trimmed,
          fontSize: params.fontSize,
          color: params.color,
          backgroundColor: params.backgroundColor,
          isBold: params.isBold,
          isItalic: params.isItalic,
          gradient: null,
        };
        setState((prev) => ({
          ...prev,
          textElements: prev.textElements.map((t) => (t.id === updated.id ? updated : t)),
          editingTextElement: null,
          showTextEditor: false,
          canUndo: undoStackRef.current.length > 0,
          canRedo: redoStackRef.current.length > 0,
        }));
      } else {
        const [vw, vh] = getVirtualDimensions(cur.canvasSize);
        const estW = Math.max(80, trimmed.length * params.fontSize * 0.52);
        const created: TextElement = {
          id: makeId(),
          text: trimmed,
          x: Math.max(40, (vw - estW) * 0.5),
          y: Math.max(40, (vh - params.fontSize * 1.2) * 0.5),
          fontSize: params.fontSize,
          color: params.color,
          backgroundColor: params.backgroundColor,
          isBold: params.isBold,
          isItalic: params.isItalic,
          rotation: 0,
          shadow: null,
          scaleX: 1,
          scaleY: 1,
          skewX: 0,
          gradient: null,
        };
        const ids = new Set<string>([created.id]);
        setState((prev) => ({
          ...prev,
          textElements: [...prev.textElements, created],
          selectedElementIds: ids,
          selectedTextId: created.id,
          selectedStrokeId: null,
          isSelectMode: true,
          editingTextElement: null,
          showTextEditor: false,
          canUndo: undoStackRef.current.length > 0,
          canRedo: redoStackRef.current.length > 0,
        }));
      }
    },
    [pushHistory]
  );

  // --- Image Trace & Expand ---
  const expandTracedVectors = useCallback(
    (layers: TracedColorLayer[], separateShapes: boolean) => {
      const cur = stateRef.current;
      const newStrokes: PaintStroke[] = [];
      const colorGroupId = makeId();

      for (const layer of layers) {
        if (separateShapes && layer.shapeGroups.length > 0) {
          for (const group of layer.shapeGroups) {
            if (group.length === 0 || group[0].length < 3) continue;
            newStrokes.push({
              id: makeId(),
              brushType: BrushType.FILL_BRUSH,
              color: layer.color.hex,
              strokeWidth: 4,
              alpha: 1,
              points: group[0],
              drawBehind: false,
              shadow: null,
              startWidthScale: 1,
              endWidthScale: 1,
              gradient: null,
              // Leave each traced shape ungrouped so every element can be selected individually!
              groupId: null,
              filledPaths: group,
              exactContours: Boolean(layer.exactContours),
            });
          }
        } else if (layer.paths.length > 0) {
          newStrokes.push({
            id: makeId(),
            brushType: BrushType.FILL_BRUSH,
            color: layer.color.hex,
            strokeWidth: 4,
            alpha: 1,
            points: layer.paths[0],
            drawBehind: false,
            shadow: null,
            startWidthScale: 1,
            endWidthScale: 1,
            gradient: null,
            groupId: layers.length > 1 ? colorGroupId : null,
            filledPaths: layer.paths,
            exactContours: Boolean(layer.exactContours),
          });
        }
      }

      if (newStrokes.length === 0) {
        showToast('Select at least one color to expand onto canvas');
        return;
      }

      pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
      const keepSeparateReady = separateShapes && newStrokes.length > 1;
      const newIds = keepSeparateReady
        ? new Set<string>()
        : new Set<string>(newStrokes.map((s) => s.id));

      setState((prev) => ({
        ...prev,
        strokes: [...prev.strokes, ...newStrokes],
        selectedElementIds: newIds,
        selectedStrokeId: keepSeparateReady ? null : newStrokes[0].id,
        selectedTextId: null,
        isSelectMode: true,
        isMultiSelectActive: false,
        isZoomMode: false,
        isTransformMode: false,
        isTrimMode: false,
        trimJunctionPoints: [],
        shapeSuggestion: null,
        showImageTraceModal: false,
        canUndo: undoStackRef.current.length > 0,
        canRedo: redoStackRef.current.length > 0,
      }));
      showToast(
        keepSeparateReady
          ? `Expanded ${newStrokes.length} separate elements — tap any shape to select & edit`
          : `Expanded ${newStrokes.length} editable vector layer${newStrokes.length > 1 ? 's' : ''}`
      );
    },
    [pushHistory, showToast]
  );

  const splitSelectedTracedShapes = useCallback(() => {
    const cur = stateRef.current;
    const ids = cur.selectedElementIds;
    if (ids.size === 0) return;

    let didSplit = false;
    let totalCreated = 0;
    const nextStrokes: PaintStroke[] = [];

    for (const st of cur.strokes) {
      if (ids.has(st.id) && st.filledPaths && st.filledPaths.length >= 2) {
        const groups = splitContoursIntoShapes(st.filledPaths);
        if (groups.length >= 2) {
          didSplit = true;
          for (const group of groups) {
            if (group.length === 0 || group[0].length < 3) continue;
            totalCreated++;
            nextStrokes.push({
              ...st,
              id: makeId(),
              groupId: null,
              points: group[0],
              filledPaths: group,
            });
          }
          continue;
        }
      }
      nextStrokes.push(st);
    }

    if (!didSplit) {
      showToast('This element is already a single shape');
      return;
    }

    pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
    setState((prev) => ({
      ...prev,
      strokes: nextStrokes,
      selectedElementIds: new Set<string>(),
      selectedStrokeId: null,
      selectedTextId: null,
      isSelectMode: true,
      isMultiSelectActive: false,
      isTransformMode: false,
      isTrimMode: false,
      trimJunctionPoints: [],
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    }));
    showToast(`Split into ${totalCreated} separate shapes — tap any shape to select`);
  }, [pushHistory, showToast]);

  const autoFillSelectedElements = useCallback(
    (overrideColor?: string, useActiveGradient = false) => {
      const cur = stateRef.current;
      const ids = cur.selectedElementIds;
      if (ids.size === 0) {
        setState((prev) => ({ ...prev, isSelectMode: true }));
        showToast('Tap an outline element first, then hold Fill Color → Auto Fill');
        return;
      }

      const fillColor = overrideColor ?? cur.currentColor;
      const fillGradient = useActiveGradient ? cur.activeGradient : null;
      const selectedDrawable = cur.strokes.filter(
        (s) => ids.has(s.id) && s.brushType !== BrushType.ERASER
      );
      if (selectedDrawable.length === 0) {
        showToast('Select an outline or closed shape to Auto Fill');
        return;
      }

      const selectedSourceIds = new Set<string>(selectedDrawable.map((s) => s.id));
      const baseStrokes = cur.strokes.filter(
        (s) => !s.autoFillSourceId || !selectedSourceIds.has(s.autoFillSourceId)
      );

      // Compute fills per selected element first
      const perStrokeFills = new Map<string, PaintStroke[]>();
      let filledRegionCount = 0;
      let recoloredExistingFill = false;
      let preservedAnyManualFill = false;
      let anyFullyManuallyFilled = false;

      const updatedBase = baseStrokes.map((st) => {
        if (ids.has(st.id) && st.autoFillSourceId) {
          recoloredExistingFill = true;
          return { ...st, color: fillColor, gradient: fillGradient };
        }
        return st;
      });

      for (const st of selectedDrawable) {
        if (st.autoFillSourceId) continue;
        const { fillGroups, preservedManualFill, fullyManuallyFilled } =
          extractEnclosedInteriorFills([st], baseStrokes);
        if (preservedManualFill) preservedAnyManualFill = true;
        if (fullyManuallyFilled) anyFullyManuallyFilled = true;
        if (fillGroups.length === 0) continue;
        const created: PaintStroke[] = [];
        for (const fg of fillGroups) {
          if (fg.length === 0 || fg[0].length < 3) continue;
          filledRegionCount++;
          created.push({
            id: makeId(),
            brushType: BrushType.FILL_BRUSH,
            color: fillColor,
            strokeWidth: 2,
            alpha: 1,
            points: fg[0],
            drawBehind: false,
            shadow: null,
            startWidthScale: 1,
            endWidthScale: 1,
            gradient: fillGradient,
            groupId: st.groupId ?? null,
            filledPaths: fg,
            autoFillSourceId: st.id,
          });
        }
        if (created.length > 0) {
          perStrokeFills.set(st.id, created);
        }
      }

      // Multi-stroke enclosure fallback (e.g. 2 curves or 4 lines selected together)
      let combinedFill: PaintStroke[] = [];
      let combinedAnchorId: string | null = null;
      if (filledRegionCount === 0 && !recoloredExistingFill && selectedDrawable.length >= 2) {
        const { fillGroups, preservedManualFill, fullyManuallyFilled } =
          extractEnclosedInteriorFills(selectedDrawable, baseStrokes);
        if (preservedManualFill) preservedAnyManualFill = true;
        if (fullyManuallyFilled) anyFullyManuallyFilled = true;
        if (fillGroups.length > 0) {
          combinedAnchorId = selectedDrawable[0].id;
          for (const fg of fillGroups) {
            if (fg.length === 0 || fg[0].length < 3) continue;
            filledRegionCount++;
            combinedFill.push({
              id: makeId(),
              brushType: BrushType.FILL_BRUSH,
              color: fillColor,
              strokeWidth: 2,
              alpha: 1,
              points: fg[0],
              drawBehind: false,
              shadow: null,
              startWidthScale: 1,
              endWidthScale: 1,
              gradient: fillGradient,
              groupId: selectedDrawable[0].groupId ?? null,
              filledPaths: fg,
              autoFillSourceId: combinedAnchorId,
            });
          }
        }
      }

      if (filledRegionCount === 0 && !recoloredExistingFill) {
        showToast(
          anyFullyManuallyFilled
            ? 'This area is already manually filled'
            : 'No closed interior area inside selected element'
        );
        return;
      }

      const nextStrokes: PaintStroke[] = [];
      for (const st of updatedBase) {
        if (combinedAnchorId && st.id === combinedAnchorId && combinedFill.length > 0) {
          nextStrokes.push(...combinedFill);
          combinedFill = [];
        }
        const fills = perStrokeFills.get(st.id);
        if (fills) {
          nextStrokes.push(...fills);
        }
        // Always keep the outline stroke strictly on top of the fill
        nextStrokes.push(st);
      }

      pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
      setState((prev) => ({
        ...prev,
        strokes: nextStrokes,
        canUndo: undoStackRef.current.length > 0,
        canRedo: redoStackRef.current.length > 0,
      }));
      showToast(
        recoloredExistingFill && filledRegionCount === 0
          ? 'Updated fill color'
          : preservedAnyManualFill
            ? `Auto Filled remaining area (${fillColor}) — manual fill kept`
            : `Auto Filled inside stroke (${fillColor})`
      );
    },
    [pushHistory, showToast]
  );

  const smoothSelectedTracedStrokes = useCallback(() => {
    const cur = stateRef.current;
    const ids = cur.selectedElementIds;
    if (ids.size === 0) return;

    const hasTraced = cur.strokes.some(
      (s) => ids.has(s.id) && s.filledPaths && s.filledPaths.length > 0
    );
    if (!hasTraced) {
      showToast('Select a traced vector shape to smooth');
      return;
    }

    pushHistory({ strokes: cur.strokes, textElements: cur.textElements });
    const nextStrokes = cur.strokes.map((st) => {
      if (!ids.has(st.id) || !st.filledPaths || st.filledPaths.length === 0) return st;
      const nextFilled = st.filledPaths.map((loop) => {
        if (loop.length < 4) return loop;
        const corners = detectClosedContourCorners(loop, 2, 52);
        return taubinSmoothClosedContour(loop, 6, corners);
      });
      return {
        ...st,
        filledPaths: nextFilled,
        exactContours: false,
        points: nextFilled[0] ?? st.points,
      };
    });

    setState((prev) => ({
      ...prev,
      strokes: nextStrokes,
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    }));
    showToast('Smoothed curves without losing shape or sharp corners');
  }, [pushHistory, showToast]);

  // --- Modals ---
  const setModal = useCallback(
    (
      key:
        | 'showBrushSettings'
        | 'showColorPicker'
        | 'showArtboardSettings'
        | 'showExportDialog'
        | 'showReferenceSheet'
        | 'showTextEditor'
        | 'showCustomBrushModal'
        | 'showImageTraceModal'
        | 'showSaveElementModal'
        | 'showElementsLibraryModal',
      open: boolean
    ) => {
      setState((prev) => ({
        ...prev,
        [key]: open,
        ...(key === 'showTextEditor' && !open ? { editingTextElement: null } : {}),
      }));
    },
    []
  );

  // --- Export ---
  const performExport = useCallback(
    async (config: ExportConfig, shareAfter: boolean) => {
      const cur = stateRef.current;
      setState((prev) => ({ ...prev, isExporting: true }));
      try {
        const res = await exportArtwork({
          strokes: cur.strokes,
          textElements: cur.textElements,
          canvasSize: cur.canvasSize,
          artboardBackground: cur.artboardBackground,
          referenceLayer: cur.referenceLayer,
          config,
        });

        setState((prev) => ({ ...prev, isExporting: false, showExportDialog: false }));
        if (shareAfter) {
          const mode = await shareExportedFile(res.blob, res.filename, res.mimeType);
          showToast(
            mode === 'shared'
              ? `Ready to share: ${res.filename} (${res.width}×${res.height} @ ${res.dpi} DPI)`
              : `Saved ${res.filename} (${res.width}×${res.height} @ ${res.dpi} DPI)`
          );
        } else {
          triggerDownload(res.blob, res.filename);
          showToast(`Saved ${res.filename} (${res.width}×${res.height} @ ${res.dpi} DPI)`);
        }
      } catch (err) {
        setState((prev) => ({ ...prev, isExporting: false }));
        showToast((err as Error)?.message || 'Export failed');
      }
    },
    [showToast]
  );

  // Default shadow helper exposed for UI
  const toggleOrCreateShadow = useCallback((): ElementShadow => {
    const cur = stateRef.current;
    const firstStroke = cur.strokes.find((s) => cur.selectedElementIds.has(s.id));
    const firstText = cur.textElements.find((t) => cur.selectedElementIds.has(t.id));
    return firstStroke?.shadow ?? firstText?.shadow ?? defaultShadow(true);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (stateRef.current.selectedElementIds.size > 0) {
          e.preventDefault();
          deleteSelectedElement();
        }
      } else if (e.key === 'Escape') {
        if (stateRef.current.shapeSuggestion) {
          dismissShapeSuggestion();
        } else if (stateRef.current.selectedElementIds.size > 0 || stateRef.current.isSelectMode) {
          clearSelection();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearSelection, deleteSelectedElement, dismissShapeSuggestion, redo, undo]);

  return {
    state,
    showToast,
    dismissToast,
    undo,
    redo,
    clearCanvas,
    setAspectRatio,
    setCustomCanvasSize,
    setArtboardBackground,
    selectBrush,
    selectColor,
    selectGradient,
    setStrokeWidth,
    setStrokeAlpha,
    setStrokeSmoothing,
    setPaintBrushDynamics,
    applyPaintBrushPreset,
    setFillBrushPlacement,
    setCanvasTransform,
    zoomCanvasIn,
    zoomCanvasOut,
    resetCanvasZoom,
    setCanvasZoomMode,
    setCanvasLocked,
    toggleSelectMode,
    toggleMultiSelectActive,
    selectAllElements,
    clearSelection,
    setTransformMode,
    setTrimMode,
    selectElementsByMarquee,
    selectText,
    longPressAt,
    tapWhileSelected,
    trimSelectedStrokeAt,
    beginDragBaseline,
    commitDragBaseline,
    moveSelectedElementsLive,
    applyFreeTransformLive,
    flipSelectedElements,
    rotateSelectedBy,
    setActiveRotationDeg,
    flashActiveRotationDeg,
    toggleAngleGuide,
    scaleOrSkewSelectedImmediate,
    updateSelectedStrokeWidthLive,
    updateSelectedStrokeTaperLive,
    applySelectedStrokeTaperImmediate,
    updateSelectedElementColor,
    updateSelectedElementGradient,
    updateSelectedElementShadowLive,
    applySelectedElementShadow,
    duplicateSelectedElement,
    groupSelectedElements,
    ungroupSelectedElements,
    saveSelectedElementToLibrary,
    insertSavedElementToCanvas,
    renameSavedElement,
    deleteSavedElement,
    importSavedElementsBackup,
    createCustomBrushFromSelection,
    toggleCustomBrushColorMode,
    deleteCustomBrush,
    deleteSelectedElement,
    createLiveStroke,
    commitLiveStroke,
    onTouchStart,
    onTouchMove,
    onTouchMoveBatch,
    onTouchEnd,
    cancelActiveStroke,
    confirmShapeSuggestion,
    dismissShapeSuggestion,
    loadReferenceImage,
    setReferenceOpacity,
    setReferenceScale,
    updateReferenceTransform,
    resetReferenceTransform,
    toggleReferenceLock,
    toggleReferenceVisibility,
    removeReferenceImage,
    openNewTextDialog,
    openEditTextDialog,
    saveTextElement,
    expandTracedVectors,
    splitSelectedTracedShapes,
    autoFillSelectedElements,
    smoothSelectedTracedStrokes,
    setModal,
    performExport,
    toggleOrCreateShadow,
  };
}

export type PaintStore = ReturnType<typeof usePaintStore>;
export { ShadowDirection, ExportFormat, ExportBackgroundMode };
