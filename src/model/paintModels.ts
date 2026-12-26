export enum AspectRatioId {
  RATIO_1_1 = 'RATIO_1_1',
  RATIO_3_4 = 'RATIO_3_4',
  RATIO_4_3 = 'RATIO_4_3',
  RATIO_16_9 = 'RATIO_16_9',
  RATIO_9_16 = 'RATIO_9_16',
}

export interface AspectRatioSpec {
  id: AspectRatioId;
  label: string;
  ratioWidth: number;
  ratioHeight: number;
  description: string;
  defaultW: number;
  defaultH: number;
}

export const ASPECT_RATIOS: AspectRatioSpec[] = [
  { id: AspectRatioId.RATIO_1_1, label: '1:1', ratioWidth: 1, ratioHeight: 1, description: 'Square (Social / Avatar)', defaultW: 2000, defaultH: 2000 },
  { id: AspectRatioId.RATIO_3_4, label: '3:4', ratioWidth: 3, ratioHeight: 4, description: 'Portrait Art', defaultW: 1500, defaultH: 2000 },
  { id: AspectRatioId.RATIO_4_3, label: '4:3', ratioWidth: 4, ratioHeight: 3, description: 'Landscape Classic', defaultW: 2000, defaultH: 1500 },
  { id: AspectRatioId.RATIO_16_9, label: '16:9', ratioWidth: 16, ratioHeight: 9, description: 'Cinematic Widescreen', defaultW: 1920, defaultH: 1080 },
  { id: AspectRatioId.RATIO_9_16, label: '9:16', ratioWidth: 9, ratioHeight: 16, description: 'Story & Reels', defaultW: 1080, defaultH: 1920 },
];

export enum ExportResolution {
  ORIGINAL = 'ORIGINAL',
  STANDARD = 'STANDARD',
  FOUR_K = 'FOUR_K',
  EIGHT_K = 'EIGHT_K',
}

export const EXPORT_RESOLUTION_META: Record<
  ExportResolution,
  { label: string; shortLabel: string; description: string }
> = {
  [ExportResolution.ORIGINAL]: { label: 'Original Size', shortLabel: 'Original', description: 'Exact manual / canvas size' },
  [ExportResolution.STANDARD]: { label: 'Standard HD', shortLabel: 'HD', description: '1080p equivalent for fast sharing' },
  [ExportResolution.FOUR_K]: { label: '4K Ultra HD', shortLabel: '4K', description: '3840px for crisp prints and UHD screens' },
  [ExportResolution.EIGHT_K]: { label: '8K Extreme HD', shortLabel: '8K', description: '7680px master quality for large-format display' },
};

export interface CanvasSize {
  widthPx: number;
  heightPx: number;
  isCustom: boolean;
}

export const DEFAULT_CANVAS_SIZE: CanvasSize = {
  widthPx: 3840,
  heightPx: 2160,
  isCustom: false,
};

export function canvasSizeFromAspectRatio(spec: AspectRatioSpec): CanvasSize {
  return { widthPx: spec.defaultW, heightPx: spec.defaultH, isCustom: false };
}

export function getCanvasSizeLabel(size: CanvasSize): string {
  return `${size.widthPx}×${size.heightPx}`;
}

export function getVirtualDimensions(size: CanvasSize): [number, number] {
  const base = 2000;
  const w = Math.max(1, size.widthPx);
  const h = Math.max(1, size.heightPx);
  if (w >= h) {
    return [base, base * (h / w)];
  }
  return [base * (w / h), base];
}

export function getExportDimensions(size: CanvasSize, resolution: ExportResolution): [number, number] {
  const safeW = Math.min(8192, Math.max(100, size.widthPx));
  const safeH = Math.min(8192, Math.max(100, size.heightPx));
  if (resolution === ExportResolution.ORIGINAL) {
    return [safeW, safeH];
  }
  const dominantPixel =
    resolution === ExportResolution.STANDARD
      ? 1920
      : resolution === ExportResolution.FOUR_K
        ? 3840
        : 7680;

  if (safeW >= safeH) {
    return [dominantPixel, Math.max(1, Math.floor(dominantPixel * (safeH / safeW)))];
  }
  return [Math.max(1, Math.floor(dominantPixel * (safeW / safeH))), dominantPixel];
}

