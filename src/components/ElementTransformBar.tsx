import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  CheckSquare,
  Copy,
  Edit3,
  FlipHorizontal,
  FlipVertical,
  Group,
  Layers,
  Maximize2,
  Minus,
  Move,
  PaintBucket,
  Palette,
  Plus,
  RotateCcw,
  RotateCw,
  Scissors,
  Sliders,
  Sparkles,
  SplitSquareHorizontal,
  Stamp,
  Trash2,
  Ungroup,
  X,
} from 'lucide-react';
import {
  BrushType,
  ElementShadow,
  GRADIENT_PRESETS,
  PALETTE_COLORS,
  PaintStroke,
  SHADOW_DIRECTION_META,
  ShadowDirection,
  TextElement,
  defaultShadow,
} from '../model/paintModels';
import { ccwDegFromClockwise } from '../model/angleGuideUtils';
import { splitContoursIntoShapes } from '../model/filledPathUtils';
import { computeSelectionBounds } from '../model/strokeSmoother';
import { PaintStore } from '../state/usePaintStore';

interface ElementTransformBarProps {
  store: PaintStore;
}

type DockTab = 'size_color' | 'fill_color' | 'transform' | 'trim' | 'tip' | 'shadow';

const SHADOW_DIRECTIONS: ShadowDirection[] = [
  ShadowDirection.ALL_AROUND,
  ShadowDirection.TOP,
  ShadowDirection.TOP_RIGHT,
  ShadowDirection.RIGHT,
  ShadowDirection.BOTTOM_RIGHT,
  ShadowDirection.BOTTOM,
  ShadowDirection.BOTTOM_LEFT,
  ShadowDirection.LEFT,
  ShadowDirection.TOP_LEFT,
];

interface TransformBaseline {
  baseStrokes: PaintStroke[];
  baseTexts: TextElement[];
  pivotX: number;
  pivotY: number;
}

