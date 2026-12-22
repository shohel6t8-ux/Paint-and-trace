package com.example.model

import java.util.UUID
import kotlin.math.abs
import kotlin.math.hypot

data class StrokeJunction(
    val t: Float, // segIndex + fraction in [0 .. points.lastIndex]
    val x: Float,
    val y: Float
)

data class TrimResult(
    val replacedStroke: PaintStroke,
    val resultingStrokes: List<PaintStroke>
)

object StrokeTrimUtils {

    fun getGeometryPolyline(stroke: PaintStroke): List<PaintPoint> {
        val pts = stroke.points
        if (pts.size <= 3) return pts
        return StrokeSmoother.flattenStrokeCenterline(pts)
    }

    /**
     * Finds all intersection points ("songjogsthol") of [target] against all other non-eraser
     * strokes in [allStrokes], as well as any non-adjacent self-intersections.
     */
    fun findIntersectionsForStroke(
        target: PaintStroke,
        allStrokes: List<PaintStroke>
    ): List<StrokeJunction> {
        if (target.brushType == BrushType.ERASER || target.points.size < 2) return emptyList()
        val polyA = getGeometryPolyline(target)
        if (polyA.size < 2) return emptyList()

        val rawJunctions = mutableListOf<StrokeJunction>()

        // 1. Crossings against every other stroke on canvas
        for (other in allStrokes) {
            if (other.id == target.id || other.brushType == BrushType.ERASER || other.points.size < 2) continue
            val polyB = getGeometryPolyline(other)
            if (polyB.size < 2) continue

            if (!boundingBoxesOverlap(polyA, polyB, margin = 14f)) continue

            for (i in 0 until polyA.size - 1) {
                val a1 = polyA[i]
                val a2 = polyA[i + 1]
                val aMinX = minOf(a1.x, a2.x) - 1f
                val aMaxX = maxOf(a1.x, a2.x) + 1f
                val aMinY = minOf(a1.y, a2.y) - 1f
                val aMaxY = maxOf(a1.y, a2.y) + 1f

                for (j in 0 until polyB.size - 1) {
                    val b1 = polyB[j]
                    val b2 = polyB[j + 1]
                    if (maxOf(b1.x, b2.x) < aMinX || minOf(b1.x, b2.x) > aMaxX ||
                        maxOf(b1.y, b2.y) < aMinY || minOf(b1.y, b2.y) > aMaxY
                    ) continue

                    val hit = segmentIntersection(a1, a2, b1, b2)
                    if (hit != null) {
                        val (u, ix, iy) = hit
                        rawJunctions.add(StrokeJunction(t = i + u, x = ix, y = iy))
                    }
                }
            }

            // Also support T-junctions where an endpoint of [other] stops right near [polyA]
            val tTol = maxOf(10f, minOf(target.strokeWidth, other.strokeWidth) * 0.45f).coerceAtMost(18f)
            val otherEnds = listOf(polyB.first(), polyB.last())
            for (endPt in otherEnds) {
                val proj = projectPointOntoPolyline(polyA, endPt.x, endPt.y)
                if (proj != null && proj.distance <= tTol) {
                    rawJunctions.add(StrokeJunction(t = proj.t, x = proj.projX, y = proj.projY))
                }
            }
        }

        // 2. Non-adjacent self-intersections (ignoring natural start/end closure seam)
        val isClosed = hypot(polyA.first().x - polyA.last().x, polyA.first().y - polyA.last().y) < 16f
        for (i in 0 until polyA.size - 1) {
            val a1 = polyA[i]
            val a2 = polyA[i + 1]
            for (j in i + 5 until polyA.size - 1) {
                if (isClosed && i <= 2 && j >= polyA.size - 4) continue
                val b1 = polyA[j]
                val b2 = polyA[j + 1]
                val hit = segmentIntersection(a1, a2, b1, b2)
                if (hit != null) {
                    val (u, ix, iy) = hit
                    rawJunctions.add(StrokeJunction(t = i + u, x = ix, y = iy))
                }
            }
        }

        return deduplicateJunctions(rawJunctions, polyA)
    }

