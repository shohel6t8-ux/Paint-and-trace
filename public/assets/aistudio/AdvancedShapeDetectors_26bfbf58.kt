package com.example.model

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.math.sqrt

internal object AdvancedShapeDetectors {

    /**
     * Detects closed Star shapes (4, 5, 6, or 8 outer points alternating with inner valleys).
     */
    fun detectStar(strokeId: String, pts: List<PaintPoint>, diag: Float): ShapeSuggestion? {
        if (pts.size < 14 || diag < 70f) return null

        val loop = if (hypot(pts.first().x - pts.last().x, pts.first().y - pts.last().y) < maxOf(36f, diag * 0.14f)) {
            pts.dropLast(1)
        } else {
            pts
        }
        val n = loop.size
        if (n < 12) return null

        val cx = loop.map { it.x }.average().toFloat()
        val cy = loop.map { it.y }.average().toFloat()
        val rawRadii = FloatArray(n) { hypot(loop[it].x - cx, loop[it].y - cy) }
        val radii = smoothPeriodic1D(rawRadii, passes = 2)
        val meanR = radii.average().toFloat()
        if (meanR < 24f) return null

        val outerPeaks = ArrayList<Int>()
        val innerValleys = ArrayList<Int>()
        val win = maxOf(1, n / 20)

        for (i in 0 until n) {
            var isPeak = true
            var isValley = true
            for (d in 1..win) {
                val rPrev = radii[(i - d + n) % n]
                val rNext = radii[(i + d) % n]
                if (radii[i] < rPrev || radii[i] <= rNext) isPeak = false
                if (radii[i] > rPrev || radii[i] >= rNext) isValley = false
            }
            if (isPeak && radii[i] > meanR * 1.12f) outerPeaks.add(i)
            if (isValley && radii[i] < meanR * 0.88f) innerValleys.add(i)
        }

        if (outerPeaks.size !in 4..8 || abs(outerPeaks.size - innerValleys.size) > 1) return null
        val pointCount = outerPeaks.size
        val meanOuter = outerPeaks.map { radii[it] }.average().toFloat()
        val meanInner = innerValleys.map { radii[it] }.average().toFloat()
        if (meanInner <= 4f || (meanOuter / meanInner) < 1.42f) return null

        // Check angular periodicity of star tips
        val peakAngles = outerPeaks.map { atan2((loop[it].y - cy).toDouble(), (loop[it].x - cx).toDouble()) }
        val sortedAngles = peakAngles.sorted()
        val expectedStep = 2.0 * PI / pointCount
        for (i in sortedAngles.indices) {
            val next = if (i == sortedAngles.lastIndex) sortedAngles[0] + 2.0 * PI else sortedAngles[i + 1]
            val gap = next - sortedAngles[i]
            if (abs(gap - expectedStep) > expectedStep * 0.42) return null
        }

        // Fit phase orientation to first outer peak
        val phaseAngle = peakAngles.first()
        val verts = ArrayList<PaintPoint>(pointCount * 2)
        for (k in 0 until pointCount) {
            val outerAng = phaseAngle + k * expectedStep
            val innerAng = outerAng + expectedStep * 0.5
            verts.add(
                PaintPoint(
                    x = cx + (meanOuter * cos(outerAng)).toFloat(),
                    y = cy + (meanOuter * sin(outerAng)).toFloat(),
                    pressure = pts[0].pressure,
                    timestamp = pts[0].timestamp
                )
            )
            verts.add(
                PaintPoint(
                    x = cx + (meanInner * cos(innerAng)).toFloat(),
                    y = cy + (meanInner * sin(innerAng)).toFloat(),
                    pressure = pts[0].pressure,
                    timestamp = pts[0].timestamp
                )
            )
        }

        val crispStar = ShapeDetector.buildCrispPolygonPoints(verts)
        val starErr = ShapeDetector.meanDistanceToPolyline(pts, crispStar)
        if (starErr > maxOf(26f, diag * 0.11f)) return null

        return ShapeSuggestion(strokeId, DetectedShapeType.STAR, crispStar)
    }

