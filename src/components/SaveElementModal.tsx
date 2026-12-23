import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkPlus, X } from 'lucide-react';
import { drawTextToCanvas, renderSingleStroke } from '../model/brushCanvasRenderer';
import { BrushType, SAVED_ELEMENT_CATEGORIES } from '../model/paintModels';
import { computeSelectionBounds } from '../model/strokeSmoother';
import { PaintStore } from '../state/usePaintStore';

interface SaveElementModalProps {
  store: PaintStore;
}

export const SaveElementModal: React.FC<SaveElementModalProps> = ({ store }) => {
  const { state } = store;
  const [name, setName] = useState(() => `Element ${state.savedElements.length + 1}`);
  const [category, setCategory] = useState<string>(SAVED_ELEMENT_CATEGORIES[0]);
  const [isSaving, setIsSaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const selectedStrokes = useMemo(
    () =>
      state.strokes.filter(
        (s) => state.selectedElementIds.has(s.id) && s.brushType !== BrushType.ERASER
      ),
    [state.strokes, state.selectedElementIds]
  );

  const selectedTexts = useMemo(
    () => state.textElements.filter((t) => state.selectedElementIds.has(t.id)),
    [state.textElements, state.selectedElementIds]
  );

  const totalParts = selectedStrokes.length + selectedTexts.length;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const size = 160;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const bounds = computeSelectionBounds(selectedStrokes, selectedTexts);
    if (!bounds) return;

    const cx = (bounds[0] + bounds[2]) * 0.5;
    const cy = (bounds[1] + bounds[3]) * 0.5;
    const bw = Math.max(10, bounds[2] - bounds[0]);
    const bh = Math.max(10, bounds[3] - bounds[1]);
    const scale = 120 / Math.max(bw, bh);

    ctx.save();
    ctx.translate(size * 0.5, size * 0.5);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);

    for (const s of selectedStrokes) {
      if (s.drawBehind) renderSingleStroke(ctx, s, false, null, 1);
    }
    for (const s of selectedStrokes) {
      if (!s.drawBehind) renderSingleStroke(ctx, s, false, null, 1);
    }
    for (const t of selectedTexts) {
      drawTextToCanvas(ctx, t);
    }
    ctx.restore();
  }, [selectedStrokes, selectedTexts]);

  const handleSave = async () => {
    if (totalParts === 0 || isSaving) return;
    setIsSaving(true);
    try {
      await store.saveSelectedElementToLibrary(name, category);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={() => store.setModal('showSaveElementModal', false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#161926] border border-white/10 shadow-2xl p-5 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-500/20 border border-teal-400/40 flex items-center justify-center text-teal-300 shrink-0">
              <BookmarkPlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white leading-tight truncate">
                Save to My Elements
              </h2>
              <p className="text-xs text-slate-400 leading-tight truncate">
                Reuse this editable vector element anytime
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => store.setModal('showSaveElementModal', false)}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Element Preview */}
        <div className="flex flex-col items-center gap-2">
          <div className="w-40 h-40 rounded-2xl border border-white/15 bg-[linear-gradient(45deg,#1e2233_25%,#262b40_25%,#262b40_50%,#1e2233_50%,#1e2233_75%,#262b40_75%)] bg-[length:16px_16px] flex items-center justify-center overflow-hidden shadow-inner">
            <canvas ref={canvasRef} className="w-40 h-40" />
          </div>
          <span className="text-[11px] font-mono-tabular text-slate-400">
            {totalParts} {totalParts === 1 ? 'part' : 'parts'} • Saved locally on this device
          </span>
        </div>

        {/* Element Name */}
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-slate-300">Element Name</span>
          <input
            type="text"
            value={name}
            maxLength={48}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSave();
              }
            }}
            placeholder="e.g. Gold Badge Frame"
            className="w-full px-3 py-2 rounded-xl bg-[#0F121D] border border-white/10 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-teal-400/60"
          />
        </label>

        {/* Category Picker */}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-slate-300">Category</span>
          <div className="flex flex-wrap gap-1.5">
            {SAVED_ELEMENT_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1 rounded-lg border text-xs font-semibold transition-colors ${
                  category === cat
                    ? 'bg-teal-500/25 border-teal-400 text-teal-100'
                    : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => store.setModal('showSaveElementModal', false)}
            className="py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={totalParts === 0 || isSaving}
            onClick={handleSave}
            className="py-2.5 rounded-xl bg-teal-400 hover:bg-teal-300 disabled:opacity-40 text-slate-950 text-xs font-bold"
          >
            {isSaving ? 'Saving...' : 'Save Element'}
          </button>
        </div>
      </div>
    </div>
  );
};
