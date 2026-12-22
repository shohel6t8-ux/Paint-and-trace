package com.example.export

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.ColorSpace
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.RectF
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.core.content.FileProvider
import com.example.model.ArtboardBackground
import com.example.model.AspectRatio
import com.example.model.BrushCanvasRenderer
import com.example.model.BrushTextureUtils
import com.example.model.BrushType
import com.example.model.CanvasSize
import com.example.model.ExportBackgroundMode
import com.example.model.ExportColorMode
import com.example.model.ExportConfig
import com.example.model.ExportFormat
import com.example.model.PaintGradient
import com.example.model.PaintPoint
import com.example.model.PaintStroke
import com.example.model.ReferenceLayer
import com.example.model.StrokeSmoother
import com.example.model.TextElement
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.atomic.AtomicLong
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin

object ArtExporter {

    private val lastNumericId = AtomicLong(0L)

    /**
     * Generates a strictly digits-only monotonic identifier (e.g. "1765021456123")
     * so every exported image, SVG vector, and ZIP archive uses numeric-only filenames.
     */
    internal fun generateNumericBaseName(): String {
        val now = System.currentTimeMillis()
        while (true) {
            val prev = lastNumericId.get()
            val next = if (now > prev) now else prev + 1L
            if (lastNumericId.compareAndSet(prev, next)) {
                return next.toString()
            }
        }
    }

    /**
     * Packages multiple named byte payloads into a single standard ZIP archive.
     */
    internal fun packageZipEntries(
        targetZipFile: File,
        entries: List<Pair<String, ByteArray>>
    ): File {
        ZipOutputStream(FileOutputStream(targetZipFile).buffered()).use { zos ->
            for ((entryName, bytes) in entries) {
                val entry = ZipEntry(entryName)
                zos.putNextEntry(entry)
                zos.write(bytes)
                zos.closeEntry()
            }
        }
        return targetZipFile
    }

    data class ExportResult(
        val success: Boolean,
        val file: File? = null,
        val uri: Uri? = null,
        val width: Int = 0,
        val height: Int = 0,
        val dpi: Int = 300,
        val colorMode: ExportColorMode = ExportColorMode.SRGB,
        val format: ExportFormat = ExportFormat.PNG,
        val isZip: Boolean = false,
        val message: String = ""
    )

    /**
     * Export artwork based on ExportConfig:
     * - Supports PNG, JPEG, SVG, or ALL_ZIP (PNG + JPEG + SVG of identical dimensions & numeric name inside one ZIP).
     * - Supports Export Compress (`compressToZip = true`) to package PNG, JPEG, or SVG directly as `<digits>.zip`.
     * - Every exported filename (and ZIP entry) is strictly numeric digits only.
     */
    suspend fun exportArtwork(
        context: Context,
        aspectRatio: AspectRatio,
        artboardBg: ArtboardBackground,
        strokes: List<PaintStroke>,
        textElements: List<TextElement>,
        referenceLayer: ReferenceLayer? = null,
        config: ExportConfig,
        canvasSize: CanvasSize = CanvasSize.fromAspectRatio(aspectRatio)
    ): ExportResult = withContext(Dispatchers.IO) {
        val numericId = generateNumericBaseName()
        val (targetW, targetH) = canvasSize.getExportDimensions(config.resolution)
        val safeDpi = config.dpi.coerceIn(36, 2400)
        val exportDir = File(context.cacheDir, "exports").apply { mkdirs() }

        when (config.format) {
            ExportFormat.PNG, ExportFormat.JPEG -> {
                val isJpeg = config.format == ExportFormat.JPEG
                val ext = if (isJpeg) "jpg" else "png"
                val innerName = "$numericId.$ext"

                try {
                    val outputBytes = renderRasterToByteArray(
                        isJpeg = isJpeg,
                        targetW = targetW,
                        targetH = targetH,
                        safeDpi = safeDpi,
                        canvasSize = canvasSize,
                        artboardBg = artboardBg,
                        strokes = strokes,
                        textElements = textElements,
                        referenceLayer = referenceLayer,
                        config = config
                    )

                    val outFile = if (config.compressToZip) {
                        val zipFile = File(exportDir, "$numericId.zip")
                        packageZipEntries(zipFile, listOf(innerName to outputBytes))
                    } else {
                        File(exportDir, innerName).also { f ->
                            FileOutputStream(f).use { it.write(outputBytes) }
                        }
                    }

                    val formatLabel = if (config.compressToZip) {
                        "${if (isJpeg) "JPEG" else "PNG"} ZIP"
                    } else {
                        if (isJpeg) "JPEG" else "PNG"
                    }
                    ExportResult(
                        success = true,
                        file = outFile,
                        width = targetW,
                        height = targetH,
                        dpi = safeDpi,
                        colorMode = config.colorMode,
                        format = config.format,
                        isZip = config.compressToZip,
                        message = "$formatLabel • ${outFile.name} (${targetW}×${targetH} • ${safeDpi} DPI)"
                    )
                } catch (e: OutOfMemoryError) {
                    System.gc()
                    ExportResult(
                        success = false,
                        message = "Memory full for ${config.resolution.label}. Try Original, HD, or 4K resolution."
                    )
                } catch (e: Exception) {
                    ExportResult(
                        success = false,
                        message = "Export failed: ${e.localizedMessage}"
                    )
                }
            }

            ExportFormat.SVG -> {
                val innerName = "$numericId.svg"
                try {
                    val svgBytes = generateSvgString(
                        canvasSize = canvasSize,
                        artboardBg = artboardBg,
                        strokes = strokes,
                        textElements = textElements,
                        config = config,
                        targetW = targetW,
                        targetH = targetH
                    ).toByteArray(Charsets.UTF_8)

                    val outFile = if (config.compressToZip) {
                        val zipFile = File(exportDir, "$numericId.zip")
                        packageZipEntries(zipFile, listOf(innerName to svgBytes))
                    } else {
                        File(exportDir, innerName).also { f ->
                            FileOutputStream(f).use { it.write(svgBytes) }
                        }
                    }

                    val label = if (config.compressToZip) "SVG ZIP" else "SVG"
                    ExportResult(
                        success = true,
                        file = outFile,
                        width = targetW,
                        height = targetH,
                        dpi = safeDpi,
                        colorMode = config.colorMode,
                        format = ExportFormat.SVG,
                        isZip = config.compressToZip,
                        message = "$label • ${outFile.name} (${targetW}×${targetH} • ${safeDpi} DPI)"
                    )
                } catch (e: Exception) {
                    ExportResult(
                        success = false,
                        message = "SVG Export failed: ${e.localizedMessage}"
                    )
                }
            }

            ExportFormat.ALL_ZIP -> {
                val zipFile = File(exportDir, "$numericId.zip")
                try {
                    val pngBytes = renderRasterToByteArray(
                        isJpeg = false,
                        targetW = targetW,
                        targetH = targetH,
                        safeDpi = safeDpi,
                        canvasSize = canvasSize,
                        artboardBg = artboardBg,
                        strokes = strokes,
                        textElements = textElements,
                        referenceLayer = referenceLayer,
                        config = config
                    )
                    val jpgBytes = renderRasterToByteArray(
                        isJpeg = true,
                        targetW = targetW,
                        targetH = targetH,
                        safeDpi = safeDpi,
                        canvasSize = canvasSize,
                        artboardBg = artboardBg,
                        strokes = strokes,
                        textElements = textElements,
                        referenceLayer = referenceLayer,
                        config = config
                    )
                    val svgBytes = generateSvgString(
                        canvasSize = canvasSize,
                        artboardBg = artboardBg,
                        strokes = strokes,
                        textElements = textElements,
                        config = config,
                        targetW = targetW,
                        targetH = targetH
                    ).toByteArray(Charsets.UTF_8)

                    packageZipEntries(
                        targetZipFile = zipFile,
                        entries = listOf(
                            "$numericId.png" to pngBytes,
                            "$numericId.jpg" to jpgBytes,
                            "$numericId.svg" to svgBytes
                        )
                    )

                    ExportResult(
                        success = true,
                        file = zipFile,
                        width = targetW,
                        height = targetH,
                        dpi = safeDpi,
                        colorMode = config.colorMode,
                        format = ExportFormat.ALL_ZIP,
                        isZip = true,
                        message = "All ZIP (PNG+JPG+SVG) • ${zipFile.name} (${targetW}×${targetH} • ${safeDpi} DPI)"
                    )
                } catch (e: OutOfMemoryError) {
                    System.gc()
                    ExportResult(
                        success = false,
                        message = "Memory full for ${config.resolution.label}. Try Original, HD, or 4K resolution."
                    )
                } catch (e: Exception) {
                    ExportResult(
                        success = false,
                        message = "All ZIP export failed: ${e.localizedMessage}"
                    )
                }
            }
        }
    }

