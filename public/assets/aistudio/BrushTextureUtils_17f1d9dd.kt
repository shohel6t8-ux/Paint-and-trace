package com.example.model

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.random.Random

/**
 * Pure-Kotlin tactile brush texture & pattern stamp geometry generator shared by
 * live Canvas rendering, bitmap Export, and SVG Export.
 */
object BrushTextureUtils {

    data class BristleStrand(
        val points: List<PaintPoint>,
        val widthRatio: Float,
        val alphaScale: Float
    )

    data class StampPlacement(
        val x: Float,
        val y: Float,
        val size: Float,
        val rotationDeg: Float,
        val variant: Int,
        val alphaScale: Float
    )

    /**
     * Resamples a stroke path cleanly by arc length so texture grains, bristles,
     * calligraphy angles, and stamps stay uniform regardless of finger drawing speed.
     */
    fun resampleByArcLength(points: List<PaintPoint>, stepDist: Float): List<PaintPoint> {
        if (points.size <= 1) return points
        val safeStep = stepDist.coerceAtLeast(1.5f)
        val out = ArrayList<PaintPoint>(points.size * 2)
        out.add(points.first())
        var accumulated = 0f
        var prev = points.first()
        for (i in 1 until points.size) {
            val curr = points[i]
            val segLen = hypot(curr.x - prev.x, curr.y - prev.y)
            if (segLen < 0.01f) continue
            var cursor = safeStep - accumulated
            while (cursor <= segLen) {
                val t = (cursor / segLen).coerceIn(0f, 1f)
                out.add(
                    PaintPoint(
                        x = prev.x + (curr.x - prev.x) * t,
                        y = prev.y + (curr.y - prev.y) * t,
                        pressure = prev.pressure + (curr.pressure - prev.pressure) * t
                    )
                )
                cursor += safeStep
            }
            accumulated = (segLen - (cursor - safeStep)).coerceAtLeast(0f)
            prev = curr
        }
        val last = points.last()
        if (hypot(last.x - out.last().x, last.y - out.last().y) > 0.5f) {
            out.add(last)
        }
        return out
    }

    /**
     * Paint Brush tactile bristle strands (multi-hair split bristles along stroke normal)
     */
    fun buildPaintBrushBristles(stroke: PaintStroke): List<BristleStrand> {
        if (stroke.points.size < 2) return emptyList()
        val sampled = resampleByArcLength(stroke.points, (stroke.strokeWidth * 0.45f).coerceIn(4f, 16f))
        if (sampled.size < 2) return emptyList()

        val rand = Random(stroke.id.hashCode() xor 0x17B5)
        val laneOffsets = floatArrayOf(-0.37f, -0.22f, -0.07f, 0.08f, 0.23f, 0.38f)
        val widthRatios = floatArrayOf(0.16f, 0.22f, 0.28f, 0.26f, 0.21f, 0.15f)
        val alphaScales = floatArrayOf(0.32f, 0.48f, 0.56f, 0.54f, 0.45f, 0.30f)

        val result = ArrayList<BristleStrand>(laneOffsets.size)
        val n = sampled.size
        val denom = (n - 1).coerceAtLeast(1).toFloat()

        for (laneIdx in laneOffsets.indices) {
            val baseOffset = laneOffsets[laneIdx]
            val phase = rand.nextFloat() * 6.283f
            val freq = 0.35f + rand.nextFloat() * 0.25f
            val lanePts = ArrayList<PaintPoint>(n)
            for (i in 0 until n) {
                val pPrev = sampled[(i - 1).coerceAtLeast(0)]
                val pNext = sampled[(i + 1).coerceAtMost(n - 1)]
                val dx = pNext.x - pPrev.x
                val dy = pNext.y - pPrev.y
                val len = hypot(dx, dy).coerceAtLeast(0.001f)
                val nx = -dy / len
                val ny = dx / len

                val t = i / denom
                val taperScale = StrokeSmoother.evaluateTaperScale(t, stroke.startWidthScale, stroke.endWidthScale)
                val edgePinch = (1f - 0.18f * (1f - sin(t * PI).toFloat()))
                val flutter = sin(i * freq + phase) * 0.055f
                val lateralDist = (baseOffset + flutter) * stroke.strokeWidth * taperScale * edgePinch
                lanePts.add(PaintPoint(sampled[i].x + nx * lateralDist, sampled[i].y + ny * lateralDist))
            }
            result.add(
                BristleStrand(
                    points = lanePts,
                    widthRatio = widthRatios[laneIdx],
                    alphaScale = alphaScales[laneIdx]
                )
            )
        }
        return result
    }

