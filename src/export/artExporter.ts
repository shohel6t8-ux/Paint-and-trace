import JSZip from 'jszip';
import {
  ArtboardBackground,
  BRUSH_META,
  BrushType,
  CanvasSize,
  ElementShadow,
  ExportBackgroundMode,
  ExportColorMode,
  ExportConfig,
  ExportFormat,
  PaintGradient,
  PaintPoint,
  PaintStroke,
  ReferenceLayer,
  ShadowDirection,
  TextElement,
  getExportDimensions,
  getShadowOffsets,
  getVirtualDimensions,
  hasVariableTaper,
  smoothGradientColors,
} from '../model/paintModels';
import {
  buildAirbrushDots,
  buildCalligraphyOutlinePoints,
  buildCharcoalGrains,
  buildCrayonGrains,
  buildMarkerStreaks,
  buildPencilGrains,
  buildProPaintBrushOutline,
  computeStampPlacements,
} from '../model/brushTextureUtils';
import {
  BrushRenderCache,
  computeStrokeBounds,
  drawReferenceLayer,
  drawTextToCanvas,
  renderSingleStroke,
} from '../model/brushCanvasRenderer';
import { buildTaperedOutlinePoints } from '../model/strokeSmoother';
import {
  filledContoursToExactSvgPathD,
  filledContoursToSmoothSvgPathD,
} from '../model/filledPathUtils';

export interface ExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  dpi: number;
}

let lastExportTimestamp = 0;

export function generateNumericBaseName(): string {
  const now = Date.now();
  lastExportTimestamp = now > lastExportTimestamp ? now : lastExportTimestamp + 1;
  return String(lastExportTimestamp);
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(4 + 4 + data.length + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);
  chunk.set(data, 8);
  const checksum = crc32(chunk, 4, 8 + data.length);
  view.setUint32(8 + data.length, checksum, false);
  return chunk;
}

/**
 * Injects a binary pHYs chunk (requested print DPI) and optional sRGB chunk right after IHDR.
 */
export function injectPngDpiChunk(
  pngBytes: Uint8Array,
  dpi: number,
  colorMode: ExportColorMode = ExportColorMode.SRGB
): Uint8Array {
  const safeDpi = Math.max(72, Math.min(2400, dpi));
  if (pngBytes.length < 33) return pngBytes;

  if (
    pngBytes[0] !== 0x89 ||
    pngBytes[1] !== 0x50 ||
    pngBytes[2] !== 0x4e ||
    pngBytes[3] !== 0x47
  ) {
    return pngBytes;
  }

  const ppm = Math.round(safeDpi / 0.0254);
  const physData = new Uint8Array(9);
  const pView = new DataView(physData.buffer);
  pView.setUint32(0, ppm, false);
  pView.setUint32(4, ppm, false);
  physData[8] = 1; // meter
  const physChunk = makePngChunk('pHYs', physData);

  const srgbChunk =
    colorMode === ExportColorMode.SRGB ? makePngChunk('sRGB', new Uint8Array([0])) : null;

  const parts: Uint8Array[] = [];
  parts.push(pngBytes.subarray(0, 8)); // PNG signature

  let cursor = 8;
  let inserted = false;
  while (cursor + 12 <= pngBytes.length) {
    const chunkLen = new DataView(pngBytes.buffer, pngBytes.byteOffset + cursor, 4).getUint32(0, false);
    const type = String.fromCharCode(
      pngBytes[cursor + 4],
      pngBytes[cursor + 5],
      pngBytes[cursor + 6],
      pngBytes[cursor + 7]
    );
    const chunkTotal = 12 + chunkLen;
    if (cursor + chunkTotal > pngBytes.length) break;

    if (type === 'pHYs' || type === 'sRGB') {
      cursor += chunkTotal;
      continue;
    }

    parts.push(pngBytes.subarray(cursor, cursor + chunkTotal));
    if (type === 'IHDR' && !inserted) {
      if (srgbChunk) parts.push(srgbChunk);
      parts.push(physChunk);
      inserted = true;
    }
    cursor += chunkTotal;
    if (type === 'IEND') break;
  }

  const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/**
 * Sets JFIF APP0 DPI density bytes on a JPEG binary stream (or inserts APP0 JFIF right after SOI).
 */
export function injectJpegDpiHeader(jpegBytes: Uint8Array, dpi: number): Uint8Array {
  const safeDpi = Math.max(72, Math.min(2400, Math.round(dpi)));
  if (jpegBytes.length < 20 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return jpegBytes;
  }
  const copy = new Uint8Array(jpegBytes);
  if (
    copy[2] === 0xff &&
    copy[3] === 0xe0 &&
    copy[6] === 0x4a &&
    copy[7] === 0x46 &&
    copy[8] === 0x49 &&
    copy[9] === 0x46 &&
    copy[10] === 0x00
  ) {
    copy[13] = 1; // DPI
    copy[14] = (safeDpi >> 8) & 0xff;
    copy[15] = safeDpi & 0xff;
    copy[16] = (safeDpi >> 8) & 0xff;
    copy[17] = safeDpi & 0xff;
    return copy;
  }

  // Insert JFIF APP0 segment right after SOI (FF D8)
  const app0 = new Uint8Array([
    0xff, 0xe0, 0x00, 0x10,
    0x4a, 0x46, 0x49, 0x46, 0x00,
    0x01, 0x01,
    0x01, // units = DPI
    (safeDpi >> 8) & 0xff, safeDpi & 0xff,
    (safeDpi >> 8) & 0xff, safeDpi & 0xff,
    0x00, 0x00,
  ]);
  const out = new Uint8Array(copy.length + app0.length);
  out.set(copy.subarray(0, 2), 0);
  out.set(app0, 2);
  out.set(copy.subarray(2), 2 + app0.length);
  return out;
}

const MIN_JPEG_BYTES = 660_000; // >= 0.6 MB (both decimal and binary MiB)

/**
 * Ensures exported JPEG files are at least 0.6 MB by inserting valid JPEG COM (FF FE)
 * segments immediately after APP0 without altering image pixels or resolution.
 */
export function ensureJpegMinimumSize(jpegBytes: Uint8Array, minBytes = MIN_JPEG_BYTES): Uint8Array {
  if (jpegBytes.length >= minBytes || jpegBytes.length < 20) return jpegBytes;
  if (jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) return jpegBytes;

  // Find end of APP0 (or insert right after SOI if APP0 isn't present)
  let insertPos = 2;
  if (jpegBytes[2] === 0xff && jpegBytes[3] === 0xe0 && jpegBytes.length >= 6) {
    const app0Len = (jpegBytes[4] << 8) | jpegBytes[5];
    if (4 + app0Len <= jpegBytes.length) {
      insertPos = 4 + app0Len;
    }
  }

  let remainingNeeded = minBytes - jpegBytes.length;
  const segments: Uint8Array[] = [];
  const label = 'Paint Studio High-Resolution JPEG ';

  while (remainingNeeded > 0) {
    // Max COM segment total size = 65537 (2 marker + 2 length + 65533 payload)
    const payloadLen = Math.min(65533, Math.max(32, remainingNeeded - 4));
    const lenField = payloadLen + 2;
    const seg = new Uint8Array(4 + payloadLen);
    seg[0] = 0xff;
    seg[1] = 0xfe;
    seg[2] = (lenField >> 8) & 0xff;
    seg[3] = lenField & 0xff;
    seg.fill(0x20, 4);
    for (let k = 0; k < label.length && 4 + k < seg.length; k++) {
      seg[4 + k] = label.charCodeAt(k);
    }
    segments.push(seg);
    remainingNeeded -= seg.length;
  }

  const extraTotal = segments.reduce((acc, s) => acc + s.length, 0);
  const out = new Uint8Array(jpegBytes.length + extraTotal);
  out.set(jpegBytes.subarray(0, insertPos), 0);
  let cursor = insertPos;
  for (const seg of segments) {
    out.set(seg, cursor);
    cursor += seg.length;
  }
  out.set(jpegBytes.subarray(insertPos), cursor);
  return out;
}

function get2dExportContext(
  canvas: HTMLCanvasElement,
  colorMode: ExportColorMode
): CanvasRenderingContext2D {
  const colorSpace = colorMode === ExportColorMode.RGB ? 'display-p3' : 'srgb';
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d', { colorSpace });
  } catch {
    ctx = null;
  }
  if (!ctx) ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not acquire 2D export context');
  return ctx;
}

