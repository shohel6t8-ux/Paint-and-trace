package com.example.model

import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.ui.graphics.Color
import com.example.ui.theme.CanvasDarkCharcoal
import com.example.ui.theme.CanvasForestMist
import com.example.ui.theme.CanvasMidnightNavy
import com.example.ui.theme.CanvasSoftLilac
import com.example.ui.theme.CanvasWarmCream
import com.example.ui.theme.CanvasWhite

enum class AspectRatio(
    val label: String,
    val ratioWidth: Int,
    val ratioHeight: Int,
    val description: String
) {
    RATIO_1_1("1:1", 1, 1, "Square (Social / Avatar)"),
    RATIO_3_4("3:4", 3, 4, "Portrait Art"),
    RATIO_4_3("4:3", 4, 3, "Landscape Classic"),
    RATIO_16_9("16:9", 16, 9, "Cinematic Widescreen"),
    RATIO_9_16("9:16", 9, 16, "Story & Reels");

    val floatRatio: Float get() = ratioWidth.toFloat() / ratioHeight.toFloat()

    /**
     * Virtual reference artboard coordinate size (resolution-independent canvas base: 2000 units on dominant axis)
     */
    fun getVirtualDimensions(): Pair<Float, Float> {
        val base = 2000f
        return when {
            ratioWidth >= ratioHeight -> Pair(base, base * (ratioHeight.toFloat() / ratioWidth.toFloat()))
            else -> Pair(base * (ratioWidth.toFloat() / ratioHeight.toFloat()), base)
        }
    }

    fun getDefaultPixelSize(): Pair<Int, Int> {
        return when (this) {
            RATIO_1_1 -> 2000 to 2000
            RATIO_3_4 -> 1500 to 2000
            RATIO_4_3 -> 2000 to 1500
            RATIO_16_9 -> 1920 to 1080
            RATIO_9_16 -> 1080 to 1920
        }
    }

    /**
     * Compute export pixel dimensions based on chosen resolution tier.
     * 4K uses ~3840px on dominant axis, 8K uses ~7680px on dominant axis!
     */
    fun getExportDimensions(resolution: ExportResolution): Pair<Int, Int> {
        if (resolution == ExportResolution.ORIGINAL) {
            return getDefaultPixelSize()
        }
        val dominantPixel = when (resolution) {
            ExportResolution.ORIGINAL -> 2000
            ExportResolution.STANDARD -> 1920
            ExportResolution.FOUR_K -> 3840
            ExportResolution.EIGHT_K -> 7680
        }

        return if (ratioWidth >= ratioHeight) {
            val h = (dominantPixel.toFloat() * (ratioHeight.toFloat() / ratioWidth.toFloat())).toInt()
            Pair(dominantPixel, h)
        } else {
            val w = (dominantPixel.toFloat() * (ratioWidth.toFloat() / ratioHeight.toFloat())).toInt()
            Pair(w, dominantPixel)
        }
    }
}

data class CanvasSize(
    val widthPx: Int = DEFAULT_WIDTH,
    val heightPx: Int = DEFAULT_HEIGHT,
    val isCustom: Boolean = false
) {
    val label: String
        get() = "${widthPx}×${heightPx}"

    val floatRatio: Float
        get() = widthPx.toFloat().coerceAtLeast(1f) / heightPx.toFloat().coerceAtLeast(1f)

    fun getVirtualDimensions(): Pair<Float, Float> {
        val base = 2000f
        return if (widthPx >= heightPx) {
            Pair(base, base * (heightPx.toFloat().coerceAtLeast(1f) / widthPx.toFloat().coerceAtLeast(1f)))
        } else {
            Pair(base * (widthPx.toFloat().coerceAtLeast(1f) / heightPx.toFloat().coerceAtLeast(1f)), base)
        }
    }

    fun getExportDimensions(resolution: ExportResolution): Pair<Int, Int> {
        val safeW = widthPx.coerceIn(100, 8192)
        val safeH = heightPx.coerceIn(100, 8192)
        if (resolution == ExportResolution.ORIGINAL) {
            return Pair(safeW, safeH)
        }
        val dominantPixel = when (resolution) {
            ExportResolution.ORIGINAL -> maxOf(safeW, safeH)
            ExportResolution.STANDARD -> 1920
            ExportResolution.FOUR_K -> 3840
            ExportResolution.EIGHT_K -> 7680
        }
        return if (safeW >= safeH) {
            val h = (dominantPixel.toFloat() * (safeH.toFloat() / safeW.toFloat())).toInt().coerceAtLeast(1)
            Pair(dominantPixel, h)
        } else {
            val w = (dominantPixel.toFloat() * (safeW.toFloat() / safeH.toFloat())).toInt().coerceAtLeast(1)
            Pair(w, dominantPixel)
        }
    }

    companion object {
        const val DEFAULT_WIDTH = 3840
        const val DEFAULT_HEIGHT = 2160

        val DEFAULT = CanvasSize(
            widthPx = DEFAULT_WIDTH,
            heightPx = DEFAULT_HEIGHT,
            isCustom = false
        )

        fun fromAspectRatio(ratio: AspectRatio): CanvasSize {
            val (w, h) = ratio.getDefaultPixelSize()
            return CanvasSize(widthPx = w, heightPx = h, isCustom = false)
        }
    }
}

