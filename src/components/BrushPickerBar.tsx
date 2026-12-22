import React, { useEffect, useRef, useState } from 'react';
import {
  Brush,
  CircleDot,
  Eraser,
  Feather,
  Flower2,
  Heart,
  Highlighter,
  Layers,
  Leaf,
  PaintBucket,
  Pen,
  PenTool,
  Pencil,
  SlidersHorizontal,
  Sparkles,
  SprayCan,
  Stamp,
  Orbit,
  X,
  Zap,
} from 'lucide-react';
import {
  BRUSH_META,
  BrushType,
  FILL_PLACEMENT_META,
  FillBrushPlacement,
  PALETTE_COLORS,
} from '../model/paintModels';
import { PaintStore } from '../state/usePaintStore';

interface BrushPickerBarProps {
  store: PaintStore;
}

function BrushIcon({ type, className = 'w-4 h-4' }: { type: BrushType; className?: string }) {
  switch (type) {
    case BrushType.PAINT_BRUSH:
      return <Brush className={className} />;
    case BrushType.ERASER:
      return <Eraser className={className} />;
    case BrushType.INK_PEN:
      return <PenTool className={className} />;
    case BrushType.CHARCOAL:
      return <Layers className={className} />;
    case BrushType.MARKER:
      return <Highlighter className={className} />;
    case BrushType.FILL_BRUSH:
      return <PaintBucket className={className} />;
    case BrushType.PENCIL:
      return <Pencil className={className} />;
    case BrushType.CRAYON:
      return <Pen className={className} />;
    case BrushType.CALLIGRAPHY:
      return <Feather className={className} />;
    case BrushType.NEON:
      return <Zap className={className} />;
    case BrushType.HIGHLIGHTER:
      return <Highlighter className={className} />;
    case BrushType.AIRBRUSH:
      return <SprayCan className={className} />;
    case BrushType.PATTERN_LOVE:
      return <Heart className={className} />;
    case BrushType.PATTERN_SPACE:
      return <Orbit className={className} />;
    case BrushType.PATTERN_BUBBLE:
      return <CircleDot className={className} />;
    case BrushType.PATTERN_SPARKLE:
      return <Sparkles className={className} />;
    case BrushType.PATTERN_FLOWER:
      return <Flower2 className={className} />;
    case BrushType.PATTERN_LEAF:
      return <Leaf className={className} />;
    case BrushType.CUSTOM_PATTERN:
      return <Stamp className={className} />;
  }
}

const PRIMARY_BRUSHES: BrushType[] = [BrushType.PAINT_BRUSH, BrushType.ERASER];

const SECONDARY_BRUSHES: BrushType[] = [
  BrushType.INK_PEN,
  BrushType.CHARCOAL,
  BrushType.MARKER,
  BrushType.FILL_BRUSH,
  BrushType.PENCIL,
  BrushType.CRAYON,
  BrushType.CALLIGRAPHY,
  BrushType.NEON,
  BrushType.HIGHLIGHTER,
  BrushType.AIRBRUSH,
];

const PATTERN_BRUSHES: BrushType[] = [
  BrushType.PATTERN_LOVE,
  BrushType.PATTERN_SPACE,
  BrushType.PATTERN_BUBBLE,
  BrushType.PATTERN_SPARKLE,
  BrushType.PATTERN_FLOWER,
  BrushType.PATTERN_LEAF,
];

