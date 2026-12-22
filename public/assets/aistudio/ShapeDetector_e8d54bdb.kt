package com.example.model

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.math.sqrt

enum class DetectedShapeType(val label: String, val isCrispGeometry: Boolean = false) {
    CIRCLE("Circle", false),
    OVAL("Ellipse", false),
    ARC("Arc", false),
    LINE("Straight Line", true),
    CURVED_LINE("Curved Line", false),
    TRIANGLE("Triangle", true),
    SQUARE("Square", true),
    RECTANGLE("Rectangle", true),
    QUADRILATERAL("Quadrilateral", true),
    POLYGON("Polygon", true),
    STAR("Star", true),
    SPIRAL("Spiral", false),
    WAVE("Wave", false),
    ZIGZAG("Zigzag", true)
}

data class ShapeSuggestion(
    val strokeId: String,
    val shapeType: DetectedShapeType,
    val suggestedPoints: List<PaintPoint>
)

object ShapeDetector {

    /**
     * Detects whether a completed hand-drawn stroke clearly represents a Circle, Oval, Arc,
     * Straight Line, Triangle, or Rectangle.
     *
     * Rules:
     * - A Circle or Oval is ONLY suggested when the user drew a genuinely complete closed loop
     *   (tight start-to-end gap and >= ~320 degrees sweep).
     * - An incomplete curve / C-shape is detected as an open Arc (never turned into a full circle).
     */
    fun detect(stroke: PaintStroke): ShapeSuggestion? {
        if (!stroke.brushType.supportsShapeAutoSmooth) return null
        val pts = stroke.points
        if (pts.size < 2) return null

        val first = pts.first()
        val last = pts.last()
        val chord = hypot(last.x - first.x, last.y - first.y)

        var minX = Float.MAX_VALUE
        var minY = Float.MAX_VALUE
        var maxX = -Float.MAX_VALUE
        var maxY = -Float.MAX_VALUE
        var totalArc = 0f

        for (i in pts.indices) {
            val p = pts[i]
            if (p.x < minX) minX = p.x
            if (p.x > maxX) maxX = p.x
            if (p.y < minY) minY = p.y
            if (p.y > maxY) maxY = p.y
            if (i > 0) {
                totalArc += hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y)
            }
        }

        val diag = hypot(maxX - minX, maxY - minY)
        if (totalArc < 55f) return null

        // 1. Straight Line check (open stroke, high chord-to-arc ratio, low perpendicular deviation)
        if (pts.size >= 2 && chord >= 65f && totalArc > 0f && (chord / totalArc) >= 0.945f) {
            var maxDev = 0f
            for (p in pts) {
                val dev = StrokeSmoother.distanceToSegment(p.x, p.y, first.x, first.y, last.x, last.y)
                if (dev > maxDev) maxDev = dev
            }
            if (maxDev <= maxOf(14f, chord * 0.045f)) {
                val mid = PaintPoint((first.x + last.x) * 0.5f, (first.y + last.y) * 0.5f, first.pressure, first.timestamp)
                return ShapeSuggestion(
                    strokeId = stroke.id,
                    shapeType = DetectedShapeType.LINE,
                    suggestedPoints = listOf(first, mid, last)
                )
            }
        }

        if (pts.size < 6 || diag < 55f) return null

        // Determine whether the user actually drew a COMPLETE closed loop
        val closedGapLimit = maxOf(65f, diag * 0.13f)
        val isCompleteClosedLoop = chord <= closedGapLimit && totalArc >= diag * 2.1f

        if (isCompleteClosedLoop) {
            val circleOrOval = tryDetectCompleteCircleOrOval(stroke.id, pts)
            val star = AdvancedShapeDetectors.detectStar(stroke.id, pts, diag)
            val polygon = tryDetectPolygon(stroke.id, pts, diag)

            if (star != null) {
                val starErr = meanDistanceToPolyline(pts, star.suggestedPoints)
                val curvedErr = circleOrOval?.let { meanDistanceToPolyline(pts, it.suggestedPoints) } ?: Float.MAX_VALUE
                if (starErr <= curvedErr * 0.78f) return star
            }

            if (polygon != null && circleOrOval != null) {
                val polyErr = meanDistanceToPolyline(pts, polygon.suggestedPoints)
                val curvedErr = meanDistanceToPolyline(pts, circleOrOval.suggestedPoints)
                val errRatio = if (polygon.shapeType == DetectedShapeType.POLYGON) 0.70f else 0.78f
                return if (polyErr <= curvedErr * errRatio) polygon else circleOrOval
            }
            return polygon ?: circleOrOval
        }

