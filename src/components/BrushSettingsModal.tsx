import React, { useEffect, useRef } from 'react';
import { Minus, Plus, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { renderSingleStroke } from '../model/brushCanvasRenderer';
import {
  BRUSH_META,
  BrushType,
  DEFAULT_PAINT_BRUSH_DYNAMICS,
  FILL_PLACEMENT_META,
  FillBrushPlacement,
  PAINT_BRUSH_PRESETS,
  PaintBrushDynamics,
  PaintPoint,
  PaintStroke,
  SMOOTHING_META,
  StrokeSmoothing,
} from '../model/paintModels';
import { PaintStore } from '../state/usePaintStore';

interface BrushSettingsModalProps {
  store: PaintStore;
}

const WIDTH_PRESETS = [6, 20, 60, 150, 300];

function isPresetActive(a: PaintBrushDynamics, b: PaintBrushDynamics): boolean {
  const keys: Array<keyof PaintBrushDynamics> = [
    'stabilization',
    'flow',
    'adhesion',
    'hardness',
    'flexibility',
    'taperStart',
    'taperEnd',
  ];
  return keys.every((k) => Math.abs(a[k] - b[k]) < 0.02);
}

function buildPreviewPoints(flexibility: number): PaintPoint[] {
  const pts: PaintPoint[] = [];
  const count = 32;
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const x = 32 + t * 296;
    const y = 46 - Math.sin(t * Math.PI * 2) * 20;
    // Simulate expressive slow thick middle + nimble thin arcs
    const wave = 0.72 + 0.5 * Math.sin(t * Math.PI);
    const w = 1 + (wave - 1) * flexibility;
    pts.push({ x, y, pressure: 0.35 + 0.65 * Math.sin(t * Math.PI), w });
  }
  return pts;
}

interface DynamicsSliderRowProps {
  label: string;
  hint: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (val: number) => void;
}

const DynamicsSliderRow: React.FC<DynamicsSliderRowProps> = ({
  label,
  hint,
  value,
  min = 0,
  max = 100,
  onChange,
}) => {
  const pct = Math.round(value * 100);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="text-xs font-semibold text-slate-200">{label}</span>
          <span className="ml-1.5 text-[10px] text-slate-500">{hint}</span>
        </div>
        <span className="text-xs font-bold font-mono-tabular text-cyan-300 shrink-0">{pct}%</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={pct}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="w-full h-1.5 accent-cyan-400 cursor-pointer"
      />
    </div>
  );
};

