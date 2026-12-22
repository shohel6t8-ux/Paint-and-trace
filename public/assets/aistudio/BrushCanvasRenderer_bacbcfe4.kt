package com.example.model

import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

/**
 * Shared high-speed Android Canvas renderer for tactile hand-drawn brushes,
 * variable taper outlines, shadows, and decorative stamp brushes.
 */
class BrushRenderCache {
    val pathCache = HashMap<String, Pair<Int, Path>>()
    val dotsCache = HashMap<String, Pair<Int, FloatArray>>()
    val bristleCache = HashMap<String, Pair<Int, List<Pair<Path, BrushTextureUtils.BristleStrand>>>>()
    val stampCache = HashMap<String, Pair<Int, List<BrushTextureUtils.StampPlacement>>>()
}

object BrushCanvasRenderer {

    private fun strokeGeometryHash(stroke: PaintStroke): Int {
        var h = stroke.points.hashCode()
        h = h * 31 + stroke.brushType.ordinal
        h = h * 31 + stroke.strokeWidth.toBits()
        h = h * 31 + stroke.startWidthScale.toBits()
        h = h * 31 + stroke.endWidthScale.toBits()
        return h
    }

    fun buildSmoothPath(points: List<PaintPoint>): Path {
        val path = Path()
        if (points.isEmpty()) return path

        if (points.size == 1 || (points.size == 2 && hypot(points[1].x - points[0].x, points[1].y - points[0].y) < 0.25f)) {
            path.moveTo(points[0].x, points[0].y)
            path.lineTo(points[0].x + 0.15f, points[0].y + 0.15f)
            return path
        }

        // Seamless closed-loop quadratic Bezier curve
        if (points.size >= 4 && hypot(points.first().x - points.last().x, points.first().y - points.last().y) < 3f) {
            val n = if (hypot(points.first().x - points.last().x, points.first().y - points.last().y) < 1.5f) {
                points.size - 1
            } else {
                points.size
            }
            val m0x = (points[0].x + points[1].x) * 0.5f
            val m0y = (points[0].y + points[1].y) * 0.5f
            path.moveTo(m0x, m0y)
            for (i in 1..n) {
                val p = points[i % n]
                val next = points[(i + 1) % n]
                path.quadTo(p.x, p.y, (p.x + next.x) * 0.5f, (p.y + next.y) * 0.5f)
            }
            path.close()
            return path
        }

        path.moveTo(points[0].x, points[0].y)
        for (i in 1 until points.size) {
            val prev = points[i - 1]
            val curr = points[i]
            val midX = (prev.x + curr.x) * 0.5f
            val midY = (prev.y + curr.y) * 0.5f
            path.quadTo(prev.x, prev.y, midX, midY)
        }
        val last = points.last()
        path.lineTo(last.x, last.y)
        return path
    }

    fun buildOutlinePath(outlinePts: List<PaintPoint>): Path {
        val path = Path().apply { fillType = Path.FillType.WINDING }
        if (outlinePts.isNotEmpty()) {
            path.moveTo(outlinePts[0].x, outlinePts[0].y)
            for (i in 1 until outlinePts.size) {
                path.lineTo(outlinePts[i].x, outlinePts[i].y)
            }
            path.close()
        }
        return path
    }

    private fun getOrBuildPrimaryPath(
        stroke: PaintStroke,
        extraWidth: Float,
        cache: BrushRenderCache?
    ): Path {
        val hash = strokeGeometryHash(stroke) * 31 + extraWidth.toBits()
        if (cache != null && extraWidth == 0f) {
            val existing = cache.pathCache[stroke.id]
            if (existing != null && existing.first == hash) return existing.second
        }

        val built: Path = when {
            stroke.brushType == BrushType.CALLIGRAPHY -> {
                if (stroke.points.size < 2) buildSmoothPath(stroke.points)
                else {
                    val pts = BrushTextureUtils.buildCalligraphyOutlinePoints(
                        points = stroke.points,
                        baseWidth = stroke.strokeWidth,
                        startScale = stroke.startWidthScale,
                        endScale = stroke.endWidthScale,
                        extraWidth = extraWidth
                    )
                    if (pts.isEmpty()) buildSmoothPath(stroke.points) else buildOutlinePath(pts)
                }
            }
            stroke.brushType == BrushType.INK_PEN -> {
                if (stroke.points.size < 2) buildSmoothPath(stroke.points)
                else {
                    val pts = BrushTextureUtils.buildInkPenOutlinePoints(
                        strokeId = stroke.id,
                        points = stroke.points,
                        baseWidth = stroke.strokeWidth,
                        startScale = stroke.startWidthScale,
                        endScale = stroke.endWidthScale,
                        extraWidth = extraWidth
                    )
                    if (pts.isEmpty()) buildSmoothPath(stroke.points) else buildOutlinePath(pts)
                }
            }
            stroke.hasVariableTaper && !stroke.brushType.isStampPattern && stroke.brushType != BrushType.AIRBRUSH -> {
                val pts = StrokeSmoother.buildTaperedOutlinePoints(
                    points = stroke.points,
                    baseWidth = stroke.strokeWidth,
                    startScale = stroke.startWidthScale,
                    endScale = stroke.endWidthScale,
                    extraWidth = extraWidth
                )
                buildOutlinePath(pts)
            }
            else -> buildSmoothPath(stroke.points)
        }

        if (cache != null && extraWidth == 0f) {
            cache.pathCache[stroke.id] = hash to built
        }
        return built
    }

