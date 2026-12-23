/**
 * Horizontal 0°-360° Protractor Math (Standard Math Convention)
 * - Right (→): 0°
 * - Up    (↑): 90°
 * - Left  (←): 180°
 * - Down  (↓): 270°
 * Measured counter-clockwise from the positive horizontal axis.
 */

export function normalizeAngle360(deg: number): number {
  const mod = ((deg % 360) + 360) % 360;
  return mod >= 359.5 ? 0 : mod;
}

export function computeHorizontalAngleDeg(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.hypot(dx, dy) < 1e-4) return 0;
  // Screen Y grows downward, so negate dy to get standard upward +Y
  const raw = (Math.atan2(-dy, dx) * 180) / Math.PI;
  return Math.round(normalizeAngle360(raw));
}

export function computeExactHorizontalAngleDeg(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.hypot(dx, dy) < 1e-4) return 0;
  const raw = (Math.atan2(-dy, dx) * 180) / Math.PI;
  return ((raw % 360) + 360) % 360;
}

/**
 * Convert a screen clockwise rotation delta (Canvas positive rotation)
 * to standard math counter-clockwise 0°-360° angle.
 */
export function ccwDegFromClockwise(cwDeg: number): number {
  return Math.round(normalizeAngle360(-cwDeg));
}

/**
 * Build SVG path data for a counter-clockwise protractor arc in screen coordinates
 * starting from horizontal right (0°) and sweeping to angleDeg (0..360).
 */
export function buildProtractorArcPath(
  cx: number,
  cy: number,
  radius: number,
  angleDeg: number
): string {
  const clamped = ((angleDeg % 360) + 360) % 360;
  if (clamped < 0.5) return '';
  if (clamped >= 359.5) {
    // Full circle arc in two halves
    return `M ${cx + radius} ${cy} A ${radius} ${radius} 0 1 0 ${cx - radius} ${cy} A ${radius} ${radius} 0 1 0 ${cx + radius} ${cy}`;
  }
  const rad = (clamped * Math.PI) / 180;
  const startX = cx + radius;
  const startY = cy;
  const endX = cx + radius * Math.cos(rad);
  const endY = cy - radius * Math.sin(rad); // screen Y goes down
  const largeArc = clamped > 180 ? 1 : 0;
  // sweepFlag = 0 draws counter-clockwise on screen
  return `M ${startX.toFixed(1)} ${startY.toFixed(1)} A ${radius.toFixed(1)} ${radius.toFixed(1)} 0 ${largeArc} 0 ${endX.toFixed(1)} ${endY.toFixed(1)}`;
}

export function isCardinalAngle(deg: number): boolean {
  const d = Math.round(normalizeAngle360(deg));
  return d === 0 || d === 90 || d === 180 || d === 270;
}