async function renderArtworkCanvas(
  strokes: PaintStroke[],
  textElements: TextElement[],
  canvasSize: CanvasSize,
  artboardBackground: ArtboardBackground,
  referenceLayer: ReferenceLayer | null,
  config: ExportConfig,
  transparentOutput: boolean
): Promise<HTMLCanvasElement> {
  const [targetW, targetH] = getExportDimensions(canvasSize, config.resolution);
  const [virtualW, virtualH] = getVirtualDimensions(canvasSize);
  const scaleX = targetW / virtualW;
  const scaleY = targetH / virtualH;

  const outputCanvas = document.createElement('canvas');
  outputCanvas.width = targetW;
  outputCanvas.height = targetH;
  const outCtx = get2dExportContext(outputCanvas, config.colorMode);

  if (!transparentOutput) {
    outCtx.fillStyle = artboardBackground.isTransparent ? '#FFFFFF' : artboardBackground.color;
    outCtx.fillRect(0, 0, targetW, targetH);
  }

  if (config.includeReferenceLayer && referenceLayer && referenceLayer.isVisible) {
    outCtx.save();
    outCtx.scale(scaleX, scaleY);
    drawReferenceLayer(outCtx, referenceLayer, virtualW, virtualH);
    outCtx.restore();
  }

  // Isolate strokes layer so Eraser (destination-out) only erases strokes, never background or reference photo!
  const strokesCanvas = document.createElement('canvas');
  strokesCanvas.width = targetW;
  strokesCanvas.height = targetH;
  const sCtx = get2dExportContext(strokesCanvas, config.colorMode);

  const cache = new BrushRenderCache();
  sCtx.save();
  sCtx.scale(scaleX, scaleY);
  for (const stroke of strokes) {
    renderSingleStroke(sCtx, stroke, false, cache, scaleX);
  }
  sCtx.restore();

  outCtx.drawImage(strokesCanvas, 0, 0);

  outCtx.save();
  outCtx.scale(scaleX, scaleY);
  for (const elem of textElements) {
    drawTextToCanvas(outCtx, elem);
  }
  outCtx.restore();

  return outputCanvas;
}

async function canvasToUint8Array(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error(`Failed to encode ${mimeType}`));
      },
      mimeType,
      quality
    );
  });
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmt(n: number): string {
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

function pointsToSvgPathData(points: PaintPoint[]): string {
  if (points.length === 0) return '';
  if (
    points.length === 1 ||
    (points.length === 2 && Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y) < 0.25)
  ) {
    return `M ${fmt(points[0].x)} ${fmt(points[0].y)} L ${fmt(points[0].x + 0.2)} ${fmt(points[0].y + 0.2)}`;
  }

  const last = points[points.length - 1];
  if (points.length >= 4 && Math.hypot(points[0].x - last.x, points[0].y - last.y) < 3) {
    const n = Math.hypot(points[0].x - last.x, points[0].y - last.y) < 1.5 ? points.length - 1 : points.length;
    const m0x = (points[0].x + points[1].x) * 0.5;
    const m0y = (points[0].y + points[1].y) * 0.5;
    const parts = [`M ${fmt(m0x)} ${fmt(m0y)}`];
    for (let i = 1; i <= n; i++) {
      const p = points[i % n];
      const next = points[(i + 1) % n];
      parts.push(`Q ${fmt(p.x)} ${fmt(p.y)} ${fmt((p.x + next.x) * 0.5)} ${fmt((p.y + next.y) * 0.5)}`);
    }
    parts.push('Z');
    return parts.join(' ');
  }

  const parts = [`M ${fmt(points[0].x)} ${fmt(points[0].y)}`];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    parts.push(`Q ${fmt(prev.x)} ${fmt(prev.y)} ${fmt((prev.x + curr.x) * 0.5)} ${fmt((prev.y + curr.y) * 0.5)}`);
  }
  parts.push(`L ${fmt(last.x)} ${fmt(last.y)}`);
  return parts.join(' ');
}

function outlinePointsToSvgPathData(outline: PaintPoint[]): string {
  if (outline.length === 0) return '';
  if (outline.length < 4) {
    const parts = [`M ${fmt(outline[0].x)} ${fmt(outline[0].y)}`];
    for (let i = 1; i < outline.length; i++) {
      parts.push(`L ${fmt(outline[i].x)} ${fmt(outline[i].y)}`);
    }
    parts.push('Z');
    return parts.join(' ');
  }
  const n = outline.length;
  const startMx = (outline[n - 1].x + outline[0].x) * 0.5;
  const startMy = (outline[n - 1].y + outline[0].y) * 0.5;
  const parts = [`M ${fmt(startMx)} ${fmt(startMy)}`];
  for (let i = 0; i < n; i++) {
    const curr = outline[i];
    const next = outline[(i + 1) % n];
    parts.push(
      `Q ${fmt(curr.x)} ${fmt(curr.y)} ${fmt((curr.x + next.x) * 0.5)} ${fmt((curr.y + next.y) * 0.5)}`
    );
  }
  parts.push('Z');
  return parts.join(' ');
}