export const BrushPickerBar: React.FC<BrushPickerBarProps> = ({ store }) => {
  const { state } = store;
  const activeCustomBtnRef = useRef<HTMLButtonElement | null>(null);
  const [showAutoFillMenu, setShowAutoFillMenu] = useState(false);

  const holdTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef<{ x: number; y: number } | null>(null);
  const holdFiredRef = useRef(false);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdStartRef.current = null;
  };

  useEffect(() => {
    return () => clearHoldTimer();
  }, []);

  useEffect(() => {
    if (state.activeBrush === BrushType.CUSTOM_PATTERN && activeCustomBtnRef.current) {
      activeCustomBtnRef.current.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [state.activeBrush, state.activeCustomBrushId, state.customBrushes.length]);

  const handleFillPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    clearHoldTimer();
    holdFiredRef.current = false;
    holdStartRef.current = { x: e.clientX, y: e.clientY };
    holdTimerRef.current = window.setTimeout(() => {
      holdFiredRef.current = true;
      setShowAutoFillMenu(true);
    }, 420);
  };

  const handleFillPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!holdStartRef.current) return;
    if (
      Math.hypot(e.clientX - holdStartRef.current.x, e.clientY - holdStartRef.current.y) > 10
    ) {
      clearHoldTimer();
    }
  };

  const renderBrushBtn = (type: BrushType) => {
    const meta = BRUSH_META[type];
    const isFillBtn = type === BrushType.FILL_BRUSH;
    const active = state.activeBrush === type && !state.isSelectMode && !state.isZoomMode;
    return (
      <button
        key={type}
        type="button"
        onClick={() => {
          if (isFillBtn && holdFiredRef.current) {
            holdFiredRef.current = false;
            return;
          }
          store.selectBrush(type);
        }}
        onPointerDown={isFillBtn ? handleFillPointerDown : undefined}
        onPointerMove={isFillBtn ? handleFillPointerMove : undefined}
        onPointerUp={isFillBtn ? clearHoldTimer : undefined}
        onPointerLeave={isFillBtn ? clearHoldTimer : undefined}
        onPointerCancel={isFillBtn ? clearHoldTimer : undefined}
        onContextMenu={
          isFillBtn
            ? (e) => {
                e.preventDefault();
                clearHoldTimer();
                setShowAutoFillMenu(true);
              }
            : undefined
        }
        title={
          isFillBtn
            ? `${meta.title} — Press & hold for Auto Fill`
            : `${meta.title} — ${meta.description}`
        }
        className={`flex flex-col items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium whitespace-nowrap shrink-0 transition-all ${
          active
            ? meta.isStampPattern
              ? 'bg-pink-500/20 border-pink-400/70 text-pink-200 shadow-sm'
              : 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200 shadow-sm'
            : isFillBtn && showAutoFillMenu
              ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
              : 'bg-white/[0.03] border-white/5 text-slate-300 hover:bg-white/[0.08] hover:text-white'
        }`}
      >
        <BrushIcon type={type} className="w-4 h-4" />
        <span className="leading-none">{meta.title}</span>
      </button>
    );
  };

  return (
    <div className="relative flex flex-col bg-[#161926] border-t border-white/10">
      {/* Long-Press Auto Fill Popup Bar */}
      {showAutoFillMenu && (
        <div className="flex flex-col gap-2 px-3 py-2 bg-[#1A2033] border-b border-emerald-400/40 shadow-lg">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                store.autoFillSelectedElements(state.currentColor, Boolean(state.activeGradient));
                setShowAutoFillMenu(false);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold shadow-md shadow-emerald-500/20 whitespace-nowrap"
            >
              <PaintBucket className="w-3.5 h-3.5" />
              Auto Fill Inside Stroke
              <span
                className="w-3.5 h-3.5 rounded-full border border-slate-950/40 ml-0.5"
                style={{ backgroundColor: state.currentColor }}
              />
            </button>

            <div className="flex items-center gap-1.5 overflow-x-auto studio-scroll">
              {PALETTE_COLORS.slice(0, 8).map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => {
                    store.selectColor(hex);
                  }}
                  className={`w-5 h-5 rounded-md border shrink-0 ${
                    state.currentColor.toUpperCase() === hex.toUpperCase()
                      ? 'border-white scale-110'
                      : 'border-white/25'
                  }`}
                  style={{ backgroundColor: hex }}
                  title={`Fill color ${hex}`}
                />
              ))}
              <button
                type="button"
                onClick={() => setShowAutoFillMenu(false)}
                className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white shrink-0"
                aria-label="Close Auto Fill"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fill Brush Under/Over Placement Sub-Bar */}
      {state.activeBrush === BrushType.FILL_BRUSH && (
        <div className="flex items-center justify-center gap-2 px-3 py-1.5 bg-[#1C2032] border-b border-white/10 overflow-x-auto studio-scroll">
          <span className="text-[11px] font-semibold text-slate-400 whitespace-nowrap">
            Fill Placement:
          </span>
          {([FillBrushPlacement.BEHIND, FillBrushPlacement.ABOVE] as FillBrushPlacement[]).map(
            (mode) => {
              const selected = state.fillBrushPlacement === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => store.setFillBrushPlacement(mode)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                    selected
                      ? 'bg-indigo-500/25 border-indigo-400 text-indigo-200'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {FILL_PLACEMENT_META[mode].label}
                </button>
              );
            }
          )}
          <button
            type="button"
            onClick={() => setShowAutoFillMenu((v) => !v)}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/50 text-emerald-200 whitespace-nowrap shrink-0"
          >
            <PaintBucket className="w-3 h-3" />
            Auto Fill
          </button>
        </div>
      )}

      {/* Active Custom Brush Sub-Bar */}
      {state.activeBrush === BrushType.CUSTOM_PATTERN &&
        (() => {
          const activeCb =
            state.customBrushes.find((b) => b.id === state.activeCustomBrushId) ??
            state.customBrushes[0];
          if (!activeCb) return null;
          return (
            <div className="flex items-center justify-center gap-2 px-3 py-1.5 bg-[#1C2032] border-b border-white/10 overflow-x-auto studio-scroll">
              {activeCb.previewUrl && (
                <span className="w-5 h-5 rounded bg-white/95 flex items-center justify-center overflow-hidden shrink-0">
                  <img src={activeCb.previewUrl} alt={activeCb.name} className="w-5 h-5 object-contain" />
                </span>
              )}
              <span className="text-[11px] font-semibold text-amber-200 whitespace-nowrap">
                {activeCb.name}
              </span>
              <button
                type="button"
                onClick={() => store.toggleCustomBrushColorMode(activeCb.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                  activeCb.colorMode === 'tint'
                    ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                {activeCb.colorMode === 'tint' ? 'Tint Active Color' : 'Original Colors'}
              </button>
              <button
                type="button"
                onClick={() => store.deleteCustomBrush(activeCb.id)}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold border bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/35 text-rose-300 whitespace-nowrap shrink-0"
              >
                Delete Brush
              </button>
            </div>
          );
        })()}

      {/* Horizontal Scrollable Brush Strip */}
      <div className="flex items-center gap-1.5 px-3 py-2 overflow-x-auto studio-scroll">
        {PRIMARY_BRUSHES.map(renderBrushBtn)}

        {/* Size / Opacity Quick Pill Trigger */}
        <button
          type="button"
          onClick={() => store.setModal('showBrushSettings', true)}
          title="Brush Size, Opacity & Stabilization Settings"
          className="flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/40 text-indigo-200 whitespace-nowrap shrink-0 transition-colors"
        >
          <div className="flex items-center gap-1 text-[11px] font-bold font-mono-tabular leading-none">
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{Math.round(state.strokeWidth)}px</span>
          </div>
          <span className="text-[10px] font-mono-tabular text-indigo-300/80 leading-none">
            {Math.round(state.strokeAlpha * 100)}%
          </span>
        </button>

        {SECONDARY_BRUSHES.map(renderBrushBtn)}

        <div className="h-8 w-px bg-white/15 mx-1 shrink-0" />

        {PATTERN_BRUSHES.map(renderBrushBtn)}

        {state.customBrushes.length > 0 && (
          <>
            <div className="h-8 w-px bg-white/15 mx-1 shrink-0" />
            {state.customBrushes.map((cb) => {
              const active =
                state.activeBrush === BrushType.CUSTOM_PATTERN &&
                state.activeCustomBrushId === cb.id &&
                !state.isSelectMode &&
                !state.isZoomMode;
              return (
                <div key={cb.id} className="relative shrink-0 group">
                  <button
                    ref={active ? activeCustomBtnRef : undefined}
                    type="button"
                    onClick={() => store.selectBrush(BrushType.CUSTOM_PATTERN, cb.id)}
                    title={`${cb.name} (${cb.colorMode === 'tint' ? 'Active Color' : 'Original Colors'})`}
                    className={`flex flex-col items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-medium whitespace-nowrap transition-all max-w-[92px] ${
                      active
                        ? 'bg-amber-500/20 border-amber-400/70 text-amber-200 shadow-sm'
                        : 'bg-white/[0.03] border-white/5 text-slate-300 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    {cb.previewUrl ? (
                      <span className="w-4 h-4 rounded bg-white/90 flex items-center justify-center overflow-hidden">
                        <img src={cb.previewUrl} alt={cb.name} className="w-4 h-4 object-contain" />
                      </span>
                    ) : (
                      <Stamp className="w-4 h-4" />
                    )}
                    <span className="leading-none truncate max-w-[74px]">{cb.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      store.deleteCustomBrush(cb.id);
                    }}
                    title={`Delete ${cb.name}`}
                    className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#1C2032] border border-white/20 text-slate-300 hover:bg-rose-500 hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
};
