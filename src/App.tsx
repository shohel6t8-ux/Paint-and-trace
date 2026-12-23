import { useState } from 'react';
import {
  Bookmark,
  CheckSquare,
  Compass,
  Download,
  Hand,
  ImagePlus,
  MousePointer2,
  Paintbrush,
  Pencil,
  Redo2,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ArtboardSettingsModal } from './components/ArtboardSettingsModal';
import { BrushPickerBar } from './components/BrushPickerBar';
import { BrushSettingsModal } from './components/BrushSettingsModal';
import { BrushSizeBar } from './components/BrushSizeBar';
import { CanvasView } from './components/CanvasView';
import { ColorPickerModal } from './components/ColorPickerModal';
import { CustomBrushModal } from './components/CustomBrushModal';
import { ElementTransformBar } from './components/ElementTransformBar';
import { ElementsLibraryModal } from './components/ElementsLibraryModal';
import { ExportModal } from './components/ExportModal';
import { ImageTraceModal } from './components/ImageTraceModal';
import { QuickPaletteRow } from './components/QuickPaletteRow';
import { ReferenceLayerModal } from './components/ReferenceLayerModal';
import { SaveElementModal } from './components/SaveElementModal';
import { ShapeSuggestionPopup } from './components/ShapeSuggestionPopup';
import { TextEditorModal } from './components/TextEditorModal';
import { getCanvasSizeLabel } from './model/paintModels';
import { usePaintStore } from './state/usePaintStore';