    /**
     * Felt-tip alcohol Marker subtle longitudinal fiber streaks inside the main chisel body.
     */
    fun buildMarkerStreaks(stroke: PaintStroke): List<BristleStrand> {
        if (stroke.points.size < 2) return emptyList()
        val sampled = resampleByArcLength(stroke.points, (stroke.strokeWidth * 0.55f).coerceIn(5f, 18f))
        if (sampled.size < 2) return emptyList()

        val laneOffsets = floatArrayOf(-0.34f, -0.11f, 0.12f, 0.34f)
        val n = sampled.size
        val denom = (n - 1).coerceAtLeast(1).toFloat()

        return laneOffsets.mapIndexed { idx, baseOffset ->
            val pts = ArrayList<PaintPoint>(n)
            for (i in 0 until n) {
                val pPrev = sampled[(i - 1).coerceAtLeast(0)]
                val pNext = sampled[(i + 1).coerceAtMost(n - 1)]
                val dx = pNext.x - pPrev.x
                val dy = pNext.y - pPrev.y
                val len = hypot(dx, dy).coerceAtLeast(0.001f)
                val nx = -dy / len
                val ny = dx / len
                val taper = StrokeSmoother.evaluateTaperScale(i / denom, stroke.startWidthScale, stroke.endWidthScale)
                val dist = baseOffset * stroke.strokeWidth * taper
                pts.add(PaintPoint(sampled[i].x + nx * dist, sampled[i].y + ny * dist))
            }
            BristleStrand(
                points = pts,
                widthRatio = 0.09f,
                alphaScale = if (idx == 0 || idx == 3) 0.26f else 0.18f
            )
        }
    }

    /**
     * Oblique 40-degree Calligraphy chisel-nib polygon outline with dramatic thick/thin angle modulation.
     */
    fun buildCalligraphyOutlinePoints(
        points: List<PaintPoint>,
        baseWidth: Float,
        startScale: Float,
        endScale: Float,
        nibAngleDeg: Float = -40f,
        extraWidth: Float = 0f
    ): List<PaintPoint> {
        if (points.isEmpty()) return emptyList()
        val sampled = resampleByArcLength(points, (baseWidth * 0.28f).coerceIn(2.5f, 10f))
        if (sampled.size < 2) return emptyList()

        val rad = nibAngleDeg * (PI / 180.0)
        val nibX = cos(rad).toFloat()
        val nibY = sin(rad).toFloat()

        val n = sampled.size
        val rawFactors = FloatArray(n)
        for (i in 0 until n) {
            val pPrev = sampled[(i - 1).coerceAtLeast(0)]
            val pNext = sampled[(i + 1).coerceAtMost(n - 1)]
            val dx = pNext.x - pPrev.x
            val dy = pNext.y - pPrev.y
            val len = hypot(dx, dy).coerceAtLeast(0.001f)
            val tx = dx / len
            val ty = dy / len
            // Cross product gives full width when stroke runs perpendicular to chisel blade
            val perp = abs(tx * nibY - ty * nibX).coerceIn(0f, 1f)
            rawFactors[i] = 0.20f + 0.88f * perp
        }

        // Smooth directional factors over neighbors so nib transitions glide like silk
        val smoothFactors = FloatArray(n)
        for (i in 0 until n) {
            val f0 = rawFactors[(i - 1).coerceAtLeast(0)]
            val f1 = rawFactors[i]
            val f2 = rawFactors[(i + 1).coerceAtMost(n - 1)]
            smoothFactors[i] = f0 * 0.25f + f1 * 0.50f + f2 * 0.25f
        }

        val leftPts = ArrayList<PaintPoint>(n)
        val rightPts = ArrayList<PaintPoint>(n)
        val denom = (n - 1).coerceAtLeast(1).toFloat()
        for (i in 0 until n) {
            val pPrev = sampled[(i - 1).coerceAtLeast(0)]
            val pNext = sampled[(i + 1).coerceAtMost(n - 1)]
            val dx = pNext.x - pPrev.x
            val dy = pNext.y - pPrev.y
            val len = hypot(dx, dy).coerceAtLeast(0.001f)
            val nx = -dy / len
            val ny = dx / len

            val t = i / denom
            val taperScale = StrokeSmoother.evaluateTaperScale(t, startScale, endScale)
            val endCap = when {
                t < 0.04f -> 0.65f + 0.35f * (t / 0.04f)
                t > 0.96f -> 0.65f + 0.35f * ((1f - t) / 0.04f)
                else -> 1f
            }
            val halfW = ((baseWidth * taperScale * smoothFactors[i] * endCap) + extraWidth) * 0.5f
            leftPts.add(PaintPoint(sampled[i].x + nx * halfW, sampled[i].y + ny * halfW))
            rightPts.add(PaintPoint(sampled[i].x - nx * halfW, sampled[i].y - ny * halfW))
        }

        val outline = ArrayList<PaintPoint>(n * 2)
        outline.addAll(leftPts)
        for (i in rightPts.size - 1 downTo 0) {
            outline.add(rightPts[i])
        }
        return outline
    }