export enum BrushType {
  PAINT_BRUSH = 'PAINT_BRUSH',
  INK_PEN = 'INK_PEN',
  CHARCOAL = 'CHARCOAL',
  MARKER = 'MARKER',
  FILL_BRUSH = 'FILL_BRUSH',
  PENCIL = 'PENCIL',
  CRAYON = 'CRAYON',
  CALLIGRAPHY = 'CALLIGRAPHY',
  NEON = 'NEON',
  HIGHLIGHTER = 'HIGHLIGHTER',
  AIRBRUSH = 'AIRBRUSH',
  ERASER = 'ERASER',
  PATTERN_LOVE = 'PATTERN_LOVE',
  PATTERN_SPACE = 'PATTERN_SPACE',
  PATTERN_BUBBLE = 'PATTERN_BUBBLE',
  PATTERN_SPARKLE = 'PATTERN_SPARKLE',
  PATTERN_FLOWER = 'PATTERN_FLOWER',
  PATTERN_LEAF = 'PATTERN_LEAF',
  CUSTOM_PATTERN = 'CUSTOM_PATTERN',
}

export interface BrushMeta {
  type: BrushType;
  title: string;
  description: string;
  isStampPattern: boolean;
  supportsAutoSmooth: boolean;
  supportsShapeAutoSmooth: boolean;
}

export const BRUSH_META: Record<BrushType, BrushMeta> = {
  [BrushType.PAINT_BRUSH]: {
    type: BrushType.PAINT_BRUSH,
    title: 'Paint Brush',
    description: 'Pro silky paint brush with live streamline, flow adhesion & flex taper',
    isStampPattern: false,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: true,
  },
  [BrushType.INK_PEN]: {
    type: BrushType.INK_PEN,
    title: 'Ink Pen',
    description: 'Uniform crisp precision ink pen with smooth rounded lines',
    isStampPattern: false,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: true,
  },
  [BrushType.CHARCOAL]: {
    type: BrushType.CHARCOAL,
    title: 'Charcoal',
    description: 'Dry compressed charcoal grain on textured paper',
    isStampPattern: false,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: true,
  },
  [BrushType.MARKER]: {
    type: BrushType.MARKER,
    title: 'Marker',
    description: 'Alcohol felt-tip marker with subtle chisel streaks',
    isStampPattern: false,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: true,
  },
  [BrushType.FILL_BRUSH]: {
    type: BrushType.FILL_BRUSH,
    title: 'Fill Color',
    description: 'Color smoothly underneath or above drawn elements',
    isStampPattern: false,
    supportsAutoSmooth: false,
    supportsShapeAutoSmooth: false,
  },
  [BrushType.PENCIL]: {
    type: BrushType.PENCIL,
    title: 'Pencil',
    description: '2B graphite wood pencil with textured paper tooth',
    isStampPattern: false,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: true,
  },
  [BrushType.CRAYON]: {
    type: BrushType.CRAYON,
    title: 'Crayon',
    description: 'Waxy pastel crayon with rich textured paper grain',
    isStampPattern: false,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: true,
  },
  [BrushType.CALLIGRAPHY]: {
    type: BrushType.CALLIGRAPHY,
    title: 'Calligraphy',
    description: 'Oblique 45° chiseled nib for expressive lettering',
    isStampPattern: false,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: true,
  },
  [BrushType.NEON]: {
    type: BrushType.NEON,
    title: 'Neon Glow',
    description: 'Vivid radiant light beam with outer glow',
    isStampPattern: false,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: true,
  },
  [BrushType.HIGHLIGHTER]: {
    type: BrushType.HIGHLIGHTER,
    title: 'Highlighter',
    description: 'Translucent broad marker for layering',
    isStampPattern: false,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: true,
  },
  [BrushType.AIRBRUSH]: {
    type: BrushType.AIRBRUSH,
    title: 'Airbrush',
    description: 'Soft atomized spray particle mist',
    isStampPattern: false,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: false,
  },
  [BrushType.ERASER]: {
    type: BrushType.ERASER,
    title: 'Eraser',
    description: 'Precision eraser to clean up strokes',
    isStampPattern: false,
    supportsAutoSmooth: false,
    supportsShapeAutoSmooth: false,
  },
  [BrushType.PATTERN_LOVE]: {
    type: BrushType.PATTERN_LOVE,
    title: 'Love',
    description: 'Hand-stamped hearts trail along your stroke',
    isStampPattern: true,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: false,
  },
  [BrushType.PATTERN_SPACE]: {
    type: BrushType.PATTERN_SPACE,
    title: 'Space',
    description: 'Cosmic planets, stars, and stardust trail',
    isStampPattern: true,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: false,
  },
  [BrushType.PATTERN_BUBBLE]: {
    type: BrushType.PATTERN_BUBBLE,
    title: 'Bubble',
    description: 'Glossy soap bubbles with specular highlights',
    isStampPattern: true,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: false,
  },
  [BrushType.PATTERN_SPARKLE]: {
    type: BrushType.PATTERN_SPARKLE,
    title: 'Sparkle',
    description: 'Radiant four-point star sparkles',
    isStampPattern: true,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: false,
  },
  [BrushType.PATTERN_FLOWER]: {
    type: BrushType.PATTERN_FLOWER,
    title: 'Flower',
    description: 'Delicate five-petal blossoms along your path',
    isStampPattern: true,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: false,
  },
  [BrushType.PATTERN_LEAF]: {
    type: BrushType.PATTERN_LEAF,
    title: 'Leaf',
    description: 'Botanical leaves growing along a flowing vine',
    isStampPattern: true,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: false,
  },
  [BrushType.CUSTOM_PATTERN]: {
    type: BrushType.CUSTOM_PATTERN,
    title: 'Custom Brush',
    description: 'Stamp and paint using your own custom artwork brush',
    isStampPattern: true,
    supportsAutoSmooth: true,
    supportsShapeAutoSmooth: false,
  },
};

