import { drawTextToCanvas, renderSingleStroke } from './brushCanvasRenderer';
import {
  BrushType,
  PaintPoint,
  PaintStroke,
  SAVED_ELEMENT_CATEGORIES,
  SavedElementItem,
  TextElement,
  makeId,
} from './paintModels';
import { computeSelectionBounds } from './strokeSmoother';

const DB_NAME = 'paintStudioElementsDB';
const DB_VERSION = 1;
const STORE_NAME = 'elements';
const FALLBACK_LS_KEY = 'paintStudio.savedElements.fallback.v1';

let dbPromise: Promise<IDBDatabase> | null = null;

function openElementsDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open IndexedDB'));
    };
  });
  return dbPromise;
}

function readFallbackLocalStorage(): SavedElementItem[] {
  try {
    const raw = window.localStorage.getItem(FALLBACK_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sanitizeImportedElements(parsed);
  } catch {
    return [];
  }
}

function writeFallbackLocalStorage(items: SavedElementItem[]): void {
  try {
    window.localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(items));
  } catch {
    // Ignore quota errors on fallback storage
  }
}

export async function loadAllSavedElements(): Promise<SavedElementItem[]> {
  try {
    const db = await openElementsDb();
    return await new Promise<SavedElementItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as SavedElementItem[]) : [];
        list.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
        resolve(list);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read saved elements'));
    });
  } catch {
    const fallback = readFallbackLocalStorage();
    fallback.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
    return fallback;
  }
}

export async function putSavedElement(item: SavedElementItem): Promise<void> {
  try {
    const db = await openElementsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(item);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('Failed to save element'));
    });
  } catch {
    const existing = readFallbackLocalStorage().filter((e) => e.id !== item.id);
    writeFallbackLocalStorage([item, ...existing]);
  }
}

export async function deleteSavedElementById(id: string): Promise<void> {
  try {
    const db = await openElementsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('Failed to delete element'));
    });
  } catch {
    const remaining = readFallbackLocalStorage().filter((e) => e.id !== id);
    writeFallbackLocalStorage(remaining);
  }
}

function clonePointsShifted(points: PaintPoint[], dx: number, dy: number): PaintPoint[] {
  return points.map((p) => ({
    ...p,
    x: p.x + dx,
    y: p.y + dy,
  }));
}

export function cloneStrokeShifted(
  stroke: PaintStroke,
  dx: number,
  dy: number,
  newId: string,
  newGroupId: string | null,
  newAutoFillSourceId: string | null,
  scale = 1
): PaintStroke {
  const mapPoint = (p: PaintPoint): PaintPoint => ({
    ...p,
    x: p.x * scale + dx,
    y: p.y * scale + dy,
  });

  return {
    ...stroke,
    id: newId,
    groupId: newGroupId,
    autoFillSourceId: newAutoFillSourceId,
    strokeWidth: Math.max(0.5, stroke.strokeWidth * scale),
    points: stroke.points.map(mapPoint),
    filledPaths: stroke.filledPaths
      ? stroke.filledPaths.map((loop) => loop.map(mapPoint))
      : stroke.filledPaths ?? null,
    gradient: stroke.gradient
      ? { ...stroke.gradient, colors: [...stroke.gradient.colors] }
      : stroke.gradient ?? null,
    shadow: stroke.shadow
      ? {
          ...stroke.shadow,
          blurRadius: Math.max(1, stroke.shadow.blurRadius * scale),
          distance: stroke.shadow.distance * scale,
        }
      : stroke.shadow ?? null,
    paintDynamics: stroke.paintDynamics ? { ...stroke.paintDynamics } : stroke.paintDynamics ?? null,
    customBrushSnapshot: stroke.customBrushSnapshot
      ? {
          ...stroke.customBrushSnapshot,
          strokes: stroke.customBrushSnapshot.strokes.map((cs) => ({
            ...cs,
            points: clonePointsShifted(cs.points, 0, 0),
          })),
          texts: stroke.customBrushSnapshot.texts.map((ct) => ({ ...ct })),
        }
      : stroke.customBrushSnapshot ?? null,
  };
}

export function cloneTextShifted(
  text: TextElement,
  dx: number,
  dy: number,
  newId: string,
  newGroupId: string | null,
  scale = 1
): TextElement {
  return {
    ...text,
    id: newId,
    groupId: newGroupId,
    x: text.x * scale + dx,
    y: text.y * scale + dy,
    fontSize: Math.max(4, text.fontSize * scale),
    gradient: text.gradient
      ? { ...text.gradient, colors: [...text.gradient.colors] }
      : text.gradient ?? null,
    shadow: text.shadow
      ? {
          ...text.shadow,
          blurRadius: Math.max(1, text.shadow.blurRadius * scale),
          distance: text.shadow.distance * scale,
        }
      : text.shadow ?? null,
  };
}