    /**
     * Hand-inked fineliner nib polygon outline with subtle nib pooling & natural hand variation.
     */
    fun buildInkPenOutlinePoints(
        strokeId: String,
        points: List<PaintPoint>,
        baseWidth: Float,
        startScale: Float,
        endScale: Float,
        extraWidth: Float = 0f
    ): List<PaintPoint> {
        if (points.size < 2) return emptyList()
        val sampled = resampleByArcLength(points, (baseWidth * 0.32f).coerceIn(2.5f, 10f))
        if (sampled.size < 2) return emptyList()

        val rand = Random(strokeId.hashCode() xor 0x62A9)
        val phase = rand.nextFloat() * 6.28f
        val n = sampled.size
        val denom = (n - 1).coerceAtLeast(1).toFloat()
        val leftPts = ArrayList<PaintPoint>(n)
        val rightPts = ArrayList<PaintPoint>(n)

        for (i in 0 until n) {
            val pPrev = sampled[(i - 1).coerceAtLeast(0)]
            val pNext = sampled[(i + 1).coerceAtMost(n - 1)]
            val dx = pNext.x - pPrev.x
            val dy = pNext.y - pPrev.y
            val len = hypot(dx, dy).coerceAtLeast(0.001f)
            val nx = -dy / len
            val ny = dx / len

            val t = i / denom
            val taper = StrokeSmoother.evaluateTaperScale(t, startScale, endScale)
            // Real ink pen pools subtly at entry/exit & gentle hand-pressure rhythm along nib
            val nibRhythm = 0.80f + 0.08f * sin(i * 0.55f + phase)
            val inkEntry = if (t < 0.05f || t > 0.95f) 1.07f else 1f
            val halfW = ((baseWidth * 0.78f * taper * nibRhythm * inkEntry) + extraWidth) * 0.5f

            leftPts.add(PaintPoint(sampled[i].x + nx * halfW, sampled[i].y + ny * halfW))
            rightPts.add(PaintPoint(sampled[i].x - nx * halfW, sampled[i].y - ny * halfW))
        }

        val outline = ArrayList<PaintPoint>(n * 2)
        outline.addAll(leftPts)
        for (i in rightPts.size - 1 downTo 0) {
            outline.add(rightPts[i])
        }
        return outline
    }

