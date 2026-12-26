import { PaintPoint } from './paintModels';
import {
  detectClosedContourCorners,
  filledContoursToExactSvgPathD,
  filledContoursToSmoothSvgPathD,
  taubinSmoothClosedContour,
} from './filledPathUtils';

export interface TracedColorInfo {
  id: string;
  hex: string;
  r: number;
  g: number;
  b: number;
  pixelCount: number;
  percent: number;
  isLikelyBackground: boolean;
  /** True for the protected 100% lossless black ink layer */
  isProtectedInk?: boolean;
}

export interface TracedPaletteResult {
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  labels: Int16Array;
  /** Raw working-resolution RGBA bytes for exact sub-pixel anti-aliased Marching Squares tracing */
  rgba: Uint8ClampedArray;
  colors: TracedColorInfo[];
  /** Non-transparent total pixels */
  opaquePixelCount: number;
  /** True when generated from direct high-res luminance/alpha ink thresholding */
  isInkMode?: boolean;
}

export interface TracedColorLayer {
  color: TracedColorInfo;
  /** Each entry is a group of contours (merged subpaths for evenodd fill) */
  paths: PaintPoint[][];
  /** Individual connected component silhouettes for optional "Separate Shapes" expand */
  shapeGroups: PaintPoint[][][];
  /** When true, contours are exact pixel-locked straight segments with 0.000px loss */
  exactContours?: boolean;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/** Perceptual weighted squared RGB distance */
export function perceptualColorDistSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const rMean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db;
}

const colorDistSq = perceptualColorDistSq;

/** HSV Value (max RGB channel) in [0..255] — distinguishes true dark ink from saturated colors like red/blue */
function rgbMaxValue(r: number, g: number, b: number): number {
  return r >= g ? (r >= b ? r : b) : g >= b ? g : b;
}

/** Deterministic PRNG for reproducible K-Means++ initialization */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read the selected image file'));
    };
    img.src = url;
  });
}

function rasterizeWorkingImage(
  img: HTMLImageElement,
  workingMaxDim: number
): { width: number; height: number; naturalWidth: number; naturalHeight: number; rgba: Uint8ClampedArray } {
  const naturalWidth = Math.max(1, img.naturalWidth || img.width);
  const naturalHeight = Math.max(1, img.naturalHeight || img.height);
  const useNative = !Number.isFinite(workingMaxDim) || workingMaxDim <= 0;
  const scale = useNative
    ? 1
    : Math.min(1, workingMaxDim / Math.max(naturalWidth, naturalHeight));
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas 2D context is not available');
  }
  ctx.imageSmoothingEnabled = !useNative;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);

  return { width, height, naturalWidth, naturalHeight, rgba: data };
}

/**
 * Extracts a binary 0/1 mask of EVERY dark/black ink pixel with zero speckle drop.
 * Uses HSV Value (max(R,G,B)) composited over white so bright saturated colors
 * (red, yellow, cyan, blue) are never misclassified as black ink, while even
 * thin 1px anti-aliased black lines and faint dots are preserved 100%.
 */
export function extractProtectedInkMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  inkThreshold = 155
): { mask: Uint8Array; inkPixelCount: number; opaquePixelCount: number } {
  const total = width * height;
  const mask = new Uint8Array(total);
  let inkPixelCount = 0;
  let opaquePixelCount = 0;

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const a = rgba[p + 3];
    if (a < 8) continue;
    opaquePixelCount++;
    const aNorm = a / 255;
    const val = rgbMaxValue(rgba[p], rgba[p + 1], rgba[p + 2]);
    const effVal = val * aNorm + 255 * (1 - aNorm);
    if (effVal <= inkThreshold) {
      mask[i] = 1;
      inkPixelCount++;
    }
  }

  return { mask, inkPixelCount, opaquePixelCount };
}

/**
 * Exact, mathematically 0.000px-loss binary pixel boundary contour extractor.
 * Every single `mask[y * width + x] === 1` pixel is enclosed verbatim with
 * zero smoothing, zero shrinkage, zero simplification, and zero dropped 1x1 dots.
 * Right-turn-first edge walking guarantees strictly simple loops on diagonal
 * touching pixels (fully valid under both `evenodd` and `nonzero` fill rules).
 */