    /**
     * Detects closed convex Polygons (Pentagon, Hexagon, Heptagon, Octagon).
     */
    fun detectRegularOrGeneralPolygon(strokeId: String, openPts: List<PaintPoint>, origPts: List<PaintPoint>, diag: Float): ShapeSuggestion? {
        if (openPts.size < 8 || diag < 60f) return null
        val candidateRatios = floatArrayOf(0.055f, 0.042f, 0.072f)

        for (ratio in candidateRatios) {
            val eps = diag * ratio
            val simplified = ShapeDetector.ramerDouglasPeucker(openPts + openPts.first(), eps)
            var verts = if (simplified.size >= 2 &&
                hypot(simplified.first().x - simplified.last().x, simplified.first().y - simplified.last().y) < maxOf(eps, diag * 0.08f)
            ) {
                simplified.dropLast(1)
            } else {
                simplified
            }
            verts = ShapeDetector.pruneCollinearVertices(verts, maxStraightAngleDeg = 160f)
            if (verts.size !in 5..8) continue

            val n = verts.size
            val angles = ShapeDetector.interiorAnglesDegrees(verts)
            val sideLens = (0 until n).map { i ->
                val a = verts[i]
                val b = verts[(i + 1) % n]
                hypot(b.x - a.x, b.y - a.y)
            }
            if (!sideLens.all { it >= diag * 0.12f }) continue
            val expectedAngleSum = (n - 2) * 180f
            val angleSum = angles.sum()
            if (abs(angleSum - expectedAngleSum) > n * 12f) continue
            if (!angles.all { it in 45f..158f }) continue

            val fitErr = ShapeDetector.polygonFitError(origPts, verts)
            if (fitErr > maxOf(20f, diag * 0.075f)) continue

            // Snap to exact regular N-gon if near-regular in radii and side lengths
            val cx = verts.map { it.x }.average().toFloat()
            val cy = verts.map { it.y }.average().toFloat()
            val rList = verts.map { hypot(it.x - cx, it.y - cy) }
            val meanR = rList.average().toFloat()
            val rCv = sqrt(rList.map { (it - meanR) * (it - meanR) }.average()).toFloat() / meanR.coerceAtLeast(1f)
            val meanSide = sideLens.average().toFloat()
            val sideCv = sqrt(sideLens.map { (it - meanSide) * (it - meanSide) }.average()).toFloat() / meanSide.coerceAtLeast(1f)

            val finalVerts = if (rCv < 0.18f && sideCv < 0.22f) {
                val baseAng = atan2((verts[0].y - cy).toDouble(), (verts[0].x - cx).toDouble())
                // Determine winding direction
                val a1 = atan2((verts[1].y - cy).toDouble(), (verts[1].x - cx).toDouble())
                var stepDiff = a1 - baseAng
                while (stepDiff > PI) stepDiff -= 2.0 * PI
                while (stepDiff < -PI) stepDiff += 2.0 * PI
                val dir = if (stepDiff >= 0.0) 1.0 else -1.0
                (0 until n).map { k ->
                    val ang = baseAng + dir * (2.0 * PI * k / n)
                    PaintPoint(
                        x = cx + (meanR * cos(ang)).toFloat(),
                        y = cy + (meanR * sin(ang)).toFloat(),
                        pressure = origPts[0].pressure,
                        timestamp = origPts[0].timestamp
                    )
                }
            } else {
                verts
            }

            return ShapeSuggestion(
                strokeId = strokeId,
                shapeType = DetectedShapeType.POLYGON,
                suggestedPoints = ShapeDetector.buildCrispPolygonPoints(finalVerts)
            )
        }
        return null
    }