    /**
     * Dry-media Charcoal paper-tooth stipples packed as [x, y, r, alpha] quads.
     * Intentionally leaves real cotton-paper gaps so strokes look genuinely dry-rubbed.
     */
    fun buildCharcoalGrains(stroke: PaintStroke): FloatArray {
        if (stroke.points.isEmpty()) return FloatArray(0)
        val sampled = resampleByArcLength(stroke.points, (stroke.strokeWidth * 0.24f).coerceIn(2.5f, 8f))
        val rand = Random(stroke.id.hashCode() xor 0x5A3C)
        val halfSpread = (stroke.strokeWidth * 0.56f).coerceAtLeast(2.2f)
        val perStepCount = (stroke.strokeWidth * 0.72f).toInt().coerceIn(5, 22)
        val baseDotR = (stroke.strokeWidth * 0.10f).coerceAtLeast(0.9f)

        val out = ArrayList<Float>(sampled.size * perStepCount * 4)
        val n = sampled.size
        val denom = (n - 1).coerceAtLeast(1).toFloat()
        val toothPhase = rand.nextFloat() * 6.28f

        for (i in 0 until n) {
            val pPrev = sampled[(i - 1).coerceAtLeast(0)]
            val pNext = sampled[(i + 1).coerceAtMost(n - 1)]
            val dx = pNext.x - pPrev.x
            val dy = pNext.y - pPrev.y
            val len = hypot(dx, dy).coerceAtLeast(0.001f)
            val tx = dx / len
            val ty = dy / len
            val nx = -ty
            val ny = tx

            val t = i / denom
            val tScale = StrokeSmoother.evaluateTaperScale(t, stroke.startWidthScale, stroke.endWidthScale)
            val spread = halfSpread * tScale
            // Simulate rough paper tooth peaks & valleys along stroke
            val toothDensity = 0.65f + 0.35f * sin(i * 0.75f + toothPhase)

            for (g in 0 until perStepCount) {
                if (rand.nextFloat() > toothDensity && g > 1) continue
                // Bias grains toward inner 70% while allowing rugged dry outer crumbs
                val u = (rand.nextFloat() + rand.nextFloat() - 1f) // triangular -1..1
                val along = (rand.nextFloat() - 0.5f) * (stroke.strokeWidth * 0.35f)
                val lat = u * spread
                val gx = sampled[i].x + tx * along + nx * lat
                val gy = sampled[i].y + ty * along + ny * lat
                val edgeFade = (1f - abs(u) * 0.65f).coerceIn(0.22f, 1f)
                val r = (0.45f + rand.nextFloat() * 0.95f) * baseDotR * tScale
                val alpha = (0.24f + rand.nextFloat() * 0.56f) * edgeFade
                out.add(gx)
                out.add(gy)
                out.add(r.coerceAtLeast(0.6f))
                out.add(alpha)
            }
        }
        return out.toFloatArray()
    }

    /**
     * Crisp 2B Graphite Pencil paper-grain texture packed as [x, y, r, alpha].
     */
    fun buildPencilGrains(stroke: PaintStroke): FloatArray {
        if (stroke.points.isEmpty()) return FloatArray(0)
        val sampled = resampleByArcLength(stroke.points, (stroke.strokeWidth * 0.22f).coerceIn(2.0f, 7f))
        val rand = Random(stroke.id.hashCode() xor 0x2B91)
        val halfSpread = (stroke.strokeWidth * 0.44f).coerceAtLeast(1.6f)
        val perStepCount = (stroke.strokeWidth * 0.55f).toInt().coerceIn(4, 15)
        val baseDotR = (stroke.strokeWidth * 0.068f).coerceAtLeast(0.75f)

        val out = ArrayList<Float>(sampled.size * perStepCount * 4)
        val n = sampled.size
        val denom = (n - 1).coerceAtLeast(1).toFloat()

        for (i in 0 until n) {
            val pPrev = sampled[(i - 1).coerceAtLeast(0)]
            val pNext = sampled[(i + 1).coerceAtMost(n - 1)]
            val dx = pNext.x - pPrev.x
            val dy = pNext.y - pPrev.y
            val len = hypot(dx, dy).coerceAtLeast(0.001f)
            val tx = dx / len
            val ty = dy / len
            val nx = -ty
            val ny = tx

            val tScale = StrokeSmoother.evaluateTaperScale(i / denom, stroke.startWidthScale, stroke.endWidthScale)
            val spread = halfSpread * tScale

            for (g in 0 until perStepCount) {
                val u = (rand.nextFloat() * 2f - 1f)
                val lat = u * spread * 0.9f
                val along = (rand.nextFloat() - 0.5f) * stroke.strokeWidth * 0.25f
                val gx = sampled[i].x + tx * along + nx * lat
                val gy = sampled[i].y + ty * along + ny * lat
                val r = (0.4f + rand.nextFloat() * 0.75f) * baseDotR * tScale
                val alpha = (0.25f + rand.nextFloat() * 0.50f) * (1f - abs(u) * 0.55f).coerceIn(0.25f, 1f)
                out.add(gx)
                out.add(gy)
                out.add(r.coerceAtLeast(0.55f))
                out.add(alpha)
            }
        }
        return out.toFloatArray()
    }