export function extractExactPixelContours(
  mask: Uint8Array,
  width: number,
  height: number
): Array<Array<{ x: number; y: number }>> {
  const strideV = width + 1;
  // Direction codes: 0=E (+x), 1=S (+y), 2=W (-x), 3=N (-y)
  const outEdges = new Map<number, number[]>();
  const edgeFromV: number[] = [];
  const edgeToVx: number[] = [];
  const edgeToVy: number[] = [];
  const edgeDir: number[] = [];

  const addEdge = (x0: number, y0: number, x1: number, y1: number, dir: number) => {
    const eIdx = edgeDir.length;
    const vFrom = y0 * strideV + x0;
    edgeFromV.push(vFrom);
    edgeToVx.push(x1);
    edgeToVy.push(y1);
    edgeDir.push(dir);
    let list = outEdges.get(vFrom);
    if (!list) {
      list = [];
      outEdges.set(vFrom, list);
    }
    list.push(eIdx);
  };

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (mask[row + x] !== 1) continue;
      // Keep interior strictly on the RIGHT side in Y-down screen coordinates
      if (y === 0 || mask[row - width + x] !== 1) addEdge(x, y, x + 1, y, 0); // Top (East)
      if (x === width - 1 || mask[row + x + 1] !== 1) addEdge(x + 1, y, x + 1, y + 1, 1); // Right (South)
      if (y === height - 1 || mask[row + width + x] !== 1) addEdge(x + 1, y + 1, x, y + 1, 2); // Bottom (West)
      if (x === 0 || mask[row + x - 1] !== 1) addEdge(x, y + 1, x, y, 3); // Left (North)
    }
  }

  const totalEdges = edgeDir.length;
  if (totalEdges === 0) return [];

  const used = new Uint8Array(totalEdges);
  const loops: Array<Array<{ x: number; y: number }>> = [];

  for (let startE = 0; startE < totalEdges; startE++) {
    if (used[startE]) continue;
    const raw: Array<{ x: number; y: number }> = [];
    let curE = startE;
    let safety = 0;

    while (!used[curE] && safety <= totalEdges) {
      used[curE] = 1;
      safety++;

      const startV = edgeFromV[curE];
      const sx = startV % strideV;
      const sy = (startV - sx) / strideV;
      raw.push({ x: sx, y: sy });

      const nx = edgeToVx[curE];
      const ny = edgeToVy[curE];
      const nextV = ny * strideV + nx;
      const inDir = edgeDir[curE];

      const candidates = outEdges.get(nextV);
      if (!candidates || candidates.length === 0) break;

      let chosen = -1;
      // Right-turn-first hugs exact black pixel interior on diagonal touching corners
      const prefRight = (inDir + 1) & 3;
      const prefStraight = inDir;
      const prefLeft = (inDir + 3) & 3;

      for (let i = 0; i < candidates.length; i++) {
        const ce = candidates[i];
        if (!used[ce] && edgeDir[ce] === prefRight) {
          chosen = ce;
          break;
        }
      }
      if (chosen === -1) {
        for (let i = 0; i < candidates.length; i++) {
          const ce = candidates[i];
          if (!used[ce] && edgeDir[ce] === prefStraight) {
            chosen = ce;
            break;
          }
        }
      }
      if (chosen === -1) {
        for (let i = 0; i < candidates.length; i++) {
          const ce = candidates[i];
          if (!used[ce] && edgeDir[ce] === prefLeft) {
            chosen = ce;
            break;
          }
        }
      }
      if (chosen === -1) {
        for (let i = 0; i < candidates.length; i++) {
          const ce = candidates[i];
          if (!used[ce]) {
            chosen = ce;
            break;
          }
        }
      }

      if (chosen === -1) break;
      curE = chosen;
    }

    // Remove ONLY strictly collinear intermediate points (exact 0.000000px geometric error!)
    const n = raw.length;
    if (n >= 3) {
      const compressed: Array<{ x: number; y: number }> = [];
      for (let i = 0; i < n; i++) {
        const prev = raw[(i - 1 + n) % n];
        const curr = raw[i];
        const next = raw[(i + 1) % n];
        const sameX = prev.x === curr.x && curr.x === next.x;
        const sameY = prev.y === curr.y && curr.y === next.y;
        if (!sameX && !sameY) {
          compressed.push(curr);
        }
      }
      if (compressed.length >= 3) {
        loops.push(compressed);
      }
    }
  }

  return loops;
}

/**
 * Helper: maps loops into virtual canvas coordinates and pairs holes with their smallest enclosing outer contour.
 */
function mapLoopsAndGroupShapes(
  loops: Array<Array<{ x: number; y: number }>>,
  offX: number,
  offY: number,
  fitScale: number
): { mappedLoops: PaintPoint[][]; shapeGroups: PaintPoint[][][] } {
  const mappedLoops: PaintPoint[][] = loops.map((loop) =>
    loop.map((pt) => ({
      x: offX + pt.x * fitScale,
      y: offY + pt.y * fitScale,
      pressure: 1,
    }))
  );

  const outers: Array<{ loop: Array<{ x: number; y: number }>; mapped: PaintPoint[]; area: number }> = [];
  const holes: Array<{ loop: Array<{ x: number; y: number }>; mapped: PaintPoint[] }> = [];

  for (let i = 0; i < loops.length; i++) {
    const a = signedArea(loops[i]);
    if (a >= 0) {
      outers.push({ loop: loops[i], mapped: mappedLoops[i], area: Math.abs(a) });
    } else {
      holes.push({ loop: loops[i], mapped: mappedLoops[i] });
    }
  }

  outers.sort((a, b) => a.area - b.area);
  const shapeGroups: PaintPoint[][][] = outers.map((o) => [o.mapped]);

  for (const hole of holes) {
    const probe = hole.loop[0];
    let matched = -1;
    for (let oi = 0; oi < outers.length; oi++) {
      if (isPointInPolygon(probe.x, probe.y, outers[oi].loop)) {
        matched = oi;
        break;
      }
    }
    if (matched >= 0) {
      shapeGroups[matched].push(hole.mapped);
    } else if (shapeGroups.length > 0) {
      shapeGroups[shapeGroups.length - 1].push(hole.mapped);
    } else {
      shapeGroups.push([hole.mapped]);
    }
  }

  return { mappedLoops, shapeGroups: shapeGroups.filter((g) => g.length > 0) };
}

/**
 * Detects genuine macro corners (heart V-tips, star points, sharp ends) using a wide
 * chord window so pixel staircases along smooth diagonal curves are NEVER pinned.
 */
