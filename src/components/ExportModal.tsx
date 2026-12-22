import React, { useMemo, useState } from 'react';
import { Archive, Download, Loader2, Share2, X } from 'lucide-react';
import {
  EXPORT_RESOLUTION_META,
  ExportBackgroundMode,
  ExportColorMode,
  ExportConfig,
  ExportFormat,
  ExportResolution,
  getExportDimensions,
} from '../model/paintModels';
import { PaintStore } from '../state/usePaintStore';

interface ExportModalProps {
  store: PaintStore;
}

const DPI_PRESETS = [72, 150, 300, 600];

export const ExportModal: React.FC<ExportModalProps> = ({ store }) => {
  const { state } = store;
  const [format, setFormat] = useState<ExportFormat>(ExportFormat.PNG);
  const [resolution, setResolution] = useState<ExportResolution>(ExportResolution.ORIGINAL);
  const [colorMode, setColorMode] = useState<ExportColorMode>(ExportColorMode.SRGB);
  const [dpi, setDpi] = useState<number>(300);
  const [customDpi, setCustomDpi] = useState<string>('300');
  const [backgroundMode, setBackgroundMode] = useState<ExportBackgroundMode>(
    ExportBackgroundMode.TRANSPARENT
  );
  const [compressToZip, setCompressToZip] = useState<boolean>(false);
  const [includeRef, setIncludeRef] = useState<boolean>(false);

  const [targetW, targetH] = useMemo(
    () => getExportDimensions(state.canvasSize, resolution),
    [state.canvasSize, resolution]
  );

  const handleSelectFormat = (nextFormat: ExportFormat) => {
    setFormat(nextFormat);
    if (nextFormat === ExportFormat.PNG) {
      setBackgroundMode(ExportBackgroundMode.TRANSPARENT);
    } else if (nextFormat === ExportFormat.JPEG) {
      setBackgroundMode(ExportBackgroundMode.ARTBOARD_COLOR);
    } else if (nextFormat === ExportFormat.SVG) {
      setBackgroundMode(
        state.artboardBackground.isTransparent
          ? ExportBackgroundMode.TRANSPARENT
          : ExportBackgroundMode.ARTBOARD_COLOR
      );
    }
  };

  const effectiveBackgroundMode =
    format === ExportFormat.JPEG ? ExportBackgroundMode.ARTBOARD_COLOR : backgroundMode;

  const buildConfig = (): ExportConfig => ({
    format,
    resolution,
    backgroundMode: effectiveBackgroundMode,
    includeReferenceLayer: includeRef && Boolean(state.referenceLayer),
    colorMode,
    dpi: Math.max(72, Math.min(2400, dpi)),
    compressToZip: format === ExportFormat.ALL_ZIP ? true : compressToZip,
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => !state.isExporting && store.setModal('showExportDialog', false)}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-[#161926] border border-white/10 shadow-2xl p-5 flex flex-col gap-4 max-h-[92vh] overflow-y-auto studio-scroll"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
              <Download className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">Export Artwork</h2>
              <p className="text-xs text-slate-400">Ultra-HD raster, crisp SVG vectors &amp; print DPI headers</p>
            </div>
          </div>
          <button
            type="button"
            disabled={state.isExporting}
            onClick={() => store.setModal('showExportDialog', false)}
            className="p-2 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* File Format */}
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Export Format
          </span>
          <div className="grid grid-cols-4 gap-2">
            {(
              [
                { id: ExportFormat.PNG, label: 'PNG', sub: 'Lossless' },
                { id: ExportFormat.JPEG, label: 'JPEG', sub: 'High-Q' },
                { id: ExportFormat.SVG, label: 'SVG', sub: 'Vector' },
                { id: ExportFormat.ALL_ZIP, label: 'All ZIP', sub: 'PNG+JPG+SVG' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectFormat(item.id)}
                className={`p-2 rounded-xl border text-center transition-colors ${
                  format === item.id
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                    : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                <div className="text-xs font-bold">{item.label}</div>
                <div className="text-[10px] text-slate-400">{item.sub}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Resolution */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Resolution
            </span>
            <span className="text-xs font-mono-tabular font-bold text-cyan-300">
              {targetW} × {targetH} px
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                ExportResolution.ORIGINAL,
                ExportResolution.STANDARD,
                ExportResolution.FOUR_K,
                ExportResolution.EIGHT_K,
              ] as ExportResolution[]
            ).map((res) => {
              const meta = EXPORT_RESOLUTION_META[res];
              const active = resolution === res;
              return (
                <button
                  key={res}
                  type="button"
                  onClick={() => setResolution(res)}
                  className={`p-2 rounded-xl border text-left transition-colors ${
                    active
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-100'
                      : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <div className="text-xs font-bold">{meta.shortLabel}</div>
                  <div className="text-[10px] text-slate-400 truncate">{meta.label}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Print DPI & Color Profile */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Print DPI
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {DPI_PRESETS.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setDpi(val);
                    setCustomDpi(String(val));
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono-tabular font-semibold border ${
                    dpi === val
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-white/5 border-white/10 text-slate-300'
                  }`}
                >
                  {val}
                </button>
              ))}
              <input
                type="number"
                min={72}
                max={2400}
                value={customDpi}
                onChange={(e) => {
                  setCustomDpi(e.target.value);
                  const n = parseInt(e.target.value, 10);
                  if (!Number.isNaN(n)) setDpi(Math.max(72, Math.min(2400, n)));
                }}
                className="w-16 px-2 py-1 rounded-lg bg-[#0E1019] border border-white/15 text-xs font-mono-tabular text-white"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Color Mode &amp; Background
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[ExportColorMode.SRGB, ExportColorMode.RGB].map((cm) => (
                <button
                  key={cm}
                  type="button"
                  onClick={() => setColorMode(cm)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                    colorMode === cm
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-white/5 border-white/10 text-slate-300'
                  }`}
                >
                  {cm}
                </button>
              ))}

              <button
                type="button"
                disabled={format === ExportFormat.JPEG}
                onClick={() =>
                  setBackgroundMode((prev) =>
                    prev === ExportBackgroundMode.TRANSPARENT
                      ? ExportBackgroundMode.ARTBOARD_COLOR
                      : ExportBackgroundMode.TRANSPARENT
                  )
                }
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                  format === ExportFormat.JPEG
                    ? 'opacity-40 cursor-not-allowed bg-white/5 border-white/10 text-slate-500'
                    : effectiveBackgroundMode === ExportBackgroundMode.TRANSPARENT
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                {effectiveBackgroundMode === ExportBackgroundMode.TRANSPARENT
                  ? 'Transparent BG'
                  : 'Artboard BG'}
              </button>
            </div>
          </div>
        </div>

        {/* ZIP Compression & Reference Layer Options */}
        <div className="flex flex-col gap-2">
          {format !== ExportFormat.ALL_ZIP && (
            <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#0E1019] border border-white/10 cursor-pointer">
              <div className="flex items-center gap-2">
                <Archive className="w-4 h-4 text-amber-300" />
                <span className="text-xs font-semibold text-slate-200">
                  Export Compress (ZIP)
                </span>
              </div>
              <input
                type="checkbox"
                checked={compressToZip}
                onChange={(e) => setCompressToZip(e.target.checked)}
                className="accent-cyan-400 w-4 h-4"
              />
            </label>
          )}

          {state.referenceLayer && (
            <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#0E1019] border border-white/10 cursor-pointer">
              <span className="text-xs font-semibold text-slate-200">
                Include Reference Photo in Export
              </span>
              <input
                type="checkbox"
                checked={includeRef}
                onChange={(e) => setIncludeRef(e.target.checked)}
                className="accent-violet-400 w-4 h-4"
              />
            </label>
          )}
        </div>

        {/* Summary Strip */}
        <div className="px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs font-mono-tabular text-slate-300 flex items-center justify-between gap-2">
          <span className="truncate">
            {format === ExportFormat.ALL_ZIP
              ? 'ZIP: PNG (Transparent) + JPG (BG) + SVG'
              : compressToZip
                ? `${format} in ZIP (${effectiveBackgroundMode === ExportBackgroundMode.TRANSPARENT ? 'Transparent' : 'With BG'})`
                : `${format} (${effectiveBackgroundMode === ExportBackgroundMode.TRANSPARENT ? 'Transparent' : 'With BG'})`}
          </span>
          <span className="shrink-0">
            {targetW}×{targetH} • {dpi} DPI • {colorMode}
          </span>
        </div>

        {/* Save & Share Actions */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={state.isExporting}
            onClick={() => store.performExport(buildConfig(), false)}
            className="py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-sm font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            {state.isExporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            Save Artwork
          </button>

          <button
            type="button"
            disabled={state.isExporting}
            onClick={() => store.performExport(buildConfig(), true)}
            className="py-2.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 disabled:opacity-50 border border-cyan-400/50 text-cyan-100 text-sm font-bold flex items-center justify-center gap-1.5 transition-colors"
          >
            <Share2 className="w-4 h-4" />
            Share
          </button>
        </div>
      </div>
    </div>
  );
};