    /**
     * Collects visual junction points for all currently selected strokes so UI can highlight them.
     */
    fun findAllJunctionPoints(
        selectedStrokeIds: Set<String>,
        allStrokes: List<PaintStroke>
    ): List<PaintPoint> {
        if (selectedStrokeIds.isEmpty()) return emptyList()
        val selected = allStrokes.filter { it.id in selectedStrokeIds && it.brushType != BrushType.ERASER }
        val result = mutableListOf<PaintPoint>()
        for (st in selected) {
            val junctions = findIntersectionsForStroke(st, allStrokes)
            for (j in junctions) {
                if (result.none { hypot(it.x - j.x, it.y - j.y) < 10f }) {
                    result.add(PaintPoint(j.x, j.y))
                }
            }
        }
        return result
    }

    /**
     * Given a tap at [(tapX, tapY)], finds the tapped selected stroke, splits it by all its
     * junction points, and deletes whichever side/span segment contains the tap!
     */
    fun trimAtTap(
        selectedStrokes: List<PaintStroke>,
        allStrokes: List<PaintStroke>,
        tapX: Float,
        tapY: Float
    ): TrimResult? {
        if (selectedStrokes.isEmpty()) return null

        var bestStroke: PaintStroke? = null
        var bestPoly: List<PaintPoint> = emptyList()
        var bestProj: PolyProjection? = null

        for (stroke in selectedStrokes) {
            if (stroke.brushType == BrushType.ERASER || stroke.points.size < 2) continue
            val poly = getGeometryPolyline(stroke)
            val proj = projectPointOntoPolyline(poly, tapX, tapY) ?: continue
            val hitThreshold = maxOf(44f, stroke.strokeWidth * 0.65f + 26f)
            if (proj.distance <= hitThreshold) {
                if (bestProj == null || proj.distance < bestProj.distance) {
                    bestProj = proj
                    bestStroke = stroke
                    bestPoly = poly
                }
            }
        }

        val target = bestStroke ?: return null
        val tapT = bestProj?.t ?: return null
        val maxT = bestPoly.lastIndex.toFloat()

        val interiorJunctions = findIntersectionsForStroke(target, allStrokes)
            .filter { it.t in 0.03f..(maxT - 0.03f) }
            .sortedBy { it.t }

        if (interiorJunctions.isEmpty()) return null

        val isClosed = hypot(bestPoly.first().x - bestPoly.last().x, bestPoly.first().y - bestPoly.last().y) < 15f

        val resultingPointLists: List<List<PaintPoint>> = if (isClosed && interiorJunctions.size >= 2) {
            // Closed loop split into k circular spans [j_i .. j_{i+1}]
            val k = interiorJunctions.size
            var tappedSpanIdx = k - 1
            for (i in 0 until k - 1) {
                if (tapT >= interiorJunctions[i].t && tapT <= interiorJunctions[i + 1].t) {
                    tappedSpanIdx = i
                    break
                }
            }
            val startJ = interiorJunctions[(tappedSpanIdx + 1) % k]
            val endJ = interiorJunctions[tappedSpanIdx]
            val keptLoopPts = if (startJ.t <= endJ.t) {
                slicePolyline(bestPoly, startJ.t, endJ.t, startJ, endJ)
            } else {
                // Stitch [startJ .. end] and [0 .. endJ]
                val partA = slicePolyline(bestPoly, startJ.t, maxT, startJ, null)
                val partB = slicePolyline(bestPoly, 0f, endJ.t, null, endJ)
                stitchWithoutDuplicateSeam(partA, partB)
            }
            if (keptLoopPts.size >= 2) listOf(keptLoopPts) else emptyList()
        } else {
            // Open stroke (or closed stroke with 1 crossing): k+1 linear spans
            val k = interiorJunctions.size
            var spanIdx = k
            for (i in 0 until k) {
                if (tapT <= interiorJunctions[i].t) {
                    spanIdx = i
                    break
                }
            }

            when (spanIdx) {
                0 -> {
                    // Tapped overhanging start side [0 .. j_0] -> remove it, keep [j_0 .. end]
                    val j0 = interiorJunctions.first()
                    val kept = slicePolyline(bestPoly, j0.t, maxT, j0, null)
                    if (kept.size >= 2) listOf(kept) else emptyList()
                }
                k -> {
                    // Tapped overhanging end side [j_last .. end] -> remove it, keep [0 .. j_last]
                    val jLast = interiorJunctions.last()
                    val kept = slicePolyline(bestPoly, 0f, jLast.t, null, jLast)
                    if (kept.size >= 2) listOf(kept) else emptyList()
                }
                else -> {
                    // Tapped middle span [j_{spanIdx-1} .. j_{spanIdx}] -> split into left & right strokes!
                    val jLeft = interiorJunctions[spanIdx - 1]
                    val jRight = interiorJunctions[spanIdx]
                    val leftPts = slicePolyline(bestPoly, 0f, jLeft.t, null, jLeft)
                    val rightPts = slicePolyline(bestPoly, jRight.t, maxT, jRight, null)
                    listOfNotNull(
                        leftPts.takeIf { it.size >= 2 },
                        rightPts.takeIf { it.size >= 2 }
                    )
                }
            }
        }

        val outStrokes = resultingPointLists.mapIndexed { idx, pts ->
            target.copy(
                id = if (idx == 0) target.id else UUID.randomUUID().toString(),
                points = pts
            )
        }
        return TrimResult(replacedStroke = target, resultingStrokes = outStrokes)
    }