enum class BrushType(val title: String, val description: String) {
    PAINT_BRUSH("Paint Brush", "Smooth, solid paint brush with clean crisp edges"),
    INK_PEN("Ink Pen", "Organic hand-inked fineliner nib for crisp outlines"),
    CHARCOAL("Charcoal", "Dry compressed charcoal grain on textured paper"),
    MARKER("Marker", "Alcohol felt-tip marker with subtle chisel streaks"),
    FILL_BRUSH("Fill Color", "Color smoothly underneath or above drawn elements"),
    PENCIL("Pencil", "2B graphite wood pencil with textured paper tooth"),
    CALLIGRAPHY("Calligraphy", "Oblique 45° chiseled nib for expressive lettering"),
    NEON("Neon Glow", "Vivid radiant light beam with outer glow"),
    HIGHLIGHTER("Highlighter", "Translucent broad marker for layering"),
    AIRBRUSH("Airbrush", "Soft atomized spray particle mist"),
    ERASER("Eraser", "Precision eraser to clean up strokes"),
    PATTERN_LOVE("Love", "Hand-stamped hearts trail along your stroke"),
    PATTERN_SPACE("Space", "Cosmic planets, stars, and stardust trail"),
    PATTERN_BUBBLE("Bubble", "Glossy soap bubbles with specular highlights"),
    PATTERN_SPARKLE("Sparkle", "Radiant four-point star sparkles"),
    PATTERN_FLOWER("Flower", "Delicate five-petal blossoms along your path"),
    PATTERN_LEAF("Leaf", "Botanical leaves growing along a flowing vine");

    val isStampPattern: Boolean
        get() = this == PATTERN_LOVE ||
            this == PATTERN_SPACE ||
            this == PATTERN_BUBBLE ||
            this == PATTERN_SPARKLE ||
            this == PATTERN_FLOWER ||
            this == PATTERN_LEAF

    val supportsAutoSmooth: Boolean
        get() = this != FILL_BRUSH && this != ERASER

    val supportsShapeAutoSmooth: Boolean
        get() = this != FILL_BRUSH && this != ERASER && this != AIRBRUSH && !isStampPattern
}

enum class FillBrushPlacement(val label: String, val description: String) {
    BEHIND("Under Elements", "Colors underneath drawn elements"),
    ABOVE("Over Elements", "Colors on top of drawn elements")
}

enum class StrokeSmoothing(val label: String, val description: String, val weight: Float) {
    RAW("Raw", "Direct responsive touch line", 0f),
    SMOOTH("Streamline", "Smooth curves with instant response", 0.35f),
    STEADY("Super Steady", "Highest curve stabilization", 0.72f)
}

data class PaintPoint(
    val x: Float,
    val y: Float,
    val pressure: Float = 1f,
    val timestamp: Long = System.currentTimeMillis()
)