    private fun usesFilledOutline(stroke: PaintStroke): Boolean {
        if (stroke.brushType == BrushType.CALLIGRAPHY && stroke.points.size >= 2) return true
        if (stroke.brushType == BrushType.INK_PEN && stroke.points.size >= 2) return true
        return stroke.hasVariableTaper &&
            !stroke.brushType.isStampPattern &&
            stroke.brushType != BrushType.AIRBRUSH &&
            stroke.brushType != BrushType.CHARCOAL &&
            stroke.brushType != BrushType.PENCIL
    }

    private fun getOrBuildCachedDots(
        stroke: PaintStroke,
        suffix: String,
        cache: BrushRenderCache?,
        builder: (PaintStroke) -> FloatArray
    ): FloatArray {
        val key = "${stroke.id}_$suffix"
        val hash = strokeGeometryHash(stroke)
        if (cache != null) {
            val existing = cache.dotsCache[key]
            if (existing != null && existing.first == hash) return existing.second
        }
        val built = builder(stroke)
        if (cache != null) {
            cache.dotsCache[key] = hash to built
        }
        return built
    }

    private fun getOrBuildBristles(
        stroke: PaintStroke,
        suffix: String,
        cache: BrushRenderCache?,
        builder: (PaintStroke) -> List<BrushTextureUtils.BristleStrand>
    ): List<Pair<Path, BrushTextureUtils.BristleStrand>> {
        val key = "${stroke.id}_$suffix"
        val hash = strokeGeometryHash(stroke)
        if (cache != null) {
            val existing = cache.bristleCache[key]
            if (existing != null && existing.first == hash) return existing.second
        }
        val built = builder(stroke).map { strand ->
            buildSmoothPath(strand.points) to strand
        }
        if (cache != null) {
            cache.bristleCache[key] = hash to built
        }
        return built
    }

    private fun getOrBuildStamps(
        stroke: PaintStroke,
        cache: BrushRenderCache?
    ): List<BrushTextureUtils.StampPlacement> {
        val hash = strokeGeometryHash(stroke)
        if (cache != null) {
            val existing = cache.stampCache[stroke.id]
            if (existing != null && existing.first == hash) return existing.second
        }
        val built = BrushTextureUtils.computeStampPlacements(stroke)
        if (cache != null) {
            cache.stampCache[stroke.id] = hash to built
        }
        return built
    }

    fun computeStrokeBounds(stroke: PaintStroke): RectF {
        if (stroke.points.isEmpty()) return RectF(0f, 0f, 120f, 120f)
        var minX = Float.POSITIVE_INFINITY
        var minY = Float.POSITIVE_INFINITY
        var maxX = Float.NEGATIVE_INFINITY
        var maxY = Float.NEGATIVE_INFINITY
        for (p in stroke.points) {
            if (p.x < minX) minX = p.x
            if (p.y < minY) minY = p.y
            if (p.x > maxX) maxX = p.x
            if (p.y > maxY) maxY = p.y
        }
        val halfW = stroke.strokeWidth * 0.65f
        return RectF(minX - halfW, minY - halfW, maxX + halfW, maxY + halfW)
    }

    fun buildGradientShader(gradient: PaintGradient, bounds: RectF): Shader {
        val smoothed = gradient.smoothColors(subdivisionsPerSegment = 6)
        val colorInts = IntArray(smoothed.size) { smoothed[it].toArgb() }
        val cx = bounds.centerX()
        val cy = bounds.centerY()
        val spanW = bounds.width().coerceAtLeast(120f)
        val spanH = bounds.height().coerceAtLeast(120f)

        return if (gradient.isRadial) {
            val radius = (hypot(spanW, spanH) * 0.52f).coerceAtLeast(60f)
            RadialGradient(cx, cy, radius, colorInts, null, Shader.TileMode.CLAMP)
        } else {
            val rad = gradient.angleDeg * PI / 180.0
            val ux = cos(rad).toFloat()
            val uy = sin(rad).toFloat()
            val halfSpan = (kotlin.math.abs(ux) * spanW + kotlin.math.abs(uy) * spanH) * 0.5f
            val safeHalf = halfSpan.coerceAtLeast(60f)
            LinearGradient(
                cx - ux * safeHalf,
                cy - uy * safeHalf,
                cx + ux * safeHalf,
                cy + uy * safeHalf,
                colorInts,
                null,
                Shader.TileMode.CLAMP
            )
        }
    }