    private fun stitchWithoutDuplicateSeam(partA: List<PaintPoint>, partB: List<PaintPoint>): List<PaintPoint> {
        if (partA.isEmpty()) return partB
        if (partB.isEmpty()) return partA
        val out = ArrayList<PaintPoint>(partA.size + partB.size)
        out.addAll(partA)
        val startB = if (hypot(partA.last().x - partB.first().x, partA.last().y - partB.first().y) < 1.5f) 1 else 0
        for (i in startB until partB.size) {
            out.add(partB[i])
        }
        return out
    }

    private fun slicePolyline(
        poly: List<PaintPoint>,
        startT: Float,
        endT: Float,
        exactStart: StrokeJunction?,
        exactEnd: StrokeJunction?
    ): List<PaintPoint> {
        if (poly.isEmpty() || endT < startT) return emptyList()
        val out = ArrayList<PaintPoint>()

        val firstPt = exactStart?.let {
            PaintPoint(it.x, it.y, poly[startT.toInt().coerceIn(poly.indices)].pressure)
        } ?: evalPolylineAt(poly, startT)
        out.add(firstPt)

        val firstInt = kotlin.math.floor(startT).toInt() + 1
        val lastInt = kotlin.math.ceil(endT).toInt() - 1
        for (idx in firstInt..lastInt) {
            if (idx in poly.indices) {
                val p = poly[idx]
                if (hypot(p.x - out.last().x, p.y - out.last().y) >= 0.75f) {
                    out.add(p)
                }
            }
        }

        val lastPt = exactEnd?.let {
            PaintPoint(it.x, it.y, poly[endT.toInt().coerceIn(poly.indices)].pressure)
        } ?: evalPolylineAt(poly, endT)
        if (hypot(lastPt.x - out.last().x, lastPt.y - out.last().y) >= 0.75f) {
            out.add(lastPt)
        } else if (out.size == 1) {
            out.add(lastPt)
        }
        return out
    }

    private fun evalPolylineAt(poly: List<PaintPoint>, t: Float): PaintPoint {
        val clamped = t.coerceIn(0f, poly.lastIndex.toFloat())
        val seg = clamped.toInt().coerceIn(0, (poly.size - 2).coerceAtLeast(0))
        val frac = (clamped - seg).coerceIn(0f, 1f)
        val a = poly[seg]
        val b = poly[(seg + 1).coerceAtMost(poly.lastIndex)]
        return PaintPoint(
            x = a.x + (b.x - a.x) * frac,
            y = a.y + (b.y - a.y) * frac,
            pressure = a.pressure + (b.pressure - a.pressure) * frac,
            timestamp = a.timestamp
        )
    }

    private data class PolyProjection(
        val t: Float,
        val projX: Float,
        val projY: Float,
        val distance: Float
    )

