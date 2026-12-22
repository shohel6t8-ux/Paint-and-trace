import React, { useMemo } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import { ShapeSuggestion } from '../model/shapeDetector';

interface ShapeSuggestionPopupProps {
  suggestion: ShapeSuggestion;
  onConfirm: () => void;
  onDismiss: () => void;
}

export const ShapeSuggestionPopup: React.FC<ShapeSuggestionPopupProps> = ({
  suggestion,
  onConfirm,
  onDismiss,
}) => {
  const miniPath = useMemo(() => {
    const pts = suggestion.suggestedPoints;
    if (pts.length < 2) return '';
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    const pad = 4;
    const size = 28 - pad * 2;
    const scale = Math.min(size / w, size / h);
    const offX = (28 - w * scale) * 0.5;
    const offY = (28 - h * scale) * 0.5;
    return pts
      .map(
        (p, idx) =>
          `${idx === 0 ? 'M' : 'L'} ${(offX + (p.x - minX) * scale).toFixed(1)} ${(offY + (p.y - minY) * scale).toFixed(1)}`
      )
      .join(' ');
  }, [suggestion.suggestedPoints]);

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#181B29]/95 border border-cyan-500/45 shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur-md max-w-[94vw]"
    >
      <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center shrink-0">
        {miniPath ? (
          <svg width={28} height={28} viewBox="0 0 28 28">
            <path
              d={miniPath}
              fill="none"
              stroke="#22D3EE"
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <Sparkles className="w-4 h-4 text-cyan-300" />
        )}
      </div>

      <div className="flex flex-col min-w-0 pr-1">
        <span className="text-[11px] font-medium text-slate-400 leading-tight whitespace-nowrap">
          Snap to shape
        </span>
        <span className="text-xs font-bold text-slate-100 leading-tight whitespace-nowrap">
          {suggestion.shapeType.label}
        </span>
      </div>

      <button
        type="button"
        onClick={onDismiss}
        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
      >
        <X className="w-3.5 h-3.5" />
        Cancel
      </button>

      <button
        type="button"
        onClick={onConfirm}
        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
      >
        <Check className="w-3.5 h-3.5" />
        OK
      </button>
    </div>
  );
};