export const ElementTransformBar: React.FC<ElementTransformBarProps> = ({ store }) => {
  const { state } = store;
  const [activeTab, setActiveTab] = useState<DockTab>('size_color');
  const [sizePercent, setSizePercent] = useState<number>(100);
  const [rotateDeg, setRotateDeg] = useState<number>(0);
  const [showAutoFillPopover, setShowAutoFillPopover] = useState<boolean>(false);
  const [autoFillColor, setAutoFillColor] = useState<string>(state.currentColor);

  const baselineRef = useRef<TransformBaseline | null>(null);
  const draggingSliderRef = useRef<boolean>(false);
  const ignoreNextSyncRef = useRef<boolean>(false);
  const fillHoldTimerRef = useRef<number | null>(null);
  const fillHoldStartRef = useRef<{ x: number; y: number } | null>(null);
  const fillHoldFiredRef = useRef<boolean>(false);

  const clearFillHoldTimer = () => {
    if (fillHoldTimerRef.current !== null) {
      window.clearTimeout(fillHoldTimerRef.current);
      fillHoldTimerRef.current = null;
    }
    fillHoldStartRef.current = null;
  };

  useEffect(() => {
    return () => clearFillHoldTimer();
  }, []);

  useEffect(() => {
    setAutoFillColor(state.currentColor);
  }, [state.currentColor]);

  const selectionKey = useMemo(
    () => Array.from(state.selectedElementIds).sort().join('|'),
    [state.selectedElementIds]
  );

  // Reset slider session whenever selected elements change
  useEffect(() => {
    baselineRef.current = null;
    draggingSliderRef.current = false;
    setSizePercent(100);
    setRotateDeg(0);
  }, [selectionKey]);

  // Reset slider session whenever strokes/texts change from outside the sliders (e.g. canvas drag, undo/redo)
  useEffect(() => {
    if (ignoreNextSyncRef.current) {
      ignoreNextSyncRef.current = false;
      return;
    }
    baselineRef.current = null;
    draggingSliderRef.current = false;
    setSizePercent(100);
    setRotateDeg(0);
  }, [state.strokes, state.textElements]);

  const selectedStrokes = useMemo(
    () => state.strokes.filter((s) => state.selectedElementIds.has(s.id)),
    [state.strokes, state.selectedElementIds]
  );
  const selectedTexts = useMemo(
    () => state.textElements.filter((t) => state.selectedElementIds.has(t.id)),
    [state.textElements, state.selectedElementIds]
  );

  const firstStroke = selectedStrokes[0] ?? null;
  const firstText = selectedTexts[0] ?? null;

  const { hasAnyGroup, isSingleGroup, canMakeBrush, hasTracedSelection, canSplitTraced } = useMemo(() => {
    const gIds = new Set<string>();
    let allGrouped = selectedStrokes.length + selectedTexts.length > 0;
    for (const s of selectedStrokes) {
      if (s.groupId) gIds.add(s.groupId);
      else allGrouped = false;
    }
    for (const t of selectedTexts) {
      if (t.groupId) gIds.add(t.groupId);
      else allGrouped = false;
    }
    const eligibleBrushElements =
      selectedStrokes.some((s) => s.brushType !== BrushType.ERASER) || selectedTexts.length > 0;
    const anyTraced = selectedStrokes.some(
      (s) => s.filledPaths && s.filledPaths.length > 0
    );
    const anySplittable = selectedStrokes.some(
      (s) => s.filledPaths && s.filledPaths.length >= 2 && splitContoursIntoShapes(s.filledPaths).length >= 2
    );
    return {
      hasAnyGroup: gIds.size > 0,
      isSingleGroup: allGrouped && gIds.size === 1,
      canMakeBrush: eligibleBrushElements,
      hasTracedSelection: anyTraced,
      canSplitTraced: anySplittable,
    };
  }, [selectedStrokes, selectedTexts]);

  const activeShadow: ElementShadow = useMemo(
    () => firstStroke?.shadow ?? firstText?.shadow ?? defaultShadow(false),
    [firstStroke, firstText]
  );

  const ensureBaseline = (): TransformBaseline | null => {
    if (baselineRef.current) return baselineRef.current;
    const bounds = computeSelectionBounds(selectedStrokes, selectedTexts);
    if (!bounds) return null;
    const baseline: TransformBaseline = {
      baseStrokes: state.strokes,
      baseTexts: state.textElements,
      pivotX: (bounds[0] + bounds[2]) * 0.5,
      pivotY: (bounds[1] + bounds[3]) * 0.5,
    };
    baselineRef.current = baseline;
    return baseline;
  };

  const resetSliderSession = () => {
    baselineRef.current = null;
    draggingSliderRef.current = false;
    setSizePercent(100);
    setRotateDeg(0);
  };

  const getCurrentDisplayAngle = (cwRotDeg: number): number => {
    if (firstText) return ccwDegFromClockwise(firstText.rotation);
    return ccwDegFromClockwise(cwRotDeg);
  };

  const handleSizeSliderStart = () => {
    draggingSliderRef.current = true;
    ensureBaseline();
    store.beginDragBaseline();
    if (state.showAngleGuide) {
      store.setActiveRotationDeg(getCurrentDisplayAngle(rotateDeg));
    }
  };

  const handleSizeSliderChange = (nextPct: number) => {
    const clamped = Math.max(20, Math.min(300, Math.round(nextPct)));
    const wasDragging = draggingSliderRef.current;
    if (!wasDragging) store.beginDragBaseline();
    const base = ensureBaseline();
    setSizePercent(clamped);
    if (state.showAngleGuide) {
      store.setActiveRotationDeg(getCurrentDisplayAngle(rotateDeg));
    }
    if (base) {
      const s = clamped / 100;
      ignoreNextSyncRef.current = true;
      store.applyFreeTransformLive(
        base.baseStrokes,
        base.baseTexts,
        base.pivotX,
        base.pivotY,
        s,
        s,
        rotateDeg,
        0
      );
    }
    if (!wasDragging) {
      store.commitDragBaseline();
      if (state.showAngleGuide) {
        store.flashActiveRotationDeg(getCurrentDisplayAngle(rotateDeg));
      }
    }
  };

  const handleSliderEnd = () => {
    store.setActiveRotationDeg(null);
    if (draggingSliderRef.current) {
      draggingSliderRef.current = false;
      store.commitDragBaseline();
    }
  };

  const handleRotateSliderStart = () => {
    draggingSliderRef.current = true;
    ensureBaseline();
    store.beginDragBaseline();
    if (state.showAngleGuide) {
      store.setActiveRotationDeg(ccwDegFromClockwise(rotateDeg));
    }
  };

  const handleRotateSliderChange = (nextDeg: number) => {
    const clamped = Math.max(0, Math.min(360, Math.round(nextDeg)));
    const wasDragging = draggingSliderRef.current;
    if (!wasDragging) store.beginDragBaseline();
    const base = ensureBaseline();
    setRotateDeg(clamped);
    const displayAngle = ccwDegFromClockwise(clamped);
    if (state.showAngleGuide) {
      store.setActiveRotationDeg(displayAngle);
    }
    if (base) {
      const s = sizePercent / 100;
      ignoreNextSyncRef.current = true;
      store.applyFreeTransformLive(
        base.baseStrokes,
        base.baseTexts,
        base.pivotX,
        base.pivotY,
        s,
        s,
        clamped,
        0
      );
    }
    if (!wasDragging) {
      store.commitDragBaseline();
      if (state.showAngleGuide) {
        store.flashActiveRotationDeg(displayAngle);
      } else {
        store.setActiveRotationDeg(null);
      }
    }
  };

  const stepElementSize = (deltaPct: number) => {
    const nextPct = Math.max(20, Math.min(300, sizePercent + deltaPct));
    store.beginDragBaseline();
    const base = ensureBaseline();
    setSizePercent(nextPct);
    if (base) {
      const s = nextPct / 100;
      ignoreNextSyncRef.current = true;
      store.applyFreeTransformLive(
        base.baseStrokes,
        base.baseTexts,
        base.pivotX,
        base.pivotY,
        s,
        s,
        rotateDeg,
        0
      );
    }
    store.commitDragBaseline();
    if (state.showAngleGuide) {
      store.flashActiveRotationDeg(getCurrentDisplayAngle(rotateDeg));
    }
  };

  const switchTab = (tab: DockTab) => {
    setActiveTab(tab);
    if (tab === 'transform') {
      store.setTransformMode(true);
    } else if (tab === 'trim') {
      store.setTrimMode(true);
    } else {
      if (state.isTransformMode) store.setTransformMode(false);
      if (state.isTrimMode) store.setTrimMode(false);
    }
  };

  const updateShadow = (patch: Partial<ElementShadow>, commit = false) => {
    const next: ElementShadow = { ...activeShadow, ...patch };
    if (commit) store.applySelectedElementShadow(next);
    else store.updateSelectedElementShadowLive(next);
  };

  return (
    <div className="relative flex flex-col bg-[#151824] border-t border-cyan-500/30 shadow-[0_-12px_32px_rgba(0,0,0,0.45)]">
      {/* Long-Press Auto Fill Popover Bar */}
      {showAutoFillPopover && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#1A2033] border-b border-emerald-400/50 flex-wrap">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                store.autoFillSelectedElements(autoFillColor, false);
                setShowAutoFillPopover(false);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold shadow-md shadow-emerald-500/20 whitespace-nowrap"
            >
              <PaintBucket className="w-3.5 h-3.5" />
              Auto Fill
              <span
                className="w-3.5 h-3.5 rounded-full border border-slate-950/40"
                style={{ backgroundColor: autoFillColor }}
              />
            </button>
            <input
              type="color"
              value={autoFillColor}
              onChange={(e) => {
                const hex = e.target.value.toUpperCase();
                setAutoFillColor(hex);
                store.selectColor(hex);
                store.autoFillSelectedElements(hex, false);
              }}
              title="Choose Auto Fill Color"
              className="w-7 h-7 rounded-md border border-white/25 bg-transparent cursor-pointer p-0 shrink-0"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto studio-scroll">
            {PALETTE_COLORS.slice(0, 8).map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => {
                  setAutoFillColor(hex);
                  store.selectColor(hex);
                  store.autoFillSelectedElements(hex, false);
                }}
                className={`w-5 h-5 rounded-md border shrink-0 ${
                  autoFillColor.toUpperCase() === hex.toUpperCase()
                    ? 'border-white scale-110'
                    : 'border-white/25'
                }`}
                style={{ backgroundColor: hex }}
                title={`Auto Fill with ${hex}`}
              />
            ))}
            <button
              type="button"
              onClick={() => setShowAutoFillPopover(false)}
              className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white shrink-0"
              aria-label="Close Auto Fill"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Top Action Strip */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10 overflow-x-auto studio-scroll">
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="px-2 py-1 rounded-md bg-cyan-500/15 border border-cyan-400/30 text-xs font-bold font-mono-tabular text-cyan-200 whitespace-nowrap">
            {state.selectedElementIds.size} selected
          </span>

          {isSingleGroup && (
            <span className="px-2 py-1 rounded-md bg-indigo-500/20 border border-indigo-400/40 text-[11px] font-bold text-indigo-200 whitespace-nowrap">
              Grouped
            </span>
          )}

          <button
            type="button"
            onClick={store.toggleMultiSelectActive}
            className={`px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              state.isMultiSelectActive
                ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
            }`}
          >
            + Multi
          </button>

          <button
            type="button"
            onClick={store.selectAllElements}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            Select All
          </button>
        </div>

        {/* Utility Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {hasTracedSelection && (
            <button
              type="button"
              onClick={store.smoothSelectedTracedStrokes}
              title="Smooth traced curves without shrinking or losing sharp corners"
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/45 text-xs font-semibold text-sky-200 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Smooth
            </button>
          )}

          {canSplitTraced && (
            <button
              type="button"
              onClick={store.splitSelectedTracedShapes}
              title="Split merged traced shapes into separately selectable elements"
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/45 text-xs font-semibold text-amber-200 whitespace-nowrap shrink-0"
            >
              <SplitSquareHorizontal className="w-3.5 h-3.5" />
              Split
            </button>
          )}

          {!isSingleGroup && (
            <button
              type="button"
              onClick={store.groupSelectedElements}
              title="Group selected elements together"
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-xs font-semibold text-indigo-200 whitespace-nowrap shrink-0"
            >
              <Group className="w-3.5 h-3.5" />
              Group
            </button>
          )}

          {hasAnyGroup && (
            <button
              type="button"
              onClick={store.ungroupSelectedElements}
              title="Ungroup selected elements"
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0"
            >
              <Ungroup className="w-3.5 h-3.5" />
              Ungroup
            </button>
          )}

          {selectedTexts.length === 1 && selectedStrokes.length === 0 && (
            <button
              type="button"
              onClick={() => store.openEditTextDialog(selectedTexts[0])}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-xs font-semibold text-indigo-200 whitespace-nowrap shrink-0"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Edit Text
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              resetSliderSession();
              store.duplicateSelectedElement();
            }}
            title="Duplicate Selection"
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0"
          >
            <Copy className="w-3.5 h-3.5" />
            Duplicate
          </button>

          <button
            type="button"
            onClick={store.deleteSelectedElement}
            title="Delete Selection"
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-xs font-semibold text-rose-300 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>

          <button
            type="button"
            onClick={store.clearSelection}
            className="flex items-center gap-1 px-3 py-1 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold whitespace-nowrap shrink-0"
          >
            <Check className="w-3.5 h-3.5" />
            Done
          </button>
        </div>
      </div>

      {/* Tab Selector Strip */}
      <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-white/5 overflow-x-auto studio-scroll">
        {(
          [
            { id: 'size_color', label: 'Size & Color', icon: Palette },
            { id: 'transform', label: 'Transform & Flip', icon: Maximize2 },
            { id: 'trim', label: 'Trim Side', icon: Scissors },
            { id: 'tip', label: 'Brush Tip', icon: Sliders, disabled: selectedStrokes.length === 0 },
            { id: 'shadow', label: 'Shadow', icon: Layers },
          ] as Array<{
            id: DockTab;
            label: string;
            icon: React.ComponentType<{ className?: string }>;
            disabled?: boolean;
          }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              disabled={tab.disabled}
              onClick={() => switchTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                tab.disabled
                  ? 'opacity-40 cursor-not-allowed border-transparent text-slate-500'
                  : active
                    ? tab.id === 'trim'
                      ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                      : tab.id === 'transform'
                        ? 'bg-violet-500/20 border-violet-400/60 text-violet-200'
                        : 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                    : 'bg-white/[0.04] border-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}

        {/* Fill Color button with Long-Press Auto Fill popover */}
        {selectedStrokes.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (fillHoldFiredRef.current) {
                fillHoldFiredRef.current = false;
                return;
              }
              switchTab('fill_color');
            }}
            onPointerDown={(e) => {
              clearFillHoldTimer();
              fillHoldFiredRef.current = false;
              fillHoldStartRef.current = { x: e.clientX, y: e.clientY };
              fillHoldTimerRef.current = window.setTimeout(() => {
                fillHoldFiredRef.current = true;
                setShowAutoFillPopover(true);
              }, 420);
            }}
            onPointerMove={(e) => {
              if (!fillHoldStartRef.current) return;
              if (
                Math.hypot(
                  e.clientX - fillHoldStartRef.current.x,
                  e.clientY - fillHoldStartRef.current.y
                ) > 10
              ) {
                clearFillHoldTimer();
              }
            }}
            onPointerUp={clearFillHoldTimer}
            onPointerLeave={clearFillHoldTimer}
            onPointerCancel={clearFillHoldTimer}
            onContextMenu={(e) => {
              e.preventDefault();
              clearFillHoldTimer();
              setShowAutoFillPopover(true);
            }}
            title="Fill Color — Press & hold for Auto Fill inside stroke"
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'fill_color' || showAutoFillPopover
                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                : 'bg-white/[0.04] border-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            <PaintBucket className="w-3.5 h-3.5" />
            Fill Color
          </button>
        )}

        {canMakeBrush && (
          <>
            <button
              type="button"
              onClick={() => store.setModal('showSaveElementModal', true)}
              title="Save selected element to My Elements library to reuse anytime"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border bg-teal-500/20 hover:bg-teal-500/30 border-teal-400/50 text-teal-200 whitespace-nowrap shrink-0 transition-colors"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              Save Element
            </button>
            <button
              type="button"
              onClick={() => store.createCustomBrushFromSelection()}
              title="Save selected element as a reusable brush"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/50 text-amber-200 whitespace-nowrap shrink-0 transition-colors"
            >
              <Stamp className="w-3.5 h-3.5" />
              Add to Brush
            </button>
          </>
        )}
      </div>

      {/* Tab Content Panel */}
      <div className="px-3 py-2.5 max-h-48 overflow-y-auto studio-scroll">
        {activeTab === 'size_color' && (
          <div className="flex flex-col gap-2.5">
            {/* Overall Element Size (Scale Bigger / Smaller) */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-300 w-24 shrink-0">
                Element Size
              </span>
              <button
                type="button"
                onClick={() => stepElementSize(-10)}
                title="Shrink Element (-10%)"
                className="p-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 shrink-0"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <input
                type="range"
                min={20}
                max={300}
                value={sizePercent}
                onPointerDown={handleSizeSliderStart}
                onChange={(e) => handleSizeSliderChange(Number(e.target.value))}
                onPointerUp={handleSliderEnd}
                onPointerCancel={handleSliderEnd}
                className="flex-1 accent-cyan-400"
              />
              <button
                type="button"
                onClick={() => stepElementSize(10)}
                title="Enlarge Element (+10%)"
                className="p-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-mono-tabular font-bold text-cyan-200 w-12 text-right shrink-0">
                {sizePercent}%
              </span>
            </div>

            {firstStroke && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-400 w-24 shrink-0">
                  Stroke Width
                </span>
                <input
                  type="range"
                  min={1}
                  max={220}
                  value={Math.round(firstStroke.strokeWidth)}
                  onPointerDown={() => {
                    baselineRef.current = null;
                    store.beginDragBaseline();
                  }}
                  onChange={(e) => store.updateSelectedStrokeWidthLive(Number(e.target.value))}
                  onPointerUp={store.commitDragBaseline}
                  className="flex-1 accent-cyan-400"
                />
                <span className="text-xs font-mono-tabular text-cyan-200 w-12 text-right shrink-0">
                  {Math.round(firstStroke.strokeWidth)}px
                </span>
              </div>
            )}

            <div className="flex items-center gap-2 overflow-x-auto studio-scroll pb-0.5">
              <button
                type="button"
                onClick={() => store.setModal('showColorPicker', true)}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white whitespace-nowrap shrink-0"
              >
                Picker / Gradient
              </button>
              {PALETTE_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => {
                    resetSliderSession();
                    store.updateSelectedElementColor(hex);
                  }}
                  className="w-6 h-6 rounded-md ring-1 ring-white/25 hover:scale-110 transition-transform shrink-0"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>

            {/* Quick Gradient Color Presets for Selected Elements / Group */}
            <div className="flex items-center gap-1.5 overflow-x-auto studio-scroll pb-0.5">
              <span className="text-[11px] font-semibold text-slate-400 whitespace-nowrap shrink-0 mr-0.5">
                Gradient:
              </span>
              {GRADIENT_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => {
                    resetSliderSession();
                    store.updateSelectedElementGradient(preset.gradient);
                  }}
                  title={`${preset.name} Gradient`}
                  className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0"
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full border border-white/30"
                    style={{
                      background: `linear-gradient(${preset.gradient.angleDeg}deg, ${preset.gradient.colors.join(', ')})`,
                    }}
                  />
                  {preset.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'fill_color' && (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => store.autoFillSelectedElements(autoFillColor, false)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold shadow-md shadow-emerald-500/20 whitespace-nowrap"
              >
                <PaintBucket className="w-4 h-4" />
                Auto Fill Inside Stroke
                <span
                  className="w-3.5 h-3.5 rounded-full border border-slate-950/40"
                  style={{ backgroundColor: autoFillColor }}
                />
              </button>

              <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs font-semibold text-slate-200 cursor-pointer">
                <input
                  type="color"
                  value={autoFillColor}
                  onChange={(e) => {
                    const hex = e.target.value.toUpperCase();
                    setAutoFillColor(hex);
                    store.selectColor(hex);
                    store.autoFillSelectedElements(hex, false);
                  }}
                  className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer p-0"
                />
                <span className="font-mono-tabular">{autoFillColor}</span>
              </label>

              <span className="text-[11px] text-slate-400">
                Fills every connected space inside the selected outline, keeping the stroke untouched.
              </span>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto studio-scroll pb-0.5">
              {PALETTE_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => {
                    setAutoFillColor(hex);
                    store.selectColor(hex);
                    store.autoFillSelectedElements(hex, false);
                  }}
                  className={`w-6 h-6 rounded-md shrink-0 border transition-transform hover:scale-110 ${
                    autoFillColor.toUpperCase() === hex.toUpperCase()
                      ? 'border-emerald-400 scale-110 ring-1 ring-emerald-400'
                      : 'border-white/25'
                  }`}
                  style={{ backgroundColor: hex }}
                  title={`Auto Fill with ${hex}`}
                />
              ))}
            </div>
          </div>
        )}

        {activeTab === 'transform' && (
          <div className="flex flex-col gap-2.5">
            {/* Full 360° Rotation Slider */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-violet-200 w-24 shrink-0">
                Rotate 360°
              </span>
              <input
                type="range"
                min={0}
                max={360}
                value={rotateDeg}
                onPointerDown={handleRotateSliderStart}
                onChange={(e) => handleRotateSliderChange(Number(e.target.value))}
                onPointerUp={handleSliderEnd}
                onPointerCancel={handleSliderEnd}
                className="flex-1 accent-violet-400"
              />
              <span className="text-xs font-mono-tabular font-bold text-violet-200 w-12 text-right shrink-0">
                {ccwDegFromClockwise(rotateDeg)}°
              </span>
            </div>

            {/* Flip & Quick Rotation / Stretch Controls */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  resetSliderSession();
                  store.flipSelectedElements(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/40 text-xs font-semibold text-violet-100 whitespace-nowrap"
              >
                <FlipHorizontal className="w-3.5 h-3.5 text-violet-300" />
                Flip H
              </button>
              <button
                type="button"
                onClick={() => {
                  resetSliderSession();
                  store.flipSelectedElements(false);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/40 text-xs font-semibold text-violet-100 whitespace-nowrap"
              >
                <FlipVertical className="w-3.5 h-3.5 text-violet-300" />
                Flip V
              </button>
              <button
                type="button"
                onClick={() => {
                  resetSliderSession();
                  store.rotateSelectedBy(-45);
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold font-mono-tabular text-slate-200 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-violet-300" />
                -45°
              </button>
              <button
                type="button"
                onClick={() => {
                  resetSliderSession();
                  store.rotateSelectedBy(45);
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold font-mono-tabular text-slate-200 whitespace-nowrap"
              >
                <RotateCw className="w-3.5 h-3.5 text-violet-300" />
                +45°
              </button>
              <button
                type="button"
                onClick={() => {
                  resetSliderSession();
                  store.rotateSelectedBy(90);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold font-mono-tabular text-slate-200 whitespace-nowrap"
              >
                +90°
              </button>
              <button
                type="button"
                onClick={() => {
                  resetSliderSession();
                  store.rotateSelectedBy(180);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold font-mono-tabular text-slate-200 whitespace-nowrap"
              >
                180°
              </button>
              <button
                type="button"
                onClick={() => {
                  resetSliderSession();
                  store.scaleOrSkewSelectedImmediate(1.15, 1, 0);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 whitespace-nowrap"
              >
                W +15%
              </button>
              <button
                type="button"
                onClick={() => {
                  resetSliderSession();
                  store.scaleOrSkewSelectedImmediate(1, 1.15, 0);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 whitespace-nowrap"
              >
                H +15%
              </button>
              <button
                type="button"
                onClick={() => {
                  resetSliderSession();
                  store.scaleOrSkewSelectedImmediate(1, 1, -0.15);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 whitespace-nowrap"
              >
                Skew -15°
              </button>
              <button
                type="button"
                onClick={() => {
                  resetSliderSession();
                  store.scaleOrSkewSelectedImmediate(1, 1, 0.15);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 whitespace-nowrap"
              >
                Skew +15°
              </button>
              <span className="text-[11px] text-slate-400 flex items-center gap-1 ml-1">
                <Move className="w-3 h-3" /> Drag corners, edges, or top handle to spin 360°
              </span>
            </div>
          </div>
        )}

        {activeTab === 'trim' && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scissors className="w-4 h-4 text-amber-400 shrink-0" />
              <p className="text-xs text-slate-200">
                Tap any selected stroke segment between glowing amber junction dots to cleanly cut off that overhanging tail or inner crossing.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/40 text-xs font-mono-tabular font-semibold text-amber-300 whitespace-nowrap">
              {state.trimJunctionPoints.length} Junctions Found
            </span>
          </div>
        )}

        {activeTab === 'tip' && firstStroke && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto studio-scroll">
              <span className="text-[11px] font-semibold text-slate-400 mr-1 whitespace-nowrap">
                Tip Presets:
              </span>
              {[
                { label: 'Uniform', s: 1, e: 1 },
                { label: 'Taper Both', s: 0.15, e: 0.15 },
                { label: 'Tail Fade', s: 1, e: 0.1 },
                { label: 'Flare End', s: 0.35, e: 1.85 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => store.applySelectedStrokeTaperImmediate(preset.s, preset.e)}
                  className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0"
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <span className="w-20 shrink-0">Start Tip</span>
                <input
                  type="range"
                  min={0.05}
                  max={3}
                  step={0.05}
                  value={firstStroke.startWidthScale}
                  onPointerDown={store.beginDragBaseline}
                  onChange={(e) =>
                    store.updateSelectedStrokeTaperLive(Number(e.target.value), firstStroke.endWidthScale)
                  }
                  onPointerUp={store.commitDragBaseline}
                  className="flex-1 accent-cyan-400"
                />
                <span className="w-10 text-right font-mono-tabular text-cyan-200">
                  {firstStroke.startWidthScale.toFixed(2)}x
                </span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <span className="w-20 shrink-0">End Tip</span>
                <input
                  type="range"
                  min={0.05}
                  max={3}
                  step={0.05}
                  value={firstStroke.endWidthScale}
                  onPointerDown={store.beginDragBaseline}
                  onChange={(e) =>
                    store.updateSelectedStrokeTaperLive(firstStroke.startWidthScale, Number(e.target.value))
                  }
                  onPointerUp={store.commitDragBaseline}
                  className="flex-1 accent-cyan-400"
                />
                <span className="w-10 text-right font-mono-tabular text-cyan-200">
                  {firstStroke.endWidthScale.toFixed(2)}x
                </span>
              </label>
            </div>
          </div>
        )}

        {activeTab === 'shadow' && (
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => updateShadow({ enabled: !activeShadow.enabled }, true)}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg border text-xs font-bold whitespace-nowrap ${
                  activeShadow.enabled
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                    : 'bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {activeShadow.enabled ? 'Shadow On' : 'Enable Shadow'}
              </button>

              {activeShadow.enabled && (
                <>
                  <div className="flex rounded-lg bg-white/5 p-0.5 border border-white/10">
                    <button
                      type="button"
                      onClick={() => updateShadow({ isInner: false }, true)}
                      className={`px-2.5 py-0.5 rounded-md text-xs font-semibold ${
                        !activeShadow.isInner ? 'bg-cyan-500 text-slate-950' : 'text-slate-300'
                      }`}
                    >
                      Outer
                    </button>
                    <button
                      type="button"
                      onClick={() => updateShadow({ isInner: true }, true)}
                      className={`px-2.5 py-0.5 rounded-md text-xs font-semibold ${
                        activeShadow.isInner ? 'bg-cyan-500 text-slate-950' : 'text-slate-300'
                      }`}
                    >
                      Inner
                    </button>
                  </div>

                  <div className="flex items-center gap-1 overflow-x-auto studio-scroll">
                    {SHADOW_DIRECTIONS.map((dir) => (
                      <button
                        key={dir}
                        type="button"
                        onClick={() => updateShadow({ direction: dir }, true)}
                        className={`px-2 py-1 rounded text-[11px] font-medium border whitespace-nowrap shrink-0 ${
                          activeShadow.direction === dir
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                            : 'bg-white/5 border-white/5 text-slate-400 hover:text-white'
                        }`}
                      >
                        {SHADOW_DIRECTION_META[dir].shortLabel}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {activeShadow.enabled && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-center">
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <span className="w-12 shrink-0">Opacity</span>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={activeShadow.opacity}
                    onPointerDown={store.beginDragBaseline}
                    onChange={(e) => updateShadow({ opacity: Number(e.target.value) })}
                    onPointerUp={store.commitDragBaseline}
                    className="flex-1 accent-cyan-400"
                  />
                  <span className="w-9 text-right font-mono-tabular">
                    {Math.round(activeShadow.opacity * 100)}%
                  </span>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <span className="w-9 shrink-0">Blur</span>
                  <input
                    type="range"
                    min={2}
                    max={80}
                    value={activeShadow.blurRadius}
                    onPointerDown={store.beginDragBaseline}
                    onChange={(e) => updateShadow({ blurRadius: Number(e.target.value) })}
                    onPointerUp={store.commitDragBaseline}
                    className="flex-1 accent-cyan-400"
                  />
                  <span className="w-8 text-right font-mono-tabular">{activeShadow.blurRadius}</span>
                </label>

                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <span className="w-11 shrink-0">Offset</span>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    value={activeShadow.distance}
                    onPointerDown={store.beginDragBaseline}
                    onChange={(e) => updateShadow({ distance: Number(e.target.value) })}
                    onPointerUp={store.commitDragBaseline}
                    className="flex-1 accent-cyan-400"
                  />
                  <span className="w-8 text-right font-mono-tabular">{activeShadow.distance}</span>
                </label>

                <div className="flex items-center gap-1.5 overflow-x-auto studio-scroll">
                  <input
                    type="color"
                    value={activeShadow.color}
                    onChange={(e) => updateShadow({ color: e.target.value }, true)}
                    title="Custom Shadow Color"
                    className="w-6 h-6 rounded bg-transparent border border-white/25 cursor-pointer shrink-0 p-0"
                  />
                  {['#000000', '#1E293B', '#4F46E5', '#EC4899', '#F59E0B', '#22D3EE', '#FFFFFF'].map(
                    (c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updateShadow({ color: c }, true)}
                        className={`w-5 h-5 rounded shrink-0 border ${
                          activeShadow.color.toUpperCase() === c ? 'border-cyan-400 scale-110' : 'border-white/25'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    )
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
