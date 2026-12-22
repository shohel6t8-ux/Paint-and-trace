import React, { useState } from 'react';
import { Bold, Check, Italic, Type, X } from 'lucide-react';
import { PALETTE_COLORS } from '../model/paintModels';
import { PaintStore } from '../state/usePaintStore';

interface TextEditorModalProps {
  store: PaintStore;
}

const BADGE_BG_OPTIONS: Array<{ label: string; value: string | null }> = [
  { label: 'None', value: null },
  { label: 'Dark Pill', value: '#0F172A' },
  { label: 'Light Pill', value: '#FFFFFF' },
  { label: 'Cyan Pill', value: '#0891B2' },
  { label: 'Amber Pill', value: '#D97706' },
];

export const TextEditorModal: React.FC<TextEditorModalProps> = ({ store }) => {
  const editing = store.state.editingTextElement;
  const [text, setText] = useState<string>(editing?.text ?? '');
  const [fontSize, setFontSize] = useState<number>(editing?.fontSize ?? 72);
  const [color, setColor] = useState<string>(editing?.color ?? store.state.currentColor);
  const [backgroundColor, setBackgroundColor] = useState<string | null>(
    editing?.backgroundColor ?? null
  );
  const [isBold, setIsBold] = useState<boolean>(editing?.isBold ?? true);
  const [isItalic, setIsItalic] = useState<boolean>(editing?.isItalic ?? false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    store.saveTextElement({
      text,
      fontSize,
      color,
      backgroundColor,
      isBold,
      isItalic,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
      onClick={() => store.setModal('showTextEditor', false)}
    >
      <form
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#161926] border border-white/10 shadow-2xl p-5 flex flex-col gap-4 max-h-[90vh] overflow-y-auto studio-scroll"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
              <Type className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white leading-tight">
                {editing ? 'Edit Text Layer' : 'Add Text Layer'}
              </h2>
              <p className="text-xs text-slate-400">Style typography and place onto artboard</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => store.setModal('showTextEditor', false)}
            className="p-2 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Preview */}
        <div className="min-h-[72px] rounded-xl bg-[#0E1019] border border-white/10 flex items-center justify-center p-3 overflow-hidden">
          <span
            className="transition-all break-words text-center"
            style={{
              color,
              fontSize: `${Math.max(16, Math.min(36, fontSize * 0.38))}px`,
              fontWeight: isBold ? 700 : 400,
              fontStyle: isItalic ? 'italic' : 'normal',
              backgroundColor: backgroundColor ?? undefined,
              padding: backgroundColor ? '4px 12px' : undefined,
              borderRadius: backgroundColor ? '10px' : undefined,
            }}
          >
            {text.trim() || 'Preview Text'}
          </span>
        </div>

        <input
          type="text"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type your headline or label..."
          className="w-full px-3.5 py-2.5 rounded-xl bg-[#0E1019] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
        />

        {/* Style & Font Size */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsBold((b) => !b)}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-bold ${
              isBold
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'bg-white/5 border-white/10 text-slate-300'
            }`}
          >
            <Bold className="w-3.5 h-3.5" />
            Bold
          </button>
          <button
            type="button"
            onClick={() => setIsItalic((i) => !i)}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-bold ${
              isItalic
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'bg-white/5 border-white/10 text-slate-300'
            }`}
          >
            <Italic className="w-3.5 h-3.5" />
            Italic
          </button>

          <div className="flex-1 flex items-center gap-2 ml-2">
            <input
              type="range"
              min={24}
              max={160}
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
              className="flex-1 accent-cyan-400"
            />
            <span className="text-xs font-mono-tabular text-cyan-200 w-11 text-right">
              {fontSize}px
            </span>
          </div>
        </div>

        {/* Badge Pill */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Badge Backdrop
          </span>
          <div className="flex flex-wrap gap-1.5">
            {BADGE_BG_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setBackgroundColor(opt.value)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                  backgroundColor === opt.value
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                    : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Text Color Swatches */}
        <div className="flex flex-wrap gap-2">
          {PALETTE_COLORS.map((hex) => (
            <button
              key={hex}
              type="button"
              onClick={() => setColor(hex)}
              className={`w-7 h-7 rounded-lg border transition-transform hover:scale-110 ${
                color.toUpperCase() === hex ? 'border-cyan-400 scale-110' : 'border-white/25'
              }`}
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>

        <button
          type="submit"
          disabled={!text.trim()}
          className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 text-sm font-bold flex items-center justify-center gap-1.5 transition-colors"
        >
          <Check className="w-4 h-4" />
          {editing ? 'Update Text Layer' : 'Add to Canvas'}
        </button>
      </form>
    </div>
  );
};
