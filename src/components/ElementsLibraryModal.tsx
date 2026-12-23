import React, { useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Download,
  Edit3,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { SAVED_ELEMENT_CATEGORIES, SavedElementItem } from '../model/paintModels';
import {
  parseElementLibraryBackup,
  serializeElementLibraryBackup,
} from '../model/savedElementsDb';
import { triggerDownload } from '../export/artExporter';
import { PaintStore } from '../state/usePaintStore';

interface ElementsLibraryModalProps {
  store: PaintStore;
}

export const ElementsLibraryModal: React.FC<ElementsLibraryModalProps> = ({ store }) => {
  const { state } = store;
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [editingItem, setEditingItem] = useState<SavedElementItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<string>(SAVED_ELEMENT_CATEGORIES[0]);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const categories = useMemo(() => {
    const used = new Set<string>(['All', ...SAVED_ELEMENT_CATEGORIES]);
    for (const item of state.savedElements) {
      if (item.category) used.add(item.category);
    }
    return Array.from(used);
  }, [state.savedElements]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.savedElements.filter((item) => {
      if (activeCategory !== 'All' && item.category !== activeCategory) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [state.savedElements, activeCategory, searchQuery]);

  const handleExportBackup = () => {
    if (state.savedElements.length === 0) {
      store.showToast('No saved elements to back up yet');
      return;
    }
    const json = serializeElementLibraryBackup(state.savedElements);
    const blob = new Blob([json], { type: 'application/json' });
    triggerDownload(blob, `paint-studio-elements-${new Date().toISOString().slice(0, 10)}.json`);
    store.showToast(`Backed up ${state.savedElements.length} elements`);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const items = parseElementLibraryBackup(text);
      await store.importSavedElementsBackup(items);
    } catch {
      store.showToast('Could not read backup file');
    }
  };

  const startEdit = (item: SavedElementItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setPendingDeleteId(null);
    setEditingItem(item);
    setEditName(item.name);
    setEditCategory(item.category);
  };

  const submitEdit = async () => {
    if (!editingItem) return;
    await store.renameSavedElement(editingItem.id, editName, editCategory);
    setEditingItem(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-4"
      onClick={() => store.setModal('showElementsLibraryModal', false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[86dvh] rounded-2xl bg-[#161926] border border-white/10 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-500/20 border border-teal-400/40 flex items-center justify-center text-teal-300 shrink-0">
              <Bookmark className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-white truncate">
                  My Elements
                </h2>
                <span className="px-1.5 py-0.5 rounded bg-white/10 text-[11px] font-mono-tabular font-semibold text-teal-200">
                  {state.savedElements.length}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                Tap any saved element to insert it onto the canvas
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Import elements backup (.json)"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Import</span>
            </button>
            <button
              type="button"
              onClick={handleExportBackup}
              disabled={state.savedElements.length === 0}
              title="Export elements backup (.json)"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-35 border border-white/10 text-xs font-semibold text-slate-200"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Backup</span>
            </button>
            <button
              type="button"
              onClick={() => store.setModal('showElementsLibraryModal', false)}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Category Filter */}
        <div className="flex flex-col gap-2 px-4 py-2.5 bg-[#121521] border-b border-white/10 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search saved elements..."
              className="w-full pl-8 pr-8 py-1.5 rounded-xl bg-[#0D0F18] border border-white/10 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-teal-400/50"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto studio-scroll pb-0.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  activeCategory === cat
                    ? 'bg-teal-500/25 border-teal-400 text-teal-100'
                    : 'bg-white/5 hover:bg-white/10 border-white/5 text-slate-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Inline Rename/Edit Strip */}
        {editingItem && (
          <div className="px-4 py-2.5 bg-teal-950/40 border-b border-teal-400/30 flex flex-wrap items-center gap-2 shrink-0">
            <input
              type="text"
              value={editName}
              maxLength={48}
              autoFocus
              onChange={(e) => setEditName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitEdit();
                if (e.key === 'Escape') setEditingItem(null);
              }}
              className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg bg-[#0D0F18] border border-teal-400/40 text-xs text-white focus:outline-none"
            />
            <select
              value={editCategory}
              onChange={(e) => setEditCategory(e.target.value)}
              className="px-2 py-1.5 rounded-lg bg-[#0D0F18] border border-white/15 text-xs text-slate-200 focus:outline-none"
            >
              {SAVED_ELEMENT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={submitEdit}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-400 hover:bg-teal-300 text-slate-950 text-xs font-bold"
            >
              <Check className="w-3.5 h-3.5" />
              Save
            </button>
            <button
              type="button"
              onClick={() => setEditingItem(null)}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Saved Elements Grid */}
        <div className="flex-1 overflow-y-auto studio-scroll p-4">
          {filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center py-12 px-4 gap-3">
              <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-400">
                <Bookmark className="w-5 h-5" />
              </div>
              <div className="max-w-xs">
                <p className="text-sm font-semibold text-slate-200">
                  {state.savedElements.length === 0
                    ? 'No saved elements yet'
                    : 'No matching elements'}
                </p>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  {state.savedElements.length === 0
                    ? 'Select any shape, traced outline, text, or drawing on the canvas and tap Save Element to store it here.'
                    : 'Try clearing your search or switching to the All category.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {filteredItems.map((item) => {
                const partCount = item.strokes.length + item.texts.length;
                const isDeleting = pendingDeleteId === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      if (isDeleting) return;
                      store.insertSavedElementToCanvas(item.id);
                    }}
                    className="group relative flex flex-col rounded-xl bg-[#1C2031] hover:bg-[#23283D] border border-white/10 hover:border-teal-400/50 overflow-hidden cursor-pointer transition-colors"
                  >
                    {/* Checkerboard Thumbnail */}
                    <div className="aspect-square w-full bg-[linear-gradient(45deg,#191c2b_25%,#222639_25%,#222639_50%,#191c2b_50%,#191c2b_75%,#222639_75%)] bg-[length:14px_14px] flex items-center justify-center p-2.5 relative">
                      {item.previewUrl ? (
                        <img
                          src={item.previewUrl}
                          alt={item.name}
                          className="w-full h-full object-contain pointer-events-none select-none"
                          draggable={false}
                        />
                      ) : (
                        <Bookmark className="w-7 h-7 text-slate-500" />
                      )}

                      <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => startEdit(item, e)}
                          title="Rename or change category"
                          className="p-1 rounded-md bg-black/55 hover:bg-black/80 text-slate-200 border border-white/10"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDeleteId(isDeleting ? null : item.id);
                          }}
                          title="Delete element"
                          className="p-1 rounded-md bg-black/55 hover:bg-rose-600/80 text-rose-200 border border-white/10"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>

                      {isDeleting && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute inset-0 bg-[#121521]/92 flex flex-col items-center justify-center gap-2 p-2"
                        >
                          <span className="text-[11px] font-semibold text-rose-200">
                            Delete this?
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPendingDeleteId(null)}
                              className="px-2 py-1 rounded-md bg-white/10 text-[11px] font-semibold text-slate-200"
                            >
                              No
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                setPendingDeleteId(null);
                                await store.deleteSavedElement(item.id);
                              }}
                              className="px-2 py-1 rounded-md bg-rose-500 hover:bg-rose-400 text-[11px] font-bold text-white"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Card Footer */}
                    <div className="p-2 flex flex-col gap-0.5 border-t border-white/5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-white truncate">
                          {item.name}
                        </span>
                        <Plus className="w-3.5 h-3.5 text-teal-300 shrink-0 opacity-75 group-hover:opacity-100" />
                      </div>
                      <span className="text-[10px] text-slate-400 truncate">
                        {item.category} • {partCount} {partCount === 1 ? 'part' : 'parts'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