export enum FillBrushPlacement {
  BEHIND = 'BEHIND',
  ABOVE = 'ABOVE',
}

export const FILL_PLACEMENT_META: Record<FillBrushPlacement, { label: string; description: string }> = {
  [FillBrushPlacement.BEHIND]: { label: 'Under Elements', description: 'Colors underneath drawn elements' },
  [FillBrushPlacement.ABOVE]: { label: 'Over Elements', description: 'Colors on top of drawn elements' },
};

export enum StrokeSmoothing {
  RAW = 'RAW',
  SMOOTH = 'SMOOTH',
  STEADY = 'STEADY',
}

export const SMOOTHING_META: Record<StrokeSmoothing, { label: string; description: string; weight: number }> = {
  [StrokeSmoothing.RAW]: { label: 'Raw', description: 'Direct responsive touch line', weight: 0 },
  [StrokeSmoothing.SMOOTH]: { label: 'Streamline', description: 'Smooth curves with instant response', weight: 0.35 },
  [StrokeSmoothing.STEADY]: { label: 'Super Steady', description: 'Highest curve stabilization', weight: 0.72 },
};

export interface PaintPoint {
  x: number;
  y: number;
  pressure?: number;
  timestamp?: number;
  /** Optional normalized width multiplier (0.08..1.8) for flexible variable-width brush strokes */
  w?: number;
}

export interface PaintBrushDynamics {
  /** 0..1: live curve stabilization (velocity-aware StreamLine EMA) */
  stabilization: number;
  /** 0..1: paint flow density / layered glaze opacity */
  flow: number;
  /** 0..1: wet-paint adhesion (rich spine pigment binding & seamless edge contact) */
  adhesion: number;
  /** 0..1: edge sharpness (1 = crisp vector edge, 0 = soft velvety edge) */
  hardness: number;
  /** 0..1: pressure + velocity dynamic width flexibility */
  flexibility: number;
  /** 0..1: graceful entry tip taper */
  taperStart: number;
  /** 0..1: graceful exit tip taper */
  taperEnd: number;
}

