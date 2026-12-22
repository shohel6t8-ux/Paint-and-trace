package com.example.ui.components

import android.graphics.BlurMaskFilter
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RectF
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.OpenWith
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.model.ArtboardBackground
import com.example.model.AspectRatio
import com.example.model.BrushCanvasRenderer
import com.example.model.BrushRenderCache
import com.example.model.BrushType
import com.example.model.CanvasClipUtils
import com.example.model.CanvasSize
import com.example.model.FillBrushPlacement
import com.example.model.PaintGradient
import com.example.model.PaintPoint
import com.example.model.PaintStroke
import com.example.model.ReferenceLayer
import com.example.model.ShadowDirection
import com.example.model.ShapeSuggestion
import com.example.model.StrokeSmoother
import com.example.model.StrokeSmoothing
import com.example.model.StrokeTrimUtils
import com.example.model.TextElement
import com.example.ui.theme.StudioAccentLime
import com.example.ui.theme.StudioBorder
import com.example.ui.theme.StudioPrimary
import com.example.ui.theme.StudioSecondary
import com.example.ui.theme.StudioSurface
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random

private enum class CanvasDragMode {
    NONE,
    DRAW,
    MARQUEE,
    MOVE_SELECTED_ELEMENTS,
    FREE_TRANSFORM_RESIZE,
    FREE_TRANSFORM_ROTATE,
    MOVE_REFERENCE,
    TRIM_TAP
}

private enum class TransformHandleType {
    TOP_LEFT,
    TOP_MID,
    TOP_RIGHT,
    RIGHT_MID,
    BOTTOM_RIGHT,
    BOTTOM_MID,
    BOTTOM_LEFT,
    LEFT_MID,
    ROTATE
}

