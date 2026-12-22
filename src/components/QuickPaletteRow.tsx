import React, { useMemo } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { colorsClose, generateColorShades } from '../model/paintModels';
import { PaintStore } from '../state/usePaintStore';

interface QuickPaletteRowProps {
  store: PaintStore;
}

export const QuickPaletteRow: React.FC<QuickPaletteRowProps> = ({ store }) => {
  const { state } = store;

  const shades = useMemo(() => generateColorShades(state.currentColor, 9), [state.currentColor]);

  const activeBgStyle = useMemo<React.CSSProperties>(() => {
    if (state.activeGradient && state.activeGradient.colors.length >= 2) {
      const stops = state.activeGradient.colors.join(', ');
      return {
        background: state.activeGradient.isRadial
          ? `radial-gradient(circle, ${stops})`
          : `linear-gradient(${state.activeGradient.angleDeg}deg, ${stops})`,
      };
    }
    return { backgroundColor: state.currentColor };
  }, [state.activeGradient, state.currentColor]);

  return (
    <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#121420] border-t border-white/10">
      {/* Left: Color Wheel + Active Swatch */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => store.setModal('showColorPicker', true)}
          title="Open Solid & Gradient Color Picker"
          className="relative w-8 h-8 rounded-lg p-[2px] hover:scale-105 transition-transform shrink-0 shadow-inner"
          style={{
            background:
              'conic-gradient(from 0deg, #ef4444, #f59e0b, #eab308, #22c55e, #06b6d4, #3b82f6, #8b5cf6, #ec4899, #ef4444)',
          }}
        >
          <span
            className="block w-full h-full rounded-[6px] border-2 border-[#121420]"
            style={activeBgStyle}
          />
        </button>

        <div className="h-5 w-px bg-white/10" />
      </div>

      {/* Center: 9 Dynamic Tonal Shades */}
      <div className="flex items-center gap-1.5 overflow-x-auto studio-scroll py-0.5">
        {shades.map((hex, idx) => {
          const isSelected = !state.activeGradient && colorsClose(hex, state.currentColor, 0.025);
          return (
            <button
              key={`${hex}-${idx}`}
              type="button"
              onClick={() => store.selectColor(hex)}
              title={`Select shade ${hex}`}
              className={`w-6 h-6 sm:w-7 sm:h-7 rounded-md shrink-0 transition-transform ${
                isSelected
                  ? 'ring-2 ring-cyan-400 ring-offset-2 ring-offset-[#121420] scale-110'
                  : 'ring-1 ring-white/20 hover:scale-105'
              }`}
              style={{ backgroundColor: hex }}
            />
          );
        })}
      </div>

      {/* Right: Canvas Lock Toggle */}
      <button
        type="button"
        onClick={() => store.setCanvasLocked(!state.isCanvasLocked)}
        title="Lock canvas zoom and pan while drawing"
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
          state.isCanvasLocked
            ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
            : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
        }`}
      >
        {state.isCanvasLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
        C.Lock
      </button>
    </div>
  );
};