export const DEFAULT_PAINT_BRUSH_DYNAMICS: PaintBrushDynamics = {
  stabilization: 0.62,
  flow: 0.96,
  adhesion: 0.72,
  hardness: 0.92,
  flexibility: 0.58,
  taperStart: 0.42,
  taperEnd: 0.68,
};

export interface PaintBrushPreset {
  id: string;
  label: string;
  dynamics: PaintBrushDynamics;
}

export const PAINT_BRUSH_PRESETS: PaintBrushPreset[] = [
  {
    id: 'silky_pro',
    label: 'Silky Pro',
    dynamics: { ...DEFAULT_PAINT_BRUSH_DYNAMICS },
  },
  {
    id: 'calli_flex',
    label: 'Calli Flex',
    dynamics: {
      stabilization: 0.78,
      flow: 1.0,
      adhesion: 0.85,
      hardness: 0.98,
      flexibility: 0.88,
      taperStart: 0.75,
      taperEnd: 0.92,
    },
  },
  {
    id: 'vector_crisp',
    label: 'Vector Crisp',
    dynamics: {
      stabilization: 0.72,
      flow: 1.0,
      adhesion: 0.5,
      hardness: 1.0,
      flexibility: 0.25,
      taperStart: 0.15,
      taperEnd: 0.2,
    },
  },
  {
    id: 'velvet_wash',
    label: 'Velvet Wash',
    dynamics: {
      stabilization: 0.55,
      flow: 0.68,
      adhesion: 0.92,
      hardness: 0.42,
      flexibility: 0.62,
      taperStart: 0.6,
      taperEnd: 0.78,
    },
  },
];

export interface PaintGradient {
  colors: string[];
  angleDeg: number;
  isRadial: boolean;
}

export const GRADIENT_PRESETS: Array<{ name: string; gradient: PaintGradient }> = [
  { name: 'Sunset', gradient: { colors: ['#FF4E50', '#F97316', '#FACC15'], angleDeg: 45, isRadial: false } },
  { name: 'Ocean', gradient: { colors: ['#2563EB', '#06B6D4', '#67E8F9'], angleDeg: 45, isRadial: false } },
  { name: 'Berry', gradient: { colors: ['#7C3AED', '#EC4899', '#FB7185'], angleDeg: 45, isRadial: false } },
  { name: 'Emerald', gradient: { colors: ['#059669', '#10B981', '#A7F3D0'], angleDeg: 45, isRadial: false } },
  { name: 'Aurora', gradient: { colors: ['#4F46E5', '#9333EA', '#06B6D4'], angleDeg: 135, isRadial: false } },
  { name: 'Gold Silk', gradient: { colors: ['#B45309', '#F59E0B', '#FEF08A'], angleDeg: 45, isRadial: false } },
  { name: 'Rose', gradient: { colors: ['#9F1239', '#E11D48', '#FDA4AF'], angleDeg: 90, isRadial: false } },
  { name: 'Radial Sun', gradient: { colors: ['#FEF08A', '#F97316', '#9333EA'], angleDeg: 0, isRadial: true } },
];

export enum ShadowDirection {
  ALL_AROUND = 'ALL_AROUND',
  TOP = 'TOP',
  TOP_RIGHT = 'TOP_RIGHT',
  RIGHT = 'RIGHT',
  BOTTOM_RIGHT = 'BOTTOM_RIGHT',
  BOTTOM = 'BOTTOM',
  BOTTOM_LEFT = 'BOTTOM_LEFT',
  LEFT = 'LEFT',
  TOP_LEFT = 'TOP_LEFT',
}

export const SHADOW_DIRECTION_META: Record<
  ShadowDirection,
  { label: string; shortLabel: string; dxSign: number; dySign: number }
