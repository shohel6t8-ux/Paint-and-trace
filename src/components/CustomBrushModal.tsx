import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Palette, Stamp, X } from 'lucide-react';
import { drawTextToCanvas, renderSingleStroke } from '../model/brushCanvasRenderer';
import { BrushType, PaintStroke, TextElement } from '../model/paintModels';
import { computeSelectionBounds } from '../model/strokeSmoother';
import { PaintStore } from '../state/usePaintStore';

interface CustomBrushModalProps {
  store: PaintStore;
}

export const CustomBrushModal: React.FC<CustomBrushModalProps> = ({ store }) => {
  const { state } = store;
  const [name, setName] = useState(() => `Custom Brush ${state.customBrushes.length + 1}`);
  const [colorMode, setColorMode] = useState<'tint' | 'original'>('tint');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const selectedStrokes = useMemo(
    () =>
      state.strokes.filter(
        (s) =>
          state.selectedElementIds.has(s.id) &&
          s.brushType !== BrushType.ERASER &&
          s.brushType !== BrushType.CUSTOM_PATTERN
      ),
    [state.strokes, state.selectedElementIds]
  );

  const selectedTexts = useMemo(
    () => state.textElements.filter((t) => state.selectedElementIds.has(t.id)),
    [state.textElements, state.selectedElementIds]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const size = 144;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const bounds = computeSelectionBounds(selectedStrokes, selectedTexts);
    if (!bounds) return;

    const cx = (bounds[0] + bounds[2]) * 0.5;
    const cy = (bounds[1] + bounds[3]) * 0.5;
    const span = Math.max(12, bounds[2] - bounds[0], bounds[3] - bounds[1]);
    const scale = 112 / span;

    ctx.save();
    ctx.translate(size * 0.5, size * 0.5);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);

    for (const s of selectedStrokes) {
      const previewStroke: PaintStroke =
        colorMode === 'tint' ? { ...s, color: state.currentColor, gradient: null } : s;
      renderSingleStroke(ctx, previewStroke, false, null, 1);
    }
    for (const t of selectedTexts) {
      const previewText: TextElement =
        colorMode === 'tint' ? { ...t, color: state.currentColor, gradient: null } : t;
      drawTextToCanvas(ctx, previewText);
    }

    ctx.restore();
  }, [colorMode, selectedStrokes, selectedTexts, state.currentColor]);

  const canCreate = selectedStrokes.length > 0 || selectedTexts.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={() => store.setModal('showCustomBrushModal', false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#161926] border border-white/10 shadow-2xl p-5 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300">
              <Stamp className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Create Custom Brush</h2>
              <p className="text-xs text-slate-400">
                Save your selected artwork as a reusable stamp &amp; trail brush
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => store.setModal('showCustomBrushModal', false)}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Stamp Preview */}
        <div className="flex items-center justify-center">
          <div className="w-36 h-36 rounded-2xl border border-white/15 bg-[linear-gradient(45deg,#1e2233_25%,#262b40_25%,#262b40_50%,#1e2233_50%,#1e2233_75%,#262b40_75%)] bg-[length:16px_16px] flex items-center justify-center overflow-hidden shadow-inner">
            <canvas ref={canvasRef} className="w-36 h-36" />
          </div>
        </div>

        {/* Brush Name */}
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-slate-300">Brush Name</span>
          <input
            type="text"
            value={name}
            maxLength={28}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Floral Stamp"
            className="w-full px-3 py-2 rounded-xl bg-[#0F121D] border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400/60"
          />
        </label>

        {/* Color Behavior */}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-cyan-300" />
            Color Mode
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setColorMode('tint')}
              className={`px-3 py-2.5 rounded-xl border text-left transition-colors ${
                colorMode === 'tint'
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              <div className="text-xs font-bold">Tint Active Color</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Follows your selected palette &amp; gradients
              </div>
            </button>
            <button
              type="button"
              onClick={() => setColorMode('original')}
              className={`px-3 py-2.5 rounded-xl border text-left transition-colors ${
                colorMode === 'original'
                  ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              <div className="text-xs font-bold">Original Colors</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Keeps exact multi-color artwork &amp; gradients
              </div>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => store.setModal('showCustomBrushModal', false)}
            className="py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canCreate}
            onClick={() => store.createCustomBrushFromSelection(name, colorMode)}
            className="py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-bold"
          >
            Save &amp; Use Brush
          </button>
        </div>
      </div>
    </div>
  );
};
