package com.example.model

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.math.sqrt

object StrokeSmoother {

    /**
     * Professional Corner-Aware Curve Stabilization & Zero-Shrinkage Fairing:
     * - Distinguishes genuine sharp corners (straight-leg vertices, dwell pivots, hairpin cusps)
     *   from smooth curved bends (S-curves, arcs, spirals, waves, circles).
     * - Sharp corners are preserved razor-crisp by splitting spline smoothing across corners.
     * - Smooth segments use Centripetal Catmull-Rom (alpha = 0.5) + scale-invariant resampling +
     *   Zero-Shrinkage Taubin Curvature Fairing + gentle endpoint-tangent preservation.
     * - Never alters the user's style, length, proportions, or curve geometry.
     */
    fun smoothStroke(points: List<PaintPoint>, smoothing: StrokeSmoothing): List<PaintPoint> {
        if (points.size <= 2) return points

        val cleaned = filterClosePoints(points, if (smoothing == StrokeSmoothing.RAW) 3.5f else 2.8f)
        if (cleaned.size <= 2) return points

        if (smoothing == StrokeSmoothing.RAW) {
            return if (cleaned.size >= 4) smoothPoints(cleaned, passes = 1) else cleaned
        }

        // Preserve genuinely completed closed loops with seamless periodic or corner-aware smoothing
        if (cleaned.size >= 6) {
            val closedResult = trySmoothCompletedClosedLoop(cleaned, smoothing)
            if (closedResult != null) return closedResult
        }

        val totalArc = computeArcLength(cleaned)
        if (totalArc < 12f) return cleaned

        // Detect ONLY true intentional sharp corners before spline fitting
        val cornerIndices = detectTrueCornerIndices(cleaned, isClosed = false)
        if (cornerIndices.isNotEmpty()) {
            val boundaries = listOf(0) + cornerIndices + listOf(cleaned.lastIndex)
            val result = ArrayList<PaintPoint>(cleaned.size * 4)
            for (b in 0 until boundaries.size - 1) {
                val from = boundaries[b]
                val to = boundaries[b + 1]
                if (to <= from) continue
                val subSpan = cleaned.subList(from, to + 1)
                val smoothedSpan = smoothOpenSpan(subSpan, smoothing)
                if (b == 0) {
                    result.addAll(smoothedSpan)
                } else if (smoothedSpan.size > 1) {
                    // Connect crisply at shared exact corner vertex
                    result.addAll(smoothedSpan.subList(1, smoothedSpan.size))
                }
            }
            return if (result.size >= 2) result else cleaned
        }

        return smoothOpenSpan(cleaned, smoothing)
    }

    private fun smoothOpenSpan(span: List<PaintPoint>, smoothing: StrokeSmoothing): List<PaintPoint> {
        if (span.size <= 2) return span
        val totalArc = computeArcLength(span)
        if (totalArc < 10f) return span
        val diag = computeDiagonal(span)

        // Straight short-to-medium leg check: remove micro hand wobble cleanly without shifting endpoints
        val endChord = hypot(span.last().x - span.first().x, span.last().y - span.first().y)
        if (span.size >= 3 && endChord >= 16f && (endChord / totalArc) >= 0.996f) {
            var maxDev = 0f
            for (p in span) {
                val d = distanceToSegment(p.x, p.y, span.first().x, span.first().y, span.last().x, span.last().y)
                if (d > maxDev) maxDev = d
            }
            if (maxDev <= 2.5f) return span
        }

        // 1. Light pre-fairing on dense tremor strokes so jitter doesn't bias anchors
        val preFaired = if (span.size >= 10) {
            val pinEnds = BooleanArray(span.size).also { it[0] = true; it[it.lastIndex] = true }
            taubinFair(span, pinEnds, iterations = if (smoothing == StrokeSmoothing.STEADY) 6 else 3, isClosed = false)
        } else {
            span
        }

        // 2. Adaptive RDP simplification preserves true curve geometry while filtering high-freq tremor
        val rdpEps = when (smoothing) {
            StrokeSmoothing.STEADY -> (diag * 0.018f).coerceIn(4.5f, 16f)
            else -> (diag * 0.011f).coerceIn(2.8f, 11f)
        }
        val anchors = simplifyForCurve(preFaired, rdpEps, isClosed = false)

        // 3. Centripetal Catmull-Rom (alpha = 0.5) turns sparse/jittery spans into natural C1 curves
        val step = (totalArc / 85f).coerceIn(4.5f, 20.0f)
        val splineDense = centripetalCatmullRomSubdivide(anchors, maxSegLen = step, isClosed = false)

        // 4. Scale-invariant uniform resampling
        val uniform = resampleUniform(splineDense, step = step, isClosed = false)
        if (uniform.size < 4) return smoothPoints(anchors, passes = 2)

        // 5. Pin endpoints + extreme hairline reversals (>= 146°) only
        val spikeThreshold = if (smoothing == StrokeSmoothing.STEADY) 152f else 146f
        val pinned = detectSharpCorners(uniform, windowArc = step * 2.5f, minCornerAngleDeg = spikeThreshold, isClosed = false)

        // 6. Zero-shrinkage Taubin curvature fairing -> C2 smoothness without shrinking or distorting
        val iterations = if (smoothing == StrokeSmoothing.STEADY) 30 else 18
        val faired = taubinFair(uniform, pinned, iterations = iterations, isClosed = false)

        // 7. Gentle polish preserving endpoints & tangent flow
        return polishOpenWithCorners(faired, pinned)
    }