data class PaintGradient(
    val colors: List<Color>,
    val angleDeg: Float = 45f,
    val isRadial: Boolean = false
) {
    /**
     * Generates silky multi-stop colors via smoothstep perceptual HSL interpolation so midtones
     * stay vibrant and banding-free across large strokes, text, and high-res exports.
     */
    fun smoothColors(subdivisionsPerSegment: Int = 6): List<Color> {
        if (colors.isEmpty()) return listOf(Color.Black, Color.White)
        if (colors.size == 1) return listOf(colors[0], colors[0])

        val steps = subdivisionsPerSegment.coerceIn(2, 12)
        val out = ArrayList<Color>((colors.size - 1) * steps + 1)

        for (i in 0 until colors.lastIndex) {
            val c0 = colors[i]
            val c1 = colors[i + 1]
            val hsl0 = ColorShadeGenerator.rgbToHsl(c0.red, c0.green, c0.blue)
            val hsl1 = ColorShadeGenerator.rgbToHsl(c1.red, c1.green, c1.blue)

            val h0 = hsl0[0]
            val h1 = hsl1[0]
            val s0 = hsl0[1]
            val s1 = hsl1[1]
            val l0 = hsl0[2]
            val l1 = hsl1[2]

            val useChrom0 = s0 >= 0.06f
            val useChrom1 = s1 >= 0.06f

            val segmentCount = if (i == colors.lastIndex - 1) steps else steps - 1
            for (step in 0..segmentCount) {
                val rawT = step.toFloat() / steps.toFloat()
                // Cubic smoothstep + cosine blend gives ultra-soft transitions at stop boundaries
                val t = rawT * rawT * (3f - 2f * rawT)

                val blended = if (useChrom0 && useChrom1) {
                    var deltaH = h1 - h0
                    if (deltaH > 180f) deltaH -= 360f
                    if (deltaH < -180f) deltaH += 360f
                    val h = ((h0 + deltaH * t) % 360f + 360f) % 360f
                    val s = s0 + (s1 - s0) * t
                    val l = l0 + (l1 - l0) * t
                    val a = c0.alpha + (c1.alpha - c0.alpha) * t
                    ColorShadeGenerator.hslToColor(h, s, l, a)
                } else {
                    val effectiveHue = when {
                        useChrom0 -> h0
                        useChrom1 -> h1
                        else -> 0f
                    }
                    if (useChrom0 || useChrom1) {
                        val s = s0 + (s1 - s0) * t
                        val l = l0 + (l1 - l0) * t
                        val a = c0.alpha + (c1.alpha - c0.alpha) * t
                        ColorShadeGenerator.hslToColor(effectiveHue, s, l, a)
                    } else {
                        Color(
                            red = c0.red + (c1.red - c0.red) * t,
                            green = c0.green + (c1.green - c0.green) * t,
                            blue = c0.blue + (c1.blue - c0.blue) * t,
                            alpha = c0.alpha + (c1.alpha - c0.alpha) * t
                        )
                    }
                }
                out.add(blended)
            }
        }
        return out
    }

    companion object {
        val PRESETS: List<Pair<String, PaintGradient>> = listOf(
            "Sunset" to PaintGradient(listOf(Color(0xFFFF4E50), Color(0xFFF97316), Color(0xFFFACC15)), 45f),
            "Ocean" to PaintGradient(listOf(Color(0xFF2563EB), Color(0xFF06B6D4), Color(0xFF67E8F9)), 45f),
            "Berry" to PaintGradient(listOf(Color(0xFF7C3AED), Color(0xFFEC4899), Color(0xFFFB7185)), 45f),
            "Emerald" to PaintGradient(listOf(Color(0xFF059669), Color(0xFF10B981), Color(0xFFA7F3D0)), 45f),
            "Aurora" to PaintGradient(listOf(Color(0xFF4F46E5), Color(0xFF9333EA), Color(0xFF06B6D4)), 135f),
            "Gold Silk" to PaintGradient(listOf(Color(0xFFB45309), Color(0xFFF59E0B), Color(0xFFFEF08A)), 45f),
            "Rose" to PaintGradient(listOf(Color(0xFF9F1239), Color(0xFFE11D48), Color(0xFFFDA4AF)), 90f),
            "Radial Sun" to PaintGradient(listOf(Color(0xFFFEF08A), Color(0xFFF97316), Color(0xFF9333EA)), 0f, isRadial = true)
        )
    }
}

enum class ShadowDirection(val label: String, val shortLabel: String, val dxSign: Float, val dySign: Float) {
    ALL_AROUND("All Sides", "All", 0f, 0f),
    TOP("Top", "↑ Top", 0f, -1f),
    TOP_RIGHT("Top Right", "↗ TR", 0.707f, -0.707f),
    RIGHT("Right", "→ Right", 1f, 0f),
    BOTTOM_RIGHT("Bottom Right", "↘ BR", 0.707f, 0.707f),
    BOTTOM("Bottom", "↓ Bottom", 0f, 1f),
    BOTTOM_LEFT("Bottom Left", "↙ BL", -0.707f, 0.707f),
    LEFT("Left", "← Left", -1f, 0f),
    TOP_LEFT("Top Left", "↖ TL", -0.707f, -0.707f)
}

data class ElementShadow(
    val enabled: Boolean = true,
    val color: Color = Color.Black,
    val opacity: Float = 0.65f,
    val blurRadius: Float = 24f,
    val distance: Float = 20f,
    val direction: ShadowDirection = ShadowDirection.ALL_AROUND,
    val isInner: Boolean = false
) {
    fun getOffsets(): Pair<Float, Float> {
        return if (direction == ShadowDirection.ALL_AROUND) {
            0f to 0f
        } else {
            (direction.dxSign * distance) to (direction.dySign * distance)
        }
    }
}

