import React, { useMemo, useState } from 'react';
import { Check, Palette, Plus, Trash2, X } from 'lucide-react';
import {
  GRADIENT_PRESETS,
  PALETTE_COLORS,
  PaintGradient,
  hexToHsv,
  hsvToHex,
} from '../model/paintModels';
import { PaintStore } from '../state/usePaintStore';

interface ColorPickerModalProps {
  store: PaintStore;
}

export const ColorPickerModal: React.FC<ColorPickerModalProps> = ({ store }) => {
  const { state } = store;
  const hasSelection = state.selectedElementIds.size > 0;

  const [mode, setMode] = useState<'solid' | 'gradient'>(state.activeGradient ? 'gradient' : 'solid');
  const [solidHex, setSolidHex] = useState<string>(state.currentColor);

  const [gradColors, setGradColors] = useState<string[]>(
    state.activeGradient?.colors ?? GRADIENT_PRESETS[0].gradient.colors
  );
  const [gradAngle, setGradAngle] = useState<number>(state.activeGradient?.angleDeg ?? 45);
  const [gradRadial, setGradRadial] = useState<boolean>(state.activeGradient?.isRadial ?? false);
  const [activeStopIdx, setActiveStopIdx] = useState<number>(0);

  const editingHex = mode === 'solid' ? solidHex : gradColors[Math.min(activeStopIdx, gradColors.length - 1)] ?? '#000000';
  const [h, s, v] = useMemo(() => hexToHsv(editingHex), [editingHex]);

  const updateEditingHex = (nextHex: string) => {
    if (mode === 'solid') {
      setSolidHex(nextHex);
    } else {
      setGradColors((prev) =>
        prev.map((c, idx) => (idx === activeStopIdx ? nextHex : c))
      );
    }
  };

  const applyColorChoice = () => {
    if (mode === 'solid') {
      if (hasSelection) {
        store.updateSelectedElementColor(solidHex);
      } else {
        store.selectColor(solidHex);
      }
    } else {
      const grad: PaintGradient = {
        colors: gradColors.slice(0, 3),
        angleDeg: gradAngle,
        isRadial: gradRadial,
      };
      if (hasSelection) {
        store.updateSelectedElementGradient(grad);
      } else {
        store.selectGradient(grad);
      }
    }
    store.setModal('showColorPicker', false);
  };

  const previewCss = useMemo(() => {
    if (mode === 'solid') return solidHex;
    const stops = gradColors.join(', ');
    return gradRadial
      ? `radial-gradient(circle, ${stops})`
      : `linear-gradient(${gradAngle}deg, ${stops})`;
  }, [gradAngle, gradColors, gradRadial, mode, solidHex]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => store.setModal('showColorPicker', false)}
    >
      <div
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#161926] border border-white/10 shadow-2xl p-5 flex flex-col gap-4 max-h-[92vh] overflow-y-auto studio-scroll"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
              <Palette className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">
                {hasSelection ? 'Selection Color Studio' : 'Color & Gradient Studio'}
              </h2>
              <p className="text-xs text-slate-400">
                {hasSelection ? 'Applies directly to selected artwork' : 'Sets active brush ink'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => store.setModal('showColorPicker', false)}
            className="p-2 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0E1019] border border-white/10">
          <button
            type="button"
            onClick={() => setMode('solid')}
            className={`py-1.5 rounded-lg text-xs font-bold transition-colors ${
              mode === 'solid' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            Solid Color
          </button>
          <button
            type="button"
            onClick={() => setMode('gradient')}
            className={`py-1.5 rounded-lg text-xs font-bold transition-colors ${
              mode === 'gradient' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            Gradient Ink
          </button>
        </div>

        {/* Large Live Preview Banner */}
        <div className="flex items-center gap-3">
          <div
            className="h-12 flex-1 rounded-xl border border-white/20 shadow-inner"
            style={{ background: previewCss }}
          />
          <div className="px-3 py-2 rounded-xl bg-[#0E1019] border border-white/10 text-xs font-mono-tabular font-bold text-slate-200">
            {editingHex}
          </div>
        </div>

        {/* Gradient Presets & Stops */}
        {mode === 'gradient' && (
          <div className="flex flex-col gap-3 p-3 rounded-xl bg-[#0E1019] border border-white/10">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Gradient Stops ({gradColors.length}/3)
              </span>
              {gradColors.length < 3 && (
                <button
                  type="button"
                  onClick={() => {
                    setGradColors((prev) => [...prev, '#FACC15']);
                    setActiveStopIdx(gradColors.length);
                  }}
                  className="flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-cyan-200"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Stop
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {gradColors.map((c, idx) => (
                <div key={idx} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveStopIdx(idx)}
                    className={`w-9 h-9 rounded-lg border-2 transition-transform ${
                      activeStopIdx === idx ? 'border-cyan-400 scale-105' : 'border-white/20'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                  {gradColors.length > 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        setGradColors((prev) => prev.filter((_, i) => i !== idx));
                        setActiveStopIdx(0);
                      }}
                      className="p-1 text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {[0, 45, 90, 135].map((ang) => (
                <button
                  key={ang}
                  type="button"
                  onClick={() => {
                    setGradRadial(false);
                    setGradAngle(ang);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono-tabular font-semibold border ${
                    !gradRadial && gradAngle === ang
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-white/5 border-white/10 text-slate-300'
                  }`}
                >
                  {ang}°
                </button>
              ))}
              <button
                type="button"
                onClick={() => setGradRadial(true)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                  gradRadial
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                    : 'bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                Radial
              </button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto studio-scroll pb-0.5">
              {GRADIENT_PRESETS.map((preset) => {
                const bg = preset.gradient.isRadial
                  ? `radial-gradient(circle, ${preset.gradient.colors.join(', ')})`
                  : `linear-gradient(${preset.gradient.angleDeg}deg, ${preset.gradient.colors.join(', ')})`;
                return (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => {
                      setGradColors(preset.gradient.colors);
                      setGradAngle(preset.gradient.angleDeg);
                      setGradRadial(preset.gradient.isRadial);
                      setActiveStopIdx(0);
                    }}
                    title={preset.name}
                    className="px-2.5 py-1.5 rounded-lg border border-white/20 text-[11px] font-bold text-white shadow-sm whitespace-nowrap shrink-0"
                    style={{ background: bg, textShadow: '0 1px 3px rgba(0,0,0,0.8)' }}
                  >
                    {preset.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* HSV Sliders for Active Color / Stop */}
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-xs text-slate-400">
              <span>Hue</span>
              <span className="font-mono-tabular text-slate-200">{Math.round(h)}°</span>
            </div>
            <input
              type="range"
              min={0}
              max={360}
              value={Math.round(h)}
              onChange={(e) => updateEditingHex(hsvToHex(Number(e.target.value), s || 0.9, v || 0.9))}
              className="w-full h-3 rounded-full appearance-none cursor-pointer"
              style={{
                background:
                  'linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)',
              }}
            />
          </label>

          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-xs text-slate-400">
              <span>Saturation</span>
              <span className="font-mono-tabular text-slate-200">{Math.round(s * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(s * 100)}
              onChange={(e) => updateEditingHex(hsvToHex(h, Number(e.target.value) / 100, v))}
              className="w-full accent-cyan-400"
            />
          </label>

          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-xs text-slate-400">
              <span>Brightness</span>
              <span className="font-mono-tabular text-slate-200">{Math.round(v * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(v * 100)}
              onChange={(e) => updateEditingHex(hsvToHex(h, s, Number(e.target.value) / 100))}
              className="w-full accent-cyan-400"
            />
          </label>
        </div>

        {/* Swatches */}
        <div className="flex flex-wrap gap-2">
          {PALETTE_COLORS.map((hex) => (
            <button
              key={hex}
              type="button"
              onClick={() => updateEditingHex(hex)}
              className={`w-7 h-7 rounded-lg border transition-transform hover:scale-110 ${
                editingHex.toUpperCase() === hex ? 'border-cyan-400 scale-110' : 'border-white/25'
              }`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={applyColorChoice}
          className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-sm font-bold flex items-center justify-center gap-1.5 transition-colors"
        >
          <Check className="w-4 h-4" />
          Apply {mode === 'gradient' ? 'Gradient' : 'Color'}
        </button>
      </div>
    </div>
  );
};