    private fun projectPointOntoPolyline(poly: List<PaintPoint>, px: Float, py: Float): PolyProjection? {
        if (poly.size < 2) return null
        var bestDist = Float.MAX_VALUE
        var bestT = 0f
        var bestX = poly[0].x
        var bestY = poly[0].y
        for (i in 0 until poly.size - 1) {
            val a = poly[i]
            val b = poly[i + 1]
            val dx = b.x - a.x
            val dy = b.y - a.y
            val lenSq = dx * dx + dy * dy
            val u = if (lenSq < 1e-4f) 0f else (((px - a.x) * dx + (py - a.y) * dy) / lenSq).coerceIn(0f, 1f)
            val rx = a.x + u * dx
            val ry = a.y + u * dy
            val d = hypot(px - rx, py - ry)
            if (d < bestDist) {
                bestDist = d
                bestT = i + u
                bestX = rx
                bestY = ry
            }
        }
        return PolyProjection(bestT, bestX, bestY, bestDist)
    }

    private fun segmentIntersection(
        a1: PaintPoint,
        a2: PaintPoint,
        b1: PaintPoint,
        b2: PaintPoint
    ): Triple<Float, Float, Float>? {
        val x1 = a1.x.toDouble()
        val y1 = a1.y.toDouble()
        val x2 = a2.x.toDouble()
        val y2 = a2.y.toDouble()
        val x3 = b1.x.toDouble()
        val y3 = b1.y.toDouble()
        val x4 = b2.x.toDouble()
        val y4 = b2.y.toDouble()

        val denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
        if (abs(denom) < 1e-5) return null

        val u = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom
        val v = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom

        if (u in -1e-4..1.0001 && v in -1e-4..1.0001) {
            val uClamped = u.coerceIn(0.0, 1.0).toFloat()
            val ix = (x1 + uClamped * (x2 - x1)).toFloat()
            val iy = (y1 + uClamped * (y2 - y1)).toFloat()
            return Triple(uClamped, ix, iy)
        }
        return null
    }

    private fun boundingBoxesOverlap(
        polyA: List<PaintPoint>,
        polyB: List<PaintPoint>,
        margin: Float
    ): Boolean {
        var minAx = Float.MAX_VALUE
        var minAy = Float.MAX_VALUE
        var maxAx = -Float.MAX_VALUE
        var maxAy = -Float.MAX_VALUE
        for (p in polyA) {
            if (p.x < minAx) minAx = p.x
            if (p.x > maxAx) maxAx = p.x
            if (p.y < minAy) minAy = p.y
            if (p.y > maxAy) maxAy = p.y
        }

        var minBx = Float.MAX_VALUE
        var minBy = Float.MAX_VALUE
        var maxBx = -Float.MAX_VALUE
        var maxBy = -Float.MAX_VALUE
        for (p in polyB) {
            if (p.x < minBx) minBx = p.x
            if (p.x > maxBx) maxBx = p.x
            if (p.y < minBy) minBy = p.y
            if (p.y > maxBy) maxBy = p.y
        }

        return maxAx + margin >= minBx && minAx - margin <= maxBx &&
            maxAy + margin >= minBy && minAy - margin <= maxBy
    }

    private fun deduplicateJunctions(
        raw: List<StrokeJunction>,
        poly: List<PaintPoint>
    ): List<StrokeJunction> {
        if (raw.isEmpty()) return emptyList()
        val sorted = raw.sortedBy { it.t }
        val result = ArrayList<StrokeJunction>(sorted.size)
        for (j in sorted) {
            val prev = result.lastOrNull()
            if (prev == null || hypot(j.x - prev.x, j.y - prev.y) > 8f || abs(j.t - prev.t) > 0.35f) {
                result.add(j)
            }
        }
        // If closed loop wrapped around end back onto start within 8f, merge the duplicate
        if (result.size >= 2 && hypot(poly.first().x - poly.last().x, poly.first().y - poly.last().y) < 12f) {
            if (hypot(result.first().x - result.last().x, result.first().y - result.last().y) < 8f) {
                result.removeAt(result.lastIndex)
            }
        }
        return result
    }
}