    fun renderSingleStroke(
        canvas: Canvas,
        stroke: PaintStroke,
        isSelected: Boolean = false,
        cache: BrushRenderCache? = null
    ) {
        if (stroke.points.isEmpty()) return

        val activeShadow = stroke.shadow?.takeIf {
            it.enabled && it.opacity > 0f && stroke.brushType != BrushType.ERASER
        }

        val primaryPath = if (!stroke.brushType.isStampPattern && stroke.brushType != BrushType.AIRBRUSH) {
            getOrBuildPrimaryPath(stroke, extraWidth = 0f, cache = cache)
        } else null

        val strokeBounds = if (stroke.gradient != null || activeShadow?.isInner == true) {
            computeStrokeBounds(stroke)
        } else null

        val isFilledOutline = usesFilledOutline(stroke)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.DITHER_FLAG).apply {
            color = stroke.color.toArgb()
            strokeWidth = stroke.strokeWidth
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
            style = if (isFilledOutline) Paint.Style.FILL else Paint.Style.STROKE
            alpha = (stroke.alpha * 255).toInt().coerceIn(0, 255)
            if (stroke.gradient != null && strokeBounds != null && stroke.brushType != BrushType.ERASER) {
                shader = buildGradientShader(stroke.gradient, strokeBounds)
            }
            if (stroke.drawBehind && stroke.brushType != BrushType.ERASER) {
                xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_OVER)
            }
        }

        if (isSelected) {
            val selPath = primaryPath ?: buildSmoothPath(stroke.points)
            val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = android.graphics.Color.parseColor("#06B6D4")
                this.strokeWidth = if (isFilledOutline) 8f else stroke.strokeWidth + 10f
                strokeCap = Paint.Cap.ROUND
                strokeJoin = Paint.Join.ROUND
                style = Paint.Style.STROKE
                alpha = 95
            }
            canvas.drawPath(selPath, glowPaint)
        }

        if (activeShadow != null && !activeShadow.isInner && !stroke.drawBehind) {
            drawStrokeShadowPass(canvas, stroke, activeShadow, primaryPath, cache)
        }

        drawStrokeGeometry(
            canvas = canvas,
            stroke = stroke,
            paint = paint,
            isShadowPass = false,
            extraWidth = 0f,
            prebuiltPath = primaryPath,
            cache = cache
        )

        if (activeShadow != null) {
            if (activeShadow.isInner && strokeBounds != null) {
                drawInnerStrokeShadowPass(canvas, stroke, activeShadow, strokeBounds, primaryPath, cache)
            } else if (!activeShadow.isInner && stroke.drawBehind) {
                drawStrokeShadowPass(canvas, stroke, activeShadow, primaryPath, cache)
            }
        }
    }

    private fun drawStrokeShadowPass(
        canvas: Canvas,
        stroke: PaintStroke,
        shadow: ElementShadow,
        prebuiltPath: Path?,
        cache: BrushRenderCache?
    ) {
        val (dx, dy) = shadow.getOffsets()
        val blur = shadow.blurRadius.coerceAtLeast(2f)
        val extraSpread = if (shadow.direction == ShadowDirection.ALL_AROUND) {
            (blur * 0.28f).coerceAtMost(24f)
        } else {
            0f
        }
        val isFilledOutline = usesFilledOutline(stroke)
        val shadowPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.DITHER_FLAG).apply {
            color = shadow.color.toArgb()
            strokeWidth = stroke.strokeWidth + extraSpread
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
            style = if (isFilledOutline) Paint.Style.FILL else Paint.Style.STROKE
            alpha = (shadow.opacity.coerceIn(0f, 1f) * stroke.alpha * 255).toInt().coerceIn(0, 255)
            maskFilter = BlurMaskFilter(blur, BlurMaskFilter.Blur.NORMAL)
            if (stroke.drawBehind) {
                xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_OVER)
            }
        }

        val shadowPath = if (isFilledOutline && extraSpread > 0.5f) {
            getOrBuildPrimaryPath(stroke, extraWidth = extraSpread, cache = null)
        } else {
            prebuiltPath
        }

        canvas.save()
        canvas.translate(dx, dy)
        drawStrokeGeometry(
            canvas = canvas,
            stroke = stroke,
            paint = shadowPaint,
            isShadowPass = true,
            extraWidth = extraSpread,
            prebuiltPath = shadowPath,
            cache = cache
        )
        canvas.restore()
    }

    /**
     * Renders an inner shadow strictly inside the element's silhouette using a nested saveLayer +
     * PorterDuff SRC_IN clip and a shifted blurred DST_OUT interior cutout. Zero outside bleed.
     */
    private fun drawInnerStrokeShadowPass(
        canvas: Canvas,
        stroke: PaintStroke,
        shadow: ElementShadow,
        strokeBounds: RectF,
        prebuiltPath: Path?,
        cache: BrushRenderCache?
    ) {
        val (dx, dy) = shadow.getOffsets()
        val blur = shadow.blurRadius.coerceAtLeast(2f)
        val pad = stroke.strokeWidth + blur + shadow.distance + 32f
        val layerBounds = RectF(
            strokeBounds.left - pad,
            strokeBounds.top - pad,
            strokeBounds.right + pad,
            strokeBounds.bottom + pad
        )
        val isFilledOutline = usesFilledOutline(stroke)

        // Layer A: Element silhouette destination mask
        val outerSave = canvas.saveLayer(layerBounds, Paint(Paint.ANTI_ALIAS_FLAG))
        val maskPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.WHITE
            strokeWidth = stroke.strokeWidth
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
            style = if (isFilledOutline) Paint.Style.FILL else Paint.Style.STROKE
            alpha = (stroke.alpha * 255).toInt().coerceIn(1, 255)
        }
        drawStrokeGeometry(
            canvas = canvas,
            stroke = stroke,
            paint = maskPaint,
            isShadowPass = true,
            extraWidth = 0f,
            prebuiltPath = prebuiltPath,
            cache = cache
        )

        // Layer B: Flood shadow color & punch out shifted interior with BlurMaskFilter, clipped via SRC_IN
        val srcInPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_IN)
        }
        val innerSave = canvas.saveLayer(layerBounds, srcInPaint)

        val shadowFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = shadow.color.toArgb()
            style = Paint.Style.FILL
            alpha = (shadow.opacity.coerceIn(0f, 1f) * 255).toInt().coerceIn(0, 255)
        }
        canvas.drawRect(layerBounds, shadowFillPaint)

        val isCenteredAllAround = shadow.direction == ShadowDirection.ALL_AROUND
        val cutoutExtra = if (isCenteredAllAround) {
            -(stroke.strokeWidth * 0.30f).coerceAtMost(blur * 0.65f)
        } else {
            0f
        }
        val cutoutPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.BLACK
            strokeWidth = (stroke.strokeWidth + cutoutExtra).coerceAtLeast(1f)
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
            style = if (isFilledOutline) Paint.Style.FILL else Paint.Style.STROKE
            alpha = 255
            xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_OUT)
            maskFilter = BlurMaskFilter(
                if (isCenteredAllAround) (blur * 0.85f).coerceAtLeast(2f) else blur,
                BlurMaskFilter.Blur.NORMAL
            )
        }
        val cutoutPath = if (isFilledOutline && cutoutExtra < -0.5f) {
            getOrBuildPrimaryPath(stroke, extraWidth = cutoutExtra, cache = null)
        } else {
            prebuiltPath
        }
        canvas.save()
        canvas.translate(dx, dy)
        drawStrokeGeometry(
            canvas = canvas,
            stroke = stroke,
            paint = cutoutPaint,
            isShadowPass = true,
            extraWidth = cutoutExtra,
            prebuiltPath = cutoutPath,
            cache = cache
        )
        canvas.restore()

        canvas.restoreToCount(innerSave)
        canvas.restoreToCount(outerSave)
    }

    private fun drawStrokeGeometry(
        canvas: Canvas,
        stroke: PaintStroke,
        paint: Paint,
        isShadowPass: Boolean,
        extraWidth: Float,
        prebuiltPath: Path?,
        cache: BrushRenderCache?
    ) {
        val origAlpha = paint.alpha

        when (stroke.brushType) {
            BrushType.ERASER -> {
                if (!isShadowPass) {
                    paint.xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR)
                    val path = prebuiltPath ?: getOrBuildPrimaryPath(stroke, extraWidth, cache)
                    canvas.drawPath(path, paint)
                }
            }

            BrushType.FILL_BRUSH -> {
                val path = prebuiltPath ?: getOrBuildPrimaryPath(stroke, extraWidth, cache)
                canvas.drawPath(path, paint)
            }

            BrushType.NEON -> {
                val path = prebuiltPath ?: getOrBuildPrimaryPath(stroke, extraWidth, cache)
                if (!isShadowPass) {
                    val haloPaint = Paint(paint).apply {
                        alpha = (origAlpha * 0.34f).toInt().coerceIn(0, 255)
                        strokeWidth = stroke.strokeWidth * 1.75f
                        style = Paint.Style.STROKE
                        maskFilter = BlurMaskFilter((stroke.strokeWidth * 0.55f).coerceAtLeast(4f), BlurMaskFilter.Blur.NORMAL)
                    }
                    canvas.drawPath(path, haloPaint)
                }
                canvas.drawPath(path, paint)
            }

            BrushType.PAINT_BRUSH, BrushType.INK_PEN, BrushType.CALLIGRAPHY -> {
                val path = prebuiltPath ?: getOrBuildPrimaryPath(stroke, extraWidth, cache)
                canvas.drawPath(path, paint)
            }

            BrushType.CHARCOAL -> {
                // Dry-media paper-tooth charcoal: light broken core + rich cotton-paper grains
                val corePath = prebuiltPath ?: getOrBuildPrimaryPath(stroke, extraWidth, cache)
                paint.alpha = (origAlpha * 0.16f).toInt().coerceIn(0, 255)
                if (paint.style == Paint.Style.STROKE) {
                    paint.strokeWidth = (stroke.strokeWidth * 0.72f + extraWidth).coerceAtLeast(1f)
                }
                canvas.drawPath(corePath, paint)

                val grainPaint = Paint(paint).apply { style = Paint.Style.FILL }
                val grains = getOrBuildCachedDots(stroke, "charcoal", cache, BrushTextureUtils::buildCharcoalGrains)
                val extraDot = extraWidth * 0.08f
                var i = 0
                while (i + 3 < grains.size) {
                    grainPaint.alpha = (origAlpha * grains[i + 3]).toInt().coerceIn(0, 255)
                    canvas.drawCircle(grains[i], grains[i + 1], grains[i + 2] + extraDot, grainPaint)
                    i += 4
                }
            }

            BrushType.PENCIL -> {
                // Authentic 2B wood pencil: thin textured core + crisp diagonal paper-tooth stipples
                val corePath = prebuiltPath ?: getOrBuildPrimaryPath(stroke, extraWidth, cache)
                paint.alpha = (origAlpha * 0.44f).toInt().coerceIn(0, 255)
                if (paint.style == Paint.Style.STROKE) {
                    paint.strokeWidth = (stroke.strokeWidth * 0.45f + extraWidth).coerceAtLeast(0.9f)
                }
                canvas.drawPath(corePath, paint)

                val grainPaint = Paint(paint).apply { style = Paint.Style.FILL }
                val grains = getOrBuildCachedDots(stroke, "pencil", cache, BrushTextureUtils::buildPencilGrains)
                val extraDot = extraWidth * 0.06f
                var i = 0
                while (i + 3 < grains.size) {
                    grainPaint.alpha = (origAlpha * grains[i + 3]).toInt().coerceIn(0, 255)
                    canvas.drawCircle(grains[i], grains[i + 1], grains[i + 2] + extraDot, grainPaint)
                    i += 4
                }
            }

            BrushType.MARKER -> {
                val path = prebuiltPath ?: getOrBuildPrimaryPath(stroke, extraWidth, cache)
                if (paint.style == Paint.Style.STROKE) {
                    paint.strokeCap = Paint.Cap.SQUARE
                    paint.strokeJoin = Paint.Join.ROUND
                }
                paint.alpha = if (!isShadowPass) (stroke.alpha * 188).toInt().coerceIn(0, 255) else (origAlpha * 0.85f).toInt()
                canvas.drawPath(path, paint)

                // Alcohol felt-tip longitudinal fiber streaks
                val streaks = getOrBuildBristles(stroke, "marker", cache, BrushTextureUtils::buildMarkerStreaks)
                val streakPaint = Paint(paint).apply {
                    style = Paint.Style.STROKE
                    strokeCap = Paint.Cap.BUTT
                    strokeJoin = Paint.Join.ROUND
                }
                for ((sPath, strand) in streaks) {
                    streakPaint.strokeWidth = (stroke.strokeWidth * strand.widthRatio).coerceAtLeast(0.8f)
                    streakPaint.alpha = (origAlpha * strand.alphaScale).toInt().coerceIn(0, 255)
                    canvas.drawPath(sPath, streakPaint)
                }
            }

            BrushType.HIGHLIGHTER -> {
                val path = prebuiltPath ?: getOrBuildPrimaryPath(stroke, extraWidth, cache)
                if (paint.style == Paint.Style.STROKE) paint.strokeCap = Paint.Cap.SQUARE
                paint.alpha = if (!isShadowPass) {
                    (stroke.alpha * 110).toInt().coerceIn(0, 255)
                } else {
                    (origAlpha * 0.65f).toInt().coerceIn(0, 255)
                }
                canvas.drawPath(path, paint)
            }

            BrushType.AIRBRUSH -> {
                paint.style = Paint.Style.FILL
                val dots = getOrBuildCachedDots(stroke, "airbrush", cache, BrushTextureUtils::buildAirbrushDots)
                paint.alpha = if (isShadowPass) {
                    (origAlpha * 0.4f).toInt().coerceIn(0, 255)
                } else {
                    (stroke.alpha * 70).toInt().coerceIn(0, 255)
                }
                val extraDot = extraWidth * 0.1f
                var i = 0
                while (i + 2 < dots.size) {
                    canvas.drawCircle(dots[i], dots[i + 1], dots[i + 2] + extraDot, paint)
                    i += 3
                }
            }

            BrushType.PATTERN_LOVE,
            BrushType.PATTERN_SPACE,
            BrushType.PATTERN_BUBBLE,
            BrushType.PATTERN_SPARKLE,
            BrushType.PATTERN_FLOWER,
            BrushType.PATTERN_LEAF -> {
                val stamps = getOrBuildStamps(stroke, cache)
                drawStamps(canvas, stroke.brushType, stamps, paint, origAlpha, isShadowPass, extraWidth)
            }
        }
    }

    private fun drawStamps(
        canvas: Canvas,
        brushType: BrushType,
        stamps: List<BrushTextureUtils.StampPlacement>,
        basePaint: Paint,
        origAlpha: Int,
        isShadowPass: Boolean,
        extraWidth: Float
    ) {
        val fillPaint = Paint(basePaint).apply { style = Paint.Style.FILL }
        val strokePaint = Paint(basePaint).apply {
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        val highlightPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.WHITE
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
        }

        val origShader = basePaint.shader
        val shaderMatrix = if (origShader != null) Matrix() else null

        for (stamp in stamps) {
            val sz = stamp.size + extraWidth * 0.5f
            val alpha = (origAlpha * stamp.alphaScale).toInt().coerceIn(0, 255)
            fillPaint.alpha = alpha
            strokePaint.alpha = alpha

            canvas.save()
            canvas.translate(stamp.x, stamp.y)
            canvas.rotate(stamp.rotationDeg)
            if (origShader != null && shaderMatrix != null) {
                shaderMatrix.reset()
                shaderMatrix.setTranslate(-stamp.x, -stamp.y)
                shaderMatrix.postRotate(-stamp.rotationDeg)
                origShader.setLocalMatrix(shaderMatrix)
            }

            when (brushType) {
                BrushType.PATTERN_LOVE -> {
                    val heartPath = buildHeartPath(sz * 0.56f)
                    canvas.drawPath(heartPath, fillPaint)
                    if (!isShadowPass && sz >= 12f) {
                        highlightPaint.strokeWidth = (sz * 0.08f).coerceAtLeast(1.2f)
                        highlightPaint.alpha = (alpha * 0.45f).toInt().coerceIn(0, 255)
                        val glint = Path().apply {
                            moveTo(-sz * 0.25f, -sz * 0.10f)
                            quadTo(-sz * 0.26f, -sz * 0.24f, -sz * 0.14f, -sz * 0.26f)
                        }
                        canvas.drawPath(glint, highlightPaint)
                    }
                }

                BrushType.PATTERN_SPACE -> {
                    when (stamp.variant) {
                        0 -> {
                            // Ringed Saturn Planet
                            val pr = sz * 0.30f
                            canvas.drawCircle(0f, 0f, pr, fillPaint)
                            strokePaint.strokeWidth = (sz * 0.09f).coerceAtLeast(1.2f)
                            canvas.save()
                            canvas.rotate(-24f)
                            val ringRect = RectF(-sz * 0.62f, -sz * 0.17f, sz * 0.62f, sz * 0.17f)
                            canvas.drawOval(ringRect, strokePaint)
                            canvas.restore()
                            if (!isShadowPass) {
                                fillPaint.alpha = (alpha * 0.72f).toInt()
                                canvas.drawCircle(sz * 0.52f, -sz * 0.38f, (sz * 0.07f).coerceAtLeast(1f), fillPaint)
                            }
                        }
                        1 -> {
                            // Crisp 5-point Star
                            val star = buildPolygonStarPath(5, sz * 0.52f, sz * 0.22f)
                            canvas.drawPath(star, fillPaint)
                        }
                        else -> {
                            // Orbiting stardust & tiny 4-point star
                            val sparkle = buildSparklePath(sz * 0.40f)
                            canvas.drawPath(sparkle, fillPaint)
                            fillPaint.alpha = (alpha * 0.75f).toInt()
                            canvas.drawCircle(-sz * 0.38f, sz * 0.24f, (sz * 0.09f).coerceAtLeast(1f), fillPaint)
                            canvas.drawCircle(sz * 0.34f, -sz * 0.28f, (sz * 0.07f).coerceAtLeast(0.9f), fillPaint)
                        }
                    }
                }

                BrushType.PATTERN_BUBBLE -> {
                    val r = sz * 0.48f
                    if (!isShadowPass) {
                        fillPaint.alpha = (alpha * 0.14f).toInt().coerceIn(0, 255)
                        canvas.drawCircle(0f, 0f, r, fillPaint)
                    }
                    strokePaint.strokeWidth = (sz * 0.10f).coerceAtLeast(1.3f)
                    strokePaint.alpha = (alpha * 0.90f).toInt().coerceIn(0, 255)
                    canvas.drawCircle(0f, 0f, r, strokePaint)

                    if (!isShadowPass && r >= 5f) {
                        highlightPaint.strokeWidth = (sz * 0.08f).coerceAtLeast(1.1f)
                        highlightPaint.alpha = (alpha * 0.72f).toInt().coerceIn(0, 255)
                        val innerR = r * 0.68f
                        val arcRect = RectF(-innerR, -innerR, innerR, innerR)
                        canvas.drawArc(arcRect, -155f, 65f, false, highlightPaint)
                        highlightPaint.style = Paint.Style.FILL
                        canvas.drawCircle(r * 0.34f, r * 0.34f, (r * 0.11f).coerceAtLeast(0.9f), highlightPaint)
                        highlightPaint.style = Paint.Style.STROKE
                    }
                }

                BrushType.PATTERN_SPARKLE -> {
                    val sp = buildSparklePath(sz * 0.54f)
                    canvas.drawPath(sp, fillPaint)
                    if (!isShadowPass) {
                        fillPaint.alpha = (alpha * 0.72f).toInt()
                        canvas.drawCircle(-sz * 0.38f, -sz * 0.34f, (sz * 0.08f).coerceAtLeast(1f), fillPaint)
                        canvas.drawCircle(sz * 0.40f, sz * 0.32f, (sz * 0.06f).coerceAtLeast(0.9f), fillPaint)
                    }
                }

                BrushType.PATTERN_FLOWER -> {
                    val petalDist = sz * 0.23f
                    val petalR = sz * 0.22f
                    fillPaint.alpha = (alpha * 0.92f).toInt()
                    for (p in 0 until 5) {
                        val a = (p * 72.0 - 90.0) * PI / 180.0
                        val px = (petalDist * cos(a)).toFloat()
                        val py = (petalDist * sin(a)).toFloat()
                        canvas.drawCircle(px, py, petalR, fillPaint)
                    }
                    if (!isShadowPass) {
                        val centerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                            color = android.graphics.Color.WHITE
                            style = Paint.Style.FILL
                            this.alpha = (alpha * 0.85f).toInt().coerceIn(0, 255)
                        }
                        canvas.drawCircle(0f, 0f, (sz * 0.14f).coerceAtLeast(1.5f), centerPaint)
                    }
                }

                BrushType.PATTERN_LEAF -> {
                    val leaf = buildLeafPath(sz * 0.56f)
                    canvas.drawPath(leaf, fillPaint)
                    if (!isShadowPass && sz >= 10f) {
                        highlightPaint.strokeWidth = (sz * 0.065f).coerceAtLeast(1f)
                        highlightPaint.alpha = (alpha * 0.48f).toInt().coerceIn(0, 255)
                        canvas.drawLine(0f, sz * 0.42f, 0f, -sz * 0.32f, highlightPaint)
                    }
                }

                else -> Unit
            }

            canvas.restore()
        }
    }

    private fun buildHeartPath(radius: Float): Path {
        return Path().apply {
            moveTo(0f, radius * 0.82f)
            cubicTo(-radius * 1.15f, radius * 0.12f, -radius * 0.95f, -radius * 0.86f, 0f, -radius * 0.28f)
            cubicTo(radius * 0.95f, -radius * 0.86f, radius * 1.15f, radius * 0.12f, 0f, radius * 0.82f)
            close()
        }
    }

    private fun buildPolygonStarPath(points: Int, outerR: Float, innerR: Float): Path {
        val total = points * 2
        return Path().apply {
            for (i in 0 until total) {
                val r = if (i % 2 == 0) outerR else innerR
                val a = -PI / 2.0 + 2.0 * PI * i / total
                val x = (r * cos(a)).toFloat()
                val y = (r * sin(a)).toFloat()
                if (i == 0) moveTo(x, y) else lineTo(x, y)
            }
            close()
        }
    }

    private fun buildSparklePath(radius: Float): Path {
        return Path().apply {
            moveTo(0f, -radius)
            quadTo(0f, 0f, radius, 0f)
            quadTo(0f, 0f, 0f, radius)
            quadTo(0f, 0f, -radius, 0f)
            quadTo(0f, 0f, 0f, -radius)
            close()
        }
    }

    private fun buildLeafPath(radius: Float): Path {
        return Path().apply {
            moveTo(0f, -radius)
            cubicTo(radius * 0.65f, -radius * 0.30f, radius * 0.58f, radius * 0.55f, 0f, radius * 0.88f)
            cubicTo(-radius * 0.58f, radius * 0.55f, -radius * 0.65f, -radius * 0.30f, 0f, -radius)
            close()
        }
    }

    /**
     * Renders [textElem] onto [canvas] supporting smooth multi-stop gradients as well as both
     * outer drop shadows and strictly clipped inner shadows.
     */
    fun drawTextToCanvas(canvas: Canvas, textElem: TextElement) {
        val typeface = Typeface.create(
            Typeface.DEFAULT,
            when {
                textElem.isBold && textElem.isItalic -> Typeface.BOLD_ITALIC
                textElem.isBold -> Typeface.BOLD
                textElem.isItalic -> Typeface.ITALIC
                else -> Typeface.NORMAL
            }
        )
        val textPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.DITHER_FLAG).apply {
            color = textElem.color.toArgb()
            textSize = textElem.fontSize
            this.typeface = typeface
        }

        val textWidth = textPaint.measureText(textElem.text).coerceAtLeast(1f)
        val fontMetrics = textPaint.fontMetrics
        val baselineY = textElem.y - fontMetrics.top
        val textHeight = (fontMetrics.bottom - fontMetrics.top).coerceAtLeast(1f)
        val centerX = textElem.x + textWidth / 2f
        val centerY = textElem.y + textHeight / 2f

        textElem.gradient?.let { grad ->
            val tBounds = RectF(textElem.x, textElem.y, textElem.x + textWidth, textElem.y + textHeight)
            textPaint.shader = buildGradientShader(grad, tBounds)
        }

        canvas.save()
        if (textElem.rotation != 0f || textElem.scaleX != 1f || textElem.scaleY != 1f || textElem.skewX != 0f) {
            canvas.translate(centerX, centerY)
            if (textElem.rotation != 0f) canvas.rotate(textElem.rotation)
            if (textElem.skewX != 0f) canvas.skew(textElem.skewX, 0f)
            if (textElem.scaleX != 1f || textElem.scaleY != 1f) canvas.scale(textElem.scaleX, textElem.scaleY)
            canvas.translate(-centerX, -centerY)
        }

        val activeShadow = textElem.shadow?.takeIf { it.enabled && it.opacity > 0f }
        if (activeShadow != null && !activeShadow.isInner) {
            val (dx, dy) = activeShadow.getOffsets()
            val blur = activeShadow.blurRadius.coerceAtLeast(2f)
            val shadowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = activeShadow.color.toArgb()
                alpha = (activeShadow.opacity.coerceIn(0f, 1f) * 255).toInt().coerceIn(0, 255)
                textSize = textElem.fontSize
                this.typeface = typeface
                maskFilter = BlurMaskFilter(blur, BlurMaskFilter.Blur.NORMAL)
            }
            canvas.save()
            canvas.translate(dx, dy)
            canvas.drawText(textElem.text, textElem.x, baselineY, shadowPaint)
            canvas.restore()
        }

        textElem.backgroundColor?.let { bg ->
            val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = bg.toArgb()
                style = Paint.Style.FILL
            }
            val paddingH = textElem.fontSize * 0.35f
            val paddingV = textElem.fontSize * 0.2f
            val rect = RectF(
                textElem.x - paddingH,
                textElem.y - paddingV,
                textElem.x + textWidth + paddingH,
                textElem.y + textHeight + paddingV
            )
            val cornerRadius = textElem.fontSize * 0.25f
            canvas.drawRoundRect(rect, cornerRadius, cornerRadius, bgPaint)
        }

        canvas.drawText(textElem.text, textElem.x, baselineY, textPaint)

        if (activeShadow != null && activeShadow.isInner) {
            drawTextInnerShadow(
                canvas = canvas,
                text = textElem.text,
                x = textElem.x,
                baselineY = baselineY,
                textTop = textElem.y,
                textWidth = textWidth,
                textHeight = textHeight,
                fontSize = textElem.fontSize,
                typeface = typeface,
                shadow = activeShadow
            )
        }

        canvas.restore()
    }

    /**
     * Draws an inset shadow strictly inside rendered text glyph boundaries.
     */
    fun drawTextInnerShadow(
        canvas: Canvas,
        text: String,
        x: Float,
        baselineY: Float,
        textTop: Float,
        textWidth: Float,
        textHeight: Float,
        fontSize: Float,
        typeface: Typeface,
        shadow: ElementShadow
    ) {
        val (dx, dy) = shadow.getOffsets()
        val blur = (shadow.blurRadius * 0.55f).coerceIn(2f, fontSize * 0.45f)
        val pad = blur + shadow.distance + 24f
        val layerBounds = RectF(
            x - pad,
            textTop - pad,
            x + textWidth + pad,
            textTop + textHeight + pad
        )

        val outerSave = canvas.saveLayer(layerBounds, Paint(Paint.ANTI_ALIAS_FLAG))
        val maskPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.WHITE
            textSize = fontSize
            this.typeface = typeface
            alpha = 255
        }
        canvas.drawText(text, x, baselineY, maskPaint)

        val srcInPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_IN)
        }
        val innerSave = canvas.saveLayer(layerBounds, srcInPaint)

        val floodPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = shadow.color.toArgb()
            style = Paint.Style.FILL
            alpha = (shadow.opacity.coerceIn(0f, 1f) * 255).toInt().coerceIn(0, 255)
        }
        canvas.drawRect(layerBounds, floodPaint)

        val cutoutPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.BLACK
            textSize = fontSize
            this.typeface = typeface
            alpha = 255
            xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_OUT)
            maskFilter = BlurMaskFilter(blur, BlurMaskFilter.Blur.NORMAL)
        }
        canvas.save()
        if (shadow.direction == ShadowDirection.ALL_AROUND) {
            // Subtle centered soft halo inside letters
            canvas.drawText(text, x, baselineY, cutoutPaint)
        } else {
            canvas.translate(dx, dy)
            canvas.drawText(text, x, baselineY, cutoutPaint)
        }
        canvas.restore()

        canvas.restoreToCount(innerSave)
        canvas.restoreToCount(outerSave)
    }

    /**
     * Pure virtual-space (0..canvasW x 0..canvasH) bounding box of a ReferenceLayer
     * after aspect-fit and user scale/offset, ensuring strokes and reference photo
     * share one exact coordinate system across every zoom & pan state.
     */
    fun computeReferenceVirtualRect(
        bitmapWidth: Int,
        bitmapHeight: Int,
        canvasW: Float,
        canvasH: Float,
        offsetX: Float,
        offsetY: Float,
        scale: Float
    ): FloatArray {
        val bmpW = bitmapWidth.toFloat().coerceAtLeast(1f)
        val bmpH = bitmapHeight.toFloat().coerceAtLeast(1f)
        val fitScale = minOf(canvasW / bmpW, canvasH / bmpH)
        val drawW = bmpW * fitScale * scale
        val drawH = bmpH * fitScale * scale
        val centerX = canvasW / 2f + offsetX
        val centerY = canvasH / 2f + offsetY
        val left = centerX - drawW / 2f
        val top = centerY - drawH / 2f
        return floatArrayOf(left, top, left + drawW, top + drawH)
    }

    /**
     * Maps the reference image rectangle into screen pixels using the exact same
     * (originX, originY, effectiveScale) transform used for canvas strokes.
     */
    fun computeReferenceScreenRect(
        bitmapWidth: Int,
        bitmapHeight: Int,
        virtualW: Float,
        virtualH: Float,
        offsetX: Float,
        offsetY: Float,
        refScale: Float,
        originX: Float,
        originY: Float,
        effectiveScale: Float
    ): FloatArray {
        val v = computeReferenceVirtualRect(bitmapWidth, bitmapHeight, virtualW, virtualH, offsetX, offsetY, refScale)
        return floatArrayOf(
            originX + v[0] * effectiveScale,
            originY + v[1] * effectiveScale,
            originX + v[2] * effectiveScale,
            originY + v[3] * effectiveScale
        )
    }

    fun drawReferenceLayer(
        canvas: Canvas,
        referenceLayer: ReferenceLayer,
        virtualW: Float,
        virtualH: Float
    ) {
        val bmp = referenceLayer.bitmap ?: return
        if (!referenceLayer.isVisible) return

        val refPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
            alpha = (referenceLayer.opacity * 255).toInt().coerceIn(0, 255)
        }
        val bmpW = bmp.width.toFloat().coerceAtLeast(1f)
        val bmpH = bmp.height.toFloat().coerceAtLeast(1f)
        val fitScale = minOf(virtualW / bmpW, virtualH / bmpH)
        val drawW = bmpW * fitScale
        val drawH = bmpH * fitScale
        val left = (virtualW - drawW) / 2f
        val top = (virtualH - drawH) / 2f
        val dstRect = RectF(left, top, left + drawW, top + drawH)

        canvas.save()
        canvas.translate(referenceLayer.offsetX, referenceLayer.offsetY)
        canvas.scale(referenceLayer.scale, referenceLayer.scale, virtualW / 2f, virtualH / 2f)
        canvas.drawBitmap(bmp, null, dstRect, refPaint)
        canvas.restore()
    }
}