export const BrushSettingsModal: React.FC<BrushSettingsModalProps> = ({ store }) => {
  const { state } = store;
  const brushMeta = BRUSH_META[state.activeBrush];
  const isPaintBrush = state.activeBrush === BrushType.PAINT_BRUSH;
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dyn = state.paintBrushDynamics;

  // Live S-curve stroke preview rendered with the actual Pro Paint Brush engine
  useEffect(() => {
    if (!isPaintBrush) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = 360;
    const h = 92;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.scale(dpr, dpr);
    const previewStroke: PaintStroke = {
      id: '__paint_preview__',
      brushType: BrushType.PAINT_BRUSH,
      color: state.currentColor,
      strokeWidth: Math.max(4, Math.min(34, state.strokeWidth * 0.55 + 6)),
      alpha: state.strokeAlpha,
      points: buildPreviewPoints(dyn.flexibility),
      drawBehind: false,
      shadow: null,
      startWidthScale: 1,
      endWidthScale: 1,
      gradient: state.activeGradient,
      paintDynamics: dyn,
    };
    renderSingleStroke(ctx, previewStroke, false, null, dpr);
    ctx.restore();
  }, [isPaintBrush, dyn, state.strokeWidth, state.strokeAlpha, state.currentColor, state.activeGradient]);

  // Pick a preview well background with clear contrast against the active ink color
  const previewBgClass =
    state.currentColor.toUpperCase() === '#000000' ||
    state.currentColor.toUpperCase() === '#0B132B' ||
    state.currentColor.toUpperCase() === '#18181B'
      ? 'bg-slate-100 border-white/20'
      : 'bg-[#0E1019] border-white/10';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => store.setModal('showBrushSettings', false)}
    >
      <div
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#161926] border border-white/10 shadow-2xl p-5 flex flex-col gap-4 max-h-[90vh] overflow-y-auto studio-scroll"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white leading-tight truncate">{brushMeta.title}</h2>
              <p className="text-xs text-slate-400 leading-snug">{brushMeta.description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => store.setModal('showBrushSettings', false)}
            className="p-2 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Brush Preview Well */}
        {isPaintBrush ? (
          <div className={`h-[92px] rounded-xl border flex items-center justify-center overflow-hidden ${previewBgClass}`}>
            <canvas ref={previewCanvasRef} className="w-full h-full object-contain" />
          </div>
        ) : (
          <div className="h-16 rounded-xl bg-[#0E1019] border border-white/10 flex items-center justify-center overflow-hidden">
            <div
              className="rounded-full transition-all"
              style={{
                width: Math.max(4, Math.min(54, state.strokeWidth * 0.4)),
                height: Math.max(4, Math.min(54, state.strokeWidth * 0.4)),
                backgroundColor:
                  state.activeBrush === BrushType.ERASER ? '#E2E8F0' : state.currentColor,
                opacity: state.strokeAlpha,
                boxShadow:
                  state.activeBrush === BrushType.NEON
                    ? `0 0 16px ${state.currentColor}`
                    : undefined,
              }}
            />
          </div>
        )}

        {/* Pro Paint Brush Presets */}
        {isPaintBrush && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Brush Feel Presets
              </span>
              <button
                type="button"
                onClick={() => store.applyPaintBrushPreset(DEFAULT_PAINT_BRUSH_DYNAMICS)}
                className="flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-cyan-300 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {PAINT_BRUSH_PRESETS.map((preset) => {
                const active = isPresetActive(dyn, preset.dynamics);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => store.applyPaintBrushPreset(preset.dynamics)}
                    className={`px-2 py-2 rounded-xl border text-center text-[11px] font-bold transition-colors leading-tight ${
                      active
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                        : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Stroke Width 1-300px */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Stroke Width
            </span>
            <span className="text-sm font-bold font-mono-tabular text-cyan-300">
              {Math.round(state.strokeWidth)} px
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => store.setStrokeWidth(state.strokeWidth - 4)}
              className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={1}
              max={300}
              value={Math.round(state.strokeWidth)}
              onChange={(e) => store.setStrokeWidth(Number(e.target.value))}
              className="flex-1 accent-cyan-400"
            />
            <button
              type="button"
              onClick={() => store.setStrokeWidth(state.strokeWidth + 4)}
              className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {WIDTH_PRESETS.map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => store.setStrokeWidth(sz)}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono-tabular font-semibold border transition-colors ${
                  Math.round(state.strokeWidth) === sz
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                {sz}px
              </button>
            ))}
          </div>
        </div>

        {/* Opacity */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Opacity
            </span>
            <span className="text-sm font-bold font-mono-tabular text-cyan-300">
              {Math.round(state.strokeAlpha * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={5}
            max={100}
            value={Math.round(state.strokeAlpha * 100)}
            onChange={(e) => store.setStrokeAlpha(Number(e.target.value) / 100)}
            className="w-full h-1.5 accent-cyan-400 cursor-pointer"
          />
        </div>

        {/* Pro Paint Brush Dynamics Panel */}
        {isPaintBrush ? (
          <div className="rounded-xl bg-[#10131F] border border-white/10 p-3.5 flex flex-col gap-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-300/90">
              Smoothness, Adhesion &amp; Flexibility
            </div>

            <DynamicsSliderRow
              label="StreamLine"
              hint="Instant 1:1 draw, smooth finish"
              value={dyn.stabilization}
              onChange={(v) => store.setPaintBrushDynamics({ stabilization: v })}
            />
            <DynamicsSliderRow
              label="Flexibility"
              hint="Speed & pressure thickness"
              value={dyn.flexibility}
              onChange={(v) => store.setPaintBrushDynamics({ flexibility: v })}
            />
            <DynamicsSliderRow
              label="Flow"
              hint="Paint density & layering"
              value={dyn.flow}
              min={15}
              onChange={(v) => store.setPaintBrushDynamics({ flow: v })}
            />
            <DynamicsSliderRow
              label="Adhesion"
              hint="Wet pigment center grip"
              value={dyn.adhesion}
              onChange={(v) => store.setPaintBrushDynamics({ adhesion: v })}
            />
            <DynamicsSliderRow
              label="Edge Hardness"
              hint="Velvet soft ↔ crisp vector"
              value={dyn.hardness}
              onChange={(v) => store.setPaintBrushDynamics({ hardness: v })}
            />

            <div className="grid grid-cols-2 gap-3 pt-1 border-t border-white/10">
              <DynamicsSliderRow
                label="Start Taper"
                hint=""
                value={dyn.taperStart}
                onChange={(v) => store.setPaintBrushDynamics({ taperStart: v })}
              />
              <DynamicsSliderRow
                label="End Taper"
                hint=""
                value={dyn.taperEnd}
                onChange={(v) => store.setPaintBrushDynamics({ taperEnd: v })}
              />
            </div>
          </div>
        ) : (
          /* Standard Stroke Stabilization for other brushes */
          brushMeta.supportsAutoSmooth && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Curve Stabilization
              </span>
              <div className="grid grid-cols-3 gap-2">
                {([StrokeSmoothing.RAW, StrokeSmoothing.SMOOTH, StrokeSmoothing.STEADY] as StrokeSmoothing[]).map(
                  (sm) => {
                    const meta = SMOOTHING_META[sm];
                    const active = state.strokeSmoothing === sm;
                    return (
                      <button
                        key={sm}
                        type="button"
                        onClick={() => store.setStrokeSmoothing(sm)}
                        className={`p-2 rounded-xl border text-left transition-colors ${
                          active
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                            : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <div className="text-xs font-bold">{meta.label}</div>
                        <div className="text-[10px] text-slate-400 leading-snug mt-0.5">
                          {meta.description}
                        </div>
                      </button>
                    );
                  }
                )}
              </div>
            </div>
          )
        )}

        {/* Fill Placement */}
        {state.activeBrush === BrushType.FILL_BRUSH && (
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Fill Placement Layer
            </span>
            <div className="grid grid-cols-2 gap-2">
              {([FillBrushPlacement.BEHIND, FillBrushPlacement.ABOVE] as FillBrushPlacement[]).map(
                (mode) => {
                  const active = state.fillBrushPlacement === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => store.setFillBrushPlacement(mode)}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        active
                          ? 'bg-indigo-500/20 border-indigo-400 text-indigo-100'
                          : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <div className="text-xs font-bold">{FILL_PLACEMENT_META[mode].label}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {FILL_PLACEMENT_META[mode].description}
                      </div>
                    </button>
                  );
                }
              )}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => store.setModal('showBrushSettings', false)}
          className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-sm font-bold transition-colors"
        >
          Done
        </button>
      </div>
    </div>
  );
};