> = {
  [ShadowDirection.ALL_AROUND]: { label: 'All Sides', shortLabel: 'All', dxSign: 0, dySign: 0 },
  [ShadowDirection.TOP]: { label: 'Top', shortLabel: '↑ Top', dxSign: 0, dySign: -1 },
  [ShadowDirection.TOP_RIGHT]: { label: 'Top Right', shortLabel: '↗ TR', dxSign: 0.707, dySign: -0.707 },
  [ShadowDirection.RIGHT]: { label: 'Right', shortLabel: '→ Right', dxSign: 1, dySign: 0 },
  [ShadowDirection.BOTTOM_RIGHT]: { label: 'Bottom Right', shortLabel: '↘ BR', dxSign: 0.707, dySign: 0.707 },
  [ShadowDirection.BOTTOM]: { label: 'Bottom', shortLabel: '↓ Bottom', dxSign: 0, dySign: 1 },
  [ShadowDirection.BOTTOM_LEFT]: { label: 'Bottom Left', shortLabel: '↙ BL', dxSign: -0.707, dySign: 0.707 },
  [ShadowDirection.LEFT]: { label: 'Left', shortLabel: '← Left', dxSign: -1, dySign: 0 },
  [ShadowDirection.TOP_LEFT]: { label: 'Top Left', shortLabel: '↖ TL', dxSign: -0.707, dySign: -0.707 },
};

export interface ElementShadow {
  enabled: boolean;
  color: string;
  opacity: number;
  blurRadius: number;
  distance: number;
  direction: ShadowDirection;
  isInner: boolean;
}

export function defaultShadow(enabled = true): ElementShadow {
  return {
    enabled,
    color: '#000000',
    opacity: 0.65,
    blurRadius: 24,
    distance: 20,
    direction: ShadowDirection.ALL_AROUND,
    isInner: false,
  };
}

export function getShadowOffsets(shadow: ElementShadow): [number, number] {
  if (shadow.direction === ShadowDirection.ALL_AROUND) return [0, 0];
  const meta = SHADOW_DIRECTION_META[shadow.direction];
  return [meta.dxSign * shadow.distance, meta.dySign * shadow.distance];
}

export interface CustomBrushDefinition {
  id: string;
  name: string;
  /** Normalized strokes centered around (0,0) inside [-50, 50] box */
  strokes: PaintStroke[];
  /** Normalized texts centered around (0,0) inside [-50, 50] box */
  texts: TextElement[];
  colorMode: 'tint' | 'original';
  previewUrl: string;
}

export const SAVED_ELEMENT_CATEGORIES = [
  'General',
  'Shapes',
  'Icons',
  'Text',
  'Logos',
  'Decor',
] as const;

export interface SavedElementItem {
  id: string;
  name: string;
  category: string;
  createdAt: number;
  /** Deep-cloned strokes centered around (0,0) in virtual canvas coordinates */
  strokes: PaintStroke[];
  /** Deep-cloned text elements centered around (0,0) in virtual canvas coordinates */
  texts: TextElement[];
  /** Bounding box width in virtual canvas units */
  width: number;
  /** Bounding box height in virtual canvas units */
  height: number;
  /** Crisp transparent PNG preview thumbnail data URL */
  previewUrl: string;
  /** Whether inserted items should remain grouped together as a single unit */
  isGrouped: boolean;
}

export interface PaintStroke {
  id: string;
  brushType: BrushType;
  color: string;
  strokeWidth: number;
  alpha: number;
  points: PaintPoint[];
  drawBehind: boolean;
  shadow?: ElementShadow | null;
  startWidthScale: number;
  endWidthScale: number;
  gradient?: PaintGradient | null;
  groupId?: string | null;
  customBrushId?: string | null;
  customBrushSnapshot?: CustomBrushDefinition | null;
  /** Optional closed vector contours (evenodd fill) from Image Trace & Expand */
  filledPaths?: PaintPoint[][] | null;
  /** When true, contours render and export as exact straight segments with zero curve-fitting drift (100% lossless ink) */
  exactContours?: boolean;
  /** Optional parent element ID when generated by Auto Fill so recoloring replaces it cleanly */
  autoFillSourceId?: string | null;
  /** Optional snapshot of Paint Brush smoothness, flow, adhesion & flexibility dynamics */
  paintDynamics?: PaintBrushDynamics | null;
}

export function hasVariableTaper(stroke: PaintStroke): boolean {
  return Math.abs(stroke.startWidthScale - 1) > 0.02 || Math.abs(stroke.endWidthScale - 1) > 0.02;
}