    /**
     * Atomized Airbrush mist particles packed as [x, y, r].
     */
    fun buildAirbrushDots(stroke: PaintStroke): FloatArray {
        if (stroke.points.isEmpty()) return FloatArray(0)
        val baseRadius = stroke.strokeWidth * 1.25f
        val rand = Random(stroke.id.hashCode())
        val count = (stroke.strokeWidth * 0.55f).toInt().coerceIn(4, 22)
        val stepDist = (stroke.strokeWidth * 0.45f).coerceAtLeast(8f)
        val sampled = resampleByArcLength(stroke.points, stepDist)
        val baseDotRadius = (stroke.strokeWidth * 0.07f).coerceAtLeast(1.4f)

        val out = FloatArray(sampled.size * count * 3)
        var outIdx = 0
        val denom = (sampled.size - 1).coerceAtLeast(1).toFloat()
        for ((idx, point) in sampled.withIndex()) {
            val tScale = StrokeSmoother.evaluateTaperScale(idx / denom, stroke.startWidthScale, stroke.endWidthScale)
            val radius = baseRadius * tScale
            val dotR = (baseDotRadius * tScale).coerceAtLeast(0.8f)
            for (i in 0 until count) {
                val angle = rand.nextFloat() * 2f * PI.toFloat()
                // Mild center concentration for soft radial mist
                val dist = (rand.nextFloat() * 0.65f + rand.nextFloat() * 0.35f) * radius
                out[outIdx++] = point.x + dist * cos(angle)
                out[outIdx++] = point.y + dist * sin(angle)
                out[outIdx++] = dotR
            }
        }
        return out
    }