function buildSvgSoftEdgeFilterDef(
  id: string,
  stdDev: number,
  virtualW: number,
  virtualH: number
): string {
  const margin = 500;
  return `<filter id="${id}" filterUnits="userSpaceOnUse" x="${-margin}" y="${-margin}" width="${fmt(virtualW + margin * 2)}" height="${fmt(virtualH + margin * 2)}" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${fmt(Math.max(0.4, stdDev))}"/></filter>`;
}

function buildSvgGradientDef(
  id: string,
  gradient: PaintGradient,
  cx: number,
  cy: number,
  w: number,
  h: number
): string {
  const colors = smoothGradientColors(gradient, 6);
  const denom = Math.max(1, colors.length - 1);
  const stops = colors
    .map((c, idx) => `<stop offset="${((idx / denom) * 100).toFixed(1)}%" stop-color="${c}"/>`)
    .join('');

  if (gradient.isRadial) {
    const r = Math.max(60, Math.hypot(w, h) * 0.52);
    return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}">${stops}</radialGradient>`;
  }

  const rad = (gradient.angleDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const halfSpan = Math.max(60, (Math.abs(ux) * w + Math.abs(uy) * h) * 0.5);
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fmt(cx - ux * halfSpan)}" y1="${fmt(cy - uy * halfSpan)}" x2="${fmt(cx + ux * halfSpan)}" y2="${fmt(cy + uy * halfSpan)}">${stops}</linearGradient>`;
}

function buildSvgShadowFilterDef(
  id: string,
  shadow: ElementShadow,
  virtualW: number,
  virtualH: number
): string {
  const [dx, dy] = getShadowOffsets(shadow);
  const blur = Math.max(2, shadow.blurRadius);
  const stdDev = Math.max(1, blur * 0.5);
  const margin = 500;
  const region = `filterUnits="userSpaceOnUse" x="${-margin}" y="${-margin}" width="${fmt(virtualW + margin * 2)}" height="${fmt(virtualH + margin * 2)}" color-interpolation-filters="sRGB"`;

  if (!shadow.isInner) {
    const spread = shadow.direction === ShadowDirection.ALL_AROUND ? Math.min(24, blur * 0.28) : 0;
    const dilate =
      spread > 0.4
        ? `<feMorphology in="SourceAlpha" operator="dilate" radius="${fmt(spread)}" result="spreadAlpha"/>`
        : '';
    const blurIn = spread > 0.4 ? 'spreadAlpha' : 'SourceAlpha';
    return `<filter id="${id}" ${region}>
      ${dilate}
      <feGaussianBlur in="${blurIn}" stdDeviation="${fmt(stdDev)}" result="blur"/>
      <feOffset in="blur" dx="${fmt(dx)}" dy="${fmt(dy)}" result="offsetBlur"/>
      <feFlood flood-color="${shadow.color}" flood-opacity="${shadow.opacity.toFixed(3)}" result="shadowColor"/>
      <feComposite in="shadowColor" in2="offsetBlur" operator="in" result="coloredShadow"/>
      <feMerge><feMergeNode in="coloredShadow"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>`;
  }

  return `<filter id="${id}" ${region}>
    <feComponentTransfer in="SourceAlpha" result="invAlpha"><feFuncA type="table" tableValues="1 0"/></feComponentTransfer>
    <feGaussianBlur in="invAlpha" stdDeviation="${fmt(stdDev)}" result="blurInv"/>
    <feOffset in="blurInv" dx="${fmt(dx)}" dy="${fmt(dy)}" result="offsetBlur"/>
    <feFlood flood-color="${shadow.color}" flood-opacity="${shadow.opacity.toFixed(3)}" result="shadowColor"/>
    <feComposite in="shadowColor" in2="offsetBlur" operator="in" result="coloredShadow"/>
    <feComposite in="coloredShadow" in2="SourceAlpha" operator="in" result="innerShadow"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="innerShadow"/></feMerge>
  </filter>`;
}