export interface TextElement {
  id: string;
  text: string;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  backgroundColor?: string | null;
  isBold: boolean;
  isItalic: boolean;
  rotation: number;
  shadow?: ElementShadow | null;
  scaleX: number;
  scaleY: number;
  skewX: number;
  gradient?: PaintGradient | null;
  groupId?: string | null;
}

export interface ReferenceLayer {
  url: string;
  image: HTMLImageElement;
  opacity: number;
  isLocked: boolean;
  isVisible: boolean;
  includeInExport: boolean;
  offsetX: number;
  offsetY: number;
  scale: number;
}

export interface ArtboardBackground {
  isTransparent: boolean;
  color: string;
  name: string;
}

export const ARTBOARD_BACKGROUNDS: ArtboardBackground[] = [
  { isTransparent: true, color: 'transparent', name: 'Transparent Grid' },
  { isTransparent: false, color: '#FFFFFF', name: 'Pure White' },
  { isTransparent: false, color: '#18181B', name: 'Dark Charcoal' },
  { isTransparent: false, color: '#FFFBEB', name: 'Warm Cream' },
  { isTransparent: false, color: '#0B132B', name: 'Midnight Navy' },
  { isTransparent: false, color: '#F5F3FF', name: 'Soft Lilac' },
  { isTransparent: false, color: '#F0FDF4', name: 'Forest Mist' },
];

export enum ExportFormat {
  PNG = 'PNG',
  JPEG = 'JPEG',
  SVG = 'SVG',
  ALL_ZIP = 'ALL_ZIP',
}

export enum ExportColorMode {
  SRGB = 'SRGB',
  RGB = 'RGB',
}

export enum ExportBackgroundMode {
  ARTBOARD_COLOR = 'ARTBOARD_COLOR',
  TRANSPARENT = 'TRANSPARENT',
}

export interface ExportConfig {
  format: ExportFormat;
  resolution: ExportResolution;
  backgroundMode: ExportBackgroundMode;
  includeReferenceLayer: boolean;
  colorMode: ExportColorMode;
  dpi: number;
  compressToZip: boolean;
}

export const PALETTE_COLORS: string[] = [
  '#000000', // Pure Black
  '#FFFFFF', // Pure White
  '#EF4444', // Crimson Red
  '#F97316', // Vivid Orange
  '#FBBF24', // Warm Amber
  '#84CC16', // Lime Green
  '#10B981', // Emerald
  '#06B6D4', // Cyan
  '#3B82F6', // Royal Blue
  '#6366F1', // Indigo
  '#8B5CF6', // Purple
  '#EC4899', // Pink
  '#D97706', // Raw Umber
  '#64748B', // Cool Grey
];

export function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