    /**
     * Deterministic stamp placements (Love, Space, Bubble, Sparkle, Flower, Leaf)
     * spaced naturally along the drawn path.
     */
    fun computeStampPlacements(stroke: PaintStroke): List<StampPlacement> {
        if (stroke.points.isEmpty() || !stroke.brushType.isStampPattern) return emptyList()

        val rand = Random(stroke.id.hashCode() xor 0x3F7A)
        val spacing = when (stroke.brushType) {
            BrushType.PATTERN_LOVE -> (stroke.strokeWidth * 1.45f).coerceAtLeast(16f)
            BrushType.PATTERN_SPACE -> (stroke.strokeWidth * 1.70f).coerceAtLeast(20f)
            BrushType.PATTERN_BUBBLE -> (stroke.strokeWidth * 1.32f).coerceAtLeast(15f)
            BrushType.PATTERN_SPARKLE -> (stroke.strokeWidth * 1.42f).coerceAtLeast(16f)
            BrushType.PATTERN_FLOWER -> (stroke.strokeWidth * 1.55f).coerceAtLeast(18f)
            BrushType.PATTERN_LEAF -> (stroke.strokeWidth * 1.35f).coerceAtLeast(16f)
            else -> stroke.strokeWidth * 1.4f
        }

        val sampled = if (stroke.points.size == 1) {
            stroke.points
        } else {
            resampleByArcLength(stroke.points, spacing)
        }

        val out = ArrayList<StampPlacement>(sampled.size)
        val n = sampled.size
        val denom = (n - 1).coerceAtLeast(1).toFloat()

        for (i in 0 until n) {
            val pt = sampled[i]
            val pPrev = sampled[(i - 1).coerceAtLeast(0)]
            val pNext = sampled[(i + 1).coerceAtMost(n - 1)]
            val dx = pNext.x - pPrev.x
            val dy = pNext.y - pPrev.y
            val len = hypot(dx, dy).coerceAtLeast(0.001f)
            val tx = dx / len
            val ty = dy / len
            val nx = -ty
            val ny = tx
            val tangentDeg = (atan2(ty.toDouble(), tx.toDouble()) * 180.0 / PI).toFloat()

            val t = i / denom
            val taperScale = StrokeSmoother.evaluateTaperScale(t, stroke.startWidthScale, stroke.endWidthScale)
            val baseSize = stroke.strokeWidth * 1.15f * taperScale

            when (stroke.brushType) {
                BrushType.PATTERN_LEAF -> {
                    val side = if (i % 2 == 0) 1f else -1f
                    val latOffset = side * stroke.strokeWidth * 0.42f * taperScale
                    val rot = tangentDeg + side * (36f + rand.nextFloat() * 16f)
                    val sz = baseSize * (0.85f + rand.nextFloat() * 0.35f)
                    out.add(
                        StampPlacement(
                            x = pt.x + nx * latOffset,
                            y = pt.y + ny * latOffset,
                            size = sz.coerceAtLeast(6f),
                            rotationDeg = rot,
                            variant = i % 2,
                            alphaScale = 0.88f + rand.nextFloat() * 0.12f
                        )
                    )
                }

                BrushType.PATTERN_SPACE -> {
                    val scatter = (rand.nextFloat() - 0.5f) * stroke.strokeWidth * 0.55f * taperScale
                    val variant = i % 3 // 0: Saturn planet, 1: 5-point Star, 2: Twin Cosmic Twinkles
                    val sz = baseSize * when (variant) {
                        0 -> 1.08f + rand.nextFloat() * 0.25f
                        1 -> 0.86f + rand.nextFloat() * 0.30f
                        else -> 0.72f + rand.nextFloat() * 0.26f
                    }
                    val rot = if (variant == 0) {
                        -22f + rand.nextFloat() * 26f
                    } else {
                        (rand.nextFloat() - 0.5f) * 40f
                    }
                    out.add(
                        StampPlacement(
                            x = pt.x + nx * scatter,
                            y = pt.y + ny * scatter,
                            size = sz.coerceAtLeast(7f),
                            rotationDeg = rot,
                            variant = variant,
                            alphaScale = 0.85f + rand.nextFloat() * 0.15f
                        )
                    )
                }

                BrushType.PATTERN_BUBBLE -> {
                    val scatter = (rand.nextFloat() - 0.5f) * stroke.strokeWidth * 0.50f * taperScale
                    val sz = baseSize * (0.70f + rand.nextFloat() * 0.65f)
                    out.add(
                        StampPlacement(
                            x = pt.x + nx * scatter,
                            y = pt.y + ny * scatter,
                            size = sz.coerceAtLeast(6f),
                            rotationDeg = 0f,
                            variant = i % 3,
                            alphaScale = 0.80f + rand.nextFloat() * 0.20f
                        )
                    )
                }

                BrushType.PATTERN_LOVE -> {
                    val scatter = (rand.nextFloat() - 0.5f) * stroke.strokeWidth * 0.35f * taperScale
                    val rot = (rand.nextFloat() - 0.5f) * 34f
                    val sz = baseSize * (0.80f + rand.nextFloat() * 0.42f)
                    out.add(
                        StampPlacement(
                            x = pt.x + nx * scatter,
                            y = pt.y + ny * scatter,
                            size = sz.coerceAtLeast(7f),
                            rotationDeg = rot,
                            variant = i % 2,
                            alphaScale = 0.86f + rand.nextFloat() * 0.14f
                        )
                    )
                }

                BrushType.PATTERN_SPARKLE, BrushType.PATTERN_FLOWER -> {
                    val scatter = (rand.nextFloat() - 0.5f) * stroke.strokeWidth * 0.36f * taperScale
                    val rot = rand.nextFloat() * 60f
                    val sz = baseSize * (0.82f + rand.nextFloat() * 0.42f)
                    out.add(
                        StampPlacement(
                            x = pt.x + nx * scatter,
                            y = pt.y + ny * scatter,
                            size = sz.coerceAtLeast(7f),
                            rotationDeg = rot,
                            variant = i % 2,
                            alphaScale = 0.85f + rand.nextFloat() * 0.15f
                        )
                    )
                }

                else -> Unit
            }
        }
        return out
    }
}
