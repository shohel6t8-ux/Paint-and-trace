import React from 'react';
import { Minus, Plus, SlidersHorizontal } from 'lucide-react';
import { BrushType } from '../model/paintModels';
import { PaintStore } from '../state/usePaintStore';

interface BrushSizeBarProps {
  store: PaintStore;
}

export const BrushSizeBar: React.FC<BrushSizeBarProps> = ({ store }) => {
  const { state } = store;
  const currentSize = Math.round(state.strokeWidth);
  const currentOpacity = Math.round(state.strokeAlpha * 100);
  const dotPx = Math.max(4, Math.min(20, Math.round(Math.sqrt(currentSize) * 1.15)));
  const isEraser = state.activeBrush === BrushType.ERASER;

  return (
    <div className="flex items-center gap-2 px-3 py-1.5 bg-[#10121C] border-t border-white/10">
      {/* Live dot preview & Size label */}
      <div className="flex items-center gap-1.5 shrink-0">
        <span className="w-5 h-5 rounded-md bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
          <span
            className="rounded-full transition-all duration-75"
            style={{
              width: `${dotPx}px`,
              height: `${dotPx}px`,
              backgroundColor: isEraser ? '#CBD5E1' : state.currentColor,
              opacity: isEraser ? 0.85 : Math.max(0.2, state.strokeAlpha),
              boxShadow: isEraser
                ? '0 0 0 1px rgba(255,255,255,0.45)'
                : '0 0 0 1px rgba(255,255,255,0.2)',
            }}
          />
        </span>
        <span className="text-[11px] font-semibold text-slate-400 hidden sm:inline">
          Size
        </span>
      </div>

      {/* Minus / Range Slider / Plus */}
      <button
        type="button"
        onClick={() => store.setStrokeWidth(Math.max(1, state.strokeWidth - 4))}
        title="Decrease brush size"
        aria-label="Decrease brush size"
        className="p-1 rounded-lg bg-white/5 hover:bg-white/10 active:bg-white/15 border border-white/10 text-slate-300 shrink-0 transition-colors"
      >
        <Minus className="w-3 h-3" />
      </button>

      <input
        type="range"
        min={1}
        max={300}
        value={currentSize}
        onChange={(e) => store.setStrokeWidth(Number(e.target.value))}
        aria-label="Brush size"
        className="flex-1 min-w-[80px] accent-cyan-400 cursor-pointer"
      />

      <button
        type="button"
        onClick={() => store.setStrokeWidth(Math.min(300, state.strokeWidth + 4))}
        title="Increase brush size"
        aria-label="Increase brush size"
        className="p-1 rounded-lg bg-white/5 hover:bg-white/10 active:bg-white/15 border border-white/10 text-slate-300 shrink-0 transition-colors"
      >
        <Plus className="w-3 h-3" />
      </button>

      {/* Pixel size readout */}
      <span className="w-11 text-right text-[11px] font-mono-tabular font-bold text-cyan-200 shrink-0">
        {currentSize}px
      </span>

      <div className="h-4 w-px bg-white/10 shrink-0" />

      {/* Opacity & Full Brush Settings Trigger */}
      <button
        type="button"
        onClick={() => store.setModal('showBrushSettings', true)}
        title="Open Brush Size, Opacity & Stabilization Settings"
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/40 text-indigo-200 text-[11px] font-bold font-mono-tabular whitespace-nowrap shrink-0 transition-colors"
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
        <span>{currentOpacity}%</span>
      </button>
    </div>
  );
};