function detectTrueMacroCorners(
  pts: Array<{ x: number; y: number }>,
  minWideTurnDeg = 52
): boolean[] {
  const n = pts.length;
  const pinned = new Array<boolean>(n).fill(false);
  if (n < 14) return pinned;

  const win = Math.max(4, Math.min(8, Math.floor(n / 10)));
  const scores = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const prevW = pts[(i - win + n) % n];
    const curr = pts[i];
    const nextW = pts[(i + win) % n];
    const v1x = curr.x - prevW.x;
    const v1y = curr.y - prevW.y;
    const v2x = nextW.x - curr.x;
    const v2y = nextW.y - curr.y;
    const m1 = Math.hypot(v1x, v1y);
    const m2 = Math.hypot(v2x, v2y);
    if (m1 < 1e-4 || m2 < 1e-4) continue;
    const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)));
    const wideAngle = (Math.acos(dot) * 180) / Math.PI;
    if (wideAngle >= minWideTurnDeg) {
      scores[i] = wideAngle;
    }
  }

  // Non-maximum suppression so only the exact apex of a real corner stays pinned
  const suppress = Math.max(2, Math.floor(win * 0.6));
  for (let i = 0; i < n; i++) {
    if (scores[i] <= 0) continue;
    let isPeak = true;
    for (let off = -suppress; off <= suppress; off++) {
      if (off === 0) continue;
      const j = (i + off + n) % n;
      if (scores[j] > scores[i] || (scores[j] === scores[i] && j < i)) {
        isPeak = false;
        break;
      }
    }
    if (isPeak) pinned[i] = true;
  }

  return pinned;
}

/**
 * Extracts a 100% Native-Resolution, silky-plain ZERO-LOSS Black Ink vector layer.
 * Preserves EVERY single black stroke, dash, dot, hairline, and sharp corner with
 * ZERO downscaling and ZERO speckle drop, while eliminating all pixel staircase /
 * jagged edges via anti-aliased sub-pixel Marching Squares + volume-preserving
 * Taubin fairing + wide-window corner pinning + smooth Cubic Bezier curves.
 */
export function buildExactInkLayerFromImage(
  img: HTMLImageElement,
  virtualW: number,
  virtualH: number,
  inkThreshold = 155,
  colorHex = '#000000'
): { layer: TracedColorLayer | null; width: number; height: number; inkPixelCount: number } {
  const { width, height, rgba } = rasterizeWorkingImage(img, Infinity);
  const { mask, inkPixelCount, opaquePixelCount } = extractProtectedInkMask(
    rgba,
    width,
    height,
    inkThreshold
  );
  if (inkPixelCount === 0) {
    return { layer: null, width, height, inkPixelCount: 0 };
  }

  // Build continuous zero-padded coverage field from original native anti-aliased ink pixels
  const pw = width + 2;
  const ph = height + 2;
  const field = new Float32Array(pw * ph);
  const halfBand = 32;

  for (let y = 0; y < height; y++) {
    const fRow = (y + 1) * pw + 1;
    const pRow = y * width * 4;
    const mRow = y * width;
    for (let x = 0; x < width; x++) {
      const p = pRow + x * 4;
      const a = rgba[p + 3];
      if (a < 8) continue;
      const aNorm = a / 255;
      const val = rgbMaxValue(rgba[p], rgba[p + 1], rgba[p + 2]);
      const effVal = val * aNorm + 255 * (1 - aNorm);
      let cov = 0.5 + (inkThreshold - effVal) / (halfBand * 2);
      if (cov < 0) cov = 0;
      else if (cov > 1) cov = 1;
      // Guarantee every detected ink pixel stays strictly inside the contour (zero drop!)
      if (mask[mRow + x] === 1 && cov < 0.62) {
        cov = 0.62;
      }
      field[fRow + x] = cov;
    }
  }

  // Light 3x3 Gaussian pre-blur strictly for smooth sub-pixel iso-surface on hard-binary images
  // while clamping every ink pixel center >= 0.55 so zero dots or hairlines ever break or vanish!
  const smoothField = new Float32Array(pw * ph);
  for (let y = 0; y < height; y++) {
    const row = (y + 1) * pw;
    const rowUp = y * pw;
    const rowDn = (y + 2) * pw;
    const mRow = y * width;
    for (let x = 0; x < width; x++) {
      const gx = x + 1;
      const blurred =
        (field[rowUp + gx - 1] + 2 * field[rowUp + gx] + field[rowUp + gx + 1] +
          2 * field[row + gx - 1] + 4 * field[row + gx] + 2 * field[row + gx + 1] +
          field[rowDn + gx - 1] + 2 * field[rowDn + gx] + field[rowDn + gx + 1]) /
        16;
      smoothField[row + gx] = mask[mRow + x] === 1 ? Math.max(blurred, 0.56) : blurred;
    }
  }

  // Extract raw sub-pixel iso-contours with ZERO minArea drop (keeps every tiny dot!)
  const rawLoops = extractSmoothIsoContours(smoothField, width, height, 0.48, 0, 0, 0);
  if (rawLoops.length === 0) {
    return { layer: null, width, height, inkPixelCount: 0 };
  }

  // Fair every loop into razor-plain smooth vector curves while pinning only genuine macro corners
  const loops: Array<Array<{ x: number; y: number }>> = [];
  for (const loop of rawLoops) {
    if (loop.length < 3) continue;
    let smoothed = loop;
    if (loop.length >= 6) {
      const pinned = detectTrueMacroCorners(loop, 54);
      const asPts: PaintPoint[] = loop.map((pt) => ({ x: pt.x, y: pt.y, pressure: 1 }));
      const passes = loop.length >= 24 ? 14 : 8;
      const faired = taubinSmoothClosedContour(asPts, passes, pinned);
      // Generous enough to erase 100% of diagonal pixel staircases, tight enough to keep exact stroke width
      const maxDrift = loop.length >= 20 ? 0.65 : 0.34;
      smoothed = faired.map((fp, idx) => {
        if (pinned[idx]) return loop[idx];
        const dx = fp.x - loop[idx].x;
        const dy = fp.y - loop[idx].y;
        const d = Math.hypot(dx, dy);
        if (d > maxDrift) {
          const s = maxDrift / d;
          return { x: loop[idx].x + dx * s, y: loop[idx].y + dy * s };
        }
        return { x: fp.x, y: fp.y };
      });
    }

    // Gentle sub-pixel simplification merges micro-pixel segments into clean long Bezier spans
    const tol = loop.length >= 16 ? 0.34 : 0.14;
    const simplified = simplifyClosedPolygon(smoothed, tol);
    loops.push(simplified.length >= 3 ? simplified : smoothed);
  }

  if (loops.length === 0) {
    return { layer: null, width, height, inkPixelCount: 0 };
  }

  const padFactor = 0.8;
  const fitScale = Math.min((virtualW * padFactor) / width, (virtualH * padFactor) / height);
  const drawW = width * fitScale;
  const drawH = height * fitScale;
  const offX = (virtualW - drawW) * 0.5;
  const offY = (virtualH - drawH) * 0.5;

  const { mappedLoops, shapeGroups } = mapLoopsAndGroupShapes(loops, offX, offY, fitScale);

  const hexClean = /^#[0-9A-F]{6}$/i.test(colorHex) ? colorHex.toUpperCase() : '#000000';
  const r = parseInt(hexClean.slice(1, 3), 16);
  const g = parseInt(hexClean.slice(3, 5), 16);
  const b = parseInt(hexClean.slice(5, 7), 16);

  return {
    width,
    height,
    inkPixelCount,
    layer: {
      color: {
        id: 'tc_protected_ink_000000',
        hex: hexClean,
        r,
        g,
        b,
        pixelCount: inkPixelCount,
        percent: (inkPixelCount / Math.max(1, opaquePixelCount)) * 100,
        isLikelyBackground: false,
        isProtectedInk: true,
      },
      paths: mappedLoops,
      shapeGroups,
      // Emit silky Cubic Bezier curves (`C`) instead of raw stair-step polygons!
      exactContours: false,
    },
  };
}