        // Slightly imperfect nearly-closed quadrilateral / polygon / star
        val quadGapLimit = maxOf(85f, diag * 0.22f)
        if (chord <= quadGapLimit && totalArc >= diag * 2.15f) {
            AdvancedShapeDetectors.detectStar(stroke.id, pts, diag)?.let { return it }
            val poly = tryDetectPolygon(stroke.id, pts, diag, quadsOnly = true)
            if (poly != null) return poly
        }

        // 2. Open Spiral check (multi-turn unwinding curve)
        AdvancedShapeDetectors.detectSpiral(stroke.id, pts, diag)?.let { return it }

        // 3. Open Wave or Zigzag check (oscillating along dominant axis)
        AdvancedShapeDetectors.detectWaveOrZigzag(stroke.id, pts, diag)?.let { return it }

        // 4. Open Arc check (for incomplete circles / circular arcs)
        tryDetectOpenArc(stroke.id, pts, first, last, chord)?.let { return it }

        // 5. Open sweeping Curved Line check (C-curve / S-curve)
        return AdvancedShapeDetectors.detectCurvedLine(stroke.id, pts, diag, first, last, chord, totalArc)
    }

    internal fun meanDistanceToPolyline(pts: List<PaintPoint>, poly: List<PaintPoint>): Float {
        if (pts.isEmpty() || poly.size < 2) return Float.MAX_VALUE
        var sum = 0f
        for (p in pts) {
            var best = Float.MAX_VALUE
            for (i in 0 until poly.size - 1) {
                val a = poly[i]
                val b = poly[i + 1]
                val d = StrokeSmoother.distanceToSegment(p.x, p.y, a.x, a.y, b.x, b.y)
                if (d < best) best = d
            }
            sum += best
        }
        return sum / pts.size
    }

    private fun tryDetectCompleteCircleOrOval(strokeId: String, pts: List<PaintPoint>): ShapeSuggestion? {
        var sumWx = 0.0
        var sumWy = 0.0
        var sumW = 0.0
        for (i in 0 until pts.size - 1) {
            val a = pts[i]
            val b = pts[i + 1]
            val segLen = hypot(b.x - a.x, b.y - a.y).toDouble().coerceAtLeast(1.0)
            sumWx += ((a.x + b.x) * 0.5) * segLen
            sumWy += ((a.y + b.y) * 0.5) * segLen
            sumW += segLen
        }
        if (sumW <= 1.0) return null

        val cx = (sumWx / sumW).toFloat()
        val cy = (sumWy / sumW).toFloat()

        val radii = FloatArray(pts.size)
        var sumR = 0.0
        var sweptAngle = 0.0
        var prevAngle = atan2((pts[0].y - cy).toDouble(), (pts[0].x - cx).toDouble())

        for (i in pts.indices) {
            val dx = (pts[i].x - cx).toDouble()
            val dy = (pts[i].y - cy).toDouble()
            val r = sqrt(dx * dx + dy * dy).toFloat()
            radii[i] = r
            sumR += r
            if (i > 0) {
                val curAngle = atan2(dy, dx)
                var delta = curAngle - prevAngle
                while (delta > PI) delta -= 2.0 * PI
                while (delta < -PI) delta += 2.0 * PI
                sweptAngle += delta
                prevAngle = curAngle
            }
        }

        // Must sweep at least ~320 degrees (5.58 rad) to qualify as a complete Circle or Oval!
        val meanR = (sumR / pts.size).toFloat()
        if (meanR < 22f || abs(sweptAngle) < 5.58) return null

        var varSum = 0.0
        for (r in radii) {
            val d = (r - meanR).toDouble()
            varSum += d * d
        }
        val cv = sqrt(varSum / radii.size).toFloat() / meanR

        // Complete Circle
        if (cv < 0.21f) {
            val startAngle = atan2((pts[0].y - cy).toDouble(), (pts[0].x - cx).toDouble())
            val dir = if (sweptAngle >= 0.0) 1.0 else -1.0
            val steps = 72
            val out = ArrayList<PaintPoint>(steps + 1)
            for (i in 0..steps) {
                val ang = startAngle + dir * (2.0 * PI * i / steps)
                out.add(
                    PaintPoint(
                        x = cx + (meanR * cos(ang)).toFloat(),
                        y = cy + (meanR * sin(ang)).toFloat(),
                        pressure = pts[0].pressure,
                        timestamp = pts[0].timestamp
                    )
                )
            }
            return ShapeSuggestion(strokeId, DetectedShapeType.CIRCLE, out)
        }

        // Try Complete Oval / Ellipse (PCA orientation fit)
        var sxx = 0.0
        var syy = 0.0
        var sxy = 0.0
        for (p in pts) {
            val dx = (p.x - cx).toDouble()
            val dy = (p.y - cy).toDouble()
            sxx += dx * dx
            syy += dy * dy
            sxy += dx * dy
        }
        val theta = 0.5 * atan2(2.0 * sxy, sxx - syy)
        val cosT = cos(theta)
        val sinT = sin(theta)

        var maxAbsU = 0.0
        var maxAbsV = 0.0
        for (p in pts) {
            val dx = (p.x - cx).toDouble()
            val dy = (p.y - cy).toDouble()
            val u = abs(dx * cosT + dy * sinT)
            val v = abs(-dx * sinT + dy * cosT)
            if (u > maxAbsU) maxAbsU = u
            if (v > maxAbsV) maxAbsV = v
        }
        val rx = (maxAbsU * 0.97).toFloat()
        val ry = (maxAbsV * 0.97).toFloat()
        if (rx < 22f || ry < 22f) return null

        val ratio = maxOf(rx, ry) / minOf(rx, ry)
        if (ratio !in 1.15f..3.8f) return null

        var ellipseErrSum = 0.0
        for (p in pts) {
            val dx = (p.x - cx).toDouble()
            val dy = (p.y - cy).toDouble()
            val u = (dx * cosT + dy * sinT) / rx
            val v = (-dx * sinT + dy * cosT) / ry
            val normDist = abs(sqrt(u * u + v * v) - 1.0)
            ellipseErrSum += normDist
        }
        val meanEllipseErr = ellipseErrSum / pts.size
        if (meanEllipseErr < 0.16) {
            val steps = 72
            val out = ArrayList<PaintPoint>(steps + 1)
            val dir = if (sweptAngle >= 0.0) 1.0 else -1.0
            for (i in 0..steps) {
                val t = dir * (2.0 * PI * i / steps)
                val lu = rx * cos(t)
                val lv = ry * sin(t)
                out.add(
                    PaintPoint(
                        x = cx + (lu * cosT - lv * sinT).toFloat(),
                        y = cy + (lu * sinT + lv * cosT).toFloat(),
                        pressure = pts[0].pressure,
                        timestamp = pts[0].timestamp
                    )
                )
            }
            return ShapeSuggestion(strokeId, DetectedShapeType.OVAL, out)
        }

        return null
    }

    private fun tryDetectOpenArc(
        strokeId: String,
        pts: List<PaintPoint>,
        first: PaintPoint,
        last: PaintPoint,
        chord: Float
    ): ShapeSuggestion? {
        if (chord < 40f || pts.size < 6) return null
        val mid = pts[pts.size / 2]

        // Fit circumcircle through (first, mid, last)
        val ax = first.x.toDouble()
        val ay = first.y.toDouble()
        val bx = mid.x.toDouble()
        val by = mid.y.toDouble()
        val cx = last.x.toDouble()
        val cy = last.y.toDouble()

        val d = 2.0 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
        if (abs(d) < 1e-3) return null

        val aSq = ax * ax + ay * ay
        val bSq = bx * bx + by * by
        val cSq = cx * cx + cy * cy

        val ux = ((aSq * (by - cy) + bSq * (cy - ay) + cSq * (ay - by)) / d).toFloat()
        val uy = ((aSq * (cx - bx) + bSq * (ax - cx) + cSq * (bx - ax)) / d).toFloat()
        val radius = hypot(first.x - ux, first.y - uy)
        if (radius < 25f || radius > 2500f) return null

        // Verify curve bends significantly (not a flat line)
        val midDev = StrokeSmoother.distanceToSegment(mid.x, mid.y, first.x, first.y, last.x, last.y)
        if (midDev < maxOf(18f, chord * 0.08f)) return null

        // Compute radial RMS error & swept angle along the open arc
        var errSq = 0.0
        var swept = 0.0
        var prevAng = atan2((pts[0].y - uy).toDouble(), (pts[0].x - ux).toDouble())
        for (i in pts.indices) {
            val r = hypot(pts[i].x - ux, pts[i].y - uy)
            val diff = (r - radius).toDouble()
            errSq += diff * diff
            if (i > 0) {
                val ang = atan2((pts[i].y - uy).toDouble(), (pts[i].x - ux).toDouble())
                var delta = ang - prevAng
                while (delta > PI) delta -= 2.0 * PI
                while (delta < -PI) delta += 2.0 * PI
                swept += delta
                prevAng = ang
            }
        }
        val rmsErr = sqrt(errSq / pts.size).toFloat()
        if (rmsErr / radius > 0.14f) return null

        // Must be an open arc (~45° to ~305°) — never a closed circle
        if (abs(swept) < 0.78 || abs(swept) > 5.35) return null

        val startAng = atan2((first.y - uy).toDouble(), (first.x - ux).toDouble())
        val steps = 48
        val out = ArrayList<PaintPoint>(steps + 1)
        for (i in 0..steps) {
            val ang = startAng + swept * (i.toDouble() / steps)
            out.add(
                PaintPoint(
                    x = ux + (radius * cos(ang)).toFloat(),
                    y = uy + (radius * sin(ang)).toFloat(),
                    pressure = first.pressure,
                    timestamp = first.timestamp
                )
            )
        }
        return ShapeSuggestion(strokeId, DetectedShapeType.ARC, out)
    }

    private fun tryDetectPolygon(
        strokeId: String,
        pts: List<PaintPoint>,
        diag: Float,
        quadsOnly: Boolean = false
    ): ShapeSuggestion? {
        val rawOpen = if (hypot(pts.first().x - pts.last().x, pts.first().y - pts.last().y) < maxOf(36f, diag * 0.12f)) {
            pts.dropLast(1)
        } else {
            pts
        }
        if (rawOpen.size < 4) return null

        // Rotate polyline to start at the point farthest from centroid (a natural corner)
        // so RDP never creates an artificial split when drawing began mid-edge.
        val cx = rawOpen.map { it.x }.average().toFloat()
        val cy = rawOpen.map { it.y }.average().toFloat()
        var cornerIdx = 0
        var maxDistSq = -1f
        for (i in rawOpen.indices) {
            val dx = rawOpen[i].x - cx
            val dy = rawOpen[i].y - cy
            val d2 = dx * dx + dy * dy
            if (d2 > maxDistSq) {
                maxDistSq = d2
                cornerIdx = i
            }
        }
        val openPts = if (cornerIdx == 0) {
            rawOpen
        } else {
            rawOpen.subList(cornerIdx, rawOpen.size) + rawOpen.subList(0, cornerIdx)
        }

        val candidateEpsRatios = floatArrayOf(0.085f, 0.065f, 0.105f, 0.125f, 0.05f)
        for (ratio in candidateEpsRatios) {
            val eps = diag * ratio
            val simplified = ramerDouglasPeucker(openPts + openPts.first(), eps)
            var vertices = if (simplified.size >= 2 &&
                hypot(simplified.first().x - simplified.last().x, simplified.first().y - simplified.last().y) < maxOf(eps, diag * 0.08f)
            ) {
                simplified.dropLast(1)
            } else {
                simplified
            }

            // Prune near-collinear vertices (~180°) caused by drawing pauses or seam mid-edge
            vertices = pruneCollinearVertices(vertices, maxStraightAngleDeg = 158f)

            // Merge consecutive tiny edges left at the closing seam
            if (vertices.size == 5) {
                vertices = mergeShortestEdge(vertices, diag * 0.14f) ?: vertices
            }

            if (vertices.size == 3 && !quadsOnly) {
                val angles = interiorAnglesDegrees(vertices)
                if (angles.all { it in 18f..145f } &&
                    polygonFitError(pts, vertices) <= maxOf(22f, diag * 0.085f)
                ) {
                    return ShapeSuggestion(
                        strokeId = strokeId,
                        shapeType = DetectedShapeType.TRIANGLE,
                        suggestedPoints = buildCrispPolygonPoints(vertices)
                    )
                }
            } else if (vertices.size == 4) {
                val angles = interiorAnglesDegrees(vertices)
                val sideLens = (0 until 4).map { i ->
                    val a = vertices[i]
                    val b = vertices[(i + 1) % 4]
                    hypot(b.x - a.x, b.y - a.y)
                }
                val minSideOk = sideLens.all { it >= diag * 0.10f }
                val anglesOk = angles.all { it in 18f..162f }
                val angleSum = angles.sum()
                // Planar non-degenerate quad interior angles sum ~360°
                val fitErr = polygonFitError(pts, vertices)
                if (minSideOk && anglesOk && angleSum in 320f..395f && fitErr <= maxOf(24f, diag * 0.09f)) {
                    val isRectangle = angles.all { it in 72f..108f }
                    if (isRectangle) {
                        val rectVerts = rectifyQuadToRectangle(vertices)
                        val w = hypot(rectVerts[1].x - rectVerts[0].x, rectVerts[1].y - rectVerts[0].y)
                        val h = hypot(rectVerts[2].x - rectVerts[1].x, rectVerts[2].y - rectVerts[1].y)
                        val isSquare = minOf(w, h) / maxOf(w, h).coerceAtLeast(1f) >= 0.82f
                        val finalVerts = if (isSquare) rectifyQuadToSquare(rectVerts) else rectVerts
                        return ShapeSuggestion(
                            strokeId = strokeId,
                            shapeType = if (isSquare) DetectedShapeType.SQUARE else DetectedShapeType.RECTANGLE,
                            suggestedPoints = buildCrispPolygonPoints(finalVerts)
                        )
                    }
                    return ShapeSuggestion(
                        strokeId = strokeId,
                        shapeType = DetectedShapeType.QUADRILATERAL,
                        suggestedPoints = buildCrispPolygonPoints(vertices)
                    )
                }
            }
        }

        if (!quadsOnly) {
            AdvancedShapeDetectors.detectRegularOrGeneralPolygon(strokeId, openPts, pts, diag)?.let { return it }
        }

        return null
    }

    internal fun pruneCollinearVertices(vertices: List<PaintPoint>, maxStraightAngleDeg: Float): List<PaintPoint> {
        var current = vertices
        while (current.size > 4) {
            val angles = interiorAnglesDegrees(current)
            val flatIdx = angles.indices.maxByOrNull { angles[it] } ?: break
            if (angles[flatIdx] < maxStraightAngleDeg) break
            current = current.filterIndexed { index, _ -> index != flatIdx }
        }
        return current
    }

    private fun mergeShortestEdge(vertices: List<PaintPoint>, maxMergeLen: Float): List<PaintPoint>? {
        val n = vertices.size
        if (n < 4) return null
        var minLen = Float.MAX_VALUE
        var minIdx = -1
        for (i in 0 until n) {
            val a = vertices[i]
            val b = vertices[(i + 1) % n]
            val d = hypot(b.x - a.x, b.y - a.y)
            if (d < minLen) {
                minLen = d
                minIdx = i
            }
        }
        if (minIdx < 0 || minLen > maxMergeLen) return null
        val a = vertices[minIdx]
        val b = vertices[(minIdx + 1) % n]
        val merged = PaintPoint((a.x + b.x) * 0.5f, (a.y + b.y) * 0.5f, a.pressure, a.timestamp)
        val nextIdx = (minIdx + 1) % n
        val result = ArrayList<PaintPoint>(n - 1)
        for (i in 0 until n) {
            when (i) {
                minIdx -> result.add(merged)
                nextIdx -> Unit
                else -> result.add(vertices[i])
            }
        }
        return result
    }

    internal fun polygonFitError(pts: List<PaintPoint>, vertices: List<PaintPoint>): Float {
        if (pts.isEmpty() || vertices.size < 3) return Float.MAX_VALUE
        val n = vertices.size
        var sumDist = 0f
        for (p in pts) {
            var best = Float.MAX_VALUE
            for (i in 0 until n) {
                val a = vertices[i]
                val b = vertices[(i + 1) % n]
                val d = StrokeSmoother.distanceToSegment(p.x, p.y, a.x, a.y, b.x, b.y)
                if (d < best) best = d
            }
            sumDist += best
        }
        return sumDist / pts.size
    }

    /**
     * Aligns a near-rectangular 4-vertex quad into a clean orthogonal rectangle preserving its centroid,
     * dimensions, and orientation.
     */
    private fun rectifyQuadToRectangle(v: List<PaintPoint>): List<PaintPoint> {
        val cx = v.map { it.x }.average().toFloat()
        val cy = v.map { it.y }.average().toFloat()
        // Use the longest edge direction as orientation, snapped to horizontal/vertical if within 12 deg
        val edge0x = (v[1].x - v[0].x).toDouble()
        val edge0y = (v[1].y - v[0].y).toDouble()
        var ang = atan2(edge0y, edge0x)
        // Snap near axis angles (0, 90, 180, -90 deg) within ~12°
        val quarterTurn = PI / 2.0
        val nearestQuarter = kotlin.math.round(ang / quarterTurn) * quarterTurn
        if (abs(ang - nearestQuarter) < Math.toRadians(12.0)) {
            ang = nearestQuarter
        }
        val ux = cos(ang).toFloat()
        val uy = sin(ang).toFloat()
        val vx = -uy
        val vy = ux

        var maxU = 0f
        var maxV = 0f
        for (p in v) {
            val dx = p.x - cx
            val dy = p.y - cy
            maxU += abs(dx * ux + dy * uy)
            maxV += abs(dx * vx + dy * vy)
        }
        val halfU = (maxU / 4f).coerceAtLeast(10f)
        val halfV = (maxV / 4f).coerceAtLeast(10f)

        val corners = listOf(
            PaintPoint(cx - ux * halfU - vx * halfV, cy - uy * halfU - vy * halfV, v[0].pressure, v[0].timestamp),
            PaintPoint(cx + ux * halfU - vx * halfV, cy + uy * halfU - vy * halfV, v[0].pressure, v[0].timestamp),
            PaintPoint(cx + ux * halfU + vx * halfV, cy + uy * halfU + vy * halfV, v[0].pressure, v[0].timestamp),
            PaintPoint(cx - ux * halfU + vx * halfV, cy - uy * halfU + vy * halfV, v[0].pressure, v[0].timestamp)
        )
        // Order to match original winding starting closest to v[0]
        var startIdx = 0
        var bestDist = Float.MAX_VALUE
        for (i in 0 until 4) {
            val d = hypot(corners[i].x - v[0].x, corners[i].y - v[0].y)
            if (d < bestDist) {
                bestDist = d
                startIdx = i
            }
        }
        return (0 until 4).map { offset -> corners[(startIdx + offset) % 4] }
    }

    private fun rectifyQuadToSquare(rectVerts: List<PaintPoint>): List<PaintPoint> {
        val cx = rectVerts.map { it.x }.average().toFloat()
        val cy = rectVerts.map { it.y }.average().toFloat()
        val w = hypot(rectVerts[1].x - rectVerts[0].x, rectVerts[1].y - rectVerts[0].y)
        val h = hypot(rectVerts[2].x - rectVerts[1].x, rectVerts[2].y - rectVerts[1].y)
        val half = ((w + h) * 0.25f).coerceAtLeast(10f)
        val ang = atan2((rectVerts[1].y - rectVerts[0].y).toDouble(), (rectVerts[1].x - rectVerts[0].x).toDouble())
        val ux = cos(ang).toFloat()
        val uy = sin(ang).toFloat()
        val vx = -uy
        val vy = ux
        val side1Sign = ((rectVerts[2].x - rectVerts[1].x) * vx + (rectVerts[2].y - rectVerts[1].y) * vy)
        val sV = if (side1Sign >= 0f) 1f else -1f
        return listOf(
            PaintPoint(cx - ux * half - vx * half * sV, cy - uy * half - vy * half * sV, rectVerts[0].pressure, rectVerts[0].timestamp),
            PaintPoint(cx + ux * half - vx * half * sV, cy + uy * half - vy * half * sV, rectVerts[0].pressure, rectVerts[0].timestamp),
            PaintPoint(cx + ux * half + vx * half * sV, cy + uy * half + vy * half * sV, rectVerts[0].pressure, rectVerts[0].timestamp),
            PaintPoint(cx - ux * half + vx * half * sV, cy - uy * half + vy * half * sV, rectVerts[0].pressure, rectVerts[0].timestamp)
        )
    }

    /**
     * Subdivides polygon edges near vertices so quadratic Bezier path drawing renders straight edges
     * and crisp corners cleanly.
     */
    internal fun buildCrispPolygonPoints(vertices: List<PaintPoint>): List<PaintPoint> {
        val out = ArrayList<PaintPoint>()
        val n = vertices.size
        for (i in 0 until n) {
            val a = vertices[i]
            val b = vertices[(i + 1) % n]
            out.add(a)
            out.add(lerpPoint(a, b, 0.04f))
            out.add(lerpPoint(a, b, 0.16f))
            out.add(lerpPoint(a, b, 0.5f))
            out.add(lerpPoint(a, b, 0.84f))
            out.add(lerpPoint(a, b, 0.96f))
        }
        out.add(vertices.first())
        return out
    }

    private fun lerpPoint(a: PaintPoint, b: PaintPoint, t: Float): PaintPoint {
        return PaintPoint(
            x = a.x + (b.x - a.x) * t,
            y = a.y + (b.y - a.y) * t,
            pressure = a.pressure,
            timestamp = a.timestamp
        )
    }

    internal fun interiorAnglesDegrees(vertices: List<PaintPoint>): List<Float> {
        val n = vertices.size
        val angles = ArrayList<Float>(n)
        for (i in 0 until n) {
            val prev = vertices[(i - 1 + n) % n]
            val curr = vertices[i]
            val next = vertices[(i + 1) % n]
            val v1x = prev.x - curr.x
            val v1y = prev.y - curr.y
            val v2x = next.x - curr.x
            val v2y = next.y - curr.y
            val mag1 = hypot(v1x, v1y)
            val mag2 = hypot(v2x, v2y)
            if (mag1 < 1e-3f || mag2 < 1e-3f) {
                angles.add(0f)
            } else {
                val dot = ((v1x * v2x + v1y * v2y) / (mag1 * mag2)).coerceIn(-1f, 1f)
                angles.add(Math.toDegrees(acos(dot.toDouble())).toFloat())
            }
        }
        return angles
    }

    internal fun ramerDouglasPeucker(points: List<PaintPoint>, epsilon: Float): List<PaintPoint> {
        if (points.size < 3) return points
        var maxDist = 0f
        var index = 0
        val start = points.first()
        val end = points.last()

        for (i in 1 until points.size - 1) {
            val d = StrokeSmoother.distanceToSegment(points[i].x, points[i].y, start.x, start.y, end.x, end.y)
            if (d > maxDist) {
                maxDist = d
                index = i
            }
        }

        return if (maxDist > epsilon) {
            val left = ramerDouglasPeucker(points.subList(0, index + 1), epsilon)
            val right = ramerDouglasPeucker(points.subList(index, points.size), epsilon)
            left.dropLast(1) + right
        } else {
            listOf(start, end)
        }
    }
}