@Composable
fun CanvasView(
    modifier: Modifier = Modifier,
    aspectRatio: AspectRatio,
    canvasSize: CanvasSize = CanvasSize.fromAspectRatio(aspectRatio),
    artboardBackground: ArtboardBackground,
    referenceLayer: ReferenceLayer? = null,
    strokes: List<PaintStroke>,
    currentBrush: BrushType,
    fillBrushPlacement: FillBrushPlacement = FillBrushPlacement.BEHIND,
    currentColor: Color,
    currentGradient: PaintGradient? = null,
    strokeWidth: Float,
    strokeAlpha: Float,
    strokeSmoothing: StrokeSmoothing = StrokeSmoothing.SMOOTH,
    textElements: List<TextElement>,
    selectedTextIds: Set<String> = emptySet(),
    isSelectMode: Boolean = false,
    isMultiSelectActive: Boolean = false,
    isTransformMode: Boolean = false,
    isTrimMode: Boolean = false,
    isCanvasZoomMode: Boolean = false,
    isCanvasLocked: Boolean = false,
    selectedStrokeIds: Set<String> = emptySet(),
    pendingShapeSuggestion: ShapeSuggestion? = null,
    selectionMarquee: Pair<PaintPoint, PaintPoint>? = null,
    canvasZoom: Float = 1f,
    canvasPanX: Float = 0f,
    canvasPanY: Float = 0f,
    onCanvasTransform: (zoom: Float, panX: Float, panY: Float) -> Unit = { _, _, _ -> },
    onUpdateReferenceTransform: (offsetX: Float, offsetY: Float, scale: Float) -> Unit = { _, _, _ -> },
    onLockReference: () -> Unit = {},
    onOpenReferenceSheet: () -> Unit = {},
    onCommitStroke: (PaintStroke) -> Unit = {},
    onBeginDrawStroke: () -> Unit = {},
    onLongPressAt: (Float, Float) -> Boolean = { _, _ -> false },
    onTapWhileSelected: (Float, Float) -> Boolean = { _, _ -> false },
    onTrimAt: (Float, Float) -> Boolean = { _, _ -> false },
    onMoveSelectedElements: (dx: Float, dy: Float) -> Unit = { _, _ -> },
    onFreeTransformLive: (
        baseStrokes: List<PaintStroke>,
        baseTexts: List<TextElement>,
        pivotX: Float,
        pivotY: Float,
        scaleX: Float,
        scaleY: Float,
        rotationDegrees: Float
    ) -> Unit = { _, _, _, _, _, _, _ -> },
    onCommitElementsTransform: (beforeStrokes: List<PaintStroke>, beforeTexts: List<TextElement>) -> Unit = { _, _ -> },
    onClearSelection: () -> Unit = {},
    onTouchStart: (Float, Float) -> Unit = { _, _ -> },
    onTouchMove: (Float, Float) -> Unit = { _, _ -> },
    onTouchEnd: () -> Unit = {},
    onSelectText: (id: String?, addToSelection: Boolean) -> Unit = { _, _ -> },
    onMoveText: (id: String, x: Float, y: Float) -> Unit = { _, _, _ -> },
    onCommitTextMove: (id: String, oldX: Float, oldY: Float) -> Unit = { _, _, _ -> }
) {
    val density = LocalDensity.current
    val haptic = LocalHapticFeedback.current
    val gestureScope = rememberCoroutineScope()

    // Local real-time stroke points & multi-segment inside clips for zero-latency outside-to-inside drawing
    val localActivePoints = remember { mutableStateListOf<PaintPoint>() }
    val completedActiveSegments = remember { mutableStateListOf<List<PaintPoint>>() }
    var livePointerTip by remember { mutableStateOf<PaintPoint?>(null) }
    var multiTouchActive by remember { mutableStateOf(false) }

    // High-speed render cache for textured bristles, grains, calligraphy outlines, and stamps
    val renderCache = remember { BrushRenderCache() }

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .clip(RoundedCornerShape(4.dp))
            .testTag("paint_artboard_container"),
        contentAlignment = Alignment.Center
    ) {
        val containerWidth = constraints.maxWidth.toFloat()
        val containerHeight = constraints.maxHeight.toFloat()

        if (containerWidth <= 0 || containerHeight <= 0) return@BoxWithConstraints

        val maxAvailableW = containerWidth - with(density) { 28.dp.toPx() }
        val maxAvailableH = containerHeight - with(density) { 28.dp.toPx() }

        val targetRatio = canvasSize.floatRatio
        var artboardDisplayW = maxAvailableW
        var artboardDisplayH = artboardDisplayW / targetRatio

        if (artboardDisplayH > maxAvailableH) {
            artboardDisplayH = maxAvailableH
            artboardDisplayW = artboardDisplayH * targetRatio
        }

        val artboardWidthDp = with(density) { artboardDisplayW.toDp() }
        val artboardHeightDp = with(density) { artboardDisplayH.toDp() }

        val (virtualW, virtualH) = canvasSize.getVirtualDimensions()
        val scale = artboardDisplayW / virtualW
        val effectiveScale = scale * canvasZoom
        val originX = containerWidth / 2f + canvasPanX - (artboardDisplayW * canvasZoom) / 2f
        val originY = containerHeight / 2f + canvasPanY - (artboardDisplayH * canvasZoom) / 2f

        // Updated state holders for multi-touch & gesture detectors
        val latestZoom by rememberUpdatedState(canvasZoom)
        val latestPanX by rememberUpdatedState(canvasPanX)
        val latestPanY by rememberUpdatedState(canvasPanY)
        val latestRefLayer by rememberUpdatedState(referenceLayer)
        val latestScale by rememberUpdatedState(scale)
        val latestEffScale by rememberUpdatedState(effectiveScale)
        val latestOriginX by rememberUpdatedState(originX)
        val latestOriginY by rememberUpdatedState(originY)
        val latestCanvasZoomMode by rememberUpdatedState(isCanvasZoomMode)
        val latestCanvasLocked by rememberUpdatedState(isCanvasLocked)

        // Viewport-level Zoom/Pan handler:
        // - 2-finger pinch always zooms & pans (Reference Layer if unlocked, otherwise Canvas)
        // - In Zoom Mode (isCanvasZoomMode = true): 1-finger drag pans canvas without painting!
        Box(
            modifier = Modifier
                .fillMaxSize()
                .clipToBounds()
                .pointerInput(Unit) {
                    awaitEachGesture {
                        var isTwoFingerGesture = false
                        while (true) {
                            val event = awaitPointerEvent(PointerEventPass.Initial)
                            val pressedCount = event.changes.count { it.pressed }

                            if (pressedCount >= 2) {
                                if (!isTwoFingerGesture) {
                                    isTwoFingerGesture = true
                                    multiTouchActive = true
                                    localActivePoints.clear()
                                    completedActiveSegments.clear()
                                    livePointerTip = null
                                }
                                val zoomChange = event.calculateZoom()
                                val panChange = event.calculatePan()
                                val ref = latestRefLayer

                                if (ref != null && !ref.isLocked && ref.isVisible) {
                                    val newRefScale = (ref.scale * zoomChange).coerceIn(0.25f, 5.0f)
                                    val s = latestScale * latestZoom
                                    val dx = if (s > 0f) panChange.x / s else 0f
                                    val dy = if (s > 0f) panChange.y / s else 0f
                                    onUpdateReferenceTransform(ref.offsetX + dx, ref.offsetY + dy, newRefScale)
                                } else if (!latestCanvasLocked) {
                                    val centroid = event.calculateCentroid(useCurrent = false)
                                    val oldZoom = latestZoom
                                    val newZoom = (oldZoom * zoomChange).coerceIn(0.5f, 6.0f)
                                    val zoomRatio = if (oldZoom > 0f) newZoom / oldZoom else 1f
                                    val dxC = if (centroid != Offset.Unspecified) centroid.x - containerWidth / 2f else 0f
                                    val dyC = if (centroid != Offset.Unspecified) centroid.y - containerHeight / 2f else 0f
                                    val newPanX = latestPanX * zoomRatio + dxC * (1f - zoomRatio) + panChange.x
                                    val newPanY = latestPanY * zoomRatio + dyC * (1f - zoomRatio) + panChange.y
                                    onCanvasTransform(newZoom, newPanX, newPanY)
                                }
                                event.changes.forEach { it.consume() }
                            } else if (pressedCount == 1 && latestCanvasZoomMode && !latestCanvasLocked) {
                                localActivePoints.clear()
                                completedActiveSegments.clear()
                                livePointerTip = null
                                val panChange = event.calculatePan()
                                val ref = latestRefLayer
                                if (panChange != Offset.Zero) {
                                    if (ref != null && !ref.isLocked && ref.isVisible) {
                                        val s = latestScale * latestZoom
                                        val dx = if (s > 0f) panChange.x / s else 0f
                                        val dy = if (s > 0f) panChange.y / s else 0f
                                        onUpdateReferenceTransform(ref.offsetX + dx, ref.offsetY + dy, ref.scale)
                                    } else {
                                        onCanvasTransform(
                                            latestZoom,
                                            latestPanX + panChange.x,
                                            latestPanY + panChange.y
                                        )
                                    }
                                    event.changes.forEach { it.consume() }
                                }
                            } else if (pressedCount == 0) {
                                if (isTwoFingerGesture) {
                                    multiTouchActive = false
                                }
                                break
                            }
                        }
                    }
                }
        ) {
            // Native-resolution Zoomable & Pannable Artboard Backdrop + Reference Layer (crisp vector lines at 50%-600%)
            val isAdjustingRef = referenceLayer != null && !referenceLayer.isLocked && referenceLayer.isVisible

            Box(
                modifier = Modifier
                    .layout { measurable, _ ->
                        val w = (artboardDisplayW * canvasZoom).roundToInt().coerceAtLeast(1)
                        val h = (artboardDisplayH * canvasZoom).roundToInt().coerceAtLeast(1)
                        val placeable = measurable.measure(Constraints.fixed(w, h))
                        layout(0, 0) {
                            placeable.place(originX.roundToInt(), originY.roundToInt())
                        }
                    }
                    .shadow(16.dp, RoundedCornerShape(8.dp))
                    .border(
                        width = if (isSelectMode || isAdjustingRef || isCanvasZoomMode) 2.dp else 1.5.dp,
                        color = when {
                            isAdjustingRef -> StudioAccentLime
                            isCanvasZoomMode -> Color(0xFFF59E0B)
                            isSelectMode -> StudioSecondary
                            else -> StudioBorder
                        },
                        shape = RoundedCornerShape(8.dp)
                    )
                    .clip(RoundedCornerShape(8.dp))
                    .testTag("artboard_surface")
            ) {
                // 1. Background Layer (Checkerboard or solid)
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .drawBehind {
                            if (artboardBackground.isTransparent) {
                                val checkSize = 24.dp.toPx() * canvasZoom
                                val cols = (size.width / checkSize).toInt() + 1
                                val rows = (size.height / checkSize).toInt() + 1
                                for (r in 0 until rows) {
                                    for (c in 0 until cols) {
                                        val isEven = (r + c) % 2 == 0
                                        drawRect(
                                            color = if (isEven) Color(0xFF2B2D42) else Color(0xFF1E202F),
                                            topLeft = Offset(c * checkSize, r * checkSize),
                                            size = Size(checkSize, checkSize)
                                        )
                                    }
                                }
                            } else {
                                drawRect(color = artboardBackground.color)
                            }
                        }
                )
            }

                // 3. Foreground Drawing, Long-Press, Multi-Select & Free Transform Canvas
                val latestIsSelectMode by rememberUpdatedState(isSelectMode)
                val latestIsMultiSelectActive by rememberUpdatedState(isMultiSelectActive)
                val latestTransformMode by rememberUpdatedState(isTransformMode)
                val latestTrimMode by rememberUpdatedState(isTrimMode)
                val latestSelectedStrokeIds by rememberUpdatedState(selectedStrokeIds)
                val latestSelectedTextIds by rememberUpdatedState(selectedTextIds)
                val latestStrokes by rememberUpdatedState(strokes)
                val latestTextElements by rememberUpdatedState(textElements)
                val latestBrush by rememberUpdatedState(currentBrush)
                val latestFillPlacement by rememberUpdatedState(fillBrushPlacement)
                val latestColor by rememberUpdatedState(currentColor)
                val latestGradient by rememberUpdatedState(currentGradient)
                val latestStrokeWidth by rememberUpdatedState(strokeWidth)
                val latestStrokeAlpha by rememberUpdatedState(strokeAlpha)
                val latestSmoothing by rememberUpdatedState(strokeSmoothing)

                androidx.compose.foundation.Canvas(
                    modifier = Modifier
                        .fillMaxSize()
                        .pointerInput(canvasSize, virtualW, virtualH) {
                            val handleHitPx = with(density) { 26.dp.toPx() }
                            val rotateStemPx = with(density) { 38.dp.toPx() }
                            awaitEachGesture {
                                val down = awaitFirstDown(requireUnconsumed = false)
                                if (multiTouchActive || latestCanvasZoomMode) {
                                    localActivePoints.clear()
                                    completedActiveSegments.clear()
                                    livePointerTip = null
                                    return@awaitEachGesture
                                }

                                val rawStartVx = (down.position.x - latestOriginX) / latestEffScale
                                val rawStartVy = (down.position.y - latestOriginY) / latestEffScale
                                val startVx = rawStartVx.coerceIn(0f, virtualW)
                                val startVy = rawStartVy.coerceIn(0f, virtualH)
                                val ref = latestRefLayer
                                val selIds = latestSelectedStrokeIds
                                val selTextIds = latestSelectedTextIds
                                val hasAnySelection = selIds.isNotEmpty() || selTextIds.isNotEmpty()

                                var dragMode = CanvasDragMode.NONE
                                var beforeMoveStrokes: List<PaintStroke> = emptyList()
                                var beforeMoveTexts: List<TextElement> = emptyList()
                                var activeHandle: TransformHandleType? = null
                                var transformPivotX = 0f
                                var transformPivotY = 0f
                                var transformBaseLeft = 0f
                                var transformBaseTop = 0f
                                var transformBaseRight = 0f
                                var transformBaseBottom = 0f
                                var transformStartAngleRad = 0f
                                var prevRawDrawPt: PaintPoint? = PaintPoint(rawStartVx, rawStartVy)

                                var movedPastSlop = false
                                var cancelledForLongPress = false
                                var cancelledForMultiTouch = false
                                var waitingToClearOrDraw = false
                                var insideBoxTapCandidate = false
                                var longPressJob: Job? = null

                                if (ref != null && !ref.isLocked && ref.isVisible) {
                                    dragMode = CanvasDragMode.MOVE_REFERENCE
                                } else if (latestTrimMode && hasAnySelection) {
                                    dragMode = CanvasDragMode.TRIM_TAP
                                } else {
                                    val selectedList = if (selIds.isNotEmpty()) {
                                        latestStrokes.filter { it.id in selIds }
                                    } else emptyList()
                                    val selectedTextList = if (selTextIds.isNotEmpty()) {
                                        latestTextElements.filter { it.id in selTextIds }
                                    } else emptyList()

                                    val bounds = if (hasAnySelection) {
                                        StrokeSmoother.computeSelectionBounds(selectedList, selectedTextList)
                                    } else null

                                    val pad = 22f
                                    val handleHitV = handleHitPx / latestEffScale.coerceAtLeast(0.1f)
                                    val rotateStemV = rotateStemPx / latestEffScale.coerceAtLeast(0.1f)

                                    val hitHandle: TransformHandleType? = if (bounds != null) {
                                        val bLeft = bounds[0] - pad
                                        val bTop = bounds[1] - pad
                                        val bRight = bounds[2] + pad
                                        val bBottom = bounds[3] + pad
                                        val midX = (bLeft + bRight) / 2f
                                        val midY = (bTop + bBottom) / 2f
                                        when {
                                            latestTransformMode && hypot(startVx - midX, startVy - (bTop - rotateStemV)) <= handleHitV -> TransformHandleType.ROTATE
                                            hypot(startVx - bLeft, startVy - bTop) <= handleHitV -> TransformHandleType.TOP_LEFT
                                            hypot(startVx - bRight, startVy - bTop) <= handleHitV -> TransformHandleType.TOP_RIGHT
                                            hypot(startVx - bLeft, startVy - bBottom) <= handleHitV -> TransformHandleType.BOTTOM_LEFT
                                            hypot(startVx - bRight, startVy - bBottom) <= handleHitV -> TransformHandleType.BOTTOM_RIGHT
                                            latestTransformMode && hypot(startVx - midX, startVy - bTop) <= handleHitV -> TransformHandleType.TOP_MID
                                            latestTransformMode && hypot(startVx - midX, startVy - bBottom) <= handleHitV -> TransformHandleType.BOTTOM_MID
                                            latestTransformMode && hypot(startVx - bLeft, startVy - midY) <= handleHitV -> TransformHandleType.LEFT_MID
                                            latestTransformMode && hypot(startVx - bRight, startVy - midY) <= handleHitV -> TransformHandleType.RIGHT_MID
                                            else -> null
                                        }
                                    } else null

                                    if (hitHandle != null && bounds != null) {
                                        activeHandle = hitHandle
                                        beforeMoveStrokes = selectedList
                                        beforeMoveTexts = selectedTextList
                                        transformBaseLeft = bounds[0] - pad
                                        transformBaseTop = bounds[1] - pad
                                        transformBaseRight = bounds[2] + pad
                                        transformBaseBottom = bounds[3] + pad
                                        val cx = (transformBaseLeft + transformBaseRight) / 2f
                                        val cy = (transformBaseTop + transformBaseBottom) / 2f

                                        if (hitHandle == TransformHandleType.ROTATE) {
                                            dragMode = CanvasDragMode.FREE_TRANSFORM_ROTATE
                                            transformPivotX = cx
                                            transformPivotY = cy
                                            transformStartAngleRad = atan2(startVy - cy, startVx - cx)
                                        } else {
                                            dragMode = CanvasDragMode.FREE_TRANSFORM_RESIZE
                                            transformPivotX = when (hitHandle) {
                                                TransformHandleType.TOP_LEFT, TransformHandleType.BOTTOM_LEFT, TransformHandleType.LEFT_MID -> transformBaseRight
                                                TransformHandleType.TOP_RIGHT, TransformHandleType.BOTTOM_RIGHT, TransformHandleType.RIGHT_MID -> transformBaseLeft
                                                else -> cx
                                            }
                                            transformPivotY = when (hitHandle) {
                                                TransformHandleType.TOP_LEFT, TransformHandleType.TOP_RIGHT, TransformHandleType.TOP_MID -> transformBaseBottom
                                                TransformHandleType.BOTTOM_LEFT, TransformHandleType.BOTTOM_RIGHT, TransformHandleType.BOTTOM_MID -> transformBaseTop
                                                else -> cy
                                            }
                                        }
                                    } else if (bounds != null &&
                                        startVx in (bounds[0] - 40f)..(bounds[2] + 40f) &&
                                        startVy in (bounds[1] - 40f)..(bounds[3] + 40f)
                                    ) {
                                        dragMode = CanvasDragMode.MOVE_SELECTED_ELEMENTS
                                        beforeMoveStrokes = selectedList
                                        beforeMoveTexts = selectedTextList
                                        insideBoxTapCandidate = true
                                    } else if (latestIsSelectMode) {
                                        dragMode = CanvasDragMode.MARQUEE
                                        onTouchStart(startVx, startVy)
                                    } else if (hasAnySelection) {
                                        // Tap outside handles/box: adds hit element OR clears selection; drag draws immediately (unless multi-select locked)
                                        waitingToClearOrDraw = true
                                    } else {
                                        // Outside-to-inside aware draw: only add points while pointer is inside canvas!
                                        onBeginDrawStroke()
                                        dragMode = CanvasDragMode.DRAW
                                        localActivePoints.clear()
                                        completedActiveSegments.clear()
                                        prevRawDrawPt = PaintPoint(rawStartVx, rawStartVy)
                                        if (CanvasClipUtils.isInsideCanvas(rawStartVx, rawStartVy, virtualW, virtualH)) {
                                            val startPt = PaintPoint(rawStartVx.coerceIn(0f, virtualW), rawStartVy.coerceIn(0f, virtualH))
                                            localActivePoints.add(startPt)
                                            livePointerTip = startPt
                                        } else {
                                            livePointerTip = null
                                        }
                                    }

                                    if (dragMode == CanvasDragMode.DRAW || waitingToClearOrDraw || insideBoxTapCandidate) {
                                        longPressJob = gestureScope.launch {
                                            // Require > 1 second hold (1050ms) to select or add element
                                            delay(1050L)
                                            if (!movedPastSlop && !multiTouchActive && !cancelledForMultiTouch) {
                                                val hit = if (CanvasClipUtils.isInsideCanvas(rawStartVx, rawStartVy, virtualW, virtualH)) {
                                                    onLongPressAt(startVx, startVy)
                                                } else false
                                                if (hit) {
                                                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                                    localActivePoints.clear()
                                                    completedActiveSegments.clear()
                                                    livePointerTip = null
                                                    dragMode = CanvasDragMode.NONE
                                                    waitingToClearOrDraw = false
                                                    insideBoxTapCandidate = false
                                                    cancelledForLongPress = true
                                                }
                                            }
                                        }
                                    }
                                }

                                while (true) {
                                    val event = awaitPointerEvent(PointerEventPass.Main)
                                    val pressedCount = event.changes.count { it.pressed }

                                    if (pressedCount >= 2 || multiTouchActive) {
                                        longPressJob?.cancel()
                                        if (dragMode == CanvasDragMode.MOVE_SELECTED_ELEMENTS ||
                                            dragMode == CanvasDragMode.FREE_TRANSFORM_RESIZE ||
                                            dragMode == CanvasDragMode.FREE_TRANSFORM_ROTATE
                                        ) {
                                            onCommitElementsTransform(beforeMoveStrokes, beforeMoveTexts)
                                            beforeMoveStrokes = emptyList()
                                            beforeMoveTexts = emptyList()
                                        } else if (dragMode == CanvasDragMode.MARQUEE) {
                                            onTouchEnd()
                                        }
                                        localActivePoints.clear()
                                        completedActiveSegments.clear()
                                        livePointerTip = null
                                        dragMode = CanvasDragMode.NONE
                                        waitingToClearOrDraw = false
                                        insideBoxTapCandidate = false
                                        cancelledForMultiTouch = true
                                        if (pressedCount == 0) break
                                        continue
                                    }

                                    val change = event.changes.firstOrNull { it.id == down.id }
                                        ?: event.changes.firstOrNull()
                                        ?: break

                                    val distFromDown = hypot(
                                        change.position.x - down.position.x,
                                        change.position.y - down.position.y
                                    )
                                    if (!movedPastSlop && distFromDown > viewConfiguration.touchSlop) {
                                        movedPastSlop = true
                                        insideBoxTapCandidate = false
                                        longPressJob?.cancel()
                                    }

                                    if (!change.pressed) {
                                        longPressJob?.cancel()
                                        if (!cancelledForLongPress && !cancelledForMultiTouch) {
                                            if ((waitingToClearOrDraw || insideBoxTapCandidate) && !movedPastSlop) {
                                                onTapWhileSelected(startVx, startVy)
                                            } else {
                                                when (dragMode) {
                                                    CanvasDragMode.TRIM_TAP -> {
                                                        if (!movedPastSlop) {
                                                            val trimmed = onTrimAt(startVx, startVy)
                                                            if (trimmed) {
                                                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                                            }
                                                        }
                                                    }

                                                    CanvasDragMode.MOVE_SELECTED_ELEMENTS,
                                                    CanvasDragMode.FREE_TRANSFORM_RESIZE,
                                                    CanvasDragMode.FREE_TRANSFORM_ROTATE -> {
                                                        onCommitElementsTransform(beforeMoveStrokes, beforeMoveTexts)
                                                    }

                                                    CanvasDragMode.MARQUEE -> {
                                                        onTouchEnd()
                                                    }

                                                    CanvasDragMode.DRAW -> {
                                                        if (movedPastSlop && localActivePoints.isNotEmpty()) {
                                                            livePointerTip?.let { tip ->
                                                                val last = localActivePoints.last()
                                                                if (hypot(tip.x - last.x, tip.y - last.y) >= 1f) {
                                                                    localActivePoints.add(tip)
                                                                }
                                                            }
                                                        }
                                                        if (localActivePoints.isNotEmpty()) {
                                                            val finalSeg = if (localActivePoints.size == 1) {
                                                                val p0 = localActivePoints.first()
                                                                listOf(p0, PaintPoint(p0.x + 0.1f, p0.y + 0.1f))
                                                            } else {
                                                                localActivePoints.toList()
                                                            }
                                                            completedActiveSegments.add(finalSeg)
                                                        }
                                                        val isFillBehind = latestBrush == BrushType.FILL_BRUSH &&
                                                            latestFillPlacement == FillBrushPlacement.BEHIND
                                                        val effGradient = if (latestBrush == BrushType.ERASER) null else latestGradient
                                                        for (seg in completedActiveSegments) {
                                                            if (seg.size >= 2) {
                                                                onCommitStroke(
                                                                    PaintStroke(
                                                                        brushType = latestBrush,
                                                                        color = if (latestBrush == BrushType.ERASER) Color.White else latestColor,
                                                                        strokeWidth = latestStrokeWidth,
                                                                        alpha = latestStrokeAlpha,
                                                                        points = seg,
                                                                        drawBehind = isFillBehind,
                                                                        gradient = effGradient
                                                                    )
                                                                )
                                                            }
                                                        }
                                                    }

                                                    else -> Unit
                                                }
                                            }
                                        }
                                        localActivePoints.clear()
                                        completedActiveSegments.clear()
                                        livePointerTip = null
                                        break
                                    }

                                    if (cancelledForLongPress || cancelledForMultiTouch) {
                                        continue
                                    }

                                    if (waitingToClearOrDraw && movedPastSlop) {
                                        waitingToClearOrDraw = false
                                        if (latestIsMultiSelectActive) {
                                            dragMode = CanvasDragMode.MARQUEE
                                            onTouchStart(startVx, startVy)
                                        } else {
                                            onClearSelection()
                                            onBeginDrawStroke()
                                            dragMode = CanvasDragMode.DRAW
                                            localActivePoints.clear()
                                            completedActiveSegments.clear()
                                            prevRawDrawPt = PaintPoint(rawStartVx, rawStartVy)
                                            if (CanvasClipUtils.isInsideCanvas(rawStartVx, rawStartVy, virtualW, virtualH)) {
                                                val startPt = PaintPoint(rawStartVx.coerceIn(0f, virtualW), rawStartVy.coerceIn(0f, virtualH))
                                                localActivePoints.add(startPt)
                                                livePointerTip = startPt
                                            } else {
                                                livePointerTip = null
                                            }
                                        }
                                    }

                                    if (dragMode != CanvasDragMode.NONE) {
                                        val prevPos = change.previousPosition
                                        val dx = change.position.x - prevPos.x
                                        val dy = change.position.y - prevPos.y
                                        change.consume()

                                        when (dragMode) {
                                            CanvasDragMode.MOVE_REFERENCE -> {
                                                val curRef = latestRefLayer
                                                if (curRef != null) {
                                                    onUpdateReferenceTransform(
                                                        curRef.offsetX + dx / latestEffScale,
                                                        curRef.offsetY + dy / latestEffScale,
                                                        curRef.scale
                                                    )
                                                }
                                            }

                                            CanvasDragMode.MOVE_SELECTED_ELEMENTS -> {
                                                onMoveSelectedElements(dx / latestEffScale, dy / latestEffScale)
                                            }

                                            CanvasDragMode.FREE_TRANSFORM_RESIZE -> {
                                                val curVx = (change.position.x - latestOriginX) / latestEffScale
                                                val curVy = (change.position.y - latestOriginY) / latestEffScale
                                                val baseW = (transformBaseRight - transformBaseLeft).coerceAtLeast(30f)
                                                val baseH = (transformBaseBottom - transformBaseTop).coerceAtLeast(30f)

                                                val rawScaleX = when (activeHandle) {
                                                    TransformHandleType.TOP_LEFT, TransformHandleType.BOTTOM_LEFT, TransformHandleType.LEFT_MID ->
                                                        ((transformPivotX - curVx) / baseW).coerceIn(0.15f, 5f)
                                                    TransformHandleType.TOP_RIGHT, TransformHandleType.BOTTOM_RIGHT, TransformHandleType.RIGHT_MID ->
                                                        ((curVx - transformPivotX) / baseW).coerceIn(0.15f, 5f)
                                                    else -> 1f
                                                }
                                                val rawScaleY = when (activeHandle) {
                                                    TransformHandleType.TOP_LEFT, TransformHandleType.TOP_RIGHT, TransformHandleType.TOP_MID ->
                                                        ((transformPivotY - curVy) / baseH).coerceIn(0.15f, 5f)
                                                    TransformHandleType.BOTTOM_LEFT, TransformHandleType.BOTTOM_RIGHT, TransformHandleType.BOTTOM_MID ->
                                                        ((curVy - transformPivotY) / baseH).coerceIn(0.15f, 5f)
                                                    else -> 1f
                                                }

                                                val finalScaleX: Float
                                                val finalScaleY: Float
                                                if (!latestTransformMode) {
                                                    // Default selection: proportional actual-size scaling (choto-boro)
                                                    val uniformScale = ((rawScaleX + rawScaleY) * 0.5f).coerceIn(0.15f, 5f)
                                                    finalScaleX = uniformScale
                                                    finalScaleY = uniformScale
                                                } else {
                                                    finalScaleX = rawScaleX
                                                    finalScaleY = rawScaleY
                                                }

                                                onFreeTransformLive(
                                                    beforeMoveStrokes,
                                                    beforeMoveTexts,
                                                    transformPivotX,
                                                    transformPivotY,
                                                    finalScaleX,
                                                    finalScaleY,
                                                    0f
                                                )
                                            }

                                            CanvasDragMode.FREE_TRANSFORM_ROTATE -> {
                                                val curVx = (change.position.x - latestOriginX) / latestEffScale
                                                val curVy = (change.position.y - latestOriginY) / latestEffScale
                                                val curAngle = atan2(curVy - transformPivotY, curVx - transformPivotX)
                                                val deltaDeg = Math.toDegrees((curAngle - transformStartAngleRad).toDouble()).toFloat()
                                                onFreeTransformLive(
                                                    beforeMoveStrokes,
                                                    beforeMoveTexts,
                                                    transformPivotX,
                                                    transformPivotY,
                                                    1f,
                                                    1f,
                                                    deltaDeg
                                                )
                                            }

                                            CanvasDragMode.MARQUEE -> {
                                                val vx = ((change.position.x - latestOriginX) / latestEffScale).coerceIn(0f, virtualW)
                                                val vy = ((change.position.y - latestOriginY) / latestEffScale).coerceIn(0f, virtualH)
                                                onTouchMove(vx, vy)
                                            }

                                            CanvasDragMode.DRAW -> {
                                                val rawVx = (change.position.x - latestOriginX) / latestEffScale
                                                val rawVy = (change.position.y - latestOriginY) / latestEffScale
                                                val currRaw = PaintPoint(rawVx, rawVy)
                                                val prevRaw = prevRawDrawPt ?: currRaw
                                                prevRawDrawPt = currRaw

                                                val clipped = CanvasClipUtils.clipSegmentToCanvas(prevRaw, currRaw, virtualW, virtualH)
                                                if (clipped != null) {
                                                    val (segIn, segOut) = clipped
                                                    val prevWasInside = CanvasClipUtils.isInsideCanvas(prevRaw.x, prevRaw.y, virtualW, virtualH)
                                                    val currIsInside = CanvasClipUtils.isInsideCanvas(rawVx, rawVy, virtualW, virtualH)

                                                    if (localActivePoints.isEmpty()) {
                                                        localActivePoints.add(segIn)
                                                    } else if (!prevWasInside) {
                                                        completedActiveSegments.add(localActivePoints.toList())
                                                        localActivePoints.clear()
                                                        localActivePoints.add(segIn)
                                                    }

                                                    val liveWeight = if (!latestBrush.supportsAutoSmooth) 0f else when (latestSmoothing) {
                                                        StrokeSmoothing.RAW -> 0f
                                                        StrokeSmoothing.SMOOTH -> 0.22f
                                                        StrokeSmoothing.STEADY -> 0.45f
                                                    }
                                                    val baseStep = if (!latestBrush.supportsAutoSmooth || latestSmoothing == StrokeSmoothing.RAW) 1.8f else 3.2f
                                                    val minStep = (baseStep / latestZoom.coerceAtLeast(0.5f)).coerceIn(0.6f, 4.5f)
                                                    val last = localActivePoints.lastOrNull()

                                                    if (!currIsInside) {
                                                        if (last == null || hypot(segOut.x - last.x, segOut.y - last.y) >= 0.5f) {
                                                            localActivePoints.add(segOut)
                                                        }
                                                        if (localActivePoints.isNotEmpty()) {
                                                            completedActiveSegments.add(localActivePoints.toList())
                                                        }
                                                        localActivePoints.clear()
                                                        livePointerTip = null
                                                    } else {
                                                        livePointerTip = segOut
                                                        if (last == null || hypot(segOut.x - last.x, segOut.y - last.y) >= minStep) {
                                                            val sx = if (liveWeight > 0f && prevWasInside && last != null) {
                                                                last.x * liveWeight + segOut.x * (1f - liveWeight)
                                                            } else segOut.x
                                                            val sy = if (liveWeight > 0f && prevWasInside && last != null) {
                                                                last.y * liveWeight + segOut.y * (1f - liveWeight)
                                                            } else segOut.y
                                                            localActivePoints.add(PaintPoint(sx, sy))
                                                        }
                                                    }
                                                } else {
                                                    if (localActivePoints.isNotEmpty()) {
                                                        completedActiveSegments.add(localActivePoints.toList())
                                                        localActivePoints.clear()
                                                    }
                                                    livePointerTip = null
                                                }
                                            }

                                            CanvasDragMode.NONE, CanvasDragMode.TRIM_TAP -> Unit
                                        }
                                    }
                                }
                            }
                        }
                ) {
                    drawIntoCanvas { composeCanvas ->
                        val nativeCanvas = composeCanvas.nativeCanvas
                        val artRight = originX + artboardDisplayW * canvasZoom
                        val artBottom = originY + artboardDisplayH * canvasZoom
                        val clipRect = RectF(
                            maxOf(0f, originX),
                            maxOf(0f, originY),
                            minOf(size.width, artRight),
                            minOf(size.height, artBottom)
                        )
                        if (clipRect.width() <= 0f || clipRect.height() <= 0f) return@drawIntoCanvas

                        val outerClipSave = nativeCanvas.save()
                        nativeCanvas.clipRect(clipRect)
                        val cornerPx = 8.dp.toPx()
                        val artboardRoundClip = Path().apply {
                            addRoundRect(RectF(originX, originY, artRight, artBottom), cornerPx, cornerPx, Path.Direction.CW)
                        }
                        nativeCanvas.clipPath(artboardRoundClip)

                        // 2. Reference Tracing Photo Layer rendered in exact virtual canvas coordinates
                        // so locked image position & aspect ratio zoom/pan cleanly in lockstep with strokes
                        if (referenceLayer != null && referenceLayer.isVisible && referenceLayer.bitmap != null) {
                            nativeCanvas.save()
                            nativeCanvas.translate(originX, originY)
                            nativeCanvas.scale(effectiveScale, effectiveScale)
                            BrushCanvasRenderer.drawReferenceLayer(
                                canvas = nativeCanvas,
                                referenceLayer = referenceLayer,
                                virtualW = virtualW,
                                virtualH = virtualH
                            )
                            nativeCanvas.restore()
                        }

                        val needsLayer = strokes.any { it.brushType == BrushType.ERASER || it.drawBehind } ||
                            currentBrush == BrushType.ERASER ||
                            (currentBrush == BrushType.FILL_BRUSH && fillBrushPlacement == FillBrushPlacement.BEHIND)

                        val layerSave = if (needsLayer) {
                            nativeCanvas.saveLayer(clipRect, Paint(Paint.ANTI_ALIAS_FLAG))
                        } else {
                            nativeCanvas.save()
                        }

                        nativeCanvas.translate(originX, originY)
                        nativeCanvas.scale(effectiveScale, effectiveScale)

                        // Draw confirmed strokes (using cached textured paths, bristles & stamps for 120fps)
                        for (stroke in strokes) {
                            val isSelected = stroke.id in selectedStrokeIds
                            BrushCanvasRenderer.renderSingleStroke(nativeCanvas, stroke, isSelected, renderCache)
                        }

                        // Subtle live geometry preview overlay when shape suggestion popup is shown
                        val shapePreview = pendingShapeSuggestion
                        if (shapePreview != null && shapePreview.suggestedPoints.size >= 2) {
                            val previewPath = if (shapePreview.shapeType.isCrispGeometry) {
                                Path().apply {
                                    moveTo(shapePreview.suggestedPoints[0].x, shapePreview.suggestedPoints[0].y)
                                    for (i in 1 until shapePreview.suggestedPoints.size) {
                                        lineTo(shapePreview.suggestedPoints[i].x, shapePreview.suggestedPoints[i].y)
                                    }
                                }
                            } else {
                                BrushCanvasRenderer.buildSmoothPath(shapePreview.suggestedPoints)
                            }
                            val dashLen = (14f / effectiveScale.coerceAtLeast(0.15f)).coerceIn(4f, 36f)
                            val gapLen = (10f / effectiveScale.coerceAtLeast(0.15f)).coerceIn(3f, 26f)
                            val ghostPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                                color = android.graphics.Color.parseColor("#06B6D4")
                                this.strokeWidth = (2.6f * density.density / effectiveScale.coerceAtLeast(0.15f)).coerceIn(2f, 24f)
                                strokeCap = Paint.Cap.ROUND
                                strokeJoin = Paint.Join.ROUND
                                style = Paint.Style.STROKE
                                alpha = 190
                                pathEffect = DashPathEffect(floatArrayOf(dashLen, gapLen), 0f)
                            }
                            nativeCanvas.drawPath(previewPath, ghostPaint)
                        }

                        // Draw active stroke segments in real-time directly to pointer tip (strictly inside artboard)
                        if (!isSelectMode && !isCanvasZoomMode &&
                            (completedActiveSegments.isNotEmpty() || localActivePoints.isNotEmpty())
                        ) {
                            val isFillBehind = currentBrush == BrushType.FILL_BRUSH &&
                                fillBrushPlacement == FillBrushPlacement.BEHIND
                            val effGradient = if (currentBrush == BrushType.ERASER) null else currentGradient
                            val baseColor = if (currentBrush == BrushType.ERASER) Color.White else currentColor

                            for (seg in completedActiveSegments) {
                                if (seg.isNotEmpty()) {
                                    BrushCanvasRenderer.renderSingleStroke(
                                        nativeCanvas,
                                        PaintStroke(
                                            brushType = currentBrush,
                                            color = baseColor,
                                            strokeWidth = strokeWidth,
                                            alpha = strokeAlpha,
                                            points = seg,
                                            drawBehind = isFillBehind,
                                            gradient = effGradient
                                        ),
                                        false,
                                        null
                                    )
                                }
                            }

                            if (localActivePoints.isNotEmpty()) {
                                val tip = livePointerTip
                                val lastPt = localActivePoints.last()
                                val displayPoints = if (tip != null && hypot(tip.x - lastPt.x, tip.y - lastPt.y) >= 0.5f) {
                                    localActivePoints + tip
                                } else {
                                    localActivePoints.toList()
                                }
                                BrushCanvasRenderer.renderSingleStroke(
                                    nativeCanvas,
                                    PaintStroke(
                                        brushType = currentBrush,
                                        color = baseColor,
                                        strokeWidth = strokeWidth,
                                        alpha = strokeAlpha,
                                        points = displayPoints,
                                        drawBehind = isFillBehind,
                                        gradient = effGradient
                                    ),
                                    false,
                                    null
                                )
                            }
                        }

                        nativeCanvas.restoreToCount(layerSave)
                        nativeCanvas.restoreToCount(outerClipSave)
                    }

                    // Draw Marquee drag selection rectangle
                    if (selectionMarquee != null) {
                        val p1 = selectionMarquee.first
                        val p2 = selectionMarquee.second
                        val left = originX + minOf(p1.x, p2.x) * effectiveScale
                        val top = originY + minOf(p1.y, p2.y) * effectiveScale
                        val w = kotlin.math.abs(p2.x - p1.x) * effectiveScale
                        val h = kotlin.math.abs(p2.y - p1.y) * effectiveScale

                        drawRect(
                            color = Color(0x3306B6D4),
                            topLeft = Offset(left, top),
                            size = Size(w, h)
                        )
                        drawRect(
                            color = Color(0xFF06B6D4),
                            topLeft = Offset(left, top),
                            size = Size(w, h),
                            style = Stroke(width = 1.5.dp.toPx())
                        )
                    }
                }

                // 4. Interactive Text Elements Layer (Select on >1s press or multi-select tap, Drag, Free Transform)
                val hasAnySelectionNow = selectedStrokeIds.isNotEmpty() || selectedTextIds.isNotEmpty()
                val latestHasAnySel by rememberUpdatedState(hasAnySelectionNow)
                for (elem in textElements) {
                    val screenX = originX + elem.x * effectiveScale
                    val screenY = originY + elem.y * effectiveScale
                    val isSelected = elem.id in selectedTextIds
                    val latestElem by rememberUpdatedState(elem)

                    val activeTextShadow = elem.shadow?.takeIf { it.enabled && it.opacity > 0f }
                    val elemTextShadow = activeTextShadow?.takeIf { !it.isInner }?.let { sh ->
                        val (dx, dy) = sh.getOffsets()
                        Shadow(
                            color = sh.color.copy(alpha = sh.opacity.coerceIn(0f, 1f)),
                            offset = Offset(dx * effectiveScale, dy * effectiveScale),
                            blurRadius = (sh.blurRadius * effectiveScale).coerceAtLeast(2f)
                        )
                    }
                    val textGradientBrush = elem.gradient?.let { grad ->
                        val smooth = grad.smoothColors(6)
                        if (grad.isRadial) {
                            Brush.radialGradient(colors = smooth)
                        } else {
                            when (((grad.angleDeg % 360f) + 360f) % 360f) {
                                0f -> Brush.horizontalGradient(colors = smooth)
                                90f -> Brush.verticalGradient(colors = smooth)
                                135f -> Brush.linearGradient(colors = smooth, start = Offset(600f, 0f), end = Offset(0f, 600f))
                                else -> Brush.linearGradient(colors = smooth)
                            }
                        }
                    }

                    Box(
                        modifier = Modifier
                            .offset { IntOffset(screenX.roundToInt(), screenY.roundToInt()) }
                            .graphicsLayer {
                                scaleX = elem.scaleX
                                scaleY = elem.scaleY
                                rotationZ = elem.rotation
                            }
                            .drawWithContent {
                                if (kotlin.math.abs(elem.skewX) > 0.005f) {
                                    val nc = drawContext.canvas.nativeCanvas
                                    nc.save()
                                    nc.translate(size.width / 2f, size.height / 2f)
                                    nc.skew(elem.skewX, 0f)
                                    nc.translate(-size.width / 2f, -size.height / 2f)
                                    drawContent()
                                    nc.restore()
                                } else {
                                    drawContent()
                                }
                            }
                            .pointerInput(elem.id, scale) {
                                awaitEachGesture {
                                    val down = awaitFirstDown(requireUnconsumed = false)
                                    if (latestCanvasZoomMode) {
                                        return@awaitEachGesture
                                    }
                                    val isCurrentlySelected = elem.id in latestSelectedTextIds
                                    var selectedNow = isCurrentlySelected
                                    var movedPastSlop = false
                                    var didMove = false
                                    var longPressedTriggered = false
                                    val beforeStrokesMove = if (latestSelectedStrokeIds.isNotEmpty()) {
                                        latestStrokes.filter { it.id in latestSelectedStrokeIds }
                                    } else emptyList()
                                    val beforeTextsMove = if (latestSelectedTextIds.isNotEmpty()) {
                                        latestTextElements.filter { it.id in latestSelectedTextIds }
                                    } else emptyList()
                                    val startX = latestElem.x
                                    val startY = latestElem.y

                                    val holdJob = if (!selectedNow) {
                                        gestureScope.launch {
                                            delay(1050L)
                                            if (!movedPastSlop && !multiTouchActive) {
                                                selectedNow = true
                                                longPressedTriggered = true
                                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                                onSelectText(elem.id, latestHasAnySel)
                                            }
                                        }
                                    } else null

                                    while (true) {
                                        val event = awaitPointerEvent(PointerEventPass.Main)
                                        if (event.changes.count { it.pressed } >= 2 || multiTouchActive) {
                                            holdJob?.cancel()
                                            break
                                        }
                                        val change = event.changes.firstOrNull { it.id == down.id }
                                            ?: event.changes.firstOrNull()
                                            ?: break

                                        val dist = hypot(
                                            change.position.x - down.position.x,
                                            change.position.y - down.position.y
                                        )
                                        if (!movedPastSlop && dist > viewConfiguration.touchSlop) {
                                            movedPastSlop = true
                                            holdJob?.cancel()
                                        }

                                        if (!change.pressed) {
                                            holdJob?.cancel()
                                            if (!longPressedTriggered && !movedPastSlop && (latestHasAnySel || latestIsSelectMode)) {
                                                // Quick tap on text while in multi/selection or select mode toggles/adds it!
                                                onSelectText(elem.id, true)
                                            } else if (didMove) {
                                                if (beforeStrokesMove.isNotEmpty() || beforeTextsMove.size > 1) {
                                                    onCommitElementsTransform(beforeStrokesMove, beforeTextsMove)
                                                } else {
                                                    onCommitTextMove(elem.id, startX, startY)
                                                }
                                            }
                                            break
                                        }

                                        if (selectedNow && movedPastSlop) {
                                            didMove = true
                                            val prevPos = change.previousPosition
                                            val dx = change.position.x - prevPos.x
                                            val dy = change.position.y - prevPos.y
                                            change.consume()
                                            if (beforeStrokesMove.isNotEmpty() || beforeTextsMove.size > 1) {
                                                onMoveSelectedElements(dx / latestEffScale, dy / latestEffScale)
                                            } else {
                                                val cur = latestElem
                                                val newVirtualX = (cur.x + dx / latestEffScale).coerceIn(-100f, virtualW - 60f)
                                                val newVirtualY = (cur.y + dy / latestEffScale).coerceIn(-50f, virtualH - 20f)
                                                onMoveText(elem.id, newVirtualX, newVirtualY)
                                            }
                                        }
                                    }
                                }
                            }
                    ) {
                        var layoutResult by remember(elem.id, elem.text, elem.fontSize, elem.isBold, elem.isItalic, effectiveScale) {
                            mutableStateOf<TextLayoutResult?>(null)
                        }
                        Surface(
                            color = elem.backgroundColor ?: (if (isSelected) Color(0x336366F1) else Color.Transparent),
                            shape = RoundedCornerShape(6.dp),
                            border = if (isSelected) androidx.compose.foundation.BorderStroke(1.5.dp, StudioSecondary) else null,
                            modifier = Modifier.padding(2.dp)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Text(
                                    text = elem.text,
                                    color = if (textGradientBrush == null) elem.color else Color.Unspecified,
                                    fontSize = (elem.fontSize * effectiveScale * 0.75f).sp,
                                    fontWeight = if (elem.isBold) FontWeight.Bold else FontWeight.Normal,
                                    fontStyle = if (elem.isItalic) androidx.compose.ui.text.font.FontStyle.Italic else androidx.compose.ui.text.font.FontStyle.Normal,
                                    style = when {
                                        textGradientBrush != null -> TextStyle(brush = textGradientBrush, shadow = elemTextShadow)
                                        elemTextShadow != null -> TextStyle(shadow = elemTextShadow)
                                        else -> TextStyle.Default
                                    },
                                    onTextLayout = { layoutResult = it },
                                    modifier = Modifier
                                        .padding(horizontal = 6.dp, vertical = 2.dp)
                                        .drawWithContent {
                                            drawContent()
                                            val innerSh = activeTextShadow?.takeIf { it.isInner }
                                            if (innerSh != null) {
                                                val lr = layoutResult
                                                val typeface = android.graphics.Typeface.create(
                                                    android.graphics.Typeface.DEFAULT,
                                                    when {
                                                        elem.isBold && elem.isItalic -> android.graphics.Typeface.BOLD_ITALIC
                                                        elem.isBold -> android.graphics.Typeface.BOLD
                                                        elem.isItalic -> android.graphics.Typeface.ITALIC
                                                        else -> android.graphics.Typeface.NORMAL
                                                    }
                                                )
                                                val pxSize = with(density) { (elem.fontSize * effectiveScale * 0.75f).sp.toPx() }
                                                val baselineY = lr?.firstBaseline ?: (size.height * 0.8f)
                                                val scaledShadow = innerSh.copy(
                                                    blurRadius = innerSh.blurRadius * effectiveScale,
                                                    distance = innerSh.distance * effectiveScale
                                                )
                                                BrushCanvasRenderer.drawTextInnerShadow(
                                                    canvas = drawContext.canvas.nativeCanvas,
                                                    text = elem.text,
                                                    x = 0f,
                                                    baselineY = baselineY,
                                                    textTop = 0f,
                                                    textWidth = size.width.coerceAtLeast(1f),
                                                    textHeight = size.height.coerceAtLeast(1f),
                                                    fontSize = pxSize,
                                                    typeface = typeface,
                                                    shadow = scaledShadow
                                                )
                                            }
                                        }
                                )
                            }
                        }
                    }
                }

                // 5. Selection Bounding Box Overlay:
                // - Default selection: 4 proportional corner handles + move box
                // - When Transform mode is ON: adds 4 edge stretch handles + top Rotation handle
                if (hasAnySelectionNow) {
                    val selectedStrokesForBox = strokes.filter { it.id in selectedStrokeIds }
                    val selectedTextsForBox = textElements.filter { it.id in selectedTextIds }
                    val selBounds = StrokeSmoother.computeSelectionBounds(selectedStrokesForBox, selectedTextsForBox)
                    if (selBounds != null) {
                        androidx.compose.foundation.Canvas(modifier = Modifier.fillMaxSize()) {
                            val pad = 22f * effectiveScale
                            val left = originX + selBounds[0] * effectiveScale - pad
                            val top = originY + selBounds[1] * effectiveScale - pad
                            val right = originX + selBounds[2] * effectiveScale + pad
                            val bottom = originY + selBounds[3] * effectiveScale + pad
                            val midX = (left + right) / 2f
                            val midY = (top + bottom) / 2f
                            val stemH = 38.dp.toPx()

                            drawIntoCanvas { composeCanvas ->
                                val nc = composeCanvas.nativeCanvas
                                val strokePx = 2.2f * density.density
                                val boxPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                                    color = android.graphics.Color.parseColor("#06B6D4")
                                    this.strokeWidth = strokePx
                                    style = Paint.Style.STROKE
                                    pathEffect = DashPathEffect(floatArrayOf(12f, 8f), 0f)
                                }
                                nc.drawRoundRect(RectF(left, top, right, bottom), 10f, 10f, boxPaint)

                                val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                                    color = android.graphics.Color.WHITE
                                    style = Paint.Style.FILL
                                }
                                val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                                    color = android.graphics.Color.parseColor("#06B6D4")
                                    this.strokeWidth = strokePx * 1.1f
                                    style = Paint.Style.STROKE
                                }

                                val cornerR = 7.dp.toPx()
                                val cornerCoords = listOf(
                                    left to top,
                                    right to top,
                                    left to bottom,
                                    right to bottom
                                )
                                for ((hx, hy) in cornerCoords) {
                                    nc.drawCircle(hx, hy, cornerR, fillPaint)
                                    nc.drawCircle(hx, hy, cornerR, borderPaint)
                                }

                                if (isTransformMode) {
                                    // Stem line to Rotation Handle
                                    val stemPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                                        color = android.graphics.Color.parseColor("#06B6D4")
                                        this.strokeWidth = strokePx
                                        style = Paint.Style.STROKE
                                    }
                                    nc.drawLine(midX, top, midX, top - stemH, stemPaint)

                                    // Edge Midpoint Stretch Handles (pill/rects)
                                    val edgeW = 10.dp.toPx()
                                    val edgeThick = 4.5.dp.toPx()
                                    val hEdges = listOf(midX to top, midX to bottom)
                                    for ((ex, ey) in hEdges) {
                                        val r = RectF(ex - edgeW, ey - edgeThick, ex + edgeW, ey + edgeThick)
                                        nc.drawRoundRect(r, edgeThick, edgeThick, fillPaint)
                                        nc.drawRoundRect(r, edgeThick, edgeThick, borderPaint)
                                    }
                                    val vEdges = listOf(left to midY, right to midY)
                                    for ((ex, ey) in vEdges) {
                                        val r = RectF(ex - edgeThick, ey - edgeW, ex + edgeThick, ey + edgeW)
                                        nc.drawRoundRect(r, edgeThick, edgeThick, fillPaint)
                                        nc.drawRoundRect(r, edgeThick, edgeThick, borderPaint)
                                    }

                                    // Top Rotation Handle (Magenta/Violet accent circle)
                                    val rotBorderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                                        color = android.graphics.Color.parseColor("#8B5CF6")
                                        this.strokeWidth = strokePx * 1.2f
                                        style = Paint.Style.STROKE
                                    }
                                    val rotR = 8.5.dp.toPx()
                                    nc.drawCircle(midX, top - stemH, rotR, fillPaint)
                                    nc.drawCircle(midX, top - stemH, rotR, rotBorderPaint)
                                }
                            }
                        }
                    }

                    // Highlight junction ("songjogsthol") markers when Trim Mode is active
                    if (isTrimMode && selectedStrokeIds.isNotEmpty()) {
                        val junctionPts = StrokeTrimUtils.findAllJunctionPoints(selectedStrokeIds, strokes)
                        if (junctionPts.isNotEmpty()) {
                            androidx.compose.foundation.Canvas(modifier = Modifier.fillMaxSize()) {
                                drawIntoCanvas { composeCanvas ->
                                    val nc = composeCanvas.nativeCanvas
                                    val ringR = 8.5.dp.toPx()
                                    val dotR = 3.5.dp.toPx()
                                    val outerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                                        color = android.graphics.Color.parseColor("#F59E0B")
                                        style = Paint.Style.FILL
                                        alpha = 225
                                    }
                                    val innerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                                        color = android.graphics.Color.WHITE
                                        style = Paint.Style.FILL
                                    }
                                    for (jp in junctionPts) {
                                        val jx = originX + jp.x * effectiveScale
                                        val jy = originY + jp.y * effectiveScale
                                        nc.drawCircle(jx, jy, ringR, outerPaint)
                                        nc.drawCircle(jx, jy, dotR, innerPaint)
                                    }
                                }
                            }
                        }
                    }
                }

            // Floating HUD when Reference Photo is UNLOCKED for zooming & positioning
            if (referenceLayer != null && !referenceLayer.isLocked && referenceLayer.isVisible) {
                Surface(
                    color = StudioSurface.copy(alpha = 0.94f),
                    shape = RoundedCornerShape(20.dp),
                    shadowElevation = 8.dp,
                    border = androidx.compose.foundation.BorderStroke(1.5.dp, StudioAccentLime),
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .padding(bottom = 10.dp)
                        .testTag("reference_adjust_hud")
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.OpenWith,
                            contentDescription = null,
                            tint = StudioAccentLime,
                            modifier = Modifier.size(16.dp)
                        )
                        Text(
                            text = "Drag & Pinch Ref (${String.format("%.1f", referenceLayer?.scale ?: 1f)}x)",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = Color.White
                        )

                        Surface(
                            color = StudioPrimary.copy(alpha = 0.25f),
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onOpenReferenceSheet() }
                        ) {
                            Text(
                                text = "Opacity ${((referenceLayer?.opacity ?: 0.5f) * 100).toInt()}%",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color.White,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                            )
                        }

                        Surface(
                            color = StudioAccentLime,
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onLockReference() }
                                .testTag("lock_reference_hud_button")
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Default.Lock, contentDescription = null, tint = Color.Black, modifier = Modifier.size(14.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text(
                                    text = "Lock & Draw",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color.Black
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