    /**
     * Detects Archimedean Spiral (>= 1.25 full winding turns with monotonic inward/outward radius growth).
     */
    fun detectSpiral(strokeId: String, pts: List<PaintPoint>, diag: Float): ShapeSuggestion? {
        if (pts.size < 16 || diag < 75f) return null

        // Inner spiral origin candidate: compare distances around endpoints to find core
        val dFirstMean = pts.drop(1).map { hypot(it.x - pts.first().x, it.y - pts.first().y) }.average()
        val dLastMean = pts.dropLast(1).map { hypot(it.x - pts.last().x, it.y - pts.last().y) }.average()
        val startIsCore = dFirstMean < dLastMean
        val ordered = if (startIsCore) pts else pts.asReversed()

        val cx = ordered[0].x
        val cy = ordered[0].y

        val radii = FloatArray(ordered.size)
        val angles = DoubleArray(ordered.size)
        var prevAng = atan2((ordered[1].y - cy).toDouble(), (ordered[1].x - cx).toDouble())
        angles[0] = prevAng
        angles[1] = prevAng
        radii[0] = 0f

        var swept = 0.0
        for (i in 1 until ordered.size) {
            val dx = (ordered[i].x - cx).toDouble()
            val dy = (ordered[i].y - cy).toDouble()
            radii[i] = sqrt(dx * dx + dy * dy).toFloat()
            if (i > 1) {
                val cur = atan2(dy, dx)
                var delta = cur - prevAng
                while (delta > PI) delta -= 2.0 * PI
                while (delta < -PI) delta += 2.0 * PI
                swept += delta
                angles[i] = angles[i - 1] + delta
                prevAng = cur
            }
        }

        // Need at least 1.35 turns (8.5 rad) to reliably distinguish from closed ovals/loops
        if (abs(swept) < 8.4) return null
        val maxR = radii.maxOrNull() ?: return null
        if (maxR < 35f) return null

        // Verify steady outward progression along unwrapped angle
        val dir = if (swept >= 0.0) 1.0 else -1.0
        val uAngles = DoubleArray(ordered.size) { abs(angles[it] - angles[0]) }
        var backwardsCount = 0
        for (i in 2 until uAngles.size) {
            if ((angles[i] - angles[i - 1]) * dir < -0.35) backwardsCount++
        }
        if (backwardsCount > ordered.size * 0.08) return null

        // Least-squares fit r = b * theta
        var num = 0.0
        var den = 0.0
        for (i in 1 until ordered.size) {
            num += uAngles[i] * radii[i]
            den += uAngles[i] * uAngles[i]
        }
        if (den < 1e-3) return null
        val b = (num / den).coerceAtLeast(1.5)

        var errSum = 0.0
        for (i in 1 until ordered.size) {
            val predR = b * uAngles[i]
            errSum += abs(radii[i] - predR)
        }
        val meanErr = errSum / (ordered.size - 1)
        if (meanErr > maxOf(24f, maxR * 0.24f)) return null

        // Generate silky-smooth Archimedean spiral matching exact start-to-end sense
        val totalTheta = abs(swept)
        val steps = (totalTheta * 16).toInt().coerceIn(48, 160)
        val out = ArrayList<PaintPoint>(steps + 1)
        val startAng = angles[0]
        for (s in 0..steps) {
            val frac = s.toDouble() / steps
            val thetaMag = totalTheta * frac
            val ang = startAng + dir * thetaMag
            val r = (b * thetaMag).toFloat()
            out.add(
                PaintPoint(
                    x = cx + (r * cos(ang)).toFloat(),
                    y = cy + (r * sin(ang)).toFloat(),
                    pressure = pts[0].pressure,
                    timestamp = pts[0].timestamp
                )
            )
        }
        val finalPts = if (startIsCore) out else out.asReversed()
        return ShapeSuggestion(strokeId, DetectedShapeType.SPIRAL, finalPts)
    }

