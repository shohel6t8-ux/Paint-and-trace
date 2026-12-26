import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Columns2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Loader2,
  PenTool,
  Palette,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  TracedColorInfo,
  TracedColorLayer,
  TracedPaletteResult,
  buildExactInkLayerFromImage,
  buildTracedVectorLayers,
  contoursToSvgPathD,
  loadImageFromFile,
  perceptualColorDistSq,
  quantizeImage,
  quantizeInkImage,
} from '../model/imageTracer';
import { getVirtualDimensions } from '../model/paintModels';
import { PaintStore } from '../state/usePaintStore';

interface ImageTraceModalProps {
  store: PaintStore;
}

type DetailLevel = 'low' | 'medium' | 'high' | 'native';
type PreviewMode = 'traced' | 'split' | 'original';
type TraceMode = 'color' | 'ink';

const DETAIL_DIM: Record<DetailLevel, number> = {
  low: 380,
  medium: 640,
  high: 1000,
  native: Infinity,
};

interface ColorTarget {
  r: number;
  g: number;
  b: number;
  overrideHex?: string;
}

interface SavedColorIntent {
  customized: boolean;
  kept: ColorTarget[];
  excluded: ColorTarget[];
}

export const ImageTraceModal: React.FC<ImageTraceModalProps> = ({ store }) => {
  const { state } = store;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const colorIntentRef = useRef<SavedColorIntent>({
    customized: false,
    kept: [],
    excluded: [],
  });

  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Trace settings (lossless high-res sub-pixel defaults + 100% Black Ink Lock ON)
  const [traceMode, setTraceMode] = useState<TraceMode>('color');
  const [lockBlackInk, setLockBlackInk] = useState<boolean>(true);
  const [inkThreshold, setInkThreshold] = useState<number>(155);
  const [maxColors, setMaxColors] = useState<number>(6);
  const [detailLevel, setDetailLevel] = useState<DetailLevel>('high');
  const [smoothness, setSmoothness] = useState<number>(42);
  const [minArea, setMinArea] = useState<number>(0);
  const [separateShapes, setSeparateShapes] = useState<boolean>(true);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('split');

  // Quantization result & color selection
  const [paletteResult, setPaletteResult] = useState<TracedPaletteResult | null>(null);
  const [selectedColorIds, setSelectedColorIds] = useState<Set<string>>(new Set());
  const [colorOverrides, setColorOverrides] = useState<Record<string, string>>({});
  const [inkColorOverride, setInkColorOverride] = useState<string>('#000000');

  const [virtualW, virtualH] = useMemo(
    () => getVirtualDimensions(state.canvasSize),
    [state.canvasSize]
  );

  // Cleanup blob preview URL on unmount / replace
  useEffect(() => {
    return () => {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    };
  }, [sourceUrl]);

  const handleFile = useCallback(async (file: File) => {
    const lower = file.name.toLowerCase();
    const validType =
      file.type === 'image/png' ||
      file.type === 'image/jpeg' ||
      file.type === 'image/webp' ||
      lower.endsWith('.png') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.webp');
    if (!validType) {
      setErrorMsg('Please upload a PNG, JPEG, or WebP image.');
      return;
    }

    setErrorMsg(null);
    setIsProcessing(true);
    try {
      const img = await loadImageFromFile(file);
      const nextUrl = URL.createObjectURL(file);
      setSourceUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      colorIntentRef.current = { customized: false, kept: [], excluded: [] };
      setSourceImg(img);
      setFileName(file.name);
      setColorOverrides({});
      setInkColorOverride('#000000');
    } catch (err) {
      setErrorMsg((err as Error)?.message || 'Failed to load image.');
    } finally {
      setIsProcessing(false);
    }
  }, []);

  // Re-quantize when image, traceMode, inkThreshold, maxColors, or detailLevel changes — preserving color selections!
  useEffect(() => {
    if (!sourceImg) {
      setPaletteResult(null);
      setSelectedColorIds(new Set());
      return;
    }
    setIsProcessing(true);
    const timer = window.setTimeout(() => {
      try {
        if (traceMode === 'ink') {
          const res = quantizeInkImage(sourceImg, DETAIL_DIM[detailLevel], inkThreshold);
          setPaletteResult(res);
          const inkIds = new Set(res.colors.map((c) => c.id));
          setSelectedColorIds(inkIds);
          setErrorMsg(null);
          return;
        }

        const res = quantizeImage(sourceImg, maxColors, DETAIL_DIM[detailLevel]);
        setPaletteResult(res);

        const intent = colorIntentRef.current;
        if (!intent.customized) {
          const nonBg = res.colors.filter((c) => !c.isLikelyBackground);
          const initialSelected =
            nonBg.length > 0 ? new Set(nonBg.map((c) => c.id)) : new Set(res.colors.map((c) => c.id));
          setSelectedColorIds(initialSelected);
          setColorOverrides({});
        } else if (intent.kept.length === 0) {
          setSelectedColorIds(new Set());
          setColorOverrides({});
        } else {
          const nextSelected = new Set<string>();
          const nextOverrides: Record<string, string> = {};

          for (const col of res.colors) {
            let bestKeptDist = Infinity;
            let bestKeptTarget: ColorTarget | null = null;
            for (const kt of intent.kept) {
              const d = perceptualColorDistSq(col.r, col.g, col.b, kt.r, kt.g, kt.b);
              if (d < bestKeptDist) {
                bestKeptDist = d;
                bestKeptTarget = kt;
              }
            }

            let bestExclDist = Infinity;
            for (const et of intent.excluded) {
              const d = perceptualColorDistSq(col.r, col.g, col.b, et.r, et.g, et.b);
              if (d < bestExclDist) {
                bestExclDist = d;
              }
            }

            const keepColor =
              intent.excluded.length === 0 ? true : bestKeptDist <= bestExclDist;
            if (keepColor) {
              nextSelected.add(col.id);
              if (bestKeptTarget?.overrideHex && bestKeptDist < 2800) {
                nextOverrides[col.id] = bestKeptTarget.overrideHex;
              }
            }
          }

          setSelectedColorIds(nextSelected);
          setColorOverrides(nextOverrides);
        }
        setErrorMsg(null);
      } catch (err) {
        setErrorMsg((err as Error)?.message || 'Image tracing failed.');
      } finally {
        setIsProcessing(false);
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [sourceImg, traceMode, inkThreshold, maxColors, detailLevel]);

  // Native 100% resolution zero-loss Black Ink layer (zero downscale, zero smoothing, zero speckle loss)
  const exactInkInfo = useMemo(() => {
    if (!sourceImg || !lockBlackInk) return null;
    try {
      const hex = traceMode === 'ink' ? inkColorOverride : '#000000';
      return buildExactInkLayerFromImage(sourceImg, virtualW, virtualH, inkThreshold, hex);
    } catch {
      return null;
    }
  }, [sourceImg, lockBlackInk, traceMode, inkColorOverride, virtualW, virtualH, inkThreshold]);

  // Build vector contour layers whenever selection / smoothness / minArea / threshold / ink lock changes
  const tracedLayers: TracedColorLayer[] = useMemo(() => {
    if (traceMode === 'ink' && lockBlackInk) {
      return exactInkInfo?.layer ? [exactInkInfo.layer] : [];
    }

    const baseLayers =
      paletteResult && selectedColorIds.size > 0
        ? buildTracedVectorLayers(
            paletteResult,
            selectedColorIds,
            virtualW,
            virtualH,
            smoothness,
            minArea,
            inkThreshold
          ).map((layer) => ({
            ...layer,
            color: {
              ...layer.color,
              hex:
                traceMode === 'ink'
                  ? inkColorOverride
                  : colorOverrides[layer.color.id] ?? layer.color.hex,
            },
          }))
        : [];

    if (traceMode === 'color' && lockBlackInk && exactInkInfo?.layer) {
      // Avoid duplicate near-black K-Means layer underneath the protected native black ink layer
      const nonBlackLayers = baseLayers.filter((l) => {
        const maxRgb = Math.max(l.color.r, l.color.g, l.color.b);
        return maxRgb >= 58;
      });
      return [...nonBlackLayers, exactInkInfo.layer];
    }

    return baseLayers;
  }, [
    paletteResult,
    selectedColorIds,
    virtualW,
    virtualH,
    smoothness,
    minArea,
    inkThreshold,
    traceMode,
    lockBlackInk,
    exactInkInfo,
    inkColorOverride,
    colorOverrides,
  ]);

  const totalContourCount = useMemo(
    () => tracedLayers.reduce((sum, l) => sum + l.paths.length, 0),
    [tracedLayers]
  );

  const totalShapeCount = useMemo(
    () => tracedLayers.reduce((sum, l) => sum + l.shapeGroups.length, 0),
    [tracedLayers]
  );

  const previewSvgPaths = useMemo(
    () =>
      tracedLayers.map((l) => ({
        id: l.color.id,
        hex: l.color.hex,
        d: contoursToSvgPathD(l.paths, Boolean(l.exactContours)),
      })),
    [tracedLayers]
  );

  const saveColorIntent = (
    colors: TracedColorInfo[],
    nextSelected: Set<string>,
    overrides: Record<string, string>
  ) => {
    const kept: ColorTarget[] = [];
    const excluded: ColorTarget[] = [];
    for (const c of colors) {
      if (nextSelected.has(c.id)) {
        kept.push({ r: c.r, g: c.g, b: c.b, overrideHex: overrides[c.id] });
      } else {
        excluded.push({ r: c.r, g: c.g, b: c.b });
      }
    }
    colorIntentRef.current = { customized: true, kept, excluded };
  };

  const toggleColor = (id: string) => {
    if (traceMode === 'ink') return;
    setSelectedColorIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      if (paletteResult) saveColorIntent(paletteResult.colors, next, colorOverrides);
      return next;
    });
  };

  const selectAllColors = () => {
    if (!paletteResult) return;
    const next = new Set(paletteResult.colors.map((c) => c.id));
    setSelectedColorIds(next);
    saveColorIntent(paletteResult.colors, next, colorOverrides);
  };

  const skipBackgroundColors = () => {
    if (!paletteResult) return;
    const nonBg = paletteResult.colors.filter((c) => !c.isLikelyBackground);
    const next = new Set((nonBg.length > 0 ? nonBg : paletteResult.colors).map((c) => c.id));
    setSelectedColorIds(next);
    saveColorIntent(paletteResult.colors, next, colorOverrides);
  };

  const clearAllColors = () => {
    const next = new Set<string>();
    setSelectedColorIds(next);
    if (paletteResult) saveColorIntent(paletteResult.colors, next, colorOverrides);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const handleExpand = () => {
    if (tracedLayers.length === 0) return;
    store.expandTracedVectors(tracedLayers, separateShapes);
  };

  return (
    <div
      className="fixed inset-0 z-50 w-full max-w-full overflow-hidden flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => store.setModal('showImageTraceModal', false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[100vw] sm:max-w-4xl min-w-0 max-h-[94dvh] rounded-t-2xl sm:rounded-2xl bg-[#161926] border border-white/10 shadow-2xl flex flex-col overflow-hidden"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = '';
          }}
        />

        {/* Modal Header */}
        <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 sm:py-3 border-b border-white/10 shrink-0 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-300 shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm sm:text-base font-bold text-white leading-tight truncate">
                Upload &amp; Image Trace
              </h2>
              <p className="text-[10px] sm:text-xs text-slate-400 truncate">
                Sub-pixel lossless vector tracing for PNG/JPEG
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {sourceImg && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 whitespace-nowrap"
                title="Change Image"
              >
                <Upload className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Change Image</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => store.setModal('showImageTraceModal', false)}
              className="p-1.5 sm:p-2 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden studio-scroll p-3 sm:p-4">
          {!sourceImg ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingOver(true);
              }}
              onDragLeave={() => setIsDraggingOver(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`flex flex-col items-center justify-center gap-3 py-12 sm:py-14 px-4 sm:px-6 rounded-2xl border-2 border-dashed cursor-pointer transition-colors ${
                isDraggingOver
                  ? 'border-sky-400 bg-sky-500/10'
                  : 'border-white/15 hover:border-sky-400/60 bg-[#0F121D]'
              }`}
            >
              <div className="w-14 h-14 rounded-2xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-300">
                {isProcessing ? (
                  <Loader2 className="w-7 h-7 animate-spin" />
                ) : (
                  <Upload className="w-7 h-7" />
                )}
              </div>
              <div className="text-center max-w-sm">
                <p className="text-sm sm:text-base font-bold text-white">
                  Drop PNG or JPEG here, or click to upload
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Trace exact colors or pure black ink outlines losslessly, then Expand to editable vector layers
                </p>
              </div>
              <span className="mt-1 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold">
                Choose PNG / JPEG
              </span>
              {errorMsg && (
                <p className="text-xs font-medium text-rose-300 mt-1">{errorMsg}</p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_310px] gap-3 sm:gap-4 min-w-0 max-w-full">
              {/* Left: Live Preview Pane */}
              <div className="flex flex-col gap-2.5 min-w-0 max-w-full">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0F121D] border border-white/10 w-fit max-w-full overflow-x-auto">
                    {(
                      [
                        { id: 'split', label: 'Split', longLabel: 'Side by Side', icon: Columns2 },
                        { id: 'traced', label: 'Vector', longLabel: 'Traced Vector', icon: Layers },
                        { id: 'original', label: 'Original', longLabel: 'Original', icon: ImageIcon },
                      ] as Array<{
                        id: PreviewMode;
                        label: string;
                        longLabel: string;
                        icon: React.ComponentType<{ className?: string }>;
                      }>
                    ).map((m) => {
                      const Icon = m.icon;
                      const active = previewMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setPreviewMode(m.id)}
                          className={`flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors shrink-0 ${
                            active
                              ? 'bg-sky-500 text-slate-950'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="sm:hidden">{m.label}</span>
                          <span className="hidden sm:inline">{m.longLabel}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-slate-400 font-mono-tabular min-w-0 flex-wrap">
                    <span className="truncate max-w-[110px] sm:max-w-[140px]" title={fileName}>
                      {fileName}
                    </span>
                    <span>•</span>
                    <span>
                      {selectedColorIds.size}/{paletteResult?.colors.length ?? 0} colors
                    </span>
                    <span>•</span>
                    <span>{totalContourCount} paths</span>
                    {lockBlackInk && exactInkInfo ? (
                      <>
                        <span>•</span>
                        <span className="text-emerald-300 font-semibold">
                          Ink 100% ({exactInkInfo.width}×{exactInkInfo.height})
                        </span>
                      </>
                    ) : paletteResult ? (
                      <>
                        <span>•</span>
                        <span>
                          {paletteResult.width}×{paletteResult.height}
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>

                {/* Preview Canvas Grid */}
                <div
                  className={`relative grid gap-2 min-w-0 ${
                    previewMode === 'split'
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : 'grid-cols-1'
                  }`}
                >
                  {(previewMode === 'original' || previewMode === 'split') && (
                    <div
                      className="relative min-w-0 min-h-[200px] sm:min-h-[300px] rounded-xl border border-white/10 overflow-hidden flex items-center justify-center p-2 bg-[#E5E7EB]"
                      style={{
                        backgroundImage:
                          'linear-gradient(45deg, #CBD5E1 25%, transparent 25%), linear-gradient(-45deg, #CBD5E1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #CBD5E1 75%), linear-gradient(-45deg, transparent 75%, #CBD5E1 75%)',
                        backgroundSize: '18px 18px',
                        backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0px',
                      }}
                    >
                      <span className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded bg-slate-950/75 text-[10px] font-bold text-slate-200 uppercase tracking-wide">
                        Original
                      </span>
                      {sourceUrl && (
                        <img
                          src={sourceUrl}
                          alt={fileName}
                          className="max-w-full max-h-[260px] sm:max-h-[320px] object-contain"
                        />
                      )}
                    </div>
                  )}

                  {(previewMode === 'traced' || previewMode === 'split') && (
                    <div
                      className="relative min-w-0 min-h-[200px] sm:min-h-[300px] rounded-xl border border-sky-400/35 overflow-hidden flex items-center justify-center p-2 bg-[#E5E7EB]"
                      style={{
                        backgroundImage:
                          'linear-gradient(45deg, #CBD5E1 25%, transparent 25%), linear-gradient(-45deg, #CBD5E1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #CBD5E1 75%), linear-gradient(-45deg, transparent 75%, #CBD5E1 75%)',
                        backgroundSize: '18px 18px',
                        backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0px',
                      }}
                    >
                      <span className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded bg-sky-600/90 text-[10px] font-bold text-white uppercase tracking-wide">
                        Traced Vector
                      </span>

                      {isProcessing && (
                        <div className="absolute inset-0 z-20 bg-slate-950/55 backdrop-blur-[1px] flex items-center justify-center gap-2 text-xs font-semibold text-sky-200">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Tracing...
                        </div>
                      )}

                      {previewSvgPaths.length > 0 ? (
                        <svg
                          viewBox={`0 0 ${virtualW} ${virtualH}`}
                          className="w-full h-full max-h-[260px] sm:max-h-[320px]"
                          preserveAspectRatio="xMidYMid meet"
                          shapeRendering="geometricPrecision"
                        >
                          {previewSvgPaths.map((p) => (
                            <path key={p.id} d={p.d} fill={p.hex} fillRule="evenodd" />
                          ))}
                        </svg>
                      ) : (
                        <div className="text-center px-4 text-xs font-semibold text-slate-700">
                          No colors selected — pick a color or adjust threshold
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {errorMsg && (
                  <p className="text-xs font-medium text-rose-300">{errorMsg}</p>
                )}
              </div>

              {/* Right: Trace Mode, Color Picker & Precision Controls */}
              <div className="flex flex-col gap-3 min-w-0 max-w-full">
                {/* Trace Mode Switch */}
                <div className="rounded-xl bg-[#0F121D] border border-white/10 p-2 grid grid-cols-2 gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setTraceMode('color')}
                    className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg border text-[11px] font-bold transition-colors ${
                      traceMode === 'color'
                        ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'
                    }`}
                  >
                    <Palette className="w-3.5 h-3.5 shrink-0" />
                    Color Trace
                  </button>
                  <button
                    type="button"
                    onClick={() => setTraceMode('ink')}
                    className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg border text-[11px] font-bold transition-colors ${
                      traceMode === 'ink'
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5 shrink-0" />
                    Pure Ink (B&amp;W)
                  </button>
                </div>

                {/* 100% Zero-Loss Black Ink Lock */}
                <div
                  className={`rounded-xl border p-2.5 flex flex-col gap-2 min-w-0 transition-colors ${
                    lockBlackInk
                      ? 'bg-emerald-950/35 border-emerald-400/50'
                      : 'bg-[#0F121D] border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <ShieldCheck
                        className={`w-4 h-4 shrink-0 ${
                          lockBlackInk ? 'text-emerald-300' : 'text-slate-400'
                        }`}
                      />
                      <span className="text-xs font-bold text-white truncate">
                        100% Black Ink Lock
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLockBlackInk((v) => !v)}
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase whitespace-nowrap shrink-0 transition-colors ${
                        lockBlackInk
                          ? 'bg-emerald-400 border-emerald-300 text-slate-950'
                          : 'bg-white/5 border-white/15 text-slate-400 hover:text-white'
                      }`}
                    >
                      {lockBlackInk ? 'ON • 0 Loss' : 'Off'}
                    </button>
                  </div>

                  {lockBlackInk && (
                    <>
                      <label className="flex flex-col gap-1">
                        <div className="flex justify-between text-[10px] font-semibold text-emerald-100/90">
                          <span>Ink Darkness Cutoff</span>
                          <span className="font-mono-tabular text-emerald-300">{inkThreshold}</span>
                        </div>
                        <input
                          type="range"
                          min={40}
                          max={235}
                          value={inkThreshold}
                          onChange={(e) => setInkThreshold(Number(e.target.value))}
                          className="w-full accent-emerald-400"
                        />
                      </label>
                      <p className="text-[10px] text-emerald-200/80 leading-snug">
                        Native resolution • 0 smoothing • 0 simplification • keeps every single black pixel, dot, hairline &amp; sharp corner 100% intact on top.
                      </p>
                    </>
                  )}
                </div>

                {/* Color Selection List / Pure Ink Color */}
                {traceMode === 'ink' ? (
                  <div className="rounded-xl bg-[#0F121D] border border-white/10 p-3 flex flex-col gap-2.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">Ink Outline Color</span>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <span className="text-[11px] font-mono-tabular text-slate-300">
                          {inkColorOverride}
                        </span>
                        <span
                          className="relative w-7 h-7 rounded-md border border-white/25 overflow-hidden shadow-inner"
                          style={{ backgroundColor: inkColorOverride }}
                        >
                          <input
                            type="color"
                            value={inkColorOverride}
                            onChange={(e) => setInkColorOverride(e.target.value.toUpperCase())}
                            className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                          />
                        </span>
                      </label>
                    </div>

                    {!lockBlackInk && (
                      <label className="flex flex-col gap-1">
                        <div className="flex justify-between text-[11px] font-semibold text-slate-300">
                          <span>Ink Threshold</span>
                          <span className="font-mono-tabular text-emerald-300">{inkThreshold}</span>
                        </div>
                        <input
                          type="range"
                          min={30}
                          max={235}
                          value={inkThreshold}
                          onChange={(e) => setInkThreshold(Number(e.target.value))}
                          className="w-full accent-emerald-400"
                        />
                      </label>
                    )}
                    <p className="text-[10px] text-slate-400 leading-snug">
                      Extracts every dark line, star, dot, and curve losslessly while ignoring bright colored fills like red, pink, yellow, or white.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl bg-[#0F121D] border border-white/10 p-3 flex flex-col gap-2.5 min-w-0">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold text-white">
                        Select Colors to Keep
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={selectAllColors}
                          className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] font-semibold text-slate-300"
                        >
                          All
                        </button>
                        <button
                          type="button"
                          onClick={skipBackgroundColors}
                          className="px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-[10px] font-semibold text-sky-200 whitespace-nowrap"
                        >
                          Skip BG
                        </button>
                        <button
                          type="button"
                          onClick={clearAllColors}
                          className="px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[10px] font-semibold text-slate-400"
                        >
                          None
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5 max-h-[190px] overflow-y-auto studio-scroll pr-1 min-w-0">
                      {paletteResult?.colors.map((c) => {
                        const kept = selectedColorIds.has(c.id);
                        const displayHex = colorOverrides[c.id] ?? c.hex;
                        return (
                          <div
                            key={c.id}
                            onClick={() => toggleColor(c.id)}
                            className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border cursor-pointer transition-colors min-w-0 ${
                              kept
                                ? 'bg-sky-500/15 border-sky-400/45 text-white'
                                : 'bg-white/[0.02] border-white/5 text-slate-400 hover:bg-white/[0.05]'
                            }`}
                          >
                            <div
                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                kept
                                  ? 'bg-sky-400 border-sky-300 text-slate-950'
                                  : 'bg-transparent border-white/25'
                              }`}
                            >
                              {kept && <Check className="w-3 h-3 stroke-[3]" />}
                            </div>

                            <label
                              onClick={(e) => e.stopPropagation()}
                              title="Change output color"
                              className="relative w-6 h-6 rounded-md border border-white/25 shrink-0 cursor-pointer overflow-hidden shadow-inner"
                              style={{ backgroundColor: displayHex }}
                            >
                              <input
                                type="color"
                                value={displayHex}
                                onChange={(e) => {
                                  const hexVal = e.target.value.toUpperCase();
                                  setColorOverrides((prev) => {
                                    const nextOverrides = { ...prev, [c.id]: hexVal };
                                    if (paletteResult) {
                                      saveColorIntent(
                                        paletteResult.colors,
                                        selectedColorIds,
                                        nextOverrides
                                      );
                                    }
                                    return nextOverrides;
                                  });
                                }}
                                className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                              />
                            </label>

                            <div className="flex flex-col min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[11px] font-mono-tabular font-semibold truncate">
                                  {displayHex}
                                </span>
                                {c.isLikelyBackground && (
                                  <span className="px-1 py-px rounded bg-amber-500/20 text-amber-200 text-[9px] font-bold uppercase shrink-0">
                                    BG
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] font-mono-tabular text-slate-400">
                                {c.percent < 0.1 ? '<0.1%' : `${c.percent.toFixed(1)}%`}
                              </span>
                            </div>

                            {kept ? (
                              <Eye className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Trace Settings */}
                <div className="rounded-xl bg-[#0F121D] border border-white/10 p-3 flex flex-col gap-2.5 min-w-0">
                  {traceMode === 'color' && (
                    <label className="flex flex-col gap-1">
                      <div className="flex justify-between text-[11px] font-semibold text-slate-300">
                        <span>Max Colors</span>
                        <span className="font-mono-tabular text-sky-300">{maxColors}</span>
                      </div>
                      <input
                        type="range"
                        min={2}
                        max={12}
                        value={maxColors}
                        onChange={(e) => setMaxColors(Number(e.target.value))}
                        className="w-full accent-sky-400"
                      />
                    </label>
                  )}

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
                      <span>{traceMode === 'color' && lockBlackInk ? 'Color Detail' : 'Trace Detail'}</span>
                      {traceMode === 'ink' && lockBlackInk && (
                        <span className="text-[10px] font-bold text-emerald-300">LOCKED 100%</span>
                      )}
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {(['low', 'medium', 'high', 'native'] as DetailLevel[]).map((lvl) => {
                        const disabled = traceMode === 'ink' && lockBlackInk;
                        return (
                          <button
                            key={lvl}
                            type="button"
                            disabled={disabled}
                            onClick={() => setDetailLevel(lvl)}
                            className={`py-1 rounded-lg border text-[10px] font-semibold capitalize transition-colors disabled:opacity-45 ${
                              (disabled && lvl === 'native') || (!disabled && detailLevel === lvl)
                                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                                : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'
                            }`}
                          >
                            {lvl === 'native' ? '100%' : lvl}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <label className={`flex flex-col gap-1 ${traceMode === 'ink' && lockBlackInk ? 'opacity-45 pointer-events-none' : ''}`}>
                    <div className="flex justify-between text-[11px] font-semibold text-slate-300">
                      <span>Lossless Smoothness</span>
                      <span className="font-mono-tabular text-sky-300">
                        {traceMode === 'ink' && lockBlackInk ? '0% (Locked)' : `${smoothness}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={traceMode === 'ink' && lockBlackInk ? 0 : smoothness}
                      disabled={traceMode === 'ink' && lockBlackInk}
                      onChange={(e) => setSmoothness(Number(e.target.value))}
                      className="w-full accent-sky-400"
                    />
                  </label>

                  <label className={`flex flex-col gap-1 ${traceMode === 'ink' && lockBlackInk ? 'opacity-45 pointer-events-none' : ''}`}>
                    <div className="flex justify-between text-[11px] font-semibold text-slate-300">
                      <span>Filter Speckles</span>
                      <span className="font-mono-tabular text-sky-300">
                        {traceMode === 'ink' && lockBlackInk || minArea === 0 ? 'Off' : `${minArea} px`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={25}
                      step={0.5}
                      value={traceMode === 'ink' && lockBlackInk ? 0 : minArea}
                      disabled={traceMode === 'ink' && lockBlackInk}
                      onChange={(e) => setMinArea(Number(e.target.value))}
                      className="w-full accent-sky-400"
                    />
                  </label>

                  <div className="flex flex-col gap-1 pt-1 border-t border-white/10">
                    <span className="text-[11px] font-semibold text-slate-300">Expand As</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSeparateShapes(false)}
                        className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold transition-colors ${
                          !separateShapes
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'
                        }`}
                      >
                        By Color ({tracedLayers.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSeparateShapes(true)}
                        className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold transition-colors ${
                          separateShapes
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'
                        }`}
                      >
                        Each Shape ({totalShapeCount})
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 sm:py-3 border-t border-white/10 bg-[#121520] shrink-0 min-w-0">
          <button
            type="button"
            onClick={() => store.setModal('showImageTraceModal', false)}
            className="px-3.5 sm:px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={tracedLayers.length === 0 || isProcessing}
            onClick={handleExpand}
            className="flex items-center gap-1.5 px-4 sm:px-5 py-2 sm:py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs sm:text-sm font-bold shadow-lg shadow-emerald-500/20 transition-colors whitespace-nowrap"
          >
            <Layers className="w-4 h-4 shrink-0" />
            Expand to Canvas
          </button>
        </div>
      </div>
    </div>
  );
};