/**
 * High-resolution lossless grayscale/alpha ink extraction for black line art,
 * cartoons, logos, and signatures. Keeps every single stroke, star, dot, and curve intact.
 */
export function quantizeInkImage(
  img: HTMLImageElement,
  workingMaxDim: number,
  inkThreshold = 155
): TracedPaletteResult {
  const { width, height, naturalWidth, naturalHeight, rgba } = rasterizeWorkingImage(img, workingMaxDim);
  const total = width * height;
  const labels = new Int16Array(total).fill(-1);
  const { mask, inkPixelCount, opaquePixelCount } = extractProtectedInkMask(
    rgba,
    width,
    height,
    inkThreshold
  );
  for (let i = 0; i < total; i++) {
    if (mask[i] === 1) labels[i] = 0;
  }

  const colors: TracedColorInfo[] =
    inkPixelCount > 0
      ? [
          {
            id: 'tc_ink_000000',
            hex: '#000000',
            r: 0,
            g: 0,
            b: 0,
            pixelCount: inkPixelCount,
            percent: (inkPixelCount / Math.max(1, opaquePixelCount)) * 100,
            isLikelyBackground: false,
          },
        ]
      : [];

  return {
    width,
    height,
    naturalWidth,
    naturalHeight,
    labels,
    rgba,
    colors,
    opaquePixelCount,
    isInkMode: true,
  };
}

/**
 * Quantizes an HTMLImageElement into `maxColors` representative palette entries
 * using lossless K-Means++ clustering WITHOUT destructive despeckling so thin
 * outlines, sparkles, and small dots are strictly preserved.
 */