export default function App() {
  const store = usePaintStore();
  const { state } = store;
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const hasContent = state.strokes.length > 0 || state.textElements.length > 0;

  return (
    <div className="h-[100dvh] w-screen flex flex-col bg-[#0D0E15] text-slate-100 overflow-hidden select-none">
      {/* Studio Header */}
      <header className="flex items-center justify-between gap-2 px-3 py-2 bg-[#141724] border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-400 via-sky-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-cyan-500/20 shrink-0">
            <Paintbrush className="w-4 h-4 text-slate-950 stroke-[2.4]" />
          </div>
          <div className="flex flex-col min-w-0">
            <h1 className="text-sm sm:text-base font-bold tracking-tight text-white leading-tight truncate">
              Paint Studio
            </h1>
            <span className="hidden sm:block text-[11px] text-slate-400 leading-tight truncate">
              Vector-crisp drawing, shape snap &amp; 8K export
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => store.setModal('showImageTraceModal', true)}
            title="Upload PNG/JPEG to Trace Colors & Expand to Editable Vector"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-xs font-bold text-sky-200 whitespace-nowrap shrink-0 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload</span>
          </button>

          <button
            type="button"
            onClick={() => store.setModal('showReferenceSheet', true)}
            title="Tracing Reference Photo"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              state.referenceLayer
                ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">Tracing Photo</span>
          </button>

          <button
            type="button"
            onClick={() => store.setModal('showElementsLibraryModal', true)}
            title="My Saved Elements Library"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              state.savedElements.length > 0
                ? 'bg-teal-500/15 hover:bg-teal-500/25 border-teal-400/45 text-teal-200'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5 text-teal-300" />
            <span className="hidden xs:inline">Elements</span>
            {state.savedElements.length > 0 && (
              <span className="px-1 py-0 rounded bg-teal-400/20 text-[10px] font-mono-tabular font-bold text-teal-200 leading-tight">
                {state.savedElements.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={store.openNewTextDialog}
            title="Add Text Layer"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0 transition-colors"
          >
            <Type className="w-3.5 h-3.5 text-cyan-300" />
            <span className="hidden xs:inline">Add Text</span>
          </button>

          <button
            type="button"
            disabled={!hasContent}
            onClick={() => setShowClearConfirm(true)}
            title="Clear Artboard"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-35 border border-rose-500/25 text-xs font-semibold text-rose-300 whitespace-nowrap shrink-0 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Clear</span>
          </button>
        </div>
      </header>

      {/* Artboard Top Control Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#11131E] border-b border-white/10 overflow-x-auto studio-scroll shrink-0">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => store.setModal('showArtboardSettings', true)}
            title="Configure Artboard Size, Aspect Ratio & Background"
            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-mono-tabular font-semibold text-cyan-200 whitespace-nowrap shrink-0 transition-colors"
          >
            {getCanvasSizeLabel(state.canvasSize)}
          </button>

          <div className="h-4 w-px bg-white/10 mx-0.5" />

          <button
            type="button"
            disabled={!state.canUndo}
            onClick={store.undo}
            title="Undo (Ctrl+Z)"
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 border border-white/10 text-slate-200 transition-colors shrink-0"
          >
            <Undo2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={!state.canRedo}
            onClick={store.redo}
            title="Redo (Ctrl+Shift+Z)"
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 border border-white/10 text-slate-200 transition-colors shrink-0"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={store.toggleSelectMode}
            title="Select, Move, Transform or Trim Elements"
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              state.isSelectMode
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
            }`}
          >
            <MousePointer2 className="w-3.5 h-3.5" />
            <span>Select</span>
          </button>

          <button
            type="button"
            onClick={store.toggleAngleGuide}
            title={
              state.showAngleGuide
                ? 'Hide 0°–360° Angle Guide while drawing, transforming & resizing'
                : 'Show 0°–360° Angle Guide while drawing, transforming & resizing'
            }
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              state.showAngleGuide
                ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200'
                : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-400'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Angle</span>
          </button>

          <button
            type="button"
            onClick={() => store.setModal('showExportDialog', true)}
            title="Export PNG / JPEG / SVG / ZIP"
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-xs font-bold text-emerald-200 whitespace-nowrap shrink-0 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Work Mode / Zoom Mode Segmented Toggle */}
          <div className="flex items-center p-0.5 rounded-lg bg-white/5 border border-white/10 shrink-0">
            <button
              type="button"
              onClick={() => store.setCanvasZoomMode(false)}
              className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors ${
                !state.isZoomMode ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Pencil className="w-3 h-3" />
              Work
            </button>
            <button
              type="button"
              onClick={() => store.setCanvasZoomMode(true)}
              className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors ${
                state.isZoomMode ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Hand className="w-3 h-3" />
              Zoom
            </button>
          </div>

          <div className="flex items-center rounded-lg bg-white/5 border border-white/10 overflow-hidden shrink-0">
            <button
              type="button"
              disabled={state.isCanvasLocked}
              onClick={store.zoomCanvasOut}
              title="Zoom Out"
              className="p-1.5 hover:bg-white/10 disabled:opacity-35 text-slate-300"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={state.isCanvasLocked}
              onClick={store.resetCanvasZoom}
              title="Reset Zoom to 100%"
              className="px-2 py-1 text-xs font-mono-tabular font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-40 whitespace-nowrap"
            >
              {Math.round(state.canvasScale * 100)}%
            </button>
            <button
              type="button"
              disabled={state.isCanvasLocked}
              onClick={store.zoomCanvasIn}
              title="Zoom In"
              className="p-1.5 hover:bg-white/10 disabled:opacity-35 text-slate-300"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Empty Select Mode Banner */}
      {state.isSelectMode && state.selectedElementIds.size === 0 && (
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-cyan-950/50 border-b border-cyan-500/30 text-xs shrink-0">
          <span className="text-cyan-100 truncate">
            Tap an element or drag a marquee box across strokes and text to select.
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={store.selectAllElements}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-100 font-semibold whitespace-nowrap"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Select All
            </button>
            <button
              type="button"
              onClick={store.clearSelection}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-slate-300 font-semibold whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              Exit
            </button>
          </div>
        </div>
      )}

      {/* Main Interactive Canvas Viewport */}
      <main className="relative flex-1 min-h-0 flex flex-col">
        <CanvasView store={store} />

        {state.shapeSuggestion && (
          <ShapeSuggestionPopup
            suggestion={state.shapeSuggestion}
            onConfirm={store.confirmShapeSuggestion}
            onDismiss={store.dismissShapeSuggestion}
          />
        )}

        {state.toastMessage && (
          <div
            onClick={store.dismissToast}
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-40 px-3.5 py-2 rounded-xl bg-[#181B29]/95 border border-white/15 shadow-2xl text-xs font-medium text-slate-100 cursor-pointer max-w-[90vw] text-center"
          >
            {state.toastMessage}
          </div>
        )}
      </main>

      {/* Bottom Dock: Selection Inspector OR Brush & Quick Palette */}
      <footer className="shrink-0">
        {state.selectedElementIds.size > 0 ? (
          <ElementTransformBar store={store} />
        ) : (
          <>
            <BrushSizeBar store={store} />
            <QuickPaletteRow store={store} />
            <BrushPickerBar store={store} />
          </>
        )}
      </footer>

      {/* Studio Modals & Sheets */}
      {state.showBrushSettings && <BrushSettingsModal store={store} />}
      {state.showColorPicker && <ColorPickerModal store={store} />}
      {state.showArtboardSettings && <ArtboardSettingsModal store={store} />}
      {state.showReferenceSheet && <ReferenceLayerModal store={store} />}
      {state.showTextEditor && <TextEditorModal store={store} />}
      {state.showCustomBrushModal && <CustomBrushModal store={store} />}
      {state.showImageTraceModal && <ImageTraceModal store={store} />}
      {state.showSaveElementModal && <SaveElementModal store={store} />}
      {state.showElementsLibraryModal && <ElementsLibraryModal store={store} />}
      {state.showExportDialog && <ExportModal store={store} />}

      {/* Clear Artboard Confirmation Dialog */}
      {showClearConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={() => setShowClearConfirm(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#161926] border border-white/10 shadow-2xl p-5 flex flex-col gap-4"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-300 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">Clear Artboard?</h2>
                <p className="text-xs text-slate-400">
                  Removes all strokes and text layers. You can still Undo right after.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  store.clearCanvas();
                  setShowClearConfirm(false);
                }}
                className="py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold"
              >
                Clear Canvas
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