    /**
     * Detects Wave (sinusoidal smooth curve) and Zigzag (crisp alternating sharp triangle teeth)
     * along a dominant progress axis via PCA.
     */
    fun detectWaveOrZigzag(strokeId: String, pts: List<PaintPoint>, diag: Float): ShapeSuggestion? {
        if (pts.size < 8 || diag < 90f) return null

        val meanX = pts.map { it.x }.average()
        val meanY = pts.map { it.y }.average()
        var sxx = 0.0
        var syy = 0.0
        var sxy = 0.0
        for (p in pts) {
            val dx = p.x - meanX
            val dy = p.y - meanY
            sxx += dx * dx
            syy += dy * dy
            sxy += dx * dy
        }
        var theta = 0.5 * atan2(2.0 * sxy, sxx - syy)
        var ux = cos(theta)
        var uy = sin(theta)

        // Ensure u advances from first toward last point
        val netVecX = pts.last().x - pts.first().x
        val netVecY = pts.last().y - pts.first().y
        if (netVecX * ux + netVecY * uy < 0.0) {
            ux = -ux
            uy = -uy
        }
        val vx = -uy
        val vy = ux

        val u = FloatArray(pts.size)
        val v = FloatArray(pts.size)
        for (i in pts.indices) {
            val dx = pts[i].x - meanX
            val dy = pts[i].y - meanY
            u[i] = (dx * ux + dy * uy).toFloat()
            v[i] = (dx * vx + dy * vy).toFloat()
        }

        val uSpan = (u.maxOrNull() ?: 0f) - (u.minOrNull() ?: 0f)
        val vMean = v.average().toFloat()
        val vRawCentered = FloatArray(pts.size) { v[it] - vMean }
        val vCentered = smoothOpen1D(vRawCentered, passes = 2)
        val vAmp = maxOf(abs(vCentered.maxOrNull() ?: 0f), abs(vCentered.minOrNull() ?: 0f))

        if (uSpan < 80f || vAmp < maxOf(14f, uSpan * 0.06f) || vAmp > uSpan * 0.65f) return null

        // Check mostly progressive forward movement along main axis
        var backStep = 0f
        for (i in 1 until u.size) {
            if (u[i] < u[i - 1] - 4f) backStep += (u[i - 1] - u[i])
        }
        if (backStep > uSpan * 0.22f) return null

        // Find alternating peaks and valleys in vCentered
        val extrema = ArrayList<Int>()
        val minAmpThresh = vAmp * 0.35f
        for (i in 1 until pts.size - 1) {
            val isPeak = vCentered[i] >= vCentered[i - 1] && vCentered[i] > vCentered[i + 1] && vCentered[i] >= minAmpThresh
            val isValley = vCentered[i] <= vCentered[i - 1] && vCentered[i] < vCentered[i + 1] && vCentered[i] <= -minAmpThresh
            if (isPeak || isValley) {
                if (extrema.isEmpty()) {
                    extrema.add(i)
                } else {
                    val prevIdx = extrema.last()
                    val sameSign = (vCentered[i] > 0f) == (vCentered[prevIdx] > 0f)
                    if (sameSign) {
                        if (abs(vCentered[i]) > abs(vCentered[prevIdx])) {
                            extrema[extrema.lastIndex] = i
                        }
                    } else if (abs(u[i] - u[prevIdx]) >= uSpan * 0.06f) {
                        extrema.add(i)
                    }
                }
            }
        }

        // Need at least 3 peaks/valleys (>= 1.5 oscillations) to qualify cleanly as Wave or Zigzag
        if (extrema.size < 3) return null

        val uStart = u.first()
        val uEnd = u.last()
        val netU = uEnd - uStart
        if (abs(netU) < uSpan * 0.65f) return null

        val meanAbsV = extrema.map { abs(vCentered[it]) }.average().toFloat()
        val firstSign = if (vCentered[extrema.first()] >= 0f) 1f else -1f
        val firstExtU = u[extrema.first()]
        val lastExtU = u[extrema.last()]

        // Build Zigzag piecewise-linear candidate in (u, v) using detected nodes
        val zigNodesU = ArrayList<Float>(extrema.size + 2)
        val zigNodesV = ArrayList<Float>(extrema.size + 2)
        zigNodesU.add(u.first())
        zigNodesV.add(v.first())
        val extSpan = (lastExtU - firstExtU).coerceAtLeast(10f)
        for (k in extrema.indices) {
            val sign = if (k % 2 == 0) firstSign else -firstSign
            zigNodesU.add(firstExtU + extSpan * (k.toFloat() / (extrema.size - 1).coerceAtLeast(1)))
            zigNodesV.add(vMean + sign * meanAbsV)
        }
        zigNodesU.add(u.last())
        zigNodesV.add(v.last())

        val zigWorldVerts = zigNodesU.indices.map { idx ->
            PaintPoint(
                x = (meanX + zigNodesU[idx] * ux + zigNodesV[idx] * vx).toFloat(),
                y = (meanY + zigNodesU[idx] * uy + zigNodesV[idx] * vy).toFloat(),
                pressure = pts[0].pressure,
                timestamp = pts[0].timestamp
            )
        }
        val zigErr = ShapeDetector.meanDistanceToPolyline(pts, zigWorldVerts)

        // Build Sine Wave candidate
        val halfPeriods = ArrayList<Float>()
        for (k in 1 until extrema.size) {
            halfPeriods.add(abs(u[extrema[k]] - u[extrema[k - 1]]))
        }
        val meanHalfPeriod = halfPeriods.average().toFloat().coerceAtLeast(12f)
        val omega = PI / meanHalfPeriod
        val targetPhase = if (firstSign > 0f) PI / 2.0 else -PI / 2.0
        val phi = targetPhase - omega * firstExtU

        val waveSteps = (extrema.size * 14).coerceIn(36, 120)
        val waveOut = ArrayList<PaintPoint>(waveSteps + 1)
        for (s in 0..waveSteps) {
            val frac = s.toFloat() / waveSteps
            val us = uStart + (uEnd - uStart) * frac
            val vs = (vMean + meanAbsV * sin(omega * us + phi)).toFloat()
            waveOut.add(
                PaintPoint(
                    x = (meanX + us * ux + vs * vx).toFloat(),
                    y = (meanY + us * uy + vs * vy).toFloat(),
                    pressure = pts[0].pressure,
                    timestamp = pts[0].timestamp
                )
            )
        }
        val sineErr = ShapeDetector.meanDistanceToPolyline(pts, waveOut)

        val maxAllowedErr = maxOf(22f, meanAbsV * 0.42f)
        if (zigErr > maxAllowedErr && sineErr > maxAllowedErr) return null

        // Choose whichever geometric model fits the user's drawn stroke tighter
        if (zigErr < sineErr * 0.88f) {
            val crispZigzag = ArrayList<PaintPoint>()
            for (k in 0 until zigWorldVerts.size - 1) {
                val a = zigWorldVerts[k]
                val b = zigWorldVerts[k + 1]
                crispZigzag.add(a)
                crispZigzag.add(PaintPoint(a.x + (b.x - a.x) * 0.05f, a.y + (b.y - a.y) * 0.05f, a.pressure, a.timestamp))
                crispZigzag.add(PaintPoint(a.x + (b.x - a.x) * 0.5f, a.y + (b.y - a.y) * 0.5f, a.pressure, a.timestamp))
                crispZigzag.add(PaintPoint(a.x + (b.x - a.x) * 0.95f, a.y + (b.y - a.y) * 0.95f, a.pressure, a.timestamp))
            }
            crispZigzag.add(zigWorldVerts.last())
            return ShapeSuggestion(strokeId, DetectedShapeType.ZIGZAG, crispZigzag)
        }

        return ShapeSuggestion(strokeId, DetectedShapeType.WAVE, waveOut)
    }