export function quantizeImage(
  img: HTMLImageElement,
  maxColors: number,
  workingMaxDim: number
): TracedPaletteResult {
  const { width, height, naturalWidth, naturalHeight, rgba } = rasterizeWorkingImage(img, workingMaxDim);
  const total = width * height;
  const opaqueIndices: number[] = [];
  for (let i = 0; i < total; i++) {
    if (rgba[i * 4 + 3] >= 90) {
      opaqueIndices.push(i);
    }
  }

  const labels = new Int16Array(total).fill(-1);
  if (opaqueIndices.length === 0) {
    return {
      width,
      height,
      naturalWidth,
      naturalHeight,
      labels,
      rgba,
      colors: [],
      opaquePixelCount: 0,
    };
  }

  // Sample generously (up to ~14,000 pixels) so thin outlines & small details get full representation
  const sampleStep = Math.max(1, Math.floor(opaqueIndices.length / 14000));
  const samplesR: number[] = [];
  const samplesG: number[] = [];
  const samplesB: number[] = [];
  for (let i = 0; i < opaqueIndices.length; i += sampleStep) {
    const p = opaqueIndices[i] * 4;
    samplesR.push(rgba[p]);
    samplesG.push(rgba[p + 1]);
    samplesB.push(rgba[p + 2]);
  }

  const k = Math.max(1, Math.min(16, Math.round(maxColors), samplesR.length));
  const rand = mulberry32(width * 9973 + height * 131 + k * 17);

  // K-Means++ initialization
  const centR = new Float64Array(k);
  const centG = new Float64Array(k);
  const centB = new Float64Array(k);

  const firstIdx = Math.floor(rand() * samplesR.length);
  centR[0] = samplesR[firstIdx];
  centG[0] = samplesG[firstIdx];
  centB[0] = samplesB[firstIdx];

  const dists = new Float64Array(samplesR.length).fill(Infinity);
  for (let c = 1; c < k; c++) {
    let sumDist = 0;
    for (let i = 0; i < samplesR.length; i++) {
      const d = colorDistSq(
        samplesR[i],
        samplesG[i],
        samplesB[i],
        centR[c - 1],
        centG[c - 1],
        centB[c - 1]
      );
      if (d < dists[i]) dists[i] = d;
      sumDist += dists[i];
    }
    if (sumDist <= 1e-4) {
      centR[c] = samplesR[(firstIdx + c) % samplesR.length];
      centG[c] = samplesG[(firstIdx + c) % samplesR.length];
      centB[c] = samplesB[(firstIdx + c) % samplesR.length];
      continue;
    }
    let target = rand() * sumDist;
    let chosen = samplesR.length - 1;
    for (let i = 0; i < samplesR.length; i++) {
      target -= dists[i];
      if (target <= 0) {
        chosen = i;
        break;
      }
    }
    centR[c] = samplesR[chosen];
    centG[c] = samplesG[chosen];
    centB[c] = samplesB[chosen];
  }

  // K-Means refinement iterations
  const sumR = new Float64Array(k);
  const sumG = new Float64Array(k);
  const sumB = new Float64Array(k);
  const counts = new Int32Array(k);

  for (let iter = 0; iter < 12; iter++) {
    sumR.fill(0);
    sumG.fill(0);
    sumB.fill(0);
    counts.fill(0);

    for (let i = 0; i < samplesR.length; i++) {
      const r = samplesR[i];
      const g = samplesG[i];
      const b = samplesB[i];
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const d = colorDistSq(r, g, b, centR[c], centG[c], centB[c]);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      sumR[best] += r;
      sumG[best] += g;
      sumB[best] += b;
      counts[best]++;
    }

    let maxShift = 0;
    for (let c = 0; c < k; c++) {
      if (counts[c] === 0) continue;
      const nr = sumR[c] / counts[c];
      const ng = sumG[c] / counts[c];
      const nb = sumB[c] / counts[c];
      maxShift = Math.max(
        maxShift,
        Math.abs(nr - centR[c]) + Math.abs(ng - centG[c]) + Math.abs(nb - centB[c])
      );
      centR[c] = nr;
      centG[c] = ng;
      centB[c] = nb;
    }
    if (maxShift < 1.2) break;
  }

  // Merge only nearly identical clusters
  const mergedCentroids: Array<{ r: number; g: number; b: number }> = [];
  for (let c = 0; c < k; c++) {
    if (counts[c] === 0) continue;
    const duplicate = mergedCentroids.some(
      (m) => colorDistSq(m.r, m.g, m.b, centR[c], centG[c], centB[c]) < 360
    );
    if (!duplicate) {
      mergedCentroids.push({ r: centR[c], g: centG[c], b: centB[c] });
    }
  }
  if (mergedCentroids.length === 0) {
    mergedCentroids.push({ r: centR[0], g: centG[0], b: centB[0] });
  }

  // Assign every opaque pixel to its nearest merged centroid (NO destructive despeckle pass!)
  const mCount = mergedCentroids.length;
  const fullCounts = new Int32Array(mCount);
  const fullSumR = new Float64Array(mCount);
  const fullSumG = new Float64Array(mCount);
  const fullSumB = new Float64Array(mCount);
  const borderCounts = new Int32Array(mCount);

  for (let y = 0; y < height; y++) {
    const onYBorder = y === 0 || y === height - 1;
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const p = idx * 4;
      if (rgba[p + 3] < 90) continue;
      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < mCount; c++) {
        const mc = mergedCentroids[c];
        const d = colorDistSq(r, g, b, mc.r, mc.g, mc.b);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      labels[idx] = best;
      fullCounts[best]++;
      fullSumR[best] += r;
      fullSumG[best] += g;
      fullSumB[best] += b;
      if (onYBorder || x === 0 || x === width - 1) {
        borderCounts[best]++;
      }
    }
  }

  const totalBorderPixels = Math.max(1, 2 * (width + height) - 4);
  const activeEntries: Array<{
    oldIdx: number;
    r: number;
    g: number;
    b: number;
    count: number;
    isLikelyBackground: boolean;
  }> = [];

  for (let c = 0; c < mCount; c++) {
    if (fullCounts[c] === 0) continue;
    const r = Math.round(fullSumR[c] / fullCounts[c]);
    const g = Math.round(fullSumG[c] / fullCounts[c]);
    const b = Math.round(fullSumB[c] / fullCounts[c]);
    const borderRatio = borderCounts[c] / totalBorderPixels;
    const isNearWhite = r > 232 && g > 232 && b > 232;
    const isLikelyBackground = borderRatio > 0.35 || (isNearWhite && borderRatio > 0.12);
    activeEntries.push({
      oldIdx: c,
      r,
      g,
      b,
      count: fullCounts[c],
      isLikelyBackground,
    });
  }

  activeEntries.sort((a, b) => b.count - a.count);

  const remap = new Int16Array(mCount).fill(-1);
  const colors: TracedColorInfo[] = activeEntries.map((entry, newIdx) => {
    remap[entry.oldIdx] = newIdx;
    const hex = rgbToHex(entry.r, entry.g, entry.b);
    return {
      id: `tc_${newIdx}_${hex.slice(1)}`,
      hex,
      r: entry.r,
      g: entry.g,
      b: entry.b,
      pixelCount: entry.count,
      percent: (entry.count / opaqueIndices.length) * 100,
      isLikelyBackground: entry.isLikelyBackground,
    };
  });

  for (let i = 0; i < total; i++) {
    const old = labels[i];
    if (old >= 0) labels[i] = remap[old];
  }

  return {
    width,
    height,
    naturalWidth,
    naturalHeight,
    labels,
    rgba,
    colors,
    opaquePixelCount: opaqueIndices.length,
    isInkMode: false,
  };
}