export function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return [r, g, b];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return [0, 0, 0];
  return [((num >> 16) & 0xff) / 255, ((num >> 8) & 0xff) / 255, (num & 0xff) / 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a.toFixed(3)})`;
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rf = Math.max(0, Math.min(1, r));
  const gf = Math.max(0, Math.min(1, g));
  const bf = Math.max(0, Math.min(1, b));
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const delta = max - min;
  const l = (max + min) * 0.5;

  let h = 0;
  let s = 0;
  if (delta >= 0.0001) {
    const denom = 1 - Math.abs(2 * l - 1);
    s = denom > 0.0001 ? Math.max(0, Math.min(1, delta / denom)) : 0;
    if (max === rf) {
      h = 60 * (((gf - bf) / delta) % 6);
    } else if (max === gf) {
      h = 60 * ((bf - rf) / delta + 2);
    } else {
      h = 60 * ((rf - gf) / delta + 4);
    }
    if (h < 0) h += 360;
  }
  return [h, s, l];
}

export function hslToHex(hue: number, sat: number, light: number): string {
  const h = ((hue % 360) + 360) % 360;
  const s = Math.max(0, Math.min(1, sat));
  const l = Math.max(0, Math.min(1, light));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c * 0.5;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (h < 60) [r1, g1, b1] = [c, x, 0];
  else if (h < 120) [r1, g1, b1] = [x, c, 0];
  else if (h < 180) [r1, g1, b1] = [0, c, x];
  else if (h < 240) [r1, g1, b1] = [0, x, c];
  else if (h < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  return rgbToHex(r1 + m, g1 + m, b1 + m);
}

export function hexToHsv(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-4) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

export function hsvToHex(h: number, s: number, v: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const val = Math.max(0, Math.min(1, v));
  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hue < 60) [r1, g1, b1] = [c, x, 0];
  else if (hue < 120) [r1, g1, b1] = [x, c, 0];
  else if (hue < 180) [r1, g1, b1] = [0, c, x];
  else if (hue < 240) [r1, g1, b1] = [0, x, c];
  else if (hue < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  return rgbToHex(r1 + m, g1 + m, b1 + m);
}

export function colorsClose(a: string, b: string, tolerance = 0.03): boolean {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return Math.abs(r1 - r2) <= tolerance && Math.abs(g1 - g2) <= tolerance && Math.abs(b1 - b2) <= tolerance;
}

export function generateColorShades(baseColor: string, count = 9): string[] {
  const safeCount = Math.max(3, Math.min(12, count));
  const [r, g, b] = hexToRgb(baseColor);
  const [hue, baseS] = rgbToHsl(r, g, b);

  if (baseS < 0.08) {
    const neutralLightness = [0.0, 0.13, 0.25, 0.37, 0.5, 0.63, 0.76, 0.88, 1.0];
    return Array.from({ length: safeCount }, (_, i) => {
      const idx = Math.min(
        neutralLightness.length - 1,
        Math.max(0, Math.floor((i / (safeCount - 1)) * (neutralLightness.length - 1)))
      );
      const lum = neutralLightness[idx];
      return rgbToHex(lum, lum, lum);
    });
  }

  const lightStops = [0.12, 0.21, 0.31, 0.41, 0.5, 0.59, 0.7, 0.81, 0.91];
  const satScales = [0.84, 0.9, 0.95, 1.0, 1.06, 1.0, 0.96, 0.88, 0.76];
  return Array.from({ length: safeCount }, (_, i) => {
    const pos = (i / (safeCount - 1)) * (lightStops.length - 1);
    const idx = Math.min(lightStops.length - 1, Math.max(0, Math.floor(pos)));
    const l = lightStops[idx];
    const s = Math.max(0.28, Math.min(1, baseS * satScales[idx]));
    return hslToHex(hue, s, l);
  });
}

export function smoothGradientColors(gradient: PaintGradient, subdivisionsPerSegment = 6): string[] {
  const colors = gradient.colors;
  if (colors.length === 0) return ['#000000', '#FFFFFF'];
  if (colors.length === 1) return [colors[0], colors[0]];

  const steps = Math.max(2, Math.min(12, subdivisionsPerSegment));
  const out: string[] = [];

  for (let i = 0; i < colors.length - 1; i++) {
    const [r0, g0, b0] = hexToRgb(colors[i]);
    const [r1, g1, b1] = hexToRgb(colors[i + 1]);
    const [h0, s0, l0] = rgbToHsl(r0, g0, b0);
    const [h1, s1, l1] = rgbToHsl(r1, g1, b1);

    const useChrom0 = s0 >= 0.06;
    const useChrom1 = s1 >= 0.06;
    const segmentCount = i === colors.length - 2 ? steps : steps - 1;

    for (let step = 0; step <= segmentCount; step++) {
      const rawT = step / steps;
      const t = rawT * rawT * (3 - 2 * rawT);

      if (useChrom0 && useChrom1) {
        let deltaH = h1 - h0;
        if (deltaH > 180) deltaH -= 360;
        if (deltaH < -180) deltaH += 360;
        const h = (((h0 + deltaH * t) % 360) + 360) % 360;
        const s = s0 + (s1 - s0) * t;
        const l = l0 + (l1 - l0) * t;
        out.push(hslToHex(h, s, l));
      } else if (useChrom0 || useChrom1) {
        const effHue = useChrom0 ? h0 : h1;
        const s = s0 + (s1 - s0) * t;
        const l = l0 + (l1 - l0) * t;
        out.push(hslToHex(effHue, s, l));
      } else {
        out.push(rgbToHex(r0 + (r1 - r0) * t, g0 + (g1 - g0) * t, b0 + (b1 - b0) * t));
      }
    }
  }
  return out;
}