    /**
     * Identifies true intentional sharp corners (crisp L/V/Z/Star/Polygon vertices) while
     * rejecting smooth bends (S-curves, waves, spirals, circles, arcs, and fast sparse drags).
     */
    private fun detectTrueCornerIndices(points: List<PaintPoint>, isClosed: Boolean): List<Int> {
        val n = points.size
        if (n < 5) return emptyList()

        val totalArc = computeArcLength(points)
        if (totalArc < 30f) return emptyList()

        // Median step interval to spot intentional corner dwell pauses
        val dts = ArrayList<Long>(n)
        for (i in 1 until n) {
            val dt = points[i].timestamp - points[i - 1].timestamp
            if (dt > 0L) dts.add(dt)
        }
        val medianDt = if (dts.isNotEmpty()) dts.sorted()[dts.size / 2].coerceAtLeast(4L) else 16L

        val segLen = (totalArc / (if (isClosed) n else n - 1).coerceAtLeast(1)).coerceAtLeast(1f)
        val winShort = (maxOf(16f, totalArc * 0.055f) / segLen).toInt().coerceIn(1, maxOf(1, n / 5))
        val winWide = (winShort * 2.4f).toInt().coerceIn(winShort + 1, maxOf(winShort + 1, n / 3))

        val scores = FloatArray(n)
        val start = if (isClosed) 0 else winShort
        val end = if (isClosed) n - 1 else n - 1 - winShort

        for (i in start..end) {
            val pCurr = points[i]
            val idxBackS = if (isClosed) (i - winShort + n) % n else (i - winShort).coerceAtLeast(0)
            val idxFwdS = if (isClosed) (i + winShort) % n else (i + winShort).coerceAtMost(n - 1)
            val turnShort = turnAngleDeg(points[idxBackS], pCurr, points[idxFwdS])

            // Hairpin reversal cusp (even on sparse drags)
            if (turnShort >= 140f) {
                scores[i] = turnShort
                continue
            }

            if (turnShort < 58f) continue

            val idxBackW = if (isClosed) (i - winWide + n) % n else (i - winWide).coerceAtLeast(0)
            val idxFwdW = if (isClosed) (i + winWide) % n else (i + winWide).coerceAtMost(n - 1)
            val turnWide = turnAngleDeg(points[idxBackW], pCurr, points[idxFwdW])

            // Check incoming and outgoing leg straightness
            val legInCount = if (isClosed) winWide else (i - idxBackW)
            val legOutCount = if (isClosed) winWide else (idxFwdW - i)
            val hasMultiPointLegs = legInCount >= 2 && legOutCount >= 2

            val devIn = legNormalizedDeviation(points, idxBackW, i, isClosed)
            val devOut = legNormalizedDeviation(points, i, idxFwdW, isClosed)

            val localDwell = (points[minOf(n - 1, i + 1)].timestamp - points[maxOf(0, i - 1)].timestamp)
            val pausedAtVertex = dts.size >= 4 && localDwell > medianDt * 2.8f

            val isCrispStraightCorner = hasMultiPointLegs &&
                devIn <= 0.065f &&
                devOut <= 0.065f &&
                turnShort >= turnWide * 0.75f

            val isDwellCorner = pausedAtVertex && devIn <= 0.11f && devOut <= 0.11f && turnShort >= 62f

            if (isCrispStraightCorner || isDwellCorner) {
                scores[i] = turnShort
            }
        }

        // Peak-pick separated true corners so we never produce duplicate adjacent corners
        val corners = ArrayList<Int>()
        val suppressionRadius = maxOf(2, winShort)
        for (i in start..end) {
            if (scores[i] <= 0f) continue
            var isPeak = true
            for (off in -suppressionRadius..suppressionRadius) {
                if (off == 0) continue
                val j = if (isClosed) (i + off + n) % n else (i + off)
                if (j in 0 until n && scores[j] > scores[i]) {
                    isPeak = false
                    break
                }
            }
            if (isPeak) {
                if (corners.isEmpty() || abs(i - corners.last()) > suppressionRadius) {
                    corners.add(i)
                }
            }
        }
        return corners
    }

    private fun turnAngleDeg(prev: PaintPoint, curr: PaintPoint, next: PaintPoint): Float {
        val v1x = curr.x - prev.x
        val v1y = curr.y - prev.y
        val v2x = next.x - curr.x
        val v2y = next.y - curr.y
        val m1 = hypot(v1x, v1y)
        val m2 = hypot(v2x, v2y)
        if (m1 < 1e-3f || m2 < 1e-3f) return 0f
        val dot = ((v1x * v2x + v1y * v2y) / (m1 * m2)).coerceIn(-1f, 1f)
        return Math.toDegrees(kotlin.math.acos(dot.toDouble())).toFloat()
    }

    private fun legNormalizedDeviation(
        points: List<PaintPoint>,
        startIdx: Int,
        endIdx: Int,
        isClosed: Boolean
    ): Float {
        val n = points.size
        val a = points[startIdx]
        val b = points[endIdx]
        val chord = hypot(b.x - a.x, b.y - a.y)
        if (chord < 1e-2f) return 1f
        var maxDev = 0f
        var steps = 0
        var idx = startIdx
        while (idx != endIdx && steps < n) {
            idx = if (isClosed) (idx + 1) % n else (idx + 1)
            if (idx == endIdx) break
            val d = distanceToSegment(points[idx].x, points[idx].y, a.x, a.y, b.x, b.y)
            if (d > maxDev) maxDev = d
            steps++
        }
        return maxDev / chord
    }

