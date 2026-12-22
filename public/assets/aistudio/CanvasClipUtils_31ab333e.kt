package com.example.model

/**
 * Pure-Kotlin canvas boundary clipping utilities (zero Android framework dependency).
 * Implements Liang-Barsky line-rectangle clipping so touches starting outside the artboard
 * never paint outside or smear along the canvas border, and cleanly begin drawing at the
 * exact boundary crossing point when entering the canvas.
 */
object CanvasClipUtils {

    fun isInsideCanvas(x: Float, y: Float, canvasW: Float, canvasH: Float, eps: Float = 0.001f): Boolean {
        return x >= -eps && x <= canvasW + eps && y >= -eps && y <= canvasH + eps
    }

    /**
     * Clips line segment [a] -> [b] to the axis-aligned canvas rectangle [0..canvasW] x [0..canvasH].
     * Returns null if the segment lies completely outside the canvas.
     */
    fun clipSegmentToCanvas(
        a: PaintPoint,
        b: PaintPoint,
        canvasW: Float,
        canvasH: Float
    ): Pair<PaintPoint, PaintPoint>? {
        if (canvasW <= 0f || canvasH <= 0f) return null

        val dx = b.x - a.x
        val dy = b.y - a.y
        var t0 = 0f
        var t1 = 1f

        val p = floatArrayOf(-dx, dx, -dy, dy)
        val q = floatArrayOf(a.x, canvasW - a.x, a.y, canvasH - a.y)

        for (i in 0 until 4) {
            val pi = p[i]
            val qi = q[i]
            if (kotlin.math.abs(pi) < 1e-6f) {
                if (qi < 0f) return null
            } else {
                val r = qi / pi
                if (pi < 0f) {
                    if (r > t1) return null
                    if (r > t0) t0 = r
                } else {
                    if (r < t0) return null
                    if (r < t1) t1 = r
                }
            }
        }

        if (t0 > t1) return null

        val clippedStart = if (t0 <= 0f) {
            PaintPoint(
                x = a.x.coerceIn(0f, canvasW),
                y = a.y.coerceIn(0f, canvasH),
                pressure = a.pressure,
                timestamp = a.timestamp
            )
        } else {
            PaintPoint(
                x = (a.x + t0 * dx).coerceIn(0f, canvasW),
                y = (a.y + t0 * dy).coerceIn(0f, canvasH),
                pressure = a.pressure + t0 * (b.pressure - a.pressure),
                timestamp = a.timestamp
            )
        }

        val clippedEnd = if (t1 >= 1f) {
            PaintPoint(
                x = b.x.coerceIn(0f, canvasW),
                y = b.y.coerceIn(0f, canvasH),
                pressure = b.pressure,
                timestamp = b.timestamp
            )
        } else {
            PaintPoint(
                x = (a.x + t1 * dx).coerceIn(0f, canvasW),
                y = (a.y + t1 * dy).coerceIn(0f, canvasH),
                pressure = a.pressure + t1 * (b.pressure - a.pressure),
                timestamp = b.timestamp
            )
        }

        return clippedStart to clippedEnd
    }
}