    private fun renderRasterToByteArray(
        isJpeg: Boolean,
        targetW: Int,
        targetH: Int,
        safeDpi: Int,
        canvasSize: CanvasSize,
        artboardBg: ArtboardBackground,
        strokes: List<PaintStroke>,
        textElements: List<TextElement>,
        referenceLayer: ReferenceLayer?,
        config: ExportConfig
    ): ByteArray {
        val isTransparent = !isJpeg && (config.backgroundMode == ExportBackgroundMode.TRANSPARENT || artboardBg.isTransparent)

        val bitmap = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val csNamed = when (config.colorMode) {
                ExportColorMode.SRGB -> ColorSpace.Named.SRGB
                ExportColorMode.RGB -> ColorSpace.Named.ADOBE_RGB
            }
            try {
                Bitmap.createBitmap(
                    targetW,
                    targetH,
                    Bitmap.Config.ARGB_8888,
                    isTransparent,
                    ColorSpace.get(csNamed)
                )
            } catch (_: Throwable) {
                Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888).apply {
                    setHasAlpha(isTransparent)
                }
            }
        } else {
            Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888).apply {
                setHasAlpha(isTransparent)
            }
        }

        val canvas = Canvas(bitmap)
        val (vW, vH) = canvasSize.getVirtualDimensions()
        val scaleX = targetW.toFloat() / vW
        val scaleY = targetH.toFloat() / vH

        val drawBgColor = isJpeg || (!isTransparent && config.backgroundMode == ExportBackgroundMode.ARTBOARD_COLOR && !artboardBg.isTransparent)
        if (drawBgColor) {
            val bgColor = if (artboardBg.isTransparent && isJpeg) android.graphics.Color.WHITE else artboardBg.color.toArgb()
            canvas.drawColor(bgColor)
        } else {
            canvas.drawColor(android.graphics.Color.TRANSPARENT, PorterDuff.Mode.CLEAR)
        }

        if (config.includeReferenceLayer && referenceLayer?.bitmap != null && referenceLayer.isVisible) {
            val refPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
                alpha = (referenceLayer.opacity * 255).toInt().coerceIn(0, 255)
            }
            val bmpW = referenceLayer.bitmap.width.toFloat().coerceAtLeast(1f)
            val bmpH = referenceLayer.bitmap.height.toFloat().coerceAtLeast(1f)
            val fitScale = minOf(targetW / bmpW, targetH / bmpH)
            val drawW = bmpW * fitScale
            val drawH = bmpH * fitScale
            val left = (targetW - drawW) / 2f
            val top = (targetH - drawH) / 2f
            val dstRect = RectF(left, top, left + drawW, top + drawH)

            canvas.save()
            canvas.translate(referenceLayer.offsetX * scaleX, referenceLayer.offsetY * scaleY)
            canvas.scale(referenceLayer.scale, referenceLayer.scale, targetW / 2f, targetH / 2f)
            canvas.drawBitmap(referenceLayer.bitmap, null, dstRect, refPaint)
            canvas.restore()
        }

        val layerPaint = Paint(Paint.ANTI_ALIAS_FLAG)
        val bounds = RectF(0f, 0f, targetW.toFloat(), targetH.toFloat())
        val saveCount = canvas.saveLayer(bounds, layerPaint)
        canvas.scale(scaleX, scaleY)

        for (stroke in strokes) {
            BrushCanvasRenderer.renderSingleStroke(canvas, stroke, isSelected = false, cache = null)
        }

        for (textElem in textElements) {
            BrushCanvasRenderer.drawTextToCanvas(canvas, textElem)
        }

        canvas.restoreToCount(saveCount)

        val rawBytes = ByteArrayOutputStream().use { baos ->
            if (isJpeg) {
                bitmap.compress(Bitmap.CompressFormat.JPEG, 95, baos)
            } else {
                bitmap.compress(Bitmap.CompressFormat.PNG, 100, baos)
            }
            baos.toByteArray()
        }
        bitmap.recycle()

        return if (isJpeg) {
            injectJpegDpiHeader(rawBytes, safeDpi)
        } else {
            injectPngDpiChunk(rawBytes, safeDpi)
        }
    }

    /**
     * Inserts or replaces the PNG physical pixel dimensions (pHYs) chunk right after IHDR
     * so image viewers and print software read the exact DPI metadata.
     */
    internal fun injectPngDpiChunk(pngBytes: ByteArray, dpi: Int): ByteArray {
        val pngSignature = byteArrayOf(
            0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A
        )
        if (pngBytes.size < 33 || !pngBytes.copyOfRange(0, 8).contentEquals(pngSignature)) {
            return pngBytes
        }

        val ppm = (dpi.coerceIn(36, 2400) / 0.0254).roundToInt().coerceAtLeast(1)
        val physPayload = ByteBuffer.allocate(9).order(ByteOrder.BIG_ENDIAN)
            .putInt(ppm)
            .putInt(ppm)
            .put(1.toByte())
            .array()
        val typeBytes = byteArrayOf('p'.code.toByte(), 'H'.code.toByte(), 'Y'.code.toByte(), 's'.code.toByte())
        val crc = CRC32().apply {
            update(typeBytes)
            update(physPayload)
        }.value.toInt()
        val physChunk = ByteBuffer.allocate(4 + 4 + 9 + 4).order(ByteOrder.BIG_ENDIAN)
            .putInt(9)
            .put(typeBytes)
            .put(physPayload)
            .putInt(crc)
            .array()

        val out = ByteArrayOutputStream(pngBytes.size + physChunk.size)
        out.write(pngBytes, 0, 8)

        var pos = 8
        var inserted = false
        while (pos + 12 <= pngBytes.size) {
            val chunkLen = ByteBuffer.wrap(pngBytes, pos, 4).order(ByteOrder.BIG_ENDIAN).int
            val totalChunkBytes = 12 + chunkLen
            if (chunkLen < 0 || pos + totalChunkBytes > pngBytes.size) break
            val chunkType = String(pngBytes, pos + 4, 4, Charsets.US_ASCII)

            if (chunkType != "pHYs") {
                out.write(pngBytes, pos, totalChunkBytes)
                if (chunkType == "IHDR" && !inserted) {
                    out.write(physChunk)
                    inserted = true
                }
            }
            pos += totalChunkBytes
        }
        if (pos < pngBytes.size) {
            out.write(pngBytes, pos, pngBytes.size - pos)
        }
        return if (inserted) out.toByteArray() else pngBytes
    }

    /**
     * Updates or inserts JFIF APP0 DPI density bytes right after JPEG SOI (0xFFD8).
     */
    internal fun injectJpegDpiHeader(jpegBytes: ByteArray, dpi: Int): ByteArray {
        if (jpegBytes.size < 2 || jpegBytes[0] != 0xFF.toByte() || jpegBytes[1] != 0xD8.toByte()) {
            return jpegBytes
        }
        val safeDpi = dpi.coerceIn(36, 2400)
        val hi = ((safeDpi shr 8) and 0xFF).toByte()
        val lo = (safeDpi and 0xFF).toByte()

        if (jpegBytes.size >= 18 &&
            jpegBytes[2] == 0xFF.toByte() &&
            jpegBytes[3] == 0xE0.toByte() &&
            jpegBytes[6] == 'J'.code.toByte() &&
            jpegBytes[7] == 'F'.code.toByte() &&
            jpegBytes[8] == 'I'.code.toByte() &&
            jpegBytes[9] == 'F'.code.toByte() &&
            jpegBytes[10] == 0.toByte()
        ) {
            val copy = jpegBytes.copyOf()
            copy[13] = 1.toByte()
            copy[14] = hi
            copy[15] = lo
            copy[16] = hi
            copy[17] = lo
            return copy
        }

        val app0 = byteArrayOf(
            0xFF.toByte(), 0xE0.toByte(), 0x00, 0x10,
            'J'.code.toByte(), 'F'.code.toByte(), 'I'.code.toByte(), 'F'.code.toByte(), 0x00,
            0x01, 0x01, 0x01,
            hi, lo, hi, lo,
            0x00, 0x00
        )
        val out = ByteArrayOutputStream(jpegBytes.size + app0.size)
        out.write(jpegBytes, 0, 2)
        out.write(app0)
        out.write(jpegBytes, 2, jpegBytes.size - 2)
        return out.toByteArray()
    }

    private fun generateSvgString(
        canvasSize: CanvasSize,
        artboardBg: ArtboardBackground,
        strokes: List<PaintStroke>,
        textElements: List<TextElement>,
        config: ExportConfig,
        targetW: Int,
        targetH: Int
    ): String {
        val (vW, vH) = canvasSize.getVirtualDimensions()
        val colorInterp = if (config.colorMode == ExportColorMode.SRGB) "sRGB" else "linearRGB"
        val sb = StringBuilder()

        sb.append("""<?xml version="1.0" encoding="UTF-8" standalone="no"?>""").append("\n")
        sb.append("""<svg xmlns="http://www.w3.org/2000/svg" width="$targetW" height="$targetH" viewBox="0 0 $vW $vH" color-interpolation="$colorInterp" data-dpi="${config.dpi}" data-color-mode="${config.colorMode.shortLabel}">""").append("\n")

        val orderedSvgStrokes = strokes.filter { it.drawBehind && it.brushType != BrushType.ERASER }.asReversed() +
            strokes.filter { !it.drawBehind && it.brushType != BrushType.ERASER }

        sb.append("  <defs>\n")
        sb.append("""    <filter id="neonGlow" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="6" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
""")
        orderedSvgStrokes.forEachIndexed { idx, st ->
            st.gradient?.let { grad ->
                val bounds = computeStrokeSvgBounds(st)
                appendSvgGradientDef(sb, "strokeGrad_$idx", grad, bounds)
            }
            val sh = st.shadow?.takeIf { it.enabled && it.opacity > 0f }
            if (sh != null) {
                val (dx, dy) = sh.getOffsets()
                val shHex = colorToHex(sh.color)
                if (sh.isInner) {
                    appendSvgInnerShadowFilter(sb, "strokeShadow_$idx", dx, dy, sh.blurRadius, shHex, sh.opacity)
                } else {
                    sb.append("""    <filter id="strokeShadow_$idx" x="-100%" y="-100%" width="300%" height="300%">
      <feDropShadow dx="${"%.1f".format(dx)}" dy="${"%.1f".format(dy)}" stdDeviation="${"%.1f".format(sh.blurRadius / 2f)}" flood-color="$shHex" flood-opacity="${"%.2f".format(sh.opacity)}" />
    </filter>
""")
                }
            }
        }
        textElements.forEachIndexed { idx, tx ->
            tx.gradient?.let { grad ->
                val approxW = (tx.text.length * tx.fontSize * 0.62f).coerceAtLeast(16f)
                val approxH = (tx.fontSize * 1.25f).coerceAtLeast(16f)
                appendSvgGradientDef(sb, "textGrad_$idx", grad, floatArrayOf(tx.x, tx.y, tx.x + approxW, tx.y + approxH))
            }
            val sh = tx.shadow?.takeIf { it.enabled && it.opacity > 0f }
            if (sh != null) {
                val (dx, dy) = sh.getOffsets()
                val shHex = colorToHex(sh.color)
                if (sh.isInner) {
                    appendSvgInnerShadowFilter(sb, "textShadow_$idx", dx, dy, sh.blurRadius, shHex, sh.opacity)
                } else {
                    sb.append("""    <filter id="textShadow_$idx" x="-100%" y="-100%" width="300%" height="300%">
      <feDropShadow dx="${"%.1f".format(dx)}" dy="${"%.1f".format(dy)}" stdDeviation="${"%.1f".format(sh.blurRadius / 2f)}" flood-color="$shHex" flood-opacity="${"%.2f".format(sh.opacity)}" />
    </filter>
""")
                }
            }
        }
        sb.append("  </defs>\n")

        val drawBg = config.backgroundMode == ExportBackgroundMode.ARTBOARD_COLOR && !artboardBg.isTransparent
        if (drawBg) {
            val bgHex = colorToHex(artboardBg.color)
            sb.append("""  <rect width="$vW" height="$vH" fill="$bgHex" />""").append("\n")
        }

        sb.append("  <g id=\"strokes\">\n")
        orderedSvgStrokes.forEachIndexed { idx, stroke ->
            if (stroke.points.isEmpty()) return@forEachIndexed

            val paintPaintRef = if (stroke.gradient != null) "url(#strokeGrad_$idx)" else colorToHex(stroke.color)
            val strokeWidth = stroke.strokeWidth
            val alpha = stroke.alpha
            val filterAttr = if (stroke.shadow?.enabled == true && stroke.shadow.opacity > 0f) {
                """ filter="url(#strokeShadow_$idx)""""
            } else {
                ""
            }

            when (stroke.brushType) {
                BrushType.AIRBRUSH -> {
                    val dots = BrushTextureUtils.buildAirbrushDots(stroke)
                    sb.append("""    <g fill="$paintPaintRef"$filterAttr>""").append("\n")
                    var i = 0
                    while (i + 2 < dots.size) {
                        sb.append("""      <circle cx="${"%.1f".format(dots[i])}" cy="${"%.1f".format(dots[i + 1])}" r="${"%.1f".format(dots[i + 2])}" opacity="${"%.2f".format(alpha * 0.35f)}" />""").append("\n")
                        i += 3
                    }
                    sb.append("    </g>\n")
                }

                BrushType.CALLIGRAPHY -> {
                    val outline = BrushTextureUtils.buildCalligraphyOutlinePoints(
                        points = stroke.points,
                        baseWidth = strokeWidth,
                        startScale = stroke.startWidthScale,
                        endScale = stroke.endWidthScale
                    )
                    val d = if (outline.isNotEmpty()) buildSvgPolygonData(outline) else buildSvgPathData(stroke.points)
                    sb.append("""    <path d="$d" fill="${if (outline.isNotEmpty()) paintPaintRef else "none"}" ${if (outline.isEmpty()) """stroke="$paintPaintRef" stroke-width="$strokeWidth" """ else ""}opacity="${"%.2f".format(alpha)}"$filterAttr />""").append("\n")
                }

                BrushType.INK_PEN -> {
                    val outline = BrushTextureUtils.buildInkPenOutlinePoints(
                        strokeId = stroke.id,
                        points = stroke.points,
                        baseWidth = strokeWidth,
                        startScale = stroke.startWidthScale,
                        endScale = stroke.endWidthScale
                    )
                    val d = if (outline.isNotEmpty()) buildSvgPolygonData(outline) else buildSvgPathData(stroke.points)
                    sb.append("""    <path d="$d" fill="${if (outline.isNotEmpty()) paintPaintRef else "none"}" ${if (outline.isEmpty()) """stroke="$paintPaintRef" stroke-width="${strokeWidth * 0.78f}" """ else ""}opacity="${"%.2f".format(alpha)}"$filterAttr />""").append("\n")
                }

                BrushType.PAINT_BRUSH -> {
                    if (stroke.hasVariableTaper) {
                        val taperData = buildSvgTaperedPolygonData(stroke)
                        sb.append("""    <path d="$taperData" fill="$paintPaintRef" opacity="${"%.2f".format(alpha)}"$filterAttr />""").append("\n")
                    } else {
                        val pathData = buildSvgPathData(stroke.points)
                        sb.append("""    <path d="$pathData" stroke="$paintPaintRef" stroke-width="$strokeWidth" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity="${"%.2f".format(alpha)}"$filterAttr />""").append("\n")
                    }
                }

                BrushType.CHARCOAL, BrushType.PENCIL -> {
                    val isCharcoal = stroke.brushType == BrushType.CHARCOAL
                    val grains = if (isCharcoal) BrushTextureUtils.buildCharcoalGrains(stroke) else BrushTextureUtils.buildPencilGrains(stroke)
                    val coreOpacity = alpha * (if (isCharcoal) 0.16f else 0.44f)
                    val coreWidth = strokeWidth * (if (isCharcoal) 0.72f else 0.45f)
                    sb.append("""    <g fill="$paintPaintRef"$filterAttr>""").append("\n")
                    val pathData = buildSvgPathData(stroke.points)
                    sb.append("""      <path d="$pathData" stroke="$paintPaintRef" stroke-width="${"%.1f".format(coreWidth)}" stroke-linecap="round" fill="none" opacity="${"%.2f".format(coreOpacity)}" />""").append("\n")
                    var gi = 0
                    while (gi + 3 < grains.size) {
                        sb.append("""      <circle cx="${"%.1f".format(grains[gi])}" cy="${"%.1f".format(grains[gi + 1])}" r="${"%.1f".format(grains[gi + 2])}" opacity="${"%.2f".format(alpha * grains[gi + 3])}" />""").append("\n")
                        gi += 4
                    }
                    sb.append("    </g>\n")
                }

                BrushType.PATTERN_LOVE,
                BrushType.PATTERN_SPACE,
                BrushType.PATTERN_BUBBLE,
                BrushType.PATTERN_SPARKLE,
                BrushType.PATTERN_FLOWER,
                BrushType.PATTERN_LEAF -> {
                    val stamps = BrushTextureUtils.computeStampPlacements(stroke)
                    sb.append("""    <g$filterAttr>""").append("\n")
                    appendSvgStamps(sb, stroke.brushType, stamps, paintPaintRef, alpha)
                    sb.append("    </g>\n")
                }

                BrushType.NEON -> {
                    if (stroke.hasVariableTaper) {
                        val taperData = buildSvgTaperedPolygonData(stroke)
                        sb.append("""    <path d="$taperData" fill="$paintPaintRef" opacity="$alpha"$filterAttr />""").append("\n")
                    } else {
                        val pathData = buildSvgPathData(stroke.points)
                        sb.append("""    <path d="$pathData" stroke="$paintPaintRef" stroke-width="$strokeWidth" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity="$alpha"$filterAttr />""").append("\n")
                    }
                }

                else -> {
                    val effAlpha = when (stroke.brushType) {
                        BrushType.HIGHLIGHTER -> alpha * 0.43f
                        BrushType.MARKER -> alpha * 0.74f
                        else -> alpha
                    }
                    if (stroke.hasVariableTaper) {
                        val taperData = buildSvgTaperedPolygonData(stroke)
                        sb.append("""    <path d="$taperData" fill="$paintPaintRef" opacity="${"%.2f".format(effAlpha)}"$filterAttr />""").append("\n")
                    } else {
                        val pathData = buildSvgPathData(stroke.points)
                        val cap = if (stroke.brushType == BrushType.HIGHLIGHTER || stroke.brushType == BrushType.MARKER) "square" else "round"
                        sb.append("""    <path d="$pathData" stroke="$paintPaintRef" stroke-width="$strokeWidth" stroke-linecap="$cap" stroke-linejoin="round" fill="none" opacity="${"%.2f".format(effAlpha)}"$filterAttr />""").append("\n")
                    }
                }
            }
        }
        sb.append("  </g>\n")

        if (textElements.isNotEmpty()) {
            sb.append("  <g id=\"textElements\">\n")
            textElements.forEachIndexed { idx, text ->
                val fillPaintRef = if (text.gradient != null) "url(#textGrad_$idx)" else colorToHex(text.color)
                val weight = if (text.isBold) "bold" else "normal"
                val style = if (text.isItalic) "italic" else "normal"
                val escaped = escapeXml(text.text)
                val approxWidth = text.text.length * text.fontSize * 0.6f
                val cx = text.x + approxWidth / 2f
                val cy = text.y + text.fontSize * 0.5f
                val hasTransform = text.rotation != 0f || text.scaleX != 1f || text.scaleY != 1f || text.skewX != 0f
                val transformAttr = if (hasTransform) {
                    val skewDeg = Math.toDegrees(kotlin.math.atan(text.skewX.toDouble())).toFloat()
                    """ transform="translate(${"%.1f".format(cx)} ${"%.1f".format(cy)}) rotate(${"%.1f".format(text.rotation)}) skewX(${"%.1f".format(skewDeg)}) scale(${"%.2f".format(text.scaleX)} ${"%.2f".format(text.scaleY)}) translate(${"%.1f".format(-cx)} ${"%.1f".format(-cy)})""""
                } else ""
                val textFilterAttr = if (text.shadow?.enabled == true && text.shadow.opacity > 0f) {
                    """ filter="url(#textShadow_$idx)""""
                } else {
                    ""
                }

                sb.append("    <g$transformAttr$textFilterAttr>\n")
                if (text.backgroundColor != null) {
                    val bgHex = colorToHex(text.backgroundColor)
                    val pad = text.fontSize * 0.25f
                    sb.append("""      <rect x="${text.x - pad}" y="${text.y - pad}" width="${approxWidth + pad * 2}" height="${text.fontSize * 1.3f}" rx="${text.fontSize * 0.25f}" fill="$bgHex" />""").append("\n")
                }

                sb.append("""      <text x="${text.x}" y="${text.y + text.fontSize}" font-size="${text.fontSize}" fill="$fillPaintRef" font-weight="$weight" font-style="$style" font-family="sans-serif">$escaped</text>""").append("\n")
                sb.append("    </g>\n")
            }
            sb.append("  </g>\n")
        }

        sb.append("</svg>\n")
        return sb.toString()
    }

    private fun computeStrokeSvgBounds(stroke: PaintStroke): FloatArray {
        if (stroke.points.isEmpty()) return floatArrayOf(0f, 0f, 100f, 100f)
        var minX = Float.MAX_VALUE
        var minY = Float.MAX_VALUE
        var maxX = -Float.MAX_VALUE
        var maxY = -Float.MAX_VALUE
        for (p in stroke.points) {
            if (p.x < minX) minX = p.x
            if (p.y < minY) minY = p.y
            if (p.x > maxX) maxX = p.x
            if (p.y > maxY) maxY = p.y
        }
        val pad = stroke.strokeWidth.coerceAtLeast(8f)
        return floatArrayOf(minX - pad, minY - pad, maxX + pad, maxY + pad)
    }

    private fun appendSvgGradientDef(
        sb: StringBuilder,
        id: String,
        gradient: PaintGradient,
        bounds: FloatArray
    ) {
        val stops = gradient.smoothColors(6)
        if (stops.isEmpty()) return
        val minX = bounds[0]
        val minY = bounds[1]
        val maxX = bounds[2]
        val maxY = bounds[3]
        val cx = (minX + maxX) * 0.5f
        val cy = (minY + maxY) * 0.5f
        val halfW = ((maxX - minX) * 0.5f).coerceAtLeast(16f)
        val halfH = ((maxY - minY) * 0.5f).coerceAtLeast(16f)

        if (gradient.isRadial) {
            val radius = maxOf(halfW, halfH).coerceAtLeast(24f)
            sb.append("""    <radialGradient id="$id" gradientUnits="userSpaceOnUse" cx="${"%.1f".format(cx)}" cy="${"%.1f".format(cy)}" r="${"%.1f".format(radius)}">""").append("\n")
        } else {
            val rad = Math.toRadians(gradient.angleDeg.toDouble())
            val dx = (cos(rad) * halfW).toFloat()
            val dy = (sin(rad) * halfH).toFloat()
            sb.append("""    <linearGradient id="$id" gradientUnits="userSpaceOnUse" x1="${"%.1f".format(cx - dx)}" y1="${"%.1f".format(cy - dy)}" x2="${"%.1f".format(cx + dx)}" y2="${"%.1f".format(cy + dy)}">""").append("\n")
        }
        val denom = (stops.size - 1).coerceAtLeast(1).toFloat()
        stops.forEachIndexed { i, c ->
            val pct = (i / denom) * 100f
            sb.append("""      <stop offset="${"%.1f".format(pct)}%" stop-color="${colorToHex(c)}" stop-opacity="${"%.2f".format(c.alpha)}" />""").append("\n")
        }
        sb.append(if (gradient.isRadial) "    </radialGradient>\n" else "    </linearGradient>\n")
    }

    private fun appendSvgInnerShadowFilter(
        sb: StringBuilder,
        id: String,
        dx: Float,
        dy: Float,
        blurRadius: Float,
        floodColor: String,
        opacity: Float
    ) {
        val stdDev = (blurRadius * 0.5f).coerceAtLeast(1.5f)
        sb.append("""    <filter id="$id" x="-50%" y="-50%" width="200%" height="200%">
      <feFlood flood-color="$floodColor" flood-opacity="${"%.2f".format(opacity.coerceIn(0f, 1f))}" result="flood" />
      <feComposite in="flood" in2="SourceAlpha" operator="out" result="invAlpha" />
      <feGaussianBlur in="invAlpha" stdDeviation="${"%.1f".format(stdDev)}" result="blurredInv" />
      <feOffset in="blurredInv" dx="${"%.1f".format(dx)}" dy="${"%.1f".format(dy)}" result="offsetBlurred" />
      <feComposite in="offsetBlurred" in2="SourceAlpha" operator="in" result="innerShadow" />
      <feMerge>
        <feMergeNode in="SourceGraphic" />
        <feMergeNode in="innerShadow" />
      </feMerge>
    </filter>
""")
    }

    private fun appendSvgStamps(
        sb: StringBuilder,
        brushType: BrushType,
        stamps: List<BrushTextureUtils.StampPlacement>,
        colorRef: String,
        strokeAlpha: Float
    ) {
        for (st in stamps) {
            val op = (strokeAlpha * st.alphaScale).coerceIn(0f, 1f)
            val sz = st.size
            val tf = """transform="translate(${"%.1f".format(st.x)} ${"%.1f".format(st.y)}) rotate(${"%.1f".format(st.rotationDeg)})""""
            when (brushType) {
                BrushType.PATTERN_LOVE -> {
                    val r = sz * 0.56f
                    val d = "M 0 ${"%.1f".format(r * 0.82f)} C ${"%.1f".format(-r * 1.15f)} ${"%.1f".format(r * 0.12f)}, ${"%.1f".format(-r * 0.95f)} ${"%.1f".format(-r * 0.86f)}, 0 ${"%.1f".format(-r * 0.28f)} C ${"%.1f".format(r * 0.95f)} ${"%.1f".format(-r * 0.86f)}, ${"%.1f".format(r * 1.15f)} ${"%.1f".format(r * 0.12f)}, 0 ${"%.1f".format(r * 0.82f)} Z"
                    sb.append("""      <path $tf d="$d" fill="$colorRef" opacity="${"%.2f".format(op)}" />""").append("\n")
                }
                BrushType.PATTERN_SPACE -> {
                    if (st.variant == 0) {
                        sb.append("""      <g $tf opacity="${"%.2f".format(op)}">""").append("\n")
                        sb.append("""        <circle cx="0" cy="0" r="${"%.1f".format(sz * 0.30f)}" fill="$colorRef" />""").append("\n")
                        sb.append("""        <ellipse cx="0" cy="0" rx="${"%.1f".format(sz * 0.62f)}" ry="${"%.1f".format(sz * 0.17f)}" transform="rotate(-24)" fill="none" stroke="$colorRef" stroke-width="${"%.1f".format((sz * 0.09f).coerceAtLeast(1.2f))}" />""").append("\n")
                        sb.append("      </g>\n")
                    } else {
                        val starR = sz * 0.48f
                        val innerR = sz * 0.21f
                        val d = buildString {
                            for (i in 0 until 10) {
                                val rad = if (i % 2 == 0) starR else innerR
                                val a = -PI / 2.0 + 2.0 * PI * i / 10.0
                                val px = rad * cos(a)
                                val py = rad * sin(a)
                                append(if (i == 0) "M " else " L ")
                                append("${"%.1f".format(px)} ${"%.1f".format(py)}")
                            }
                            append(" Z")
                        }
                        sb.append("""      <path $tf d="$d" fill="$colorRef" opacity="${"%.2f".format(op)}" />""").append("\n")
                    }
                }
                BrushType.PATTERN_BUBBLE -> {
                    val r = sz * 0.48f
                    sb.append("""      <circle cx="${"%.1f".format(st.x)}" cy="${"%.1f".format(st.y)}" r="${"%.1f".format(r)}" fill="$colorRef" fill-opacity="${"%.2f".format(op * 0.14f)}" stroke="$colorRef" stroke-opacity="${"%.2f".format(op * 0.9f)}" stroke-width="${"%.1f".format((sz * 0.10f).coerceAtLeast(1.3f))}" />""").append("\n")
                }
                BrushType.PATTERN_SPARKLE -> {
                    val r = sz * 0.54f
                    val d = "M 0 ${"%.1f".format(-r)} Q 0 0 ${"%.1f".format(r)} 0 Q 0 0 0 ${"%.1f".format(r)} Q 0 0 ${"%.1f".format(-r)} 0 Q 0 0 0 ${"%.1f".format(-r)} Z"
                    sb.append("""      <path $tf d="$d" fill="$colorRef" opacity="${"%.2f".format(op)}" />""").append("\n")
                }
                BrushType.PATTERN_FLOWER -> {
                    sb.append("""      <g $tf opacity="${"%.2f".format(op)}">""").append("\n")
                    val pDist = sz * 0.23f
                    val pR = sz * 0.22f
                    for (p in 0 until 5) {
                        val a = (p * 72.0 - 90.0) * PI / 180.0
                        sb.append("""        <circle cx="${"%.1f".format(pDist * cos(a))}" cy="${"%.1f".format(pDist * sin(a))}" r="${"%.1f".format(pR)}" fill="$colorRef" />""").append("\n")
                    }
                    sb.append("""        <circle cx="0" cy="0" r="${"%.1f".format((sz * 0.14f).coerceAtLeast(1.5f))}" fill="#FFFFFF" opacity="0.85" />""").append("\n")
                    sb.append("      </g>\n")
                }
                BrushType.PATTERN_LEAF -> {
                    val r = sz * 0.56f
                    val d = "M 0 ${"%.1f".format(-r)} C ${"%.1f".format(r * 0.65f)} ${"%.1f".format(-r * 0.30f)}, ${"%.1f".format(r * 0.58f)} ${"%.1f".format(r * 0.55f)}, 0 ${"%.1f".format(r * 0.88f)} C ${"%.1f".format(-r * 0.58f)} ${"%.1f".format(r * 0.55f)}, ${"%.1f".format(-r * 0.65f)} ${"%.1f".format(-r * 0.30f)}, 0 ${"%.1f".format(-r)} Z"
                    sb.append("""      <path $tf d="$d" fill="$colorRef" opacity="${"%.2f".format(op)}" />""").append("\n")
                }
                else -> Unit
            }
        }
    }

    private fun buildSvgPolygonData(pts: List<PaintPoint>): String {
        if (pts.isEmpty()) return ""
        val sb = java.lang.StringBuilder()
        sb.append("M ${"%.1f".format(pts[0].x)} ${"%.1f".format(pts[0].y)}")
        for (i in 1 until pts.size) {
            sb.append(" L ${"%.1f".format(pts[i].x)} ${"%.1f".format(pts[i].y)}")
        }
        sb.append(" Z")
        return sb.toString()
    }

    private fun buildSvgTaperedPolygonData(stroke: PaintStroke): String {
        val pts = StrokeSmoother.buildTaperedOutlinePoints(
            points = stroke.points,
            baseWidth = stroke.strokeWidth,
            startScale = stroke.startWidthScale,
            endScale = stroke.endWidthScale
        )
        return buildSvgPolygonData(pts)
    }

    private fun buildSvgPathData(points: List<PaintPoint>): String {
        if (points.isEmpty()) return ""
        val sb = java.lang.StringBuilder()

        if (points.size == 1 || (points.size == 2 && kotlin.math.hypot(points[1].x - points[0].x, points[1].y - points[0].y) < 0.25f)) {
            sb.append("M ${"%.1f".format(points[0].x)} ${"%.1f".format(points[0].y)}")
            sb.append(" L ${"%.1f".format(points[0].x + 0.15f)} ${"%.1f".format(points[0].y + 0.15f)}")
            return sb.toString()
        }

        if (points.size >= 4 && kotlin.math.hypot(points.first().x - points.last().x, points.first().y - points.last().y) < 3f) {
            val n = if (kotlin.math.hypot(points.first().x - points.last().x, points.first().y - points.last().y) < 1.5f) {
                points.size - 1
            } else {
                points.size
            }
            val m0x = (points[0].x + points[1].x) * 0.5f
            val m0y = (points[0].y + points[1].y) * 0.5f
            sb.append("M ${"%.1f".format(m0x)} ${"%.1f".format(m0y)}")
            for (i in 1..n) {
                val p = points[i % n]
                val next = points[(i + 1) % n]
                val mx = (p.x + next.x) * 0.5f
                val my = (p.y + next.y) * 0.5f
                sb.append(" Q ${"%.1f".format(p.x)} ${"%.1f".format(p.y)}, ${"%.1f".format(mx)} ${"%.1f".format(my)}")
            }
            sb.append(" Z")
            return sb.toString()
        }

        sb.append("M ${"%.1f".format(points[0].x)} ${"%.1f".format(points[0].y)}")
        for (i in 1 until points.size) {
            val prev = points[i - 1]
            val curr = points[i]
            val midX = (prev.x + curr.x) / 2f
            val midY = (prev.y + curr.y) / 2f
            sb.append(" Q ${"%.1f".format(prev.x)} ${"%.1f".format(prev.y)}, ${"%.1f".format(midX)} ${"%.1f".format(midY)}")
        }
        val last = points.last()
        sb.append(" L ${"%.1f".format(last.x)} ${"%.1f".format(last.y)}")
        return sb.toString()
    }

    private fun colorToHex(color: Color): String {
        val argb = color.toArgb()
        val r = (argb shr 16) and 0xFF
        val g = (argb shr 8) and 0xFF
        val b = argb and 0xFF
        return String.format("#%02X%02X%02X", r, g, b)
    }

    private fun escapeXml(input: String): String {
        return input
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace("\"", "&quot;")
            .replace("'", "&apos;")
    }

    fun saveToPublicGallery(context: Context, file: File, format: ExportFormat): Uri? {
        val isZip = file.extension.equals("zip", ignoreCase = true) || format == ExportFormat.ALL_ZIP
        val isSvg = file.extension.equals("svg", ignoreCase = true)
        val mime = when {
            isZip -> "application/zip"
            isSvg -> "image/svg+xml"
            else -> format.mimeType
        }

        if (isZip || isSvg) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val resolver = context.contentResolver
                val contentValues = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, file.name)
                    put(MediaStore.MediaColumns.MIME_TYPE, mime)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/PaintStudio")
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                val uri = resolver.insert(collection, contentValues) ?: return null
                return try {
                    resolver.openOutputStream(uri)?.use { out ->
                        file.inputStream().use { input -> input.copyTo(out) }
                    }
                    contentValues.clear()
                    contentValues.put(MediaStore.MediaColumns.IS_PENDING, 0)
                    resolver.update(uri, contentValues, null, null)
                    uri
                } catch (_: Exception) {
                    resolver.delete(uri, null, null)
                    null
                }
            } else {
                return try {
                    @Suppress("DEPRECATION")
                    val downloadsDir = File(
                        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                        "PaintStudio"
                    ).apply { mkdirs() }
                    val dest = File(downloadsDir, file.name)
                    file.copyTo(dest, overwrite = true)
                    Uri.fromFile(dest)
                } catch (_: Exception) {
                    null
                }
            }
        }

        val resolver = context.contentResolver
        val contentValues = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, file.name)
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/PaintStudio")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
        }

        val collection = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        } else {
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        }

        val uri = resolver.insert(collection, contentValues) ?: return null

        try {
            resolver.openOutputStream(uri)?.use { out: OutputStream ->
                file.inputStream().use { input ->
                    input.copyTo(out)
                }
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                contentValues.clear()
                contentValues.put(MediaStore.MediaColumns.IS_PENDING, 0)
                resolver.update(uri, contentValues, null, null)
            }
            return uri
        } catch (_: Exception) {
            resolver.delete(uri, null, null)
            return null
        }
    }

    fun shareFile(context: Context, file: File, format: ExportFormat) {
        val uri: Uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            file
        )

        val effectiveMime = when {
            file.extension.equals("zip", ignoreCase = true) -> "application/zip"
            file.extension.equals("svg", ignoreCase = true) -> "image/svg+xml"
            else -> format.mimeType
        }
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = effectiveMime
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = Intent.createChooser(shareIntent, "Share ${file.name}")
        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(chooser)
    }
}