data class PaintStroke(
    val id: String = java.util.UUID.randomUUID().toString(),
    val brushType: BrushType,
    val color: Color,
    val strokeWidth: Float, // In virtual canvas units
    val alpha: Float = 1f,
    val points: List<PaintPoint>,
    val drawBehind: Boolean = false,
    val shadow: ElementShadow? = null,
    val startWidthScale: Float = 1f, // 0.08f (thin) .. 2.2f (thick)
    val endWidthScale: Float = 1f,   // 0.08f (thin) .. 2.2f (thick)
    val gradient: PaintGradient? = null
) {
    val hasVariableTaper: Boolean
        get() = kotlin.math.abs(startWidthScale - 1f) > 0.02f || kotlin.math.abs(endWidthScale - 1f) > 0.02f
}

data class TextElement(
    val id: String = java.util.UUID.randomUUID().toString(),
    val text: String,
    val x: Float, // Normalized or virtual canvas units
    val y: Float,
    val fontSize: Float = 48f,
    val color: Color = Color.White,
    val backgroundColor: Color? = null,
    val isBold: Boolean = false,
    val isItalic: Boolean = false,
    val rotation: Float = 0f,
    val shadow: ElementShadow? = null,
    val scaleX: Float = 1f,
    val scaleY: Float = 1f,
    val skewX: Float = 0f,
    val gradient: PaintGradient? = null
)

data class ReferenceLayer(
    val uri: Uri? = null,
    val bitmap: Bitmap? = null,
    val opacity: Float = 0.45f,
    val isLocked: Boolean = true,
    val isVisible: Boolean = true,
    val includeInExport: Boolean = false,
    val offsetX: Float = 0f,
    val offsetY: Float = 0f,
    val scale: Float = 1f
)

data class ArtboardBackground(
    val isTransparent: Boolean,
    val color: Color,
    val name: String
) {
    companion object {
        val TRANSPARENT = ArtboardBackground(true, Color.Transparent, "Transparent Grid")
        val WHITE = ArtboardBackground(false, CanvasWhite, "Pure White")
        val DARK_CHARCOAL = ArtboardBackground(false, CanvasDarkCharcoal, "Dark Charcoal")
        val WARM_CREAM = ArtboardBackground(false, CanvasWarmCream, "Warm Cream")
        val MIDNIGHT_NAVY = ArtboardBackground(false, CanvasMidnightNavy, "Midnight Navy")
        val SOFT_LILAC = ArtboardBackground(false, CanvasSoftLilac, "Soft Lilac")
        val FOREST_MIST = ArtboardBackground(false, CanvasForestMist, "Forest Mist")

        val PRESETS = listOf(
            TRANSPARENT,
            WHITE,
            DARK_CHARCOAL,
            WARM_CREAM,
            MIDNIGHT_NAVY,
            SOFT_LILAC,
            FOREST_MIST
        )
    }
}

enum class ExportFormat(val extension: String, val mimeType: String, val label: String) {
    PNG("png", "image/png", "PNG"),
    JPEG("jpg", "image/jpeg", "JPEG"),
    SVG("svg", "image/svg+xml", "SVG"),
    ALL_ZIP("zip", "application/zip", "All ZIP")
}

enum class ExportResolution(val label: String, val shortLabel: String, val description: String) {
    ORIGINAL("Original Size", "Original", "Exact manual / canvas size"),
    STANDARD("Standard HD", "HD", "1080p equivalent for fast sharing"),
    FOUR_K("4K Ultra HD", "4K", "3840px for crisp prints and UHD screens"),
    EIGHT_K("8K Extreme HD", "8K", "7680px master quality for large-format display")
}

enum class ExportColorMode(val label: String, val shortLabel: String) {
    SRGB("sRGB (Standard)", "sRGB"),
    RGB("RGB (Wide Color)", "RGB")
}

enum class ExportBackgroundMode(val label: String) {
    ARTBOARD_COLOR("Artboard Background Color"),
    TRANSPARENT("Transparent Background (Alpha PNG)")
}

data class ExportConfig(
    val format: ExportFormat = ExportFormat.PNG,
    val resolution: ExportResolution = ExportResolution.ORIGINAL,
    val backgroundMode: ExportBackgroundMode = ExportBackgroundMode.TRANSPARENT, // Default to transparent PNG!
    val includeReferenceLayer: Boolean = false, // By default, reference image is EXCLUDED from export!
    val colorMode: ExportColorMode = ExportColorMode.SRGB,
    val dpi: Int = 300,
    val compressToZip: Boolean = false
)