    private fun computeArcLength(points: List<PaintPoint>): Float {
        var total = 0f
        for (i in 0 until points.size - 1) {
            total += hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y)
        }
        return total
    }

    private fun computeDiagonal(points: List<PaintPoint>): Float {
        var minX = Float.MAX_VALUE
        var minY = Float.MAX_VALUE
        var maxX = -Float.MAX_VALUE
        var maxY = -Float.MAX_VALUE
        for (p in points) {
            if (p.x < minX) minX = p.x
            if (p.x > maxX) maxX = p.x
            if (p.y < minY) minY = p.y
            if (p.y > maxY) maxY = p.y
        }
        return hypot(maxX - minX, maxY - minY)
    }

    private fun simplifyForCurve(points: List<PaintPoint>, eps: Float, isClosed: Boolean): List<PaintPoint> {
        if (points.size <= 4) return points
        var tolerance = eps
        repeat(3) {
            val candidate = if (isClosed) {
                val loopClosed = rdpSimplify(points + points.first(), tolerance)
                if (loopClosed.size >= 2) loopClosed.dropLast(1) else points
            } else {
                rdpSimplify(points, tolerance)
            }
            if (candidate.size >= if (isClosed) 6 else 4) {
                return candidate
            }
            tolerance *= 0.5f
        }
        return points
    }

    private fun rdpSimplify(points: List<PaintPoint>, epsilon: Float): List<PaintPoint> {
        if (points.size < 3) return points
        var maxDist = 0f
        var index = 0
        val start = points.first()
        val end = points.last()
        for (i in 1 until points.size - 1) {
            val d = distanceToSegment(points[i].x, points[i].y, start.x, start.y, end.x, end.y)
            if (d > maxDist) {
                maxDist = d
                index = i
            }
        }
        return if (maxDist > epsilon) {
            val left = rdpSimplify(points.subList(0, index + 1), epsilon)
            val right = rdpSimplify(points.subList(index, points.size), epsilon)
            left.dropLast(1) + right
        } else {
            listOf(start, end)
        }
    }

    private fun filterClosePoints(points: List<PaintPoint>, minDist: Float): List<PaintPoint> {
        if (points.size <= 2) return points
        val result = ArrayList<PaintPoint>(points.size)
        result.add(points.first())
        var lastKept = points.first()
        for (i in 1 until points.size - 1) {
            val pt = points[i]
            if (hypot(pt.x - lastKept.x, pt.y - lastKept.y) >= minDist) {
                result.add(pt)
                lastKept = pt
            }
        }
        result.add(points.last())
        return result
    }

    /**
     * Subdivides EVERY segment along a Centripetal Catmull-Rom (alpha = 0.5) cubic spline
     * so sparse or unevenly-spaced control points curve smoothly with zero cusps or overshoot.
     */
    private fun centripetalCatmullRomSubdivide(
        points: List<PaintPoint>,
        maxSegLen: Float,
        isClosed: Boolean
    ): List<PaintPoint> {
        val n = points.size
        if (n < 3) return points
        val out = ArrayList<PaintPoint>(n * 6)
        val segCount = if (isClosed) n else n - 1
        out.add(points.first())

        for (i in 0 until segCount) {
            val p1 = points[i]
            val p2 = points[(i + 1) % n]
            val d = hypot(p2.x - p1.x, p2.y - p1.y)
            if (d < 0.25f) continue

            val p0 = when {
                isClosed -> points[(i - 1 + n) % n]
                i > 0 -> points[i - 1]
                else -> PaintPoint(2f * p1.x - p2.x, 2f * p1.y - p2.y, p1.pressure, p1.timestamp)
            }
            val p3 = when {
                isClosed -> points[(i + 2) % n]
                i + 2 < n -> points[i + 2]
                else -> PaintPoint(2f * p2.x - p1.x, 2f * p2.y - p1.y, p2.pressure, p2.timestamp)
            }
            val steps = (d / maxSegLen).toInt().coerceIn(3, 24)
            for (s in 1 until steps) {
                val frac = s.toFloat() / steps
                out.add(evalCentripetalCatmullRom(p0, p1, p2, p3, frac))
            }
            if (!isClosed || i < segCount - 1) {
                out.add(p2)
            }
        }
        return out
    }

    private fun evalCentripetalCatmullRom(
        p0: PaintPoint,
        p1: PaintPoint,
        p2: PaintPoint,
        p3: PaintPoint,
        u: Float
    ): PaintPoint {
        val dt01 = sqrt(hypot(p1.x - p0.x, p1.y - p0.y).toDouble()).toFloat().coerceAtLeast(0.05f)
        val dt12 = sqrt(hypot(p2.x - p1.x, p2.y - p1.y).toDouble()).toFloat().coerceAtLeast(0.05f)
        val dt23 = sqrt(hypot(p3.x - p2.x, p3.y - p2.y).toDouble()).toFloat().coerceAtLeast(0.05f)

        val t0 = 0f
        val t1 = dt01
        val t2 = t1 + dt12
        val t3 = t2 + dt23
        val t = t1 + u * (t2 - t1)

        fun lerp(a: PaintPoint, b: PaintPoint, ta: Float, tb: Float): Pair<Float, Float> {
            val denom = (tb - ta).coerceAtLeast(1e-4f)
            val w1 = (tb - t) / denom
            val w2 = (t - ta) / denom
            return (a.x * w1 + b.x * w2) to (a.y * w1 + b.y * w2)
        }

        fun lerpPair(a: Pair<Float, Float>, b: Pair<Float, Float>, ta: Float, tb: Float): Pair<Float, Float> {
            val denom = (tb - ta).coerceAtLeast(1e-4f)
            val w1 = (tb - t) / denom
            val w2 = (t - ta) / denom
            return (a.first * w1 + b.first * w2) to (a.second * w1 + b.second * w2)
        }

        val a1 = lerp(p0, p1, t0, t1)
        val a2 = lerp(p1, p2, t1, t2)
        val a3 = lerp(p2, p3, t2, t3)
        val b1 = lerpPair(a1, a2, t0, t2)
        val b2 = lerpPair(a2, a3, t1, t3)
        val c = lerpPair(b1, b2, t1, t2)

        return PaintPoint(c.first, c.second, p1.pressure + (p2.pressure - p1.pressure) * u, p1.timestamp)
    }

    private fun resampleUniform(points: List<PaintPoint>, step: Float, isClosed: Boolean): List<PaintPoint> {
        if (points.size < 2) return points
        val loopSrc = if (isClosed) points + points.first() else points
        val cum = FloatArray(loopSrc.size)
        for (i in 1 until loopSrc.size) {
            cum[i] = cum[i - 1] + hypot(loopSrc[i].x - loopSrc[i - 1].x, loopSrc[i].y - loopSrc[i - 1].y)
        }
        val total = cum.last()
        if (total < step) return points

        val count = (total / step).toInt().coerceIn(4, 120)
        val out = ArrayList<PaintPoint>(count + 1)
        var segIdx = 0
        val limit = if (isClosed) count - 1 else count

        for (k in 0..limit) {
            val target = (total * k) / count
            while (segIdx < cum.size - 2 && cum[segIdx + 1] < target) {
                segIdx++
            }
            val a = loopSrc[segIdx]
            val b = loopSrc[segIdx + 1]
            val segLen = (cum[segIdx + 1] - cum[segIdx]).coerceAtLeast(0.0001f)
            val frac = ((target - cum[segIdx]) / segLen).coerceIn(0f, 1f)
            out.add(
                PaintPoint(
                    x = a.x + (b.x - a.x) * frac,
                    y = a.y + (b.y - a.y) * frac,
                    pressure = a.pressure + (b.pressure - a.pressure) * frac,
                    timestamp = a.timestamp
                )
            )
        }
        return out
    }

    private fun detectSharpCorners(
        points: List<PaintPoint>,
        windowArc: Float,
        minCornerAngleDeg: Float,
        isClosed: Boolean
    ): BooleanArray {
        val n = points.size
        val pinned = BooleanArray(n)
        if (!isClosed) {
            pinned[0] = true
            pinned[n - 1] = true
        }
        if (n < 5) return pinned

        val segStep = (computeArcLength(points) / (if (isClosed) n else n - 1).coerceAtLeast(1)).coerceAtLeast(1f)
        val win = (windowArc / segStep).toInt().coerceIn(2, maxOf(2, n / 6))
        val turnDeg = FloatArray(n)

        val startIdx = if (isClosed) 0 else win
        val endIdx = if (isClosed) n - 1 else n - 1 - win
        for (i in startIdx..endIdx) {
            val prev = if (isClosed) points[(i - win + n) % n] else points[i - win]
            val curr = points[i]
            val next = if (isClosed) points[(i + win) % n] else points[i + win]
            turnDeg[i] = turnAngleDeg(prev, curr, next)
        }

        for (i in startIdx..endIdx) {
            if (turnDeg[i] >= minCornerAngleDeg) {
                var isLocalPeak = true
                for (offset in -win..win) {
                    if (offset == 0) continue
                    val j = if (isClosed) (i + offset + n) % n else (i + offset)
                    if (j in 0 until n && turnDeg[j] > turnDeg[i]) {
                        isLocalPeak = false
                        break
                    }
                }
                if (isLocalPeak) {
                    pinned[i] = true
                }
            }
        }
        return pinned
    }

    /**
     * Taubin (lambda / mu) zero-shrinkage fairing: smooths out hand bumps and curvature jumps
     * without shrinking circles, arcs, or S-loops inward.
     */
    private fun taubinFair(
        points: List<PaintPoint>,
        pinned: BooleanArray,
        iterations: Int,
        isClosed: Boolean
    ): List<PaintPoint> {
        val n = points.size
        if (n < 3) return points
        var xs = FloatArray(n) { points[it].x }
        var ys = FloatArray(n) { points[it].y }
        var nextXs = FloatArray(n)
        var nextYs = FloatArray(n)

        val lambda = 0.58f
        val mu = -0.595f

        fun step(weight: Float) {
            for (i in 0 until n) {
                if (pinned[i]) {
                    nextXs[i] = xs[i]
                    nextYs[i] = ys[i]
                } else {
                    val prevIdx = if (isClosed) (i - 1 + n) % n else i - 1
                    val nextIdx = if (isClosed) (i + 1) % n else i + 1
                    val avgX = 0.5f * (xs[prevIdx] + xs[nextIdx])
                    val avgY = 0.5f * (ys[prevIdx] + ys[nextIdx])
                    nextXs[i] = xs[i] + weight * (avgX - xs[i])
                    nextYs[i] = ys[i] + weight * (avgY - ys[i])
                }
            }
            val tmpX = xs; xs = nextXs; nextXs = tmpX
            val tmpY = ys; ys = nextYs; nextYs = tmpY
        }

        repeat(iterations) {
            step(lambda)
            step(mu)
        }

        return List(n) { i ->
            PaintPoint(xs[i], ys[i], points[i].pressure, points[i].timestamp)
        }
    }

    private fun polishOpenWithCorners(points: List<PaintPoint>, pinned: BooleanArray): List<PaintPoint> {
        if (points.size < 4) return points
        val out = ArrayList<PaintPoint>(points.size * 2)
        out.add(points.first())
        for (i in 0 until points.size - 1) {
            val a = points[i]
            val b = points[i + 1]
            if (pinned[i]) {
                if (i > 0) out.add(a)
                out.add(
                    PaintPoint(
                        x = a.x * 0.8f + b.x * 0.2f,
                        y = a.y * 0.8f + b.y * 0.2f,
                        pressure = a.pressure,
                        timestamp = a.timestamp
                    )
                )
            } else {
                out.add(
                    PaintPoint(
                        x = a.x * 0.75f + b.x * 0.25f,
                        y = a.y * 0.75f + b.y * 0.25f,
                        pressure = a.pressure * 0.75f + b.pressure * 0.25f,
                        timestamp = a.timestamp
                    )
                )
            }
            if (!pinned[i + 1] && i + 1 < points.size - 1) {
                out.add(
                    PaintPoint(
                        x = a.x * 0.25f + b.x * 0.75f,
                        y = a.y * 0.25f + b.y * 0.75f,
                        pressure = a.pressure * 0.25f + b.pressure * 0.75f,
                        timestamp = b.timestamp
                    )
                )
            } else if (pinned[i + 1] && i + 1 < points.size - 1) {
                out.add(
                    PaintPoint(
                        x = a.x * 0.2f + b.x * 0.8f,
                        y = a.y * 0.2f + b.y * 0.8f,
                        pressure = b.pressure,
                        timestamp = b.timestamp
                    )
                )
            }
        }
        out.add(points.last())
        return out
    }

    private fun trySmoothCompletedClosedLoop(points: List<PaintPoint>, smoothing: StrokeSmoothing): List<PaintPoint>? {
        val first = points.first()
        val last = points.last()
        val closeGap = hypot(last.x - first.x, last.y - first.y)

        var minX = Float.MAX_VALUE
        var minY = Float.MAX_VALUE
        var maxX = -Float.MAX_VALUE
        var maxY = -Float.MAX_VALUE
        var totalArc = 0f

        for (i in points.indices) {
            val p = points[i]
            if (p.x < minX) minX = p.x
            if (p.x > maxX) maxX = p.x
            if (p.y < minY) minY = p.y
            if (p.y > maxY) maxY = p.y
            if (i > 0) {
                totalArc += hypot(p.x - points[i - 1].x, p.y - points[i - 1].y)
            }
        }
        val diag = hypot(maxX - minX, maxY - minY)
        if (diag < 50f || totalArc < 160f) return null

        val maxAllowedGap = maxOf(42f, diag * 0.08f)
        if (closeGap > maxAllowedGap) return null

        val loop = if (closeGap < 12f) points.dropLast(1) else points
        if (loop.size < 4) return null

        // If closed shape has genuine sharp polygon/star corners, preserve corners crisp while smoothing each edge
        val loopCorners = detectTrueCornerIndices(loop, isClosed = true)
        if (loopCorners.size >= 3) {
            val out = ArrayList<PaintPoint>(loop.size * 4)
            for (k in loopCorners.indices) {
                val cStart = loopCorners[k]
                val cEnd = loopCorners[(k + 1) % loopCorners.size]
                val span = ArrayList<PaintPoint>()
                var idx = cStart
                var guard = 0
                while (guard <= loop.size) {
                    span.add(loop[idx])
                    if (idx == cEnd && guard > 0) break
                    idx = (idx + 1) % loop.size
                    guard++
                }
                val smoothedEdge = smoothOpenSpan(span, smoothing)
                if (k == 0) {
                    out.addAll(smoothedEdge)
                } else if (smoothedEdge.size > 1) {
                    out.addAll(smoothedEdge.subList(1, smoothedEdge.size))
                }
            }
            if (out.size >= 6) {
                if (hypot(out.first().x - out.last().x, out.first().y - out.last().y) > 1f) {
                    out.add(out.first())
                }
                return out
            }
        }

        val preFaired = if (loop.size >= 10) {
            taubinFair(loop, BooleanArray(loop.size), iterations = if (smoothing == StrokeSmoothing.STEADY) 6 else 3, isClosed = true)
        } else loop
        val rdpEps = when (smoothing) {
            StrokeSmoothing.STEADY -> (diag * 0.018f).coerceIn(4.5f, 16f)
            else -> (diag * 0.011f).coerceIn(2.8f, 11f)
        }
        val anchors = simplifyForCurve(preFaired, rdpEps, isClosed = true)
        val step = (totalArc / 85f).coerceIn(4.5f, 20.0f)
        val curved = centripetalCatmullRomSubdivide(anchors, maxSegLen = step, isClosed = true)
        val uniform = resampleUniform(curved, step = step, isClosed = true)
        if (uniform.size < 6) return smoothClosedLoop(points, passes = 3)

        val spikeThreshold = if (smoothing == StrokeSmoothing.STEADY) 152f else 146f
        val pinned = detectSharpCorners(uniform, windowArc = step * 2.5f, minCornerAngleDeg = spikeThreshold, isClosed = true)
        val iterations = if (smoothing == StrokeSmoothing.STEADY) 30 else 18
        val faired = taubinFair(uniform, pinned, iterations = iterations, isClosed = true)
        return faired + faired.first()
    }

    /**
     * Periodic closed-loop Chaikin corner cutting so closed shapes have zero seam corners.
     */
    fun smoothClosedLoop(points: List<PaintPoint>, passes: Int = 4): List<PaintPoint> {
        if (points.size < 4) return points
        // Drop duplicated closing endpoint while smoothing periodically, then close cleanly
        var loop = if (hypot(points.first().x - points.last().x, points.first().y - points.last().y) < 12f) {
            points.dropLast(1)
        } else {
            points
        }
        if (loop.size < 3) return points

        repeat(passes) {
            if (loop.size >= 160) return@repeat
            val next = ArrayList<PaintPoint>(loop.size * 2)
            val n = loop.size
            for (i in 0 until n) {
                val p0 = loop[i]
                val p1 = loop[(i + 1) % n]
                next.add(
                    PaintPoint(
                        x = p0.x * 0.75f + p1.x * 0.25f,
                        y = p0.y * 0.75f + p1.y * 0.25f,
                        pressure = p0.pressure * 0.75f + p1.pressure * 0.25f,
                        timestamp = p0.timestamp
                    )
                )
                next.add(
                    PaintPoint(
                        x = p0.x * 0.25f + p1.x * 0.75f,
                        y = p0.y * 0.25f + p1.y * 0.75f,
                        pressure = p0.pressure * 0.25f + p1.pressure * 0.75f,
                        timestamp = p1.timestamp
                    )
                )
            }
            loop = next
        }
        return loop + loop.first()
    }

    /**
     * Applies Chaikin's corner-cutting curve smoothing while preserving exact start and end points.
     * Turns jagged raw pointer polylines into fluid, silky-smooth curves.
     */
    fun smoothPoints(points: List<PaintPoint>, passes: Int = 2): List<PaintPoint> {
        if (points.size < 3 || passes <= 0) return points

        var current = points
        repeat(passes) {
            if (current.size < 3) return@repeat
            val next = ArrayList<PaintPoint>(current.size * 2)
            next.add(current.first())

            for (i in 0 until current.size - 1) {
                val p0 = current[i]
                val p1 = current[i + 1]

                // Skip duplicate points
                val dist = hypot(p1.x - p0.x, p1.y - p0.y)
                if (dist < 0.5f) continue

                if (i > 0) {
                    next.add(
                        PaintPoint(
                            x = p0.x * 0.75f + p1.x * 0.25f,
                            y = p0.y * 0.75f + p1.y * 0.25f,
                            pressure = p0.pressure * 0.75f + p1.pressure * 0.25f,
                            timestamp = p0.timestamp
                        )
                    )
                }
                if (i < current.size - 2) {
                    next.add(
                        PaintPoint(
                            x = p0.x * 0.25f + p1.x * 0.75f,
                            y = p0.y * 0.25f + p1.y * 0.75f,
                            pressure = p0.pressure * 0.25f + p1.pressure * 0.75f,
                            timestamp = p1.timestamp
                        )
                    )
                }
            }

            next.add(current.last())
            current = next
        }
        return current
    }

    /**
     * Finds the topmost stroke near virtual coordinate (vx, vy) using segment-to-point distance.
     */
    fun hitTestStroke(strokes: List<PaintStroke>, vx: Float, vy: Float, extraTolerance: Float = 36f): PaintStroke? {
        return strokes.asReversed().firstOrNull { stroke ->
            if (stroke.points.isEmpty()) return@firstOrNull false
            val threshold = stroke.strokeWidth / 2f + extraTolerance
            if (stroke.points.size == 1) {
                val p = stroke.points[0]
                return@firstOrNull hypot(p.x - vx, p.y - vy) <= threshold
            }
            for (i in 0 until stroke.points.size - 1) {
                val a = stroke.points[i]
                val b = stroke.points[i + 1]
                if (distanceToSegment(vx, vy, a.x, a.y, b.x, b.y) <= threshold) {
                    return@firstOrNull true
                }
            }
            false
        }
    }

    fun distanceToSegment(px: Float, py: Float, x1: Float, y1: Float, x2: Float, y2: Float): Float {
        val dx = x2 - x1
        val dy = y2 - y1
        val lenSq = dx * dx + dy * dy
        if (lenSq < 0.0001f) return hypot(px - x1, py - y1)
        val t = (((px - x1) * dx + (py - y1) * dy) / lenSq).coerceIn(0f, 1f)
        val projX = x1 + t * dx
        val projY = y1 + t * dy
        return hypot(px - projX, py - projY)
    }

    /**
     * Computes bounding box (minX, minY, maxX, maxY) of a list of strokes in virtual units.
     */
    fun computeBounds(strokes: List<PaintStroke>): FloatArray? {
        if (strokes.isEmpty()) return null
        var minX = Float.MAX_VALUE
        var minY = Float.MAX_VALUE
        var maxX = -Float.MAX_VALUE
        var maxY = -Float.MAX_VALUE
        var hasPoint = false

        for (st in strokes) {
            val maxTipScale = maxOf(1f, st.startWidthScale, st.endWidthScale)
            val halfW = (st.strokeWidth * maxTipScale) / 2f
            for (p in st.points) {
                hasPoint = true
                if (p.x - halfW < minX) minX = p.x - halfW
                if (p.x + halfW > maxX) maxX = p.x + halfW
                if (p.y - halfW < minY) minY = p.y - halfW
                if (p.y + halfW > maxY) maxY = p.y + halfW
            }
        }
        return if (hasPoint) floatArrayOf(minX, minY, maxX, maxY) else null
    }

    /**
     * Estimates bounding box [minX, minY, maxX, maxY] of a TextElement in virtual canvas units.
     */
    fun estimateTextBounds(elem: TextElement): FloatArray {
        val rawW = (elem.text.length * elem.fontSize * 0.56f).coerceAtLeast(60f) + elem.fontSize * 0.35f
        val rawH = (elem.fontSize * 1.25f).coerceAtLeast(42f)
        val cx = elem.x + rawW / 2f
        val cy = elem.y + rawH / 2f
        val hw = (rawW * abs(elem.scaleX)) / 2f
        val hh = (rawH * abs(elem.scaleY)) / 2f
        val rad = Math.toRadians(elem.rotation.toDouble())
        val cosA = abs(cos(rad)).toFloat()
        val sinA = abs(sin(rad)).toFloat()
        val rotHalfW = hw * cosA + hh * sinA + abs(elem.skewX) * hh
        val rotHalfH = hw * sinA + hh * cosA
        return floatArrayOf(cx - rotHalfW, cy - rotHalfH, cx + rotHalfW, cy + rotHalfH)
    }

    /**
     * Finds the topmost TextElement hit at virtual point (vx, vy).
     */
    fun hitTestText(texts: List<TextElement>, vx: Float, vy: Float, extraTolerance: Float = 36f): TextElement? {
        return texts.asReversed().firstOrNull { elem ->
            val b = estimateTextBounds(elem)
            vx in (b[0] - extraTolerance)..(b[2] + extraTolerance) &&
                vy in (b[1] - extraTolerance)..(b[3] + extraTolerance)
        }
    }

    /**
     * Computes unified bounding box [minX, minY, maxX, maxY] for any combination of strokes and texts.
     */
    fun computeSelectionBounds(strokes: List<PaintStroke>, texts: List<TextElement>): FloatArray? {
        var minX = Float.MAX_VALUE
        var minY = Float.MAX_VALUE
        var maxX = -Float.MAX_VALUE
        var maxY = -Float.MAX_VALUE
        var hasAny = false

        computeBounds(strokes)?.let { sb ->
            hasAny = true
            minX = minOf(minX, sb[0])
            minY = minOf(minY, sb[1])
            maxX = maxOf(maxX, sb[2])
            maxY = maxOf(maxY, sb[3])
        }

        for (tx in texts) {
            val tb = estimateTextBounds(tx)
            hasAny = true
            minX = minOf(minX, tb[0])
            minY = minOf(minY, tb[1])
            maxX = maxOf(maxX, tb[2])
            maxY = maxOf(maxY, tb[3])
        }

        return if (hasAny) floatArrayOf(minX, minY, maxX, maxY) else null
    }

    /**
     * Scales and rotates strokes around a pivot point (cx, cy).
     */
    fun transformStrokes(
        baseStrokes: List<PaintStroke>,
        pivotX: Float,
        pivotY: Float,
        scaleFactor: Float,
        rotationDegrees: Float
    ): List<PaintStroke> = transformStrokesAffine(
        baseStrokes = baseStrokes,
        pivotX = pivotX,
        pivotY = pivotY,
        scaleX = scaleFactor,
        scaleY = scaleFactor,
        rotationDegrees = rotationDegrees,
        skewX = 0f
    )

    /**
     * Free-transform affine transformation on strokes: non-uniform scaleX/scaleY, flip (negative scale), skewX, and rotation.
     */
    fun transformStrokesAffine(
        baseStrokes: List<PaintStroke>,
        pivotX: Float,
        pivotY: Float,
        scaleX: Float,
        scaleY: Float,
        rotationDegrees: Float,
        skewX: Float = 0f
    ): List<PaintStroke> {
        val rad = Math.toRadians(rotationDegrees.toDouble())
        val cosA = cos(rad).toFloat()
        val sinA = sin(rad).toFloat()
        val avgScale = sqrt(abs(scaleX * scaleY)).coerceIn(0.1f, 8f)

        return baseStrokes.map { stroke ->
            val transformedPoints = stroke.points.map { p ->
                val dx = (p.x - pivotX) * scaleX
                val dy = (p.y - pivotY) * scaleY
                val skewedX = dx + skewX * dy
                val rx = skewedX * cosA - dy * sinA
                val ry = skewedX * sinA + dy * cosA
                p.copy(x = pivotX + rx, y = pivotY + ry)
            }
            stroke.copy(
                points = transformedPoints,
                strokeWidth = (stroke.strokeWidth * avgScale).coerceIn(1f, 220f)
            )
        }
    }

    /**
     * Free-transform affine transformation on TextElements around a shared pivot.
     */
    fun transformTextsAffine(
        baseTexts: List<TextElement>,
        pivotX: Float,
        pivotY: Float,
        scaleX: Float,
        scaleY: Float,
        rotationDegrees: Float,
        skewX: Float = 0f
    ): List<TextElement> {
        val rad = Math.toRadians(rotationDegrees.toDouble())
        val cosA = cos(rad).toFloat()
        val sinA = sin(rad).toFloat()

        return baseTexts.map { elem ->
            val rawW = (elem.text.length * elem.fontSize * 0.56f).coerceAtLeast(60f) + elem.fontSize * 0.35f
            val rawH = (elem.fontSize * 1.25f).coerceAtLeast(42f)
            val cx = elem.x + rawW / 2f
            val cy = elem.y + rawH / 2f

            val dx = (cx - pivotX) * scaleX
            val dy = (cy - pivotY) * scaleY
            val skewedX = dx + skewX * dy
            val newCx = pivotX + (skewedX * cosA - dy * sinA)
            val newCy = pivotY + (skewedX * sinA + dy * cosA)

            elem.copy(
                x = newCx - rawW / 2f,
                y = newCy - rawH / 2f,
                scaleX = (elem.scaleX * scaleX).coerceIn(-6f, 6f),
                scaleY = (elem.scaleY * scaleY).coerceIn(-6f, 6f),
                rotation = elem.rotation + rotationDegrees,
                skewX = (elem.skewX + skewX).coerceIn(-1.5f, 1.5f)
            )
        }
    }

    /**
     * Smoothstep width multiplier along normalized stroke progress t in [0..1].
     * At t=0 -> startScale, t=0.5 -> 1.0 (base stroke width), t=1 -> endScale.
     */
    fun evaluateTaperScale(t: Float, startScale: Float, endScale: Float): Float {
        val clampedT = t.coerceIn(0f, 1f)
        return if (clampedT <= 0.5f) {
            val u = clampedT * 2f
            val smooth = u * u * (3f - 2f * u)
            startScale + (1f - startScale) * smooth
        } else {
            val u = (clampedT - 0.5f) * 2f
            val smooth = u * u * (3f - 2f * u)
            1f + (endScale - 1f) * smooth
        }.coerceIn(0.04f, 3.0f)
    }

    /**
     * Evaluates the stroke's quadratic Bezier centerline into dense polyline samples,
     * then builds a closed variable-width ribbon outline polygon (with rounded start/end caps).
     * Shared identically between CanvasView and ArtExporter (PNG/JPEG/SVG) for pixel-exact exports.
     */
    fun buildTaperedOutlinePoints(
        points: List<PaintPoint>,
        baseWidth: Float,
        startScale: Float,
        endScale: Float,
        extraWidth: Float = 0f
    ): List<PaintPoint> {
        if (points.isEmpty()) return emptyList()

        // Single dot fallback
        if (points.size == 1 || (points.size == 2 && hypot(points[1].x - points[0].x, points[1].y - points[0].y) < 0.25f)) {
            val r = maxOf(0.5f, (baseWidth * maxOf(startScale, endScale) + extraWidth) * 0.5f)
            val c = points[0]
            return (0 until 16).map { i ->
                val a = (2.0 * PI * i / 16).toFloat()
                PaintPoint(c.x + r * cos(a), c.y + r * sin(a))
            }
        }

        // Flatten quadratic Bezier centerline into evenly spaced samples
        val samples = flattenStrokeCenterline(points)
        if (samples.size < 2) return emptyList()

        val n = samples.size
        val cumLen = FloatArray(n)
        for (i in 1 until n) {
            cumLen[i] = cumLen[i - 1] + hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y)
        }
        val totalLen = cumLen.last().coerceAtLeast(0.001f)

        val radii = FloatArray(n)
        val leftPts = ArrayList<PaintPoint>(n)
        val rightPts = ArrayList<PaintPoint>(n)

        for (i in 0 until n) {
            val t = cumLen[i] / totalLen
            val wScale = evaluateTaperScale(t, startScale, endScale)
            val r = maxOf(0.5f, (baseWidth * wScale + extraWidth) * 0.5f)
            radii[i] = r

            val prev = samples[maxOf(0, i - 1)]
            val next = samples[minOf(n - 1, i + 1)]
            var tx = next.x - prev.x
            var ty = next.y - prev.y
            val tLen = hypot(tx, ty)
            if (tLen < 0.001f) {
                tx = 1f
                ty = 0f
            } else {
                tx /= tLen
                ty /= tLen
            }
            val nx = -ty
            val ny = tx
            leftPts.add(PaintPoint(samples[i].x + nx * r, samples[i].y + ny * r))
            rightPts.add(PaintPoint(samples[i].x - nx * r, samples[i].y - ny * r))
        }

        val outline = ArrayList<PaintPoint>(n * 2 + 20)

        // Start semicircle cap from Right[0] around -tangent to Left[0]
        val startAngle = atan2(rightPts[0].y - samples[0].y, rightPts[0].x - samples[0].x)
        val capSteps = 8
        for (s in 0..capSteps) {
            val a = startAngle - PI.toFloat() * (s.toFloat() / capSteps)
            outline.add(PaintPoint(samples[0].x + radii[0] * cos(a), samples[0].y + radii[0] * sin(a)))
        }

        // Left side forward
        for (i in 1 until n - 1) {
            outline.add(leftPts[i])
        }

        // End semicircle cap from Left[last] around +tangent to Right[last]
        val endIdx = n - 1
        val endAngle = atan2(leftPts[endIdx].y - samples[endIdx].y, leftPts[endIdx].x - samples[endIdx].x)
        for (s in 0..capSteps) {
            val a = endAngle - PI.toFloat() * (s.toFloat() / capSteps)
            outline.add(PaintPoint(samples[endIdx].x + radii[endIdx] * cos(a), samples[endIdx].y + radii[endIdx] * sin(a)))
        }

        // Right side backward
        for (i in n - 2 downTo 1) {
            outline.add(rightPts[i])
        }

        return outline
    }

    fun flattenStrokeCenterline(points: List<PaintPoint>): List<PaintPoint> {
        val out = ArrayList<PaintPoint>(points.size * 4)
        out.add(points.first())

        fun evalQuad(p0: PaintPoint, p1: PaintPoint, p2: PaintPoint, steps: Int) {
            for (s in 1..steps) {
                val t = s.toFloat() / steps
                val inv = 1f - t
                val x = inv * inv * p0.x + 2f * inv * t * p1.x + t * t * p2.x
                val y = inv * inv * p0.y + 2f * inv * t * p1.y + t * t * p2.y
                val last = out.last()
                if (hypot(x - last.x, y - last.y) >= 3.5f || s == steps) {
                    out.add(PaintPoint(x, y))
                }
            }
        }

        if (points.size >= 4 && hypot(points.first().x - points.last().x, points.first().y - points.last().y) < 3f) {
            val n = if (hypot(points.first().x - points.last().x, points.first().y - points.last().y) < 1.5f) {
                points.size - 1
            } else {
                points.size
            }
            var cur = PaintPoint((points[0].x + points[1].x) * 0.5f, (points[0].y + points[1].y) * 0.5f)
            out[0] = cur
            for (i in 1..n) {
                val ctrl = points[i % n]
                val next = points[(i + 1) % n]
                val end = PaintPoint((ctrl.x + next.x) * 0.5f, (ctrl.y + next.y) * 0.5f)
                val segLen = hypot(ctrl.x - cur.x, ctrl.y - cur.y) + hypot(end.x - ctrl.x, end.y - ctrl.y)
                val steps = (segLen / 8f).toInt().coerceIn(2, 12)
                evalQuad(cur, ctrl, end, steps)
                cur = end
            }
            return out
        }

        var cur = points[0]
        for (i in 1 until points.size) {
            val ctrl = points[i - 1]
            val curr = points[i]
            val mid = PaintPoint((ctrl.x + curr.x) * 0.5f, (ctrl.y + curr.y) * 0.5f)
            val segLen = hypot(ctrl.x - cur.x, ctrl.y - cur.y) + hypot(mid.x - ctrl.x, mid.y - ctrl.y)
            val steps = (segLen / 8f).toInt().coerceIn(2, 10)
            evalQuad(cur, ctrl, mid, steps)
            cur = mid
        }
        val last = points.last()
        if (hypot(last.x - cur.x, last.y - cur.y) >= 0.5f) {
            out.add(last)
        }
        return out
    }
}
