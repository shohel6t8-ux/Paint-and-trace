import React, { useRef } from 'react';
import { Eye, EyeOff, ImagePlus, Lock, RotateCcw, Trash2, Unlock, X } from 'lucide-react';
import { PaintStore } from '../state/usePaintStore';

interface ReferenceLayerModalProps {
  store: PaintStore;
}

export const ReferenceLayerModal: React.FC<ReferenceLayerModalProps> = ({ store }) => {
  const { state } = store;
  const refLayer = state.referenceLayer;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      store.loadReferenceImage(file);
    }
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => store.setModal('showReferenceSheet', false)}
    >
      <div
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#161926] border border-white/10 shadow-2xl p-5 flex flex-col gap-4 max-h-[90vh] overflow-y-auto studio-scroll"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center text-violet-300">
              <ImagePlus className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">Tracing Reference Photo</h2>
              <p className="text-xs text-slate-400">Import a photo beneath strokes to trace cleanly</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => store.setModal('showReferenceSheet', false)}
            className="p-2 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
        >
          <ImagePlus className="w-4 h-4" />
          {refLayer ? 'Replace Reference Photo' : 'Upload Tracing Photo'}
        </button>

        {refLayer && (
          <div className="flex flex-col gap-4 pt-2 border-t border-white/10">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={store.toggleReferenceVisibility}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-xl border text-xs font-semibold ${
                  refLayer.isVisible
                    ? 'bg-white/10 border-white/20 text-white'
                    : 'bg-white/5 border-white/10 text-slate-400'
                }`}
              >
                {refLayer.isVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                {refLayer.isVisible ? 'Visible' : 'Hidden'}
              </button>

              <button
                type="button"
                onClick={store.toggleReferenceLock}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-xl border text-xs font-semibold ${
                  refLayer.isLocked
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                }`}
              >
                {refLayer.isLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                {refLayer.isLocked ? 'Locked (Draw)' : 'Unlocked (Align)'}
              </button>
            </div>

            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-xs text-slate-300">
                <span>Photo Opacity</span>
                <span className="font-mono-tabular text-violet-300">
                  {Math.round(refLayer.opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={100}
                value={Math.round(refLayer.opacity * 100)}
                onChange={(e) => store.setReferenceOpacity(Number(e.target.value) / 100)}
                className="w-full accent-violet-400"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-xs text-slate-300">
                <span>Photo Scale</span>
                <span className="font-mono-tabular text-violet-300">
                  {refLayer.scale.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={25}
                max={500}
                value={Math.round(refLayer.scale * 100)}
                onChange={(e) => store.setReferenceScale(Number(e.target.value) / 100)}
                className="w-full accent-violet-400"
              />
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={store.resetReferenceTransform}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Position
              </button>
              <button
                type="button"
                onClick={store.removeReferenceImage}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-xs font-semibold text-rose-300"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove Photo
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