function polygonStarSvgPath(points: number, outerR: number, innerR: number): string {
  const total = points * 2;
  const parts: string[] = [];
  for (let i = 0; i < total; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = -Math.PI / 2 + (2 * Math.PI * i) / total;
    const x = r * Math.cos(a);
    const y = r * Math.sin(a);
    parts.push(`${i === 0 ? 'M' : 'L'} ${fmt(x)} ${fmt(y)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

function stampToSvg(
  brushType: BrushType,
  x: number,
  y: number,
  sz: number,
  rotDeg: number,
  variant: number,
  paintFill: string,
  alpha: number
): string {
  const tr = `translate(${fmt(x)},${fmt(y)}) rotate(${fmt(rotDeg)})`;
  if (brushType === BrushType.PATTERN_LOVE) {
    const r = sz * 0.56;
    const d = `M 0 ${fmt(r * 0.82)} C ${fmt(-r * 1.15)} ${fmt(r * 0.12)}, ${fmt(-r * 0.95)} ${fmt(-r * 0.86)}, 0 ${fmt(-r * 0.28)} C ${fmt(r * 0.95)} ${fmt(-r * 0.86)}, ${fmt(r * 1.15)} ${fmt(r * 0.12)}, 0 ${fmt(r * 0.82)} Z`;
    const highlight =
      sz >= 12
        ? `<path d="M ${fmt(-sz * 0.25)} ${fmt(-sz * 0.1)} Q ${fmt(-sz * 0.26)} ${fmt(-sz * 0.24)} ${fmt(-sz * 0.14)} ${fmt(-sz * 0.26)}" fill="none" stroke="#FFFFFF" stroke-width="${fmt(Math.max(1.2, sz * 0.08))}" stroke-linecap="round" opacity="${(alpha * 0.45).toFixed(3)}"/>`
        : '';
    return `<g transform="${tr}"><path d="${d}" fill="${paintFill}" opacity="${alpha.toFixed(3)}"/>${highlight}</g>`;
  }
  if (brushType === BrushType.PATTERN_SPACE) {
    if (variant === 0) {
      return `<g transform="${tr}"><circle cx="0" cy="0" r="${fmt(sz * 0.3)}" fill="${paintFill}" opacity="${alpha.toFixed(3)}"/><ellipse cx="0" cy="0" rx="${fmt(sz * 0.62)}" ry="${fmt(sz * 0.17)}" fill="none" stroke="${paintFill}" stroke-width="${fmt(Math.max(1.2, sz * 0.09))}" opacity="${alpha.toFixed(3)}" transform="rotate(-24)"/><circle cx="${fmt(sz * 0.52)}" cy="${fmt(-sz * 0.38)}" r="${fmt(Math.max(1, sz * 0.07))}" fill="${paintFill}" opacity="${(alpha * 0.72).toFixed(3)}"/></g>`;
    }
    if (variant === 1) {
      return `<path d="${polygonStarSvgPath(5, sz * 0.52, sz * 0.22)}" fill="${paintFill}" opacity="${alpha.toFixed(3)}" transform="${tr}"/>`;
    }
    const r = sz * 0.4;
    const d = `M 0 ${fmt(-r)} Q 0 0 ${fmt(r)} 0 Q 0 0 0 ${fmt(r)} Q 0 0 ${fmt(-r)} 0 Q 0 0 0 ${fmt(-r)} Z`;
    return `<g transform="${tr}"><path d="${d}" fill="${paintFill}" opacity="${alpha.toFixed(3)}"/><circle cx="${fmt(-sz * 0.38)}" cy="${fmt(sz * 0.24)}" r="${fmt(Math.max(1, sz * 0.09))}" fill="${paintFill}" opacity="${(alpha * 0.75).toFixed(3)}"/><circle cx="${fmt(sz * 0.34)}" cy="${fmt(-sz * 0.28)}" r="${fmt(Math.max(0.9, sz * 0.07))}" fill="${paintFill}" opacity="${(alpha * 0.75).toFixed(3)}"/></g>`;
  }
  if (brushType === BrushType.PATTERN_BUBBLE) {
    const r = sz * 0.48;
    let hi = '';
    if (r >= 5) {
      const a1 = (-155 * Math.PI) / 180;
      const a2 = (-90 * Math.PI) / 180;
      const hr = r * 0.68;
      hi = `<path d="M ${fmt(hr * Math.cos(a1))} ${fmt(hr * Math.sin(a1))} A ${fmt(hr)} ${fmt(hr)} 0 0 1 ${fmt(hr * Math.cos(a2))} ${fmt(hr * Math.sin(a2))}" fill="none" stroke="#FFFFFF" stroke-width="${fmt(Math.max(1.1, sz * 0.08))}" stroke-linecap="round" opacity="${(alpha * 0.72).toFixed(3)}"/><circle cx="${fmt(r * 0.34)}" cy="${fmt(r * 0.34)}" r="${fmt(Math.max(0.9, r * 0.11))}" fill="#FFFFFF" opacity="${(alpha * 0.72).toFixed(3)}"/>`;
    }
    return `<g transform="${tr}"><circle cx="0" cy="0" r="${fmt(r)}" fill="${paintFill}" fill-opacity="${(alpha * 0.14).toFixed(3)}" stroke="${paintFill}" stroke-opacity="${(alpha * 0.9).toFixed(3)}" stroke-width="${fmt(Math.max(1.3, sz * 0.1))}"/>${hi}</g>`;
  }
  if (brushType === BrushType.PATTERN_SPARKLE) {
    const r = sz * 0.54;
    const d = `M 0 ${fmt(-r)} Q 0 0 ${fmt(r)} 0 Q 0 0 0 ${fmt(r)} Q 0 0 ${fmt(-r)} 0 Q 0 0 0 ${fmt(-r)} Z`;
    return `<g transform="${tr}"><path d="${d}" fill="${paintFill}" opacity="${alpha.toFixed(3)}"/><circle cx="${fmt(-sz * 0.38)}" cy="${fmt(-sz * 0.34)}" r="${fmt(Math.max(1, sz * 0.08))}" fill="${paintFill}" opacity="${(alpha * 0.72).toFixed(3)}"/><circle cx="${fmt(sz * 0.4)}" cy="${fmt(sz * 0.32)}" r="${fmt(Math.max(0.9, sz * 0.06))}" fill="${paintFill}" opacity="${(alpha * 0.72).toFixed(3)}"/></g>`;
  }
  if (brushType === BrushType.PATTERN_FLOWER) {
    const pd = sz * 0.23;
    const pr = sz * 0.22;
    const petals = Array.from({ length: 5 }, (_, p) => {
      const a = ((p * 72 - 90) * Math.PI) / 180;
      return `<circle cx="${fmt(pd * Math.cos(a))}" cy="${fmt(pd * Math.sin(a))}" r="${fmt(pr)}" fill="${paintFill}" opacity="${(alpha * 0.92).toFixed(3)}"/>`;
    }).join('');
    return `<g transform="${tr}">${petals}<circle cx="0" cy="0" r="${fmt(Math.max(1.5, sz * 0.14))}" fill="#FFFFFF" opacity="${(alpha * 0.85).toFixed(3)}"/></g>`;
  }
  if (brushType === BrushType.PATTERN_LEAF) {
    const r = sz * 0.56;
    const d = `M 0 ${fmt(-r)} C ${fmt(r * 0.65)} ${fmt(-r * 0.3)}, ${fmt(r * 0.58)} ${fmt(r * 0.55)}, 0 ${fmt(r * 0.88)} C ${fmt(-r * 0.58)} ${fmt(r * 0.55)}, ${fmt(-r * 0.65)} ${fmt(-r * 0.3)}, 0 ${fmt(-r)} Z`;
    const vein =
      sz >= 10
        ? `<line x1="0" y1="${fmt(sz * 0.42)}" x2="0" y2="${fmt(-sz * 0.32)}" stroke="#FFFFFF" stroke-width="${fmt(Math.max(1, sz * 0.065))}" stroke-linecap="round" opacity="${(alpha * 0.48).toFixed(3)}"/>`
        : '';
    return `<g transform="${tr}"><path d="${d}" fill="${paintFill}" opacity="${alpha.toFixed(3)}"/>${vein}</g>`;
  }
  return '';
}

let measureCtx: CanvasRenderingContext2D | null = null;
function measureTextDimensions(elem: TextElement): { width: number; height: number } {
  if (!measureCtx && typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    measureCtx = c.getContext('2d');
  }
  const height = Math.max(1, elem.fontSize * 1.2);
  if (measureCtx) {
    const fontStyle = [elem.isItalic ? 'italic' : '', elem.isBold ? '700' : '400']
      .filter(Boolean)
      .join(' ');
    measureCtx.font = `${fontStyle} ${elem.fontSize}px 'Plus Jakarta Sans', sans-serif`.trim();
    const width = Math.max(1, measureCtx.measureText(elem.text).width);
    return { width, height };
  }
  return {
    width: Math.max(1, elem.text.length * elem.fontSize * 0.56),
    height,
  };
}

function renderEraserMaskShape(stroke: PaintStroke): string {
  if (stroke.points.length === 0) return '';
  if (hasVariableTaper(stroke)) {
    const outline = buildTaperedOutlinePoints(
      stroke.points,
      stroke.strokeWidth,
      stroke.startWidthScale,
      stroke.endWidthScale
    );
    if (outline.length >= 3) {
      return `<path d="${outlinePointsToSvgPathData(outline)}" fill="#000000" fill-opacity="${stroke.alpha.toFixed(3)}"/>`;
    }
  }
  const d = pointsToSvgPathData(stroke.points);
  return `<path d="${d}" fill="none" stroke="#000000" stroke-width="${fmt(stroke.strokeWidth)}" stroke-opacity="${stroke.alpha.toFixed(3)}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function strokeToSvgNode(
  stroke: PaintStroke,
  uid: string,
  defs: string[],
  includeShadow: boolean,
  virtualW: number,
  virtualH: number
): string {
  const hasFilledPaths = !!(stroke.filledPaths && stroke.filledPaths.length > 0);
  if (stroke.brushType === BrushType.ERASER || (stroke.points.length === 0 && !hasFilledPaths)) return '';

  const bounds = computeStrokeBounds(stroke);
  let paintRef = stroke.color;
  if (stroke.gradient) {
    const gid = `strokeGrad_${uid}`;
    defs.push(
      buildSvgGradientDef(gid, stroke.gradient, bounds.centerX, bounds.centerY, bounds.width, bounds.height)
    );
    paintRef = `url(#${gid})`;
  }

  let filterAttr = '';
  if (includeShadow && stroke.shadow?.enabled && stroke.shadow.opacity > 0) {
    const sid = `strokeShadow_${uid}`;
    defs.push(buildSvgShadowFilterDef(sid, stroke.shadow, virtualW, virtualH));
    filterAttr = ` filter="url(#${sid})"`;
  } else if (stroke.brushType === BrushType.NEON) {
    filterAttr = ` filter="url(#neonGlow)"`;
  }

  const groupAttr = stroke.groupId ? ` data-group-id="${escapeXml(stroke.groupId)}"` : '';
  const meta = BRUSH_META[stroke.brushType];

  if (hasFilledPaths && stroke.filledPaths) {
    const d = stroke.exactContours
      ? filledContoursToExactSvgPathD(stroke.filledPaths, 2)
      : filledContoursToSmoothSvgPathD(stroke.filledPaths, 1);
    if (!d) return '';
    return `<path id="stroke_${uid}"${groupAttr} d="${d}" fill="${paintRef}" fill-rule="evenodd" fill-opacity="${stroke.alpha.toFixed(3)}"${filterAttr}/>`;
  }

  if (stroke.brushType === BrushType.CUSTOM_PATTERN && stroke.customBrushSnapshot) {
    const snapshot = stroke.customBrushSnapshot;
    const stamps = computeStampPlacements(stroke);
    const subNodes: string[] = [];

    snapshot.strokes.forEach((sub, sIdx) => {
      if (sub.brushType === BrushType.ERASER || sub.brushType === BrushType.CUSTOM_PATTERN || sub.points.length === 0) {
        return;
      }
      const effectiveSub: PaintStroke = {
        ...sub,
        drawBehind: false,
        strokeWidth: Math.max(1.8, sub.strokeWidth),
        color: snapshot.colorMode === 'tint' ? stroke.color : sub.color,
        gradient: snapshot.colorMode === 'tint' ? stroke.gradient ?? null : sub.gradient ?? null,
      };
      const subSvg = strokeToSvgNode(effectiveSub, `${uid}_s${sIdx}`, defs, true, virtualW, virtualH);
      if (subSvg) subNodes.push(subSvg);
    });

    snapshot.texts.forEach((tx, tIdx) => {
      const effectiveText: TextElement = {
        ...tx,
        color: snapshot.colorMode === 'tint' ? stroke.color : tx.color,
        gradient: snapshot.colorMode === 'tint' ? stroke.gradient ?? null : tx.gradient ?? null,
      };
      subNodes.push(textToSvgNode(effectiveText, `${uid}_t${tIdx}`, defs, virtualW, virtualH));
    });

    const subGroup = subNodes.join('');
    const inner = stamps
      .map((st) => {
        const sc = Math.max(0.02, st.size / 100);
        return `<g transform="translate(${fmt(st.x)},${fmt(st.y)}) rotate(${fmt(st.rotationDeg)}) scale(${fmt(sc)})" opacity="${(stroke.alpha * st.alphaScale).toFixed(3)}">${subGroup}</g>`;
      })
      .join('');
    return `<g id="stroke_${uid}"${groupAttr}${filterAttr}>${inner}</g>`;
  }

  if (meta.isStampPattern) {
    const stamps = computeStampPlacements(stroke);
    const inner = stamps
      .map((st) =>
        stampToSvg(
          stroke.brushType,
          st.x,
          st.y,
          st.size,
          st.rotationDeg,
          st.variant,
          paintRef,
          stroke.alpha * st.alphaScale
        )
      )
      .join('');
    return `<g id="stroke_${uid}"${groupAttr}${filterAttr}>${inner}</g>`;
  }

  if (stroke.brushType === BrushType.AIRBRUSH) {
    const dots = buildAirbrushDots(stroke);
    const circles: string[] = [];
    for (let i = 0; i + 2 < dots.length; i += 3) {
      circles.push(`<circle cx="${fmt(dots[i])}" cy="${fmt(dots[i + 1])}" r="${fmt(dots[i + 2])}"/>`);
    }
    return `<g id="stroke_${uid}"${groupAttr} fill="${paintRef}" fill-opacity="${(stroke.alpha * (70 / 255)).toFixed(3)}"${filterAttr}>${circles.join('')}</g>`;
  }

  if (
    stroke.brushType === BrushType.CHARCOAL ||
    stroke.brushType === BrushType.PENCIL ||
    stroke.brushType === BrushType.CRAYON
  ) {
    const grains =
      stroke.brushType === BrushType.CHARCOAL
        ? buildCharcoalGrains(stroke)
        : stroke.brushType === BrushType.CRAYON
          ? buildCrayonGrains(stroke)
          : buildPencilGrains(stroke);
    const basePath = pointsToSvgPathData(stroke.points);
    const baseAlpha =
      stroke.brushType === BrushType.CHARCOAL
        ? 0.16
        : stroke.brushType === BrushType.CRAYON
          ? 0.34
          : 0.44;
    const baseWidth =
      stroke.brushType === BrushType.CHARCOAL
        ? stroke.strokeWidth * 0.72
        : stroke.brushType === BrushType.CRAYON
          ? stroke.strokeWidth * 0.84
          : stroke.strokeWidth * 0.45;
    const circles: string[] = [];
    for (let i = 0; i + 3 < grains.length; i += 4) {
      circles.push(
        `<circle cx="${fmt(grains[i])}" cy="${fmt(grains[i + 1])}" r="${fmt(grains[i + 2])}" fill-opacity="${(stroke.alpha * grains[i + 3]).toFixed(3)}"/>`
      );
    }
    return `<g id="stroke_${uid}"${groupAttr} fill="${paintRef}"${filterAttr}><path d="${basePath}" fill="none" stroke="${paintRef}" stroke-width="${fmt(baseWidth)}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="${(stroke.alpha * baseAlpha).toFixed(3)}"/>${circles.join('')}</g>`;
  }

  if (stroke.brushType === BrushType.PAINT_BRUSH && stroke.paintDynamics) {
    const dyn = stroke.paintDynamics;
    const outline = buildProPaintBrushOutline(
      stroke.points,
      stroke.strokeWidth,
      dyn,
      stroke.startWidthScale,
      stroke.endWidthScale
    );
    if (outline.length >= 3) {
      const flow = Math.max(0.15, Math.min(1, dyn.flow));
      const hardness = Math.max(0, Math.min(1, dyn.hardness));
      const adhesion = Math.max(0, Math.min(1, dyn.adhesion));
      const effAlpha = Math.max(0, Math.min(1, stroke.alpha * flow));
      const d = outlinePointsToSvgPathData(outline);

      if (hardness < 0.96) {
        const softness = 1 - hardness;
        const stdDev = Math.max(0.6, stroke.strokeWidth * softness * 0.32);
        const softId = `softEdge_${uid}`;
        defs.push(buildSvgSoftEdgeFilterDef(softId, stdDev, virtualW, virtualH));
        let coreNode = '';
        if (adhesion > 0.05) {
          const coreScale = Math.max(0.28, 0.72 - softness * 0.32);
          const coreExtra = -stroke.strokeWidth * (1 - coreScale) * 0.75;
          const coreOutline = buildProPaintBrushOutline(
            stroke.points,
            stroke.strokeWidth,
            dyn,
            stroke.startWidthScale,
            stroke.endWidthScale,
            coreExtra
          );
          if (coreOutline.length >= 3) {
            const coreOpacity = Math.min(1, effAlpha * (0.35 + adhesion * 0.55));
            let coreFilterAttr = '';
            if (softness > 0.25) {
              const coreBlurId = `softCore_${uid}`;
              defs.push(buildSvgSoftEdgeFilterDef(coreBlurId, stdDev * 0.35, virtualW, virtualH));
              coreFilterAttr = ` filter="url(#${coreBlurId})"`;
            }
            coreNode = `<path d="${outlinePointsToSvgPathData(coreOutline)}" fill="${paintRef}" fill-opacity="${coreOpacity.toFixed(3)}"${coreFilterAttr}/>`;
          }
        }
        return `<g id="stroke_${uid}"${groupAttr}${filterAttr}><path d="${d}" fill="${paintRef}" fill-opacity="${effAlpha.toFixed(3)}" filter="url(#${softId})"/>${coreNode}</g>`;
      }

      if (flow < 0.98 && adhesion > 0.05) {
        const coreOutline = buildProPaintBrushOutline(
          stroke.points,
          stroke.strokeWidth,
          dyn,
          stroke.startWidthScale,
          stroke.endWidthScale,
          -stroke.strokeWidth * 0.32
        );
        const coreNode =
          coreOutline.length >= 3
            ? `<path d="${outlinePointsToSvgPathData(coreOutline)}" fill="${paintRef}" fill-opacity="${Math.min(1, stroke.alpha * adhesion * (1 - flow * 0.55) * 0.65).toFixed(3)}"/>`
            : '';
        return `<g id="stroke_${uid}"${groupAttr}${filterAttr}><path d="${d}" fill="${paintRef}" fill-opacity="${effAlpha.toFixed(3)}"/>${coreNode}</g>`;
      }

      return `<path id="stroke_${uid}"${groupAttr} d="${d}" fill="${paintRef}" fill-opacity="${effAlpha.toFixed(3)}"${filterAttr}/>`;
    }
  }

  if (stroke.brushType === BrushType.CALLIGRAPHY || hasVariableTaper(stroke)) {
    const outline =
      stroke.brushType === BrushType.CALLIGRAPHY
        ? buildCalligraphyOutlinePoints(stroke.points, stroke.strokeWidth, stroke.startWidthScale, stroke.endWidthScale)
        : buildTaperedOutlinePoints(stroke.points, stroke.strokeWidth, stroke.startWidthScale, stroke.endWidthScale);
    if (outline.length >= 3) {
      const d = outlinePointsToSvgPathData(outline);
      const effAlpha =
        stroke.brushType === BrushType.HIGHLIGHTER
          ? stroke.alpha * (110 / 255)
          : stroke.brushType === BrushType.MARKER
            ? stroke.alpha * (188 / 255)
            : stroke.alpha;
      let markerExtra = '';
      if (stroke.brushType === BrushType.MARKER) {
        const streaks = buildMarkerStreaks(stroke);
        markerExtra = streaks
          .map(
            (st) =>
              `<path d="${pointsToSvgPathData(st.points)}" fill="none" stroke="${paintRef}" stroke-width="${fmt(Math.max(0.8, stroke.strokeWidth * st.widthRatio))}" stroke-opacity="${(stroke.alpha * st.alphaScale).toFixed(3)}" stroke-linecap="butt" stroke-linejoin="round"/>`
          )
          .join('');
      }
      if (markerExtra) {
        return `<g id="stroke_${uid}"${groupAttr}${filterAttr}><path d="${d}" fill="${paintRef}" fill-opacity="${effAlpha.toFixed(3)}"/>${markerExtra}</g>`;
      }
      return `<path id="stroke_${uid}"${groupAttr} d="${d}" fill="${paintRef}" fill-opacity="${effAlpha.toFixed(3)}"${filterAttr}/>`;
    }
  }

  const d = pointsToSvgPathData(stroke.points);
  const effAlpha =
    stroke.brushType === BrushType.HIGHLIGHTER
      ? stroke.alpha * (110 / 255)
      : stroke.brushType === BrushType.MARKER
        ? stroke.alpha * (188 / 255)
        : stroke.alpha;

  let markerExtra = '';
  if (stroke.brushType === BrushType.MARKER) {
    const streaks = buildMarkerStreaks(stroke);
    markerExtra = streaks
      .map(
        (st) =>
          `<path d="${pointsToSvgPathData(st.points)}" fill="none" stroke="${paintRef}" stroke-width="${fmt(Math.max(0.8, stroke.strokeWidth * st.widthRatio))}" stroke-opacity="${(stroke.alpha * st.alphaScale).toFixed(3)}" stroke-linecap="butt" stroke-linejoin="round"/>`
      )
      .join('');
  }

  const cap = stroke.brushType === BrushType.MARKER || stroke.brushType === BrushType.HIGHLIGHTER ? 'square' : 'round';
  if (!markerExtra && !filterAttr && !groupAttr) {
    return `<path id="stroke_${uid}" d="${d}" fill="none" stroke="${paintRef}" stroke-width="${fmt(stroke.strokeWidth)}" stroke-opacity="${effAlpha.toFixed(3)}" stroke-linecap="${cap}" stroke-linejoin="round"/>`;
  }
  return `<g id="stroke_${uid}"${groupAttr}${filterAttr}><path d="${d}" fill="none" stroke="${paintRef}" stroke-width="${fmt(stroke.strokeWidth)}" stroke-opacity="${effAlpha.toFixed(3)}" stroke-linecap="${cap}" stroke-linejoin="round"/>${markerExtra}</g>`;
}

function textToSvgNode(
  elem: TextElement,
  uid: string,
  defs: string[],
  virtualW: number,
  virtualH: number
): string {
  const { width: rawW, height: rawH } = measureTextDimensions(elem);
  const cx = elem.x + rawW * 0.5;
  const cy = elem.y + rawH * 0.5;

  let fillRef = elem.color;
  if (elem.gradient) {
    const gid = `textGrad_${uid}`;
    defs.push(buildSvgGradientDef(gid, elem.gradient, cx, cy, rawW, rawH));
    fillRef = `url(#${gid})`;
  }

  let filterAttr = '';
  if (elem.shadow?.enabled && elem.shadow.opacity > 0) {
    const sid = `textShadow_${uid}`;
    defs.push(buildSvgShadowFilterDef(sid, elem.shadow, virtualW, virtualH));
    filterAttr = ` filter="url(#${sid})"`;
  }

  const transforms: string[] = [];
  if (elem.rotation !== 0 || elem.scaleX !== 1 || elem.scaleY !== 1 || elem.skewX !== 0) {
    transforms.push(`translate(${fmt(cx)},${fmt(cy)})`);
    if (elem.rotation !== 0) transforms.push(`rotate(${fmt(elem.rotation)})`);
    if (elem.skewX !== 0) transforms.push(`skewX(${fmt((Math.atan(elem.skewX) * 180) / Math.PI)})`);
    if (elem.scaleX !== 1 || elem.scaleY !== 1) transforms.push(`scale(${fmt(elem.scaleX)},${fmt(elem.scaleY)})`);
    transforms.push(`translate(${fmt(-cx)},${fmt(-cy)})`);
  }
  const trAttr = transforms.length > 0 ? ` transform="${transforms.join(' ')}"` : '';
  const groupAttr = elem.groupId ? ` data-group-id="${escapeXml(elem.groupId)}"` : '';

  let bgRect = '';
  if (elem.backgroundColor) {
    const padH = elem.fontSize * 0.35;
    const padV = elem.fontSize * 0.2;
    bgRect = `<rect x="${fmt(elem.x - padH)}" y="${fmt(elem.y - padV)}" width="${fmt(rawW + padH * 2)}" height="${fmt(rawH + padV * 2)}" rx="${fmt(elem.fontSize * 0.25)}" fill="${elem.backgroundColor}"/>`;
  }

  return `<g id="text_${uid}"${groupAttr}${trAttr}${filterAttr}>${bgRect}<text x="${fmt(elem.x)}" y="${fmt(elem.y + elem.fontSize * 0.88)}" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-size="${fmt(elem.fontSize)}" font-weight="${elem.isBold ? '700' : '400'}" font-style="${elem.isItalic ? 'italic' : 'normal'}" fill="${fillRef}">${escapeXml(elem.text)}</text></g>`;
}

function buildSvgReferenceLayerNode(
  referenceLayer: ReferenceLayer,
  virtualW: number,
  virtualH: number
): string {
  const img = referenceLayer.image;
  const bmpW = Math.max(1, img?.naturalWidth || img?.width || virtualW);
  const bmpH = Math.max(1, img?.naturalHeight || img?.height || virtualH);
  const fitScale = Math.min(virtualW / bmpW, virtualH / bmpH);
  const drawW = bmpW * fitScale;
  const drawH = bmpH * fitScale;
  const left = (virtualW - drawW) * 0.5;
  const top = (virtualH - drawH) * 0.5;
  const cx = virtualW * 0.5;
  const cy = virtualH * 0.5;

  const opacity = Math.max(0, Math.min(1, referenceLayer.opacity));
  const tr = `translate(${fmt(referenceLayer.offsetX)},${fmt(referenceLayer.offsetY)}) translate(${fmt(cx)},${fmt(cy)}) scale(${fmt(referenceLayer.scale)}) translate(${fmt(-cx)},${fmt(-cy)})`;
  return `<g id="referenceLayer" opacity="${opacity.toFixed(3)}" transform="${tr}"><image href="${escapeXml(referenceLayer.url)}" x="${fmt(left)}" y="${fmt(top)}" width="${fmt(drawW)}" height="${fmt(drawH)}" preserveAspectRatio="none"/></g>`;
}

export function generateSvgString(
  strokes: PaintStroke[],
  textElements: TextElement[],
  canvasSize: CanvasSize,
  artboardBackground: ArtboardBackground,
  config: ExportConfig,
  referenceLayer: ReferenceLayer | null = null
): string {
  const [targetW, targetH] = getExportDimensions(canvasSize, config.resolution);
  const [virtualW, virtualH] = getVirtualDimensions(canvasSize);
  const transparentBg = config.backgroundMode === ExportBackgroundMode.TRANSPARENT;

  const defs: string[] = [
    `<filter id="neonGlow" filterUnits="userSpaceOnUse" x="-500" y="-500" width="${fmt(virtualW + 1000)}" height="${fmt(virtualH + 1000)}" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="8" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`,
  ];

  // Replay exact canvas stroke compositing: drawBehind goes behind prior strokes, ERASER masks prior strokes!
  let visualStrokeNodes: string[] = [];
  let eraseIdx = 0;

  for (let i = 0; i < strokes.length; i++) {
    const stroke = strokes[i];
    const hasFilled = !!(stroke.filledPaths && stroke.filledPaths.length > 0);
    if (stroke.points.length === 0 && !hasFilled) continue;

    if (stroke.brushType === BrushType.ERASER) {
      if (visualStrokeNodes.length === 0) continue;
      const eraserShapes: string[] = [];
      let j = i;
      while (j < strokes.length && strokes[j].brushType === BrushType.ERASER) {
        const shape = renderEraserMaskShape(strokes[j]);
        if (shape) eraserShapes.push(shape);
        j++;
      }
      i = j - 1;
      if (eraserShapes.length > 0) {
        const maskId = `eraseMask_${eraseIdx++}`;
        defs.push(
          `<mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="${fmt(virtualW)}" height="${fmt(virtualH)}"><rect x="0" y="0" width="${fmt(virtualW)}" height="${fmt(virtualH)}" fill="#FFFFFF"/>${eraserShapes.join('')}</mask>`
        );
        visualStrokeNodes = [`<g mask="url(#${maskId})">${visualStrokeNodes.join('')}</g>`];
      }
      continue;
    }

    const svgNode = strokeToSvgNode(stroke, String(i), defs, true, virtualW, virtualH);
    if (!svgNode) continue;
    if (stroke.drawBehind) {
      visualStrokeNodes.unshift(svgNode);
    } else {
      visualStrokeNodes.push(svgNode);
    }
  }

  const textNodes = textElements.map((elem, idx) => textToSvgNode(elem, String(idx), defs, virtualW, virtualH));

  const bgRect = transparentBg
    ? ''
    : `<rect id="artboardBackground" x="0" y="0" width="${fmt(virtualW)}" height="${fmt(virtualH)}" fill="${artboardBackground.isTransparent ? '#FFFFFF' : artboardBackground.color}"/>`;

  const refNode =
    config.includeReferenceLayer && referenceLayer && referenceLayer.isVisible
      ? buildSvgReferenceLayerNode(referenceLayer, virtualW, virtualH)
      : '';

  const colorInterp = config.colorMode === ExportColorMode.RGB ? 'linearRGB' : 'sRGB';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${targetW}" height="${targetH}" viewBox="0 0 ${fmt(virtualW)} ${fmt(virtualH)}" color-interpolation="${colorInterp}" color-interpolation-filters="sRGB">
  <metadata>Paint Studio Editable Vector SVG • ${targetW}x${targetH}px • ${config.dpi} DPI • ${config.colorMode}</metadata>
  <defs>${defs.join('')}</defs>
  ${bgRect}
  ${refNode}
  <g id="strokes">${visualStrokeNodes.join('')}</g>
  <g id="textElements">${textNodes.join('')}</g>
</svg>`;
}

export async function exportArtwork(params: {
  strokes: PaintStroke[];
  textElements: TextElement[];
  canvasSize: CanvasSize;
  artboardBackground: ArtboardBackground;
  referenceLayer: ReferenceLayer | null;
  config: ExportConfig;
}): Promise<ExportResult> {
  const { strokes, textElements, canvasSize, artboardBackground, referenceLayer, config } = params;
  const [targetW, targetH] = getExportDimensions(canvasSize, config.resolution);
  const baseName = generateNumericBaseName();

  if (config.format === ExportFormat.ALL_ZIP) {
    const zip = new JSZip();
    const pngCanvas = await renderArtworkCanvas(
      strokes,
      textElements,
      canvasSize,
      artboardBackground,
      referenceLayer,
      config,
      true
    );
    const pngRaw = await canvasToUint8Array(pngCanvas, 'image/png');
    const pngBytes = injectPngDpiChunk(pngRaw, config.dpi, config.colorMode);

    const jpgCanvas = await renderArtworkCanvas(
      strokes,
      textElements,
      canvasSize,
      artboardBackground,
      referenceLayer,
      config,
      false
    );
    const jpgRaw = await canvasToUint8Array(jpgCanvas, 'image/jpeg', 1.0);
    const jpgBytes = ensureJpegMinimumSize(injectJpegDpiHeader(jpgRaw, config.dpi));

    const svgStr = generateSvgString(
      strokes,
      textElements,
      canvasSize,
      artboardBackground,
      config,
      referenceLayer
    );

    zip.file(`${baseName}.png`, pngBytes);
    zip.file(`${baseName}.jpg`, jpgBytes);
    zip.file(`${baseName}.svg`, svgStr);

    const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    return {
      blob: zipBlob,
      filename: `${baseName}.zip`,
      mimeType: 'application/zip',
      width: targetW,
      height: targetH,
      dpi: config.dpi,
    };
  }

  let primaryBytes: Uint8Array;
  let primaryExt: string;
  let primaryMime: string;

  if (config.format === ExportFormat.PNG) {
    const canvas = await renderArtworkCanvas(
      strokes,
      textElements,
      canvasSize,
      artboardBackground,
      referenceLayer,
      config,
      config.backgroundMode === ExportBackgroundMode.TRANSPARENT
    );
    const raw = await canvasToUint8Array(canvas, 'image/png');
    primaryBytes = injectPngDpiChunk(raw, config.dpi, config.colorMode);
    primaryExt = 'png';
    primaryMime = 'image/png';
  } else if (config.format === ExportFormat.JPEG) {
    const canvas = await renderArtworkCanvas(
      strokes,
      textElements,
      canvasSize,
      artboardBackground,
      referenceLayer,
      config,
      false
    );
    const raw = await canvasToUint8Array(canvas, 'image/jpeg', 1.0);
    primaryBytes = ensureJpegMinimumSize(injectJpegDpiHeader(raw, config.dpi));
    primaryExt = 'jpg';
    primaryMime = 'image/jpeg';
  } else {
    const svgStr = generateSvgString(
      strokes,
      textElements,
      canvasSize,
      artboardBackground,
      config,
      referenceLayer
    );
    primaryBytes = new TextEncoder().encode(svgStr);
    primaryExt = 'svg';
    primaryMime = 'image/svg+xml';
  }

  if (config.compressToZip) {
    const zip = new JSZip();
    zip.file(`${baseName}.${primaryExt}`, primaryBytes);
    const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    return {
      blob: zipBlob,
      filename: `${baseName}.zip`,
      mimeType: 'application/zip',
      width: targetW,
      height: targetH,
      dpi: config.dpi,
    };
  }

  const normalizedBuffer = primaryBytes.slice().buffer;
  return {
    blob: new Blob([normalizedBuffer], { type: primaryMime }),
    filename: `${baseName}.${primaryExt}`,
    mimeType: primaryMime,
    width: targetW,
    height: targetH,
    dpi: config.dpi,
  };
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function shareExportedFile(blob: Blob, filename: string, mimeType: string): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], filename, { type: mimeType });
  if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({
        title: 'Paint Studio Artwork',
        files: [file],
      });
      return 'shared';
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        return 'shared';
      }
    }
  }
  triggerDownload(blob, filename);
  return 'downloaded';
}