/**
 * Pure-Kotlin color shade & tint generator (zero Android framework dependency).
 * Generates a curated horizontal tonal palette derived directly from the active hue/color.
 */
object ColorShadeGenerator {

    fun rgbToHsl(r: Float, g: Float, b: Float): FloatArray {
        val rf = r.coerceIn(0f, 1f)
        val gf = g.coerceIn(0f, 1f)
        val bf = b.coerceIn(0f, 1f)
        val max = maxOf(rf, gf, bf)
        val min = minOf(rf, gf, bf)
        val delta = max - min
        val l = (max + min) * 0.5f

        var h = 0f
        val s = if (delta < 0.0001f) {
            0f
        } else {
            val denom = 1f - kotlin.math.abs(2f * l - 1f)
            val sat = if (denom > 0.0001f) (delta / denom).coerceIn(0f, 1f) else 0f
            h = when (max) {
                rf -> 60f * (((gf - bf) / delta) % 6f)
                gf -> 60f * (((bf - rf) / delta) + 2f)
                else -> 60f * (((rf - gf) / delta) + 4f)
            }
            if (h < 0f) h += 360f
            sat
        }
        return floatArrayOf(h, s, l)
    }

    fun hslToColor(hue: Float, sat: Float, light: Float, alpha: Float = 1f): Color {
        val h = ((hue % 360f) + 360f) % 360f
        val s = sat.coerceIn(0f, 1f)
        val l = light.coerceIn(0f, 1f)

        val c = (1f - kotlin.math.abs(2f * l - 1f)) * s
        val x = c * (1f - kotlin.math.abs((h / 60f) % 2f - 1f))
        val m = l - c * 0.5f

        val (r1, g1, b1) = when {
            h < 60f -> Triple(c, x, 0f)
            h < 120f -> Triple(x, c, 0f)
            h < 180f -> Triple(0f, c, x)
            h < 240f -> Triple(0f, x, c)
            h < 300f -> Triple(x, 0f, c)
            else -> Triple(c, 0f, x)
        }
        return Color(
            red = (r1 + m).coerceIn(0f, 1f),
            green = (g1 + m).coerceIn(0f, 1f),
            blue = (b1 + m).coerceIn(0f, 1f),
            alpha = alpha.coerceIn(0f, 1f)
        )
    }

    fun colorsClose(a: Color, b: Color, tolerance: Float = 0.025f): Boolean {
        return kotlin.math.abs(a.red - b.red) <= tolerance &&
            kotlin.math.abs(a.green - b.green) <= tolerance &&
            kotlin.math.abs(a.blue - b.blue) <= tolerance
    }

    /**
     * Generates tonal shades of [baseColor] ordered from deep dark shade to soft light tint.
     * Neutral colors (Black, White, Grays) yield a balanced dark-to-light monochrome tonal ramp.
     */
    fun generateShades(baseColor: Color, count: Int = 9): List<Color> {
        val safeCount = count.coerceIn(3, 12)
        val hsl = rgbToHsl(baseColor.red, baseColor.green, baseColor.blue)
        val hue = hsl[0]
        val baseS = hsl[1]

        // Neutral grayscale (darkest first -> lightest last)
        if (baseS < 0.08f) {
            val neutralLightness = floatArrayOf(0.0f, 0.13f, 0.25f, 0.37f, 0.50f, 0.63f, 0.76f, 0.88f, 1.0f)
            return List(safeCount) { i ->
                val idx = ((i.toFloat() / (safeCount - 1)) * (neutralLightness.size - 1)).toInt()
                    .coerceIn(0, neutralLightness.lastIndex)
                val lum = neutralLightness[idx]
                Color(lum, lum, lum, 1f)
            }
        }

        // Chromatic tonal ramp of the exact chosen hue (deep dark first -> light tint last)
        val lightStops = floatArrayOf(0.12f, 0.21f, 0.31f, 0.41f, 0.50f, 0.59f, 0.70f, 0.81f, 0.91f)
        val satScales = floatArrayOf(0.84f, 0.90f, 0.95f, 1.00f, 1.06f, 1.00f, 0.96f, 0.88f, 0.76f)
        return List(safeCount) { i ->
            val pos = (i.toFloat() / (safeCount - 1)) * (lightStops.size - 1)
            val idx = pos.toInt().coerceIn(0, lightStops.lastIndex)
            val l = lightStops[idx]
            val s = (baseS * satScales[idx]).coerceIn(0.28f, 1f)
            hslToColor(hue, s, l)
        }
    }
}