export function renderSavedElementThumbnail(
  strokes: PaintStroke[],
  texts: TextElement[],
  size = 192
): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.clearRect(0, 0, size, size);
  const bounds = computeSelectionBounds(strokes, texts);
  if (!bounds) return '';

  const cx = (bounds[0] + bounds[2]) * 0.5;
  const cy = (bounds[1] + bounds[3]) * 0.5;
  const bw = Math.max(8, bounds[2] - bounds[0]);
  const bh = Math.max(8, bounds[3] - bounds[1]);
  const pad = size * 0.14;
  const avail = Math.max(16, size - pad * 2);
  const scale = avail / Math.max(bw, bh);

  ctx.save();
  ctx.translate(size * 0.5, size * 0.5);
  ctx.scale(scale, scale);
  ctx.translate(-cx, -cy);

  const behindStrokes = strokes.filter(
    (s) => s.drawBehind && s.brushType !== BrushType.ERASER
  );
  const frontStrokes = strokes.filter(
    (s) => !s.drawBehind && s.brushType !== BrushType.ERASER
  );

  for (const s of behindStrokes) {
    renderSingleStroke(ctx, s, false, null, 1);
  }
  for (const s of frontStrokes) {
    renderSingleStroke(ctx, s, false, null, 1);
  }
  for (const t of texts) {
    drawTextToCanvas(ctx, t);
  }

  ctx.restore();
  try {
    return canvas.toDataURL('image/png');
  } catch {
    return '';
  }
}

export function buildSavedElementFromSelection(
  rawStrokes: PaintStroke[],
  rawTexts: TextElement[],
  name: string,
  category: string
): SavedElementItem | null {
  const usableStrokes = rawStrokes.filter((s) => s.brushType !== BrushType.ERASER);
  if (usableStrokes.length === 0 && rawTexts.length === 0) return null;

  const bounds = computeSelectionBounds(usableStrokes, rawTexts);
  if (!bounds) return null;

  const cx = (bounds[0] + bounds[2]) * 0.5;
  const cy = (bounds[1] + bounds[3]) * 0.5;
  const width = Math.max(10, Math.round(bounds[2] - bounds[0]));
  const height = Math.max(10, Math.round(bounds[3] - bounds[1]));

  // Remap IDs cleanly inside the snapshot so internal links (e.g. autoFillSourceId) stay valid
  const idMap = new Map<string, string>();
  for (const s of usableStrokes) idMap.set(s.id, makeId());
  for (const t of rawTexts) idMap.set(t.id, makeId());

  const groupMap = new Map<string, string>();
  const getGroupId = (oldGid?: string | null): string | null => {
    if (!oldGid) return null;
    let next = groupMap.get(oldGid);
    if (!next) {
      next = makeId();
      groupMap.set(oldGid, next);
    }
    return next;
  };

  const centeredStrokes = usableStrokes.map((s) =>
    cloneStrokeShifted(
      s,
      -cx,
      -cy,
      idMap.get(s.id) ?? makeId(),
      getGroupId(s.groupId),
      s.autoFillSourceId ? idMap.get(s.autoFillSourceId) ?? null : null,
      1
    )
  );

  const centeredTexts = rawTexts.map((t) =>
    cloneTextShifted(t, -cx, -cy, idMap.get(t.id) ?? makeId(), getGroupId(t.groupId), 1)
  );

  const previewUrl = renderSavedElementThumbnail(centeredStrokes, centeredTexts, 192);
  const safeName = name.trim().slice(0, 48) || 'Saved Element';
  const safeCategory =
    category.trim().slice(0, 24) || SAVED_ELEMENT_CATEGORIES[0];

  return {
    id: makeId(),
    name: safeName,
    category: safeCategory,
    createdAt: Date.now(),
    strokes: centeredStrokes,
    texts: centeredTexts,
    width,
    height,
    previewUrl,
    isGrouped: centeredStrokes.length + centeredTexts.length > 1,
  };
}

export function serializeElementLibraryBackup(items: SavedElementItem[]): string {
  return JSON.stringify(
    {
      format: 'paint-studio-elements-backup',
      version: 1,
      exportedAt: Date.now(),
      items,
    },
    null,
    2
  );
}

export function sanitizeImportedElements(rawList: unknown[]): SavedElementItem[] {
  const valid: SavedElementItem[] = [];
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const strokes = Array.isArray(obj.strokes) ? (obj.strokes as PaintStroke[]) : [];
    const texts = Array.isArray(obj.texts) ? (obj.texts as TextElement[]) : [];
    if (strokes.length === 0 && texts.length === 0) continue;

    const previewUrl =
      typeof obj.previewUrl === 'string' && obj.previewUrl.startsWith('data:image/')
        ? obj.previewUrl
        : renderSavedElementThumbnail(strokes, texts, 192);

    valid.push({
      id: typeof obj.id === 'string' && obj.id ? obj.id : makeId(),
      name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 48) : 'Saved Element',
      category:
        typeof obj.category === 'string' && obj.category.trim()
          ? obj.category.trim().slice(0, 24)
          : SAVED_ELEMENT_CATEGORIES[0],
      createdAt: typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : Date.now(),
      strokes,
      texts,
      width: typeof obj.width === 'number' && Number.isFinite(obj.width) ? Math.max(10, obj.width) : 200,
      height: typeof obj.height === 'number' && Number.isFinite(obj.height) ? Math.max(10, obj.height) : 200,
      previewUrl,
      isGrouped: typeof obj.isGrouped === 'boolean' ? obj.isGrouped : strokes.length + texts.length > 1,
    });
  }
  return valid;
}

export function parseElementLibraryBackup(jsonText: string): SavedElementItem[] {
  const parsed = JSON.parse(jsonText) as unknown;
  if (Array.isArray(parsed)) {
    return sanitizeImportedElements(parsed);
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as { items?: unknown };
    if (Array.isArray(obj.items)) {
      return sanitizeImportedElements(obj.items);
    }
  }
  return [];
}