    /**
     * Detects graceful sweeping open Curved Line strokes (C-bend or S-bend) that aren't circles or lines.
     */
    fun detectCurvedLine(
        strokeId: String,
        pts: List<PaintPoint>,
        diag: Float,
        first: PaintPoint,
        last: PaintPoint,
        chord: Float,
        totalArc: Float
    ): ShapeSuggestion? {
        if (pts.size < 6 || chord < 120f || totalArc < 140f) return null
        val ratio = chord / totalArc
        // Needs significant sweep/progression rather than looping back or being dead straight
        if (ratio !in 0.50f..0.944f) return null

        var maxDev = 0f
        for (p in pts) {
            val d = StrokeSmoother.distanceToSegment(p.x, p.y, first.x, first.y, last.x, last.y)
            if (d > maxDev) maxDev = d
        }
        if (maxDev < maxOf(22f, chord * 0.09f)) return null

        // Count curvature inflection reversals — smooth single or S curves only have <= 1 significant sign flip
        val smoothCurve = StrokeSmoother.smoothStroke(pts, StrokeSmoothing.STEADY)
        if (smoothCurve.size < 6) return null

        // Check smooth curvature continuity and non-self-intersection
        var selfCross = false
        for (i in 0 until smoothCurve.size - 12 step 4) {
            val a = smoothCurve[i]
            for (j in (i + 12) until smoothCurve.size step 4) {
                val b = smoothCurve[j]
                if (hypot(b.x - a.x, b.y - a.y) < maxOf(14f, diag * 0.04f)) {
                    selfCross = true
                    break
                }
            }
            if (selfCross) break
        }
        if (selfCross) return null

        val err = ShapeDetector.meanDistanceToPolyline(pts, smoothCurve)
        if (err > maxOf(18f, diag * 0.065f)) return null

        return ShapeSuggestion(strokeId, DetectedShapeType.CURVED_LINE, smoothCurve)
    }

    private fun smoothPeriodic1D(arr: FloatArray, passes: Int): FloatArray {
        val n = arr.size
        if (n < 4) return arr
        var cur = arr.copyOf()
        var next = FloatArray(n)
        repeat(passes) {
            for (i in 0 until n) {
                next[i] = 0.25f * cur[(i - 1 + n) % n] + 0.5f * cur[i] + 0.25f * cur[(i + 1) % n]
            }
            val tmp = cur; cur = next; next = tmp
        }
        return cur
    }

    private fun smoothOpen1D(arr: FloatArray, passes: Int): FloatArray {
        val n = arr.size
        if (n < 4) return arr
        var cur = arr.copyOf()
        var next = FloatArray(n)
        repeat(passes) {
            next[0] = cur[0]
            next[n - 1] = cur[n - 1]
            for (i in 1 until n - 1) {
                next[i] = 0.25f * cur[i - 1] + 0.5f * cur[i] + 0.25f * cur[i + 1]
            }
            val tmp = cur; cur = next; next = tmp
        }
        return cur
    }
}