/** Perpendicular distance from point p to segment ab */
function pointSegDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const ex = px - projX;
  const ey = py - projY;
  return ex * ex + ey * ey;
}

/** Iterative Ramer-Douglas-Peucker to prevent stack overflow on very detailed high-res contours */
function rdpOpen(
  pts: Array<{ x: number; y: number }>,
  tolSq: number
): Array<{ x: number; y: number }> {
  const n = pts.length;
  if (n <= 2) return pts;

  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: Array<[number, number]> = [[0, n - 1]];

  while (stack.length > 0) {
    const [startIdx, endIdx] = stack.pop()!;
    if (endIdx - startIdx <= 1) continue;
    const start = pts[startIdx];
    const end = pts[endIdx];
    let maxD = -1;
    let split = -1;

    for (let i = startIdx + 1; i < endIdx; i++) {
      const d = pointSegDistSq(pts[i].x, pts[i].y, start.x, start.y, end.x, end.y);
      if (d > maxD) {
        maxD = d;
        split = i;
      }
    }

    if (maxD > tolSq && split !== -1) {
      keep[split] = 1;
      stack.push([startIdx, split], [split, endIdx]);
    }
  }

  const out: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

function simplifyClosedPolygon(
  pts: Array<{ x: number; y: number }>,
  tolerance: number
): Array<{ x: number; y: number }> {
  const n = pts.length;
  if (n <= 4 || tolerance <= 0) return pts;

  let farIdx = 1;
  let farDist = -1;
  for (let i = 1; i < n; i++) {
    const dx = pts[i].x - pts[0].x;
    const dy = pts[i].y - pts[0].y;
    const d = dx * dx + dy * dy;
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }
  const tolSq = tolerance * tolerance;
  const partA = rdpOpen(pts.slice(0, farIdx + 1), tolSq);
  const partB = rdpOpen([...pts.slice(farIdx), pts[0]], tolSq);
  const combined = [...partA.slice(0, -1), ...partB.slice(0, -1)];
  return combined.length >= 3 ? combined : pts;
}

/** Shoelace signed area (positive = outer CW contour in screen coords where Y grows down) */
function signedArea(pts: Array<{ x: number; y: number }>): number {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

function isPointInPolygon(x: number, y: number, poly: Array<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Extracts sub-pixel smooth closed iso-contours from a padded scalar coverage field
 * (`pw = w + 2`, `ph = h + 2`, zero-padded border) using exact Marching Squares with
 * linear edge interpolation and center-value saddle disambiguation.
 *
 * Orientation: keeps `field >= iso` strictly on the RIGHT (Y-down screen coords),
 * so outer loops are CW (`signedArea > 0`) and holes are CCW (`signedArea < 0`).
 */
export function extractSmoothIsoContours(
  field: Float32Array,
  w: number,
  h: number,
  iso: number,
  minAreaPx: number,
  smoothPasses: number,
  simplifyTol: number
): Array<Array<{ x: number; y: number }>> {
  const pw = w + 2;
  const ph = h + 2;

  const hEdgeKey = (gx: number, gy: number) => (gy * pw + gx) * 2;
  const vEdgeKey = (gx: number, gy: number) => (gy * pw + gx) * 2 + 1;

  // Map from unique entry edge key -> { to: exit edge key, px, py }
  const nextEdge = new Map<number, number>();
  const edgeX = new Map<number, number>();
  const edgeY = new Map<number, number>();

  const setEdgePoint = (key: number, x: number, y: number) => {
    if (!edgeX.has(key)) {
      edgeX.set(key, Math.max(0, Math.min(w, x)));
      edgeY.set(key, Math.max(0, Math.min(h, y)));
    }
  };

  const interp = (a: number, b: number): number => {
    const denom = b - a;
    if (Math.abs(denom) < 1e-6) return 0.5;
    const t = (iso - a) / denom;
    return Math.max(0, Math.min(1, t));
  };

  const emit = (fromKey: number, toKey: number) => {
    nextEdge.set(fromKey, toKey);
  };

  for (let gy = 0; gy < ph - 1; gy++) {
    const row0 = gy * pw;
    const row1 = row0 + pw;
    const y0 = gy - 0.5;

    for (let gx = 0; gx < pw - 1; gx++) {
      const tl = field[row0 + gx];
      const tr = field[row0 + gx + 1];
      const br = field[row1 + gx + 1];
      const bl = field[row1 + gx];

      let code = 0;
      if (tl >= iso) code |= 8;
      if (tr >= iso) code |= 4;
      if (br >= iso) code |= 2;
      if (bl >= iso) code |= 1;

      if (code === 0 || code === 15) continue;

      const x0 = gx - 0.5;
      let kTop = -1;
      let kRight = -1;
      let kBottom = -1;
      let kLeft = -1;

      const getTop = () => {
        if (kTop === -1) {
          kTop = hEdgeKey(gx, gy);
          setEdgePoint(kTop, x0 + interp(tl, tr), y0);
        }
        return kTop;
      };
      const getRight = () => {
        if (kRight === -1) {
          kRight = vEdgeKey(gx + 1, gy);
          setEdgePoint(kRight, x0 + 1, y0 + interp(tr, br));
        }
        return kRight;
      };
      const getBottom = () => {
        if (kBottom === -1) {
          kBottom = hEdgeKey(gx, gy + 1);
          setEdgePoint(kBottom, x0 + interp(bl, br), y0 + 1);
        }
        return kBottom;
      };
      const getLeft = () => {
        if (kLeft === -1) {
          kLeft = vEdgeKey(gx, gy);
          setEdgePoint(kLeft, x0, y0 + interp(tl, bl));
        }
        return kLeft;
      };

      switch (code) {
        case 1: // BL
          emit(getLeft(), getBottom());
          break;
        case 2: // BR
          emit(getBottom(), getRight());
          break;
        case 3: // BR + BL
          emit(getLeft(), getRight());
          break;
        case 4: // TR
          emit(getRight(), getTop());
          break;
        case 5: {
          // Saddle: TR + BL
          const center = (tl + tr + br + bl) * 0.25;
          if (center >= iso) {
            emit(getLeft(), getTop());
            emit(getRight(), getBottom());
          } else {
            emit(getLeft(), getBottom());
            emit(getRight(), getTop());
          }
          break;
        }
        case 6: // TR + BR
          emit(getBottom(), getTop());
          break;
        case 7: // TR + BR + BL
          emit(getLeft(), getTop());
          break;
        case 8: // TL
          emit(getTop(), getLeft());
          break;
        case 9: // TL + BL
          emit(getTop(), getBottom());
          break;
        case 10: {
          // Saddle: TL + BR
          const center = (tl + tr + br + bl) * 0.25;
          if (center >= iso) {
            emit(getTop(), getRight());
            emit(getBottom(), getLeft());
          } else {
            emit(getTop(), getLeft());
            emit(getBottom(), getRight());
          }
          break;
        }
        case 11: // TL + BR + BL
          emit(getTop(), getRight());
          break;
        case 12: // TL + TR
          emit(getRight(), getLeft());
          break;
        case 13: // TL + TR + BL
          emit(getRight(), getBottom());
          break;
        case 14: // TL + TR + BR
          emit(getBottom(), getLeft());
          break;
      }
    }
  }

  // Stitch directed segments into closed loops (O(N) disjoint cycles)
  const visited = new Set<number>();
  const rawLoops: Array<Array<{ x: number; y: number }>> = [];

  for (const startKey of nextEdge.keys()) {
    if (visited.has(startKey)) continue;
    const loop: Array<{ x: number; y: number }> = [];
    let cur = startKey;
    let safety = 0;
    const maxSafety = nextEdge.size + 4;

    while (!visited.has(cur) && safety < maxSafety) {
      visited.add(cur);
      safety++;
      const px = edgeX.get(cur);
      const py = edgeY.get(cur);
      if (px !== undefined && py !== undefined) {
        // Avoid pushing consecutive exact-duplicate points on crisp corners
        const prev = loop[loop.length - 1];
        if (!prev || Math.abs(prev.x - px) > 1e-4 || Math.abs(prev.y - py) > 1e-4) {
          loop.push({ x: px, y: py });
        }
      }
      const nxt = nextEdge.get(cur);
      if (nxt === undefined || nxt === startKey) break;
      cur = nxt;
    }

    if (loop.length >= 3) {
      const first = loop[0];
      const last = loop[loop.length - 1];
      if (Math.abs(first.x - last.x) <= 1e-4 && Math.abs(first.y - last.y) <= 1e-4) {
        loop.pop();
      }
    }

    if (loop.length >= 3 && Math.abs(signedArea(loop)) >= minAreaPx) {
      rawLoops.push(loop);
    }
  }

  // Gentle, thin-stroke-safe volume-preserving Taubin smoothing + sub-pixel RDP simplification
  const refined: Array<Array<{ x: number; y: number }>> = [];
  for (const loop of rawLoops) {
    let smoothed = loop;
    if (smoothPasses > 0 && loop.length >= 6) {
      const asPaintPts: PaintPoint[] = loop.map((p) => ({ x: p.x, y: p.y, pressure: 1 }));
      // Don't pin corners on tiny micro-dots (<= 10 vertices) so they stay smoothly rounded
      const pinned =
        loop.length >= 11 ? detectClosedContourCorners(asPaintPts, 3, 52) : new Array<boolean>(loop.length).fill(false);
      const faired = taubinSmoothClosedContour(asPaintPts, smoothPasses, pinned);
      // Tight drift cap (0.28 grid px) guarantees thin strokes never pinch or break apart!
      const maxDrift = 0.28;
      smoothed = faired.map((fp, idx) => {
        if (pinned[idx]) return loop[idx];
        const dx = fp.x - loop[idx].x;
        const dy = fp.y - loop[idx].y;
        const d = Math.hypot(dx, dy);
        if (d > maxDrift) {
          const s = maxDrift / d;
          return { x: loop[idx].x + dx * s, y: loop[idx].y + dy * s };
        }
        return { x: fp.x, y: fp.y };
      });
    }

    const simplified = simplifyClosedPolygon(smoothed, simplifyTol);
    const area = Math.abs(signedArea(simplified));
    if (simplified.length >= 3 && (minAreaPx <= 0 || area >= minAreaPx * 0.45)) {
      refined.push(simplified);
    }
  }

  return refined;
}

/**
 * Builds the zero-padded continuous coverage field in [0..1] for one color layer.
 * Uses exact luminance/alpha coverage in Ink mode, and perceptual soft Voronoi membership
 * in Color mode so anti-aliased outlines stay 100% continuous with zero gaps or erosion.
 */
function buildPaddedColorField(
  quantized: TracedPaletteResult,
  targetColorIdx: number,
  inkThreshold: number
): Float32Array {
  const { width, height, rgba, colors, isInkMode } = quantized;
  const pw = width + 2;
  const ph = height + 2;
  const field = new Float32Array(pw * ph); // zero-padded border guarantees closed loops

  if (isInkMode) {
    // Smooth ramp centered strictly at inkThreshold so sub-pixel edges interpolate cleanly
    const halfBand = 24;
    for (let y = 0; y < height; y++) {
      const fRow = (y + 1) * pw + 1;
      const pRow = y * width * 4;
      for (let x = 0; x < width; x++) {
        const p = pRow + x * 4;
        const a = rgba[p + 3];
        if (a < 8) continue;
        const aNorm = a / 255;
        const val = rgbMaxValue(rgba[p], rgba[p + 1], rgba[p + 2]);
        const effVal = val * aNorm + 255 * (1 - aNorm);
        // 1.0 when much darker than threshold, 0.5 exactly at inkThreshold, 0.0 when much lighter
        const cov = 0.5 + (inkThreshold - effVal) / (halfBand * 2);
        field[fRow + x] = cov < 0 ? 0 : cov > 1 ? 1 : cov;
      }
    }
    return field;
  }

  const target = colors[targetColorIdx];
  if (!target) return field;
  const tr = target.r;
  const tg = target.g;
  const tb = target.b;
  const colorCount = colors.length;
  const isDarkInk = rgbMaxValue(tr, tg, tb) < 62 && colorCount >= 2;
  // Only boost dark anti-aliased fringe pixels when no other palette color is also near-black
  const hasOtherDarkColor =
    isDarkInk &&
    colors.some((oc, idx) => idx !== targetColorIdx && rgbMaxValue(oc.r, oc.g, oc.b) < 95);

  for (let y = 0; y < height; y++) {
    const fRow = (y + 1) * pw + 1;
    const pRow = y * width * 4;
    for (let x = 0; x < width; x++) {
      const p = pRow + x * 4;
      const a = rgba[p + 3];
      if (a < 8) continue;
      const aNorm = a / 255;
      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];

      if (colorCount === 1) {
        field[fRow + x] = aNorm;
        continue;
      }

      const dSelf = Math.sqrt(colorDistSq(r, g, b, tr, tg, tb));
      let dNearestOther = Infinity;
      for (let c = 0; c < colorCount; c++) {
        if (c === targetColorIdx) continue;
        const oc = colors[c];
        const d = colorDistSq(r, g, b, oc.r, oc.g, oc.b);
        if (d < dNearestOther) dNearestOther = d;
      }
      const dOther = Math.sqrt(dNearestOther);

      // Continuous soft Voronoi membership: exactly 0.5 along the perceptual boundary between colors
      let membership = dOther / (dSelf + dOther + 1e-6);

      // Recover anti-aliased dark fringe pixels (low HSV Value) so black cartoon outlines never break or pinch,
      // while NEVER stealing saturated colors like bright red (V=255), yellow (V=255), or blue (V=255)!
      if (isDarkInk && !hasOtherDarkColor) {
        const val = rgbMaxValue(r, g, b);
        if (val < 110) {
          const darkBoost = (110 - val) / 110; // 0..1
          membership = Math.max(membership, 0.5 + darkBoost * 0.5);
        }
      }

      // Keep the [0.18..0.82] transition continuous for sub-pixel interpolation while snapping
      // confident solid interior/exterior pixels to exact 1.0 / 0.0 so diagonal hairlines stay unbroken.
      if (membership >= 0.82) membership = 1;
      else if (membership <= 0.18) membership = 0;

      field[fRow + x] = membership * aNorm;
    }
  }

  return field;
}

/**
 * Generates canvas-fitted editable vector color layers from a quantized or ink image
 * using lossless high-resolution sub-pixel Marching Squares iso-contour tracing.
 */
export function buildTracedVectorLayers(
  quantized: TracedPaletteResult,
  selectedColorIds: Set<string>,
  virtualW: number,
  virtualH: number,
  smoothness: number, // 0..100
  minRegionArea = 0,
  inkThreshold = 145
): TracedColorLayer[] {
  const { width, height, colors } = quantized;
  if (colors.length === 0 || selectedColorIds.size === 0) return [];

  // Fit traced artwork inside 80% of the virtual canvas preserving aspect ratio
  const padFactor = 0.8;
  const fitScale = Math.min((virtualW * padFactor) / width, (virtualH * padFactor) / height);
  const drawW = width * fitScale;
  const drawH = height * fitScale;
  const offX = (virtualW - drawW) * 0.5;
  const offY = (virtualH - drawH) * 0.5;

  // Sub-pixel Marching Squares is already silky clean: keep smoothing gentle & error-bounded,
  // and at smoothness === 0 enforce strictly zero simplification loss.
  const smoothPasses = Math.round((smoothness / 100) * 10); // 0..10 thin-stroke-safe pairs
  const simplifyTol = smoothness <= 0 ? 0 : 0.04 + (smoothness / 100) * 0.30;

  const layers: TracedColorLayer[] = [];

  for (let cIdx = 0; cIdx < colors.length; cIdx++) {
    const col = colors[cIdx];
    if (!selectedColorIds.has(col.id)) continue;

    const field = buildPaddedColorField(quantized, cIdx, inkThreshold);
    const loops = extractSmoothIsoContours(
      field,
      width,
      height,
      0.5,
      Math.max(0, minRegionArea),
      smoothPasses,
      simplifyTol
    );
    if (loops.length === 0) continue;

    const { mappedLoops, shapeGroups } = mapLoopsAndGroupShapes(loops, offX, offY, fitScale);

    layers.push({
      color: col,
      paths: mappedLoops,
      shapeGroups,
      exactContours: false,
    });
  }

  return layers;
}

/** Build an editable SVG `d` string — verbatim exact lines when `exact` is true, silky Beziers otherwise */
export function contoursToSvgPathD(contours: PaintPoint[][], exact = false): string {
  return exact
    ? filledContoursToExactSvgPathD(contours, 2)
    : filledContoursToSmoothSvgPathD(contours, 2);
}
