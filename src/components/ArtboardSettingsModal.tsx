import React, { useState } from 'react';
import { ArrowLeftRight, Check, LayoutTemplate, X } from 'lucide-react';
import { ARTBOARD_BACKGROUNDS, ASPECT_RATIOS } from '../model/paintModels';
import { PaintStore } from '../state/usePaintStore';

interface ArtboardSettingsModalProps {
  store: PaintStore;
}

const PIXEL_PRESETS = [
  { label: '1080×1080', w: 1080, h: 1080 },
  { label: '1920×1080', w: 1920, h: 1080 },
  { label: '1080×1920', w: 1080, h: 1920 },
  { label: '3840×2160', w: 3840, h: 2160 },
  { label: '4000×4000', w: 4000, h: 4000 },
];

export const ArtboardSettingsModal: React.FC<ArtboardSettingsModalProps> = ({ store }) => {
  const { state } = store;
  const [widthStr, setWidthStr] = useState<string>(String(state.canvasSize.widthPx));
  const [heightStr, setHeightStr] = useState<string>(String(state.canvasSize.heightPx));

  const applyCustomSize = () => {
    const w = parseInt(widthStr, 10);
    const h = parseInt(heightStr, 10);
    if (!Number.isNaN(w) && !Number.isNaN(h)) {
      store.setCustomCanvasSize(w, h);
    }
    store.setModal('showArtboardSettings', false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => store.setModal('showArtboardSettings', false)}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-[#161926] border border-white/10 shadow-2xl p-5 flex flex-col gap-5 max-h-[90vh] overflow-y-auto studio-scroll"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
              <LayoutTemplate className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">Artboard &amp; Canvas</h2>
              <p className="text-xs text-slate-400">Set dimensions (100–8192 px), aspect ratio &amp; backdrop</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => store.setModal('showArtboardSettings', false)}
            className="p-2 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Manual Pixel Dimensions */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Canvas Dimensions (px)
          </span>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={100}
              max={8192}
              value={widthStr}
              onChange={(e) => setWidthStr(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl bg-[#0E1019] border border-white/15 text-sm font-mono-tabular text-white focus:outline-none focus:border-cyan-400"
              placeholder="Width"
            />
            <button
              type="button"
              onClick={() => {
                setWidthStr(heightStr);
                setHeightStr(widthStr);
              }}
              title="Swap Width and Height"
              className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300"
            >
              <ArrowLeftRight className="w-4 h-4" />
            </button>
            <input
              type="number"
              min={100}
              max={8192}
              value={heightStr}
              onChange={(e) => setHeightStr(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl bg-[#0E1019] border border-white/15 text-sm font-mono-tabular text-white focus:outline-none focus:border-cyan-400"
              placeholder="Height"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {PIXEL_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setWidthStr(String(p.w));
                  setHeightStr(String(p.h));
                  store.setCustomCanvasSize(p.w, p.h);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono-tabular font-semibold border transition-colors ${
                  Number(widthStr) === p.w && Number(heightStr) === p.h
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Aspect Ratio Presets */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Aspect Ratios
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {ASPECT_RATIOS.map((spec) => {
              const active =
                !state.canvasSize.isCustom && state.aspectRatio.id === spec.id;
              return (
                <button
                  key={spec.id}
                  type="button"
                  onClick={() => {
                    store.setAspectRatio(spec);
                    setWidthStr(String(spec.defaultW));
                    setHeightStr(String(spec.defaultH));
                  }}
                  className={`p-2.5 rounded-xl border text-left transition-colors ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                      : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <div className="text-xs font-bold font-mono-tabular">{spec.label}</div>
                  <div className="text-[11px] text-slate-400 truncate">{spec.description}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Artboard Background Presets */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Artboard Background
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {ARTBOARD_BACKGROUNDS.map((bg) => {
              const active = state.artboardBackground.name === bg.name;
              return (
                <button
                  key={bg.name}
                  type="button"
                  onClick={() => store.setArtboardBackground(bg)}
                  className={`flex items-center gap-2 p-2 rounded-xl border text-left transition-colors ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                      : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <span
                    className="w-5 h-5 rounded-md border border-white/25 shrink-0"
                    style={{
                      backgroundColor: bg.isTransparent ? '#CBD5E1' : bg.color,
                      backgroundImage: bg.isTransparent
                        ? 'linear-gradient(45deg, #64748B 25%, transparent 25%), linear-gradient(-45deg, #64748B 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #64748B 75%), linear-gradient(-45deg, transparent 75%, #64748B 75%)'
                        : undefined,
                      backgroundSize: bg.isTransparent ? '8px 8px' : undefined,
                    }}
                  />
                  <span className="text-[11px] font-semibold truncate">{bg.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={applyCustomSize}
          className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-sm font-bold flex items-center justify-center gap-1.5 transition-colors"
        >
          <Check className="w-4 h-4" />
          Apply Artboard Settings
        </button>
      </div>
    </div>
  );
};
