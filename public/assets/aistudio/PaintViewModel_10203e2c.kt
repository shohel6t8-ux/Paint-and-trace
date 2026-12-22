package com.example.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.compose.ui.graphics.Color
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.export.ArtExporter
import com.example.model.ArtboardBackground
import com.example.model.AspectRatio
import com.example.model.BrushType
import com.example.model.CanvasSize
import com.example.model.ElementShadow
import com.example.model.ExportBackgroundMode
import com.example.model.ExportColorMode
import com.example.model.ExportConfig
import com.example.model.ExportFormat
import com.example.model.FillBrushPlacement
import com.example.model.PaintGradient
import com.example.model.PaintPoint
import com.example.model.PaintStroke
import com.example.model.ReferenceLayer
import com.example.model.ShapeDetector
import com.example.model.ShapeSuggestion
import com.example.model.StrokeSmoother
import com.example.model.StrokeSmoothing
import com.example.model.StrokeTrimUtils
import com.example.model.TextElement
import com.example.ui.theme.PaletteColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.hypot

sealed interface CanvasAction {
    data class AddStroke(val stroke: PaintStroke) : CanvasAction
    data class AddStrokes(val strokes: List<PaintStroke>) : CanvasAction
    data class DeleteStrokes(val strokes: List<PaintStroke>) : CanvasAction
    data class TransformStrokes(val before: List<PaintStroke>, val after: List<PaintStroke>) : CanvasAction
    data class ReplaceStroke(val before: PaintStroke, val after: List<PaintStroke>) : CanvasAction
    data class AddText(val text: TextElement) : CanvasAction
    data class RemoveText(val text: TextElement) : CanvasAction
    data class UpdateText(val before: TextElement, val after: TextElement) : CanvasAction
    data class MoveText(val id: String, val oldX: Float, val oldY: Float, val newX: Float, val newY: Float) : CanvasAction
    data class TransformElements(
        val beforeStrokes: List<PaintStroke>,
        val afterStrokes: List<PaintStroke>,
        val beforeTexts: List<TextElement>,
        val afterTexts: List<TextElement>
    ) : CanvasAction
    data class AddElements(val strokes: List<PaintStroke>, val texts: List<TextElement>) : CanvasAction
    data class DeleteElements(val strokes: List<PaintStroke>, val texts: List<TextElement>) : CanvasAction
    data class ClearCanvas(val oldStrokes: List<PaintStroke>, val oldTexts: List<TextElement>) : CanvasAction
}

enum class ColorPickerTarget {
    BRUSH,
    ELEMENT_COLOR,
    ELEMENT_SHADOW
}

data class PaintUiState(
    val aspectRatio: AspectRatio = AspectRatio.RATIO_16_9,
    val canvasSize: CanvasSize = CanvasSize.DEFAULT,
    val artboardBackground: ArtboardBackground = ArtboardBackground.WHITE,
    val currentBrush: BrushType = BrushType.PAINT_BRUSH,
    val fillBrushPlacement: FillBrushPlacement = FillBrushPlacement.BEHIND,
    val selectedColor: Color = PaletteColors[0],
    val selectedGradient: PaintGradient? = null,
    val strokeWidth: Float = 14f,
    val strokeAlpha: Float = 1.0f,
    val strokeSmoothing: StrokeSmoothing = StrokeSmoothing.SMOOTH,
    val strokes: List<PaintStroke> = emptyList(),
    val currentStrokePoints: List<PaintPoint> = emptyList(),
    val textElements: List<TextElement> = emptyList(),
    val referenceLayer: ReferenceLayer? = null,
    val isReferenceControlOpen: Boolean = false,
    val isSelectMode: Boolean = false,
    val isMultiSelectActive: Boolean = false,
    val isTransformMode: Boolean = false,
    val isTrimMode: Boolean = false,
    val isCanvasZoomMode: Boolean = false,
    val isCanvasLocked: Boolean = false,
    val selectedStrokeIds: Set<String> = emptySet(),
    val selectedTextIds: Set<String> = emptySet(),
    val selectionMarquee: Pair<PaintPoint, PaintPoint>? = null,
    val canvasZoom: Float = 1f,
    val canvasPanX: Float = 0f,
    val canvasPanY: Float = 0f,
    val canUndo: Boolean = false,
    val canRedo: Boolean = false,
    val isExporting: Boolean = false,
    val exportResult: ArtExporter.ExportResult? = null,
    val isTextEditorOpen: Boolean = false,
    val editingTextElement: TextElement? = null,
    val isExportDialogOpen: Boolean = false,
    val isArtboardSettingsOpen: Boolean = false,
    val isColorPickerOpen: Boolean = false,
    val colorPickerTarget: ColorPickerTarget = ColorPickerTarget.BRUSH,
    val isBrushSettingsOpen: Boolean = false,
    val pendingShapeSuggestion: ShapeSuggestion? = null
) {
    val selectedTextId: String?
        get() = selectedTextIds.singleOrNull() ?: selectedTextIds.lastOrNull()

    val hasAnySelection: Boolean
        get() = selectedStrokeIds.isNotEmpty() || selectedTextIds.isNotEmpty()
}

class PaintViewModel : ViewModel() {

    private val _uiState = MutableStateFlow(PaintUiState())
    val uiState: StateFlow<PaintUiState> = _uiState.asStateFlow()

    private val undoStack = mutableListOf<CanvasAction>()
    private val redoStack = mutableListOf<CanvasAction>()

    private var inProgressPoints = mutableListOf<PaintPoint>()
    private var marqueeStart: PaintPoint? = null

    fun setAspectRatio(ratio: AspectRatio) {
        _uiState.update {
            it.copy(
                aspectRatio = ratio,
                canvasSize = CanvasSize.fromAspectRatio(ratio),
                canvasZoom = 1f,
                canvasPanX = 0f,
                canvasPanY = 0f
            )
        }
    }

    fun setCustomCanvasSize(widthPx: Int, heightPx: Int) {
        val clampedW = widthPx.coerceIn(100, 8192)
        val clampedH = heightPx.coerceIn(100, 8192)
        _uiState.update {
            it.copy(
                canvasSize = CanvasSize(widthPx = clampedW, heightPx = clampedH, isCustom = true),
                canvasZoom = 1f,
                canvasPanX = 0f,
                canvasPanY = 0f
            )
        }
    }

    fun setArtboardBackground(bg: ArtboardBackground) {
        _uiState.update { it.copy(artboardBackground = bg) }
    }

    fun selectBrush(brush: BrushType) {
        _uiState.update {
            it.copy(
                currentBrush = brush,
                isSelectMode = false,
                isMultiSelectActive = false,
                isTransformMode = false,
                isTrimMode = false,
                isCanvasZoomMode = false,
                selectedStrokeIds = emptySet(),
                selectedTextIds = emptySet(),
                pendingShapeSuggestion = null
            )
        }
    }

    fun selectColor(color: Color) {
        _uiState.update { it.copy(selectedColor = color, selectedGradient = null) }
    }

    fun selectGradient(gradient: PaintGradient) {
        _uiState.update {
            it.copy(
                selectedGradient = gradient,
                selectedColor = gradient.colors.firstOrNull() ?: it.selectedColor
            )
        }
    }

    fun setStrokeWidth(width: Float) {
        _uiState.update { it.copy(strokeWidth = width.coerceIn(1f, 300f)) }
    }

    fun setStrokeAlpha(alpha: Float) {
        _uiState.update { it.copy(strokeAlpha = alpha.coerceIn(0.05f, 1.0f)) }
    }

    fun setStrokeSmoothing(smoothing: StrokeSmoothing) {
        _uiState.update { it.copy(strokeSmoothing = smoothing) }
    }

    fun setFillBrushPlacement(placement: FillBrushPlacement) {
        _uiState.update { it.copy(fillBrushPlacement = placement) }
    }

    // FULL CANVAS ZOOM & PAN + C.LOCK
    fun setCanvasTransform(zoom: Float, panX: Float, panY: Float) {
        if (_uiState.value.isCanvasLocked) return
        _uiState.update {
            it.copy(
                canvasZoom = zoom.coerceIn(0.5f, 6.0f),
                canvasPanX = panX,
                canvasPanY = panY
            )
        }
    }

    fun zoomCanvasIn() {
        if (_uiState.value.isCanvasLocked) return
        _uiState.update { state ->
            val oldZoom = state.canvasZoom.coerceAtLeast(0.01f)
            val nextZoom = (oldZoom * 1.25f).coerceIn(0.5f, 6.0f)
            val ratio = nextZoom / oldZoom
            state.copy(
                canvasZoom = nextZoom,
                canvasPanX = state.canvasPanX * ratio,
                canvasPanY = state.canvasPanY * ratio
            )
        }
    }

    fun zoomCanvasOut() {
        if (_uiState.value.isCanvasLocked) return
        _uiState.update { state ->
            val oldZoom = state.canvasZoom.coerceAtLeast(0.01f)
            val nextZoom = (oldZoom / 1.25f).coerceIn(0.5f, 6.0f)
            if (nextZoom <= 1.02f && state.canvasZoom > 1f) {
                state.copy(canvasZoom = 1f, canvasPanX = 0f, canvasPanY = 0f)
            } else {
                val ratio = nextZoom / oldZoom
                state.copy(
                    canvasZoom = nextZoom,
                    canvasPanX = state.canvasPanX * ratio,
                    canvasPanY = state.canvasPanY * ratio
                )
            }
        }
    }

    fun resetCanvasZoom() {
        if (_uiState.value.isCanvasLocked) return
        _uiState.update { it.copy(canvasZoom = 1f, canvasPanX = 0f, canvasPanY = 0f) }
    }

    fun setCanvasZoomMode(zoomMode: Boolean) {
        if (zoomMode && _uiState.value.isCanvasLocked) return
        if (zoomMode) {
            inProgressPoints.clear()
        }
        _uiState.update { state ->
            state.copy(
                isCanvasZoomMode = zoomMode,
                currentStrokePoints = if (zoomMode) emptyList() else state.currentStrokePoints,
                pendingShapeSuggestion = if (zoomMode) null else state.pendingShapeSuggestion
            )
        }
    }

    fun setCanvasLocked(locked: Boolean) {
        _uiState.update { state ->
            state.copy(
                isCanvasLocked = locked,
                isCanvasZoomMode = if (locked) false else state.isCanvasZoomMode
            )
        }
    }

    fun toggleCanvasLock() {
        setCanvasLocked(!_uiState.value.isCanvasLocked)
    }

    fun toggleSelectMode() {
        _uiState.update { state ->
            val newSelectMode = !state.isSelectMode
            state.copy(
                isSelectMode = newSelectMode,
                isMultiSelectActive = if (!newSelectMode) false else state.isMultiSelectActive,
                isTransformMode = if (!newSelectMode) false else state.isTransformMode,
                isTrimMode = if (!newSelectMode) false else state.isTrimMode,
                isCanvasZoomMode = if (newSelectMode) false else state.isCanvasZoomMode,
                selectedStrokeIds = if (!newSelectMode) emptySet() else state.selectedStrokeIds,
                selectedTextIds = if (!newSelectMode) emptySet() else state.selectedTextIds,
                selectionMarquee = null,
                pendingShapeSuggestion = null
            )
        }
    }

    fun setTransformMode(enabled: Boolean) {
        _uiState.update {
            it.copy(
                isTransformMode = enabled,
                isTrimMode = if (enabled) false else it.isTrimMode
            )
        }
    }

    fun setTrimMode(enabled: Boolean) {
        _uiState.update {
            it.copy(
                isTrimMode = enabled && it.selectedStrokeIds.isNotEmpty(),
                isTransformMode = if (enabled) false else it.isTransformMode
            )
        }
    }

    /**
     * Deletes the overhanging/side segment of a selected stroke near an intersection ("songjogsthol")
     * tapped at [(vx, vy)].
     */
    fun trimSelectedStrokeAt(vx: Float, vy: Float): Boolean {
        val state = _uiState.value
        val selectedStrokes = state.strokes.filter { it.id in state.selectedStrokeIds }
        if (selectedStrokes.isEmpty()) return false

        val trimResult = StrokeTrimUtils.trimAtTap(
            selectedStrokes = selectedStrokes,
            allStrokes = state.strokes,
            tapX = vx,
            tapY = vy
        ) ?: return false

        val updatedStrokes = spliceStrokeReplacement(
            strokes = state.strokes,
            targetId = trimResult.replacedStroke.id,
            replacements = trimResult.resultingStrokes
        )
        val nextSelectedIds = (state.selectedStrokeIds - trimResult.replacedStroke.id) +
            trimResult.resultingStrokes.map { it.id }

        undoStack.add(CanvasAction.ReplaceStroke(trimResult.replacedStroke, trimResult.resultingStrokes))
        redoStack.clear()

        _uiState.update { s ->
            val keepTrimMode = s.isTrimMode && nextSelectedIds.isNotEmpty()
            s.copy(
                strokes = updatedStrokes,
                selectedStrokeIds = nextSelectedIds,
                isTrimMode = keepTrimMode,
                canUndo = true,
                canRedo = false
            )
        }
        return true
    }

    fun toggleMultiSelectActive() {
        _uiState.update { it.copy(isMultiSelectActive = !it.isMultiSelectActive) }
    }

    fun selectAllElements() {
        _uiState.update { state ->
            val allStrokeIds = state.strokes.map { it.id }.toSet()
            val allTextIds = state.textElements.map { it.id }.toSet()
            state.copy(
                selectedStrokeIds = allStrokeIds,
                selectedTextIds = allTextIds,
                selectionMarquee = null,
                pendingShapeSuggestion = null
            )
        }
    }

    fun clearSelection() {
        _uiState.update {
            it.copy(
                selectedStrokeIds = emptySet(),
                selectedTextIds = emptySet(),
                isMultiSelectActive = false,
                isTransformMode = false,
                isTrimMode = false,
                selectionMarquee = null
            )
        }
    }

    fun selectText(id: String?, addToSelection: Boolean = false) {
        _uiState.update { state ->
            if (id == null) {
                if (addToSelection) state else state.copy(selectedTextIds = emptySet(), selectionMarquee = null)
            } else {
                val shouldAdd = addToSelection || state.isMultiSelectActive || state.hasAnySelection
                val nextTextIds = if (shouldAdd) {
                    if (id in state.selectedTextIds && (state.isMultiSelectActive || state.selectedStrokeIds.isNotEmpty() || state.selectedTextIds.size > 1)) {
                        state.selectedTextIds - id
                    } else {
                        state.selectedTextIds + id
                    }
                } else {
                    setOf(id)
                }
                state.copy(
                    selectedTextIds = nextTextIds,
                    selectedStrokeIds = if (shouldAdd) state.selectedStrokeIds else emptySet(),
                    selectionMarquee = null
                )
            }
        }
    }

    /**
     * Long-press hit test on any drawn stroke or text element in virtual coordinates.
     * If an element is already selected, long-pressing another element ADDS/toggles it in the selection.
     */
    fun longPressAt(vx: Float, vy: Float): Boolean {
        val state = _uiState.value
        val alreadyHasSelection = state.hasAnySelection

        // 1. Check Text Elements first (topmost)
        val hitText = StrokeSmoother.hitTestText(state.textElements, vx, vy, extraTolerance = 40f)
        if (hitText != null) {
            _uiState.update { s ->
                val nextTexts = if (alreadyHasSelection) s.selectedTextIds + hitText.id else setOf(hitText.id)
                s.copy(
                    selectedTextIds = nextTexts,
                    selectedStrokeIds = if (alreadyHasSelection) s.selectedStrokeIds else emptySet(),
                    selectionMarquee = null
                )
            }
            return true
        }

        // 2. Check Drawn Strokes
        val hitStroke = StrokeSmoother.hitTestStroke(state.strokes, vx, vy, extraTolerance = 45f)
        if (hitStroke != null) {
            _uiState.update { s ->
                val nextStrokes = if (alreadyHasSelection) s.selectedStrokeIds + hitStroke.id else setOf(hitStroke.id)
                s.copy(
                    selectedStrokeIds = nextStrokes,
                    selectedTextIds = if (alreadyHasSelection) s.selectedTextIds else emptySet(),
                    selectionMarquee = null
                )
            }
            return true
        }

        return false
    }

    /**
     * Handles tapping on the canvas while an element selection is already active:
     * - Tapping an unselected element adds it to the selection.
     * - Tapping a selected element while multi-select is active or >1 items selected toggles it off.
     * - Tapping empty canvas clears selection (unless isMultiSelectActive is explicitly toggled ON).
     * Returns true if selection remains active, false if cleared.
     */
    fun tapWhileSelected(vx: Float, vy: Float): Boolean {
        val state = _uiState.value
        if (!state.hasAnySelection) return false

        val totalSelected = state.selectedStrokeIds.size + state.selectedTextIds.size

        val hitText = StrokeSmoother.hitTestText(state.textElements, vx, vy, extraTolerance = 36f)
        if (hitText != null) {
            _uiState.update { s ->
                val updated = if (hitText.id in s.selectedTextIds) {
                    if (s.isMultiSelectActive || totalSelected > 1) s.selectedTextIds - hitText.id else s.selectedTextIds
                } else {
                    s.selectedTextIds + hitText.id
                }
                s.copy(selectedTextIds = updated, selectionMarquee = null)
            }
            return _uiState.value.hasAnySelection
        }

        val hitStroke = StrokeSmoother.hitTestStroke(state.strokes, vx, vy, extraTolerance = 36f)
        if (hitStroke != null) {
            _uiState.update { s ->
                val updated = if (hitStroke.id in s.selectedStrokeIds) {
                    if (s.isMultiSelectActive || totalSelected > 1) s.selectedStrokeIds - hitStroke.id else s.selectedStrokeIds
                } else {
                    s.selectedStrokeIds + hitStroke.id
                }
                s.copy(selectedStrokeIds = updated, selectionMarquee = null)
            }
            return _uiState.value.hasAnySelection
        }

        if (!state.isMultiSelectActive) {
            clearSelection()
            return false
        }
        return true
    }

    // MOVE / FREE TRANSFORM / RESIZE / ROTATE / TAPER / RECOLOR SELECTED ELEMENTS
    fun moveSelectedStrokesLive(dx: Float, dy: Float) {
        moveSelectedElementsLive(dx, dy)
    }

    fun moveSelectedElementsLive(dx: Float, dy: Float) {
        val strokeIds = _uiState.value.selectedStrokeIds
        val textIds = _uiState.value.selectedTextIds
        if (strokeIds.isEmpty() && textIds.isEmpty()) return
        _uiState.update { state ->
            state.copy(
                strokes = if (strokeIds.isEmpty()) state.strokes else state.strokes.map { stroke ->
                    if (stroke.id in strokeIds) {
                        stroke.copy(points = stroke.points.map { p -> p.copy(x = p.x + dx, y = p.y + dy) })
                    } else stroke
                },
                textElements = if (textIds.isEmpty()) state.textElements else state.textElements.map { elem ->
                    if (elem.id in textIds) {
                        elem.copy(x = elem.x + dx, y = elem.y + dy)
                    } else elem
                }
            )
        }
    }

    fun applySelectedStrokesTransform(
        baseStrokes: List<PaintStroke>,
        scaleFactor: Float,
        rotationDegrees: Float
    ) {
        if (baseStrokes.isEmpty()) return
        val bounds = StrokeSmoother.computeBounds(baseStrokes) ?: return
        val cx = (bounds[0] + bounds[2]) / 2f
        val cy = (bounds[1] + bounds[3]) / 2f
        val transformed = StrokeSmoother.transformStrokes(baseStrokes, cx, cy, scaleFactor, rotationDegrees)
        val mapById = transformed.associateBy { it.id }

        _uiState.update { state ->
            state.copy(
                strokes = state.strokes.map { st -> mapById[st.id] ?: st }
            )
        }
    }

    fun applyFreeTransformLive(
        baseStrokes: List<PaintStroke>,
        baseTexts: List<TextElement>,
        pivotX: Float? = null,
        pivotY: Float? = null,
        scaleX: Float = 1f,
        scaleY: Float = 1f,
        rotationDegrees: Float = 0f,
        skewX: Float = 0f
    ) {
        if (baseStrokes.isEmpty() && baseTexts.isEmpty()) return
        val bounds = StrokeSmoother.computeSelectionBounds(baseStrokes, baseTexts) ?: return
        val cx = pivotX ?: ((bounds[0] + bounds[2]) / 2f)
        val cy = pivotY ?: ((bounds[1] + bounds[3]) / 2f)

        val transformedStrokes = if (baseStrokes.isNotEmpty()) {
            StrokeSmoother.transformStrokesAffine(baseStrokes, cx, cy, scaleX, scaleY, rotationDegrees, skewX)
                .associateBy { it.id }
        } else emptyMap()

        val transformedTexts = if (baseTexts.isNotEmpty()) {
            StrokeSmoother.transformTextsAffine(baseTexts, cx, cy, scaleX, scaleY, rotationDegrees, skewX)
                .associateBy { it.id }
        } else emptyMap()

        _uiState.update { state ->
            state.copy(
                strokes = if (transformedStrokes.isEmpty()) state.strokes else state.strokes.map { transformedStrokes[it.id] ?: it },
                textElements = if (transformedTexts.isEmpty()) state.textElements else state.textElements.map { transformedTexts[it.id] ?: it }
            )
        }
    }

    fun flipSelectedElements(horizontal: Boolean) {
        val state = _uiState.value
        val selStrokes = state.strokes.filter { it.id in state.selectedStrokeIds }
        val selTexts = state.textElements.filter { it.id in state.selectedTextIds }
        if (selStrokes.isEmpty() && selTexts.isEmpty()) return

        val bounds = StrokeSmoother.computeSelectionBounds(selStrokes, selTexts) ?: return
        val cx = (bounds[0] + bounds[2]) / 2f
        val cy = (bounds[1] + bounds[3]) / 2f
        val sx = if (horizontal) -1f else 1f
        val sy = if (horizontal) 1f else -1f

        val afterStrokes = StrokeSmoother.transformStrokesAffine(selStrokes, cx, cy, sx, sy, 0f)
        val afterTexts = StrokeSmoother.transformTextsAffine(selTexts, cx, cy, sx, sy, 0f)

        undoStack.add(CanvasAction.TransformElements(selStrokes, afterStrokes, selTexts, afterTexts))
        redoStack.clear()

        val sMap = afterStrokes.associateBy { it.id }
        val tMap = afterTexts.associateBy { it.id }
        _uiState.update { s ->
            s.copy(
                strokes = s.strokes.map { sMap[it.id] ?: it },
                textElements = s.textElements.map { tMap[it.id] ?: it },
                canUndo = true,
                canRedo = false
            )
        }
    }

    fun commitStrokeTransform(beforeStrokes: List<PaintStroke>) {
        commitElementsTransform(beforeStrokes, emptyList())
    }

    fun commitElementsTransform(beforeStrokes: List<PaintStroke>, beforeTexts: List<TextElement>) {
        if (beforeStrokes.isEmpty() && beforeTexts.isEmpty()) return
        val sIds = beforeStrokes.map { it.id }.toSet()
        val tIds = beforeTexts.map { it.id }.toSet()
        val afterStrokes = _uiState.value.strokes.filter { it.id in sIds }
        val afterTexts = _uiState.value.textElements.filter { it.id in tIds }
        if (beforeStrokes == afterStrokes && beforeTexts == afterTexts) return

        undoStack.add(CanvasAction.TransformElements(beforeStrokes, afterStrokes, beforeTexts, afterTexts))
        redoStack.clear()
        _uiState.update { it.copy(canUndo = true, canRedo = false) }
    }

    // STROKE START / END TAPER CONTROLLER
    fun updateSelectedStrokeTaperLive(startScale: Float, endScale: Float, strokeWidth: Float? = null) {
        val selectedIds = _uiState.value.selectedStrokeIds
        if (selectedIds.isEmpty()) return
        val clampedStart = startScale.coerceIn(0.06f, 2.2f)
        val clampedEnd = endScale.coerceIn(0.06f, 2.2f)
        _uiState.update { state ->
            state.copy(
                strokes = state.strokes.map { stroke ->
                    if (stroke.id in selectedIds) {
                        stroke.copy(
                            startWidthScale = clampedStart,
                            endWidthScale = clampedEnd,
                            strokeWidth = strokeWidth?.coerceIn(2f, 300f) ?: stroke.strokeWidth
                        )
                    } else stroke
                }
            )
        }
    }

    fun applySelectedStrokeTaperImmediate(startScale: Float, endScale: Float, strokeWidth: Float? = null) {
        val selectedIds = _uiState.value.selectedStrokeIds
        if (selectedIds.isEmpty()) return
        val before = _uiState.value.strokes.filter { it.id in selectedIds }
        if (before.isEmpty()) return
        val clampedStart = startScale.coerceIn(0.06f, 2.2f)
        val clampedEnd = endScale.coerceIn(0.06f, 2.2f)
        val after = before.map {
            it.copy(
                startWidthScale = clampedStart,
                endWidthScale = clampedEnd,
                strokeWidth = strokeWidth?.coerceIn(2f, 300f) ?: it.strokeWidth
            )
        }
        if (before == after) return
        undoStack.add(CanvasAction.TransformElements(before, after, emptyList(), emptyList()))
        redoStack.clear()
        val afterMap = after.associateBy { it.id }
        _uiState.update { state ->
            state.copy(
                strokes = state.strokes.map { afterMap[it.id] ?: it },
                canUndo = true,
                canRedo = false
            )
        }
    }

    fun updateSelectedElementColor(newColor: Color) {
        val state = _uiState.value
        val beforeStrokes = state.strokes.filter { it.id in state.selectedStrokeIds }
        val beforeTexts = state.textElements.filter { it.id in state.selectedTextIds }
        if (beforeStrokes.isEmpty() && beforeTexts.isEmpty()) return

        val afterStrokes = beforeStrokes.map { it.copy(color = newColor, gradient = null) }
        val afterTexts = beforeTexts.map { it.copy(color = newColor, gradient = null) }
        if (beforeStrokes == afterStrokes && beforeTexts == afterTexts) return

        undoStack.add(CanvasAction.TransformElements(beforeStrokes, afterStrokes, beforeTexts, afterTexts))
        redoStack.clear()

        val sMap = afterStrokes.associateBy { it.id }
        val tMap = afterTexts.associateBy { it.id }
        _uiState.update { s ->
            s.copy(
                strokes = s.strokes.map { sMap[it.id] ?: it },
                textElements = s.textElements.map { tMap[it.id] ?: it },
                canUndo = true,
                canRedo = false
            )
        }
    }

    fun updateSelectedElementGradient(gradient: PaintGradient) {
        val state = _uiState.value
        val beforeStrokes = state.strokes.filter { it.id in state.selectedStrokeIds }
        val beforeTexts = state.textElements.filter { it.id in state.selectedTextIds }
        if (beforeStrokes.isEmpty() && beforeTexts.isEmpty()) return

        val primaryColor = gradient.colors.firstOrNull()
        val afterStrokes = beforeStrokes.map {
            it.copy(
                color = primaryColor ?: it.color,
                gradient = gradient
            )
        }
        val afterTexts = beforeTexts.map {
            it.copy(
                color = primaryColor ?: it.color,
                gradient = gradient
            )
        }
        if (beforeStrokes == afterStrokes && beforeTexts == afterTexts) return

        undoStack.add(CanvasAction.TransformElements(beforeStrokes, afterStrokes, beforeTexts, afterTexts))
        redoStack.clear()

        val sMap = afterStrokes.associateBy { it.id }
        val tMap = afterTexts.associateBy { it.id }
        _uiState.update { s ->
            s.copy(
                strokes = s.strokes.map { sMap[it.id] ?: it },
                textElements = s.textElements.map { tMap[it.id] ?: it },
                canUndo = true,
                canRedo = false
            )
        }
    }

    // SELECTED TEXT LIVE TRANSFORM + COMMIT
    fun updateSelectedTextLive(fontSize: Float? = null, rotation: Float? = null, color: Color? = null) {
        val ids = _uiState.value.selectedTextIds
        if (ids.isEmpty()) return
        _uiState.update { state ->
            state.copy(
                textElements = state.textElements.map { elem ->
                    if (elem.id in ids) {
                        elem.copy(
                            fontSize = fontSize?.coerceIn(14f, 240f) ?: elem.fontSize,
                            rotation = rotation ?: elem.rotation,
                            color = color ?: elem.color
                        )
                    } else elem
                }
            )
        }
    }

    fun commitTextTransform(beforeText: TextElement) {
        val afterText = _uiState.value.textElements.find { it.id == beforeText.id } ?: return
        if (beforeText == afterText) return
        undoStack.add(CanvasAction.UpdateText(beforeText, afterText))
        redoStack.clear()
        _uiState.update { it.copy(canUndo = true, canRedo = false) }
    }

    // ELEMENT SHADOW (STROKE & TEXT)
    fun updateSelectedElementShadowLive(shadow: ElementShadow) {
        val state = _uiState.value
        val sIds = state.selectedStrokeIds
        val tIds = state.selectedTextIds
        if (sIds.isEmpty() && tIds.isEmpty()) return
        _uiState.update { s ->
            s.copy(
                strokes = if (sIds.isEmpty()) s.strokes else s.strokes.map { stroke ->
                    if (stroke.id in sIds) stroke.copy(shadow = shadow) else stroke
                },
                textElements = if (tIds.isEmpty()) s.textElements else s.textElements.map { elem ->
                    if (elem.id in tIds) elem.copy(shadow = shadow) else elem
                }
            )
        }
    }

    fun applySelectedElementShadow(shadow: ElementShadow) {
        val state = _uiState.value
        val beforeStrokes = state.strokes.filter { it.id in state.selectedStrokeIds }
        val beforeTexts = state.textElements.filter { it.id in state.selectedTextIds }
        if (beforeStrokes.isEmpty() && beforeTexts.isEmpty()) return

        val afterStrokes = beforeStrokes.map { it.copy(shadow = shadow) }
        val afterTexts = beforeTexts.map { it.copy(shadow = shadow) }
        if (beforeStrokes == afterStrokes && beforeTexts == afterTexts) return

        undoStack.add(CanvasAction.TransformElements(beforeStrokes, afterStrokes, beforeTexts, afterTexts))
        redoStack.clear()

        val sMap = afterStrokes.associateBy { it.id }
        val tMap = afterTexts.associateBy { it.id }
        _uiState.update { s ->
            s.copy(
                strokes = s.strokes.map { sMap[it.id] ?: it },
                textElements = s.textElements.map { tMap[it.id] ?: it },
                canUndo = true,
                canRedo = false
            )
        }
    }

    fun updateSelectedShadowColor(shadowColor: Color) {
        val state = _uiState.value
        val currentShadow = state.strokes.firstOrNull { it.id in state.selectedStrokeIds }?.shadow
            ?: state.textElements.firstOrNull { it.id in state.selectedTextIds }?.shadow
            ?: ElementShadow()

        applySelectedElementShadow(currentShadow.copy(enabled = true, color = shadowColor))
    }

    fun duplicateSelectedElement() {
        val state = _uiState.value
        val selStrokes = state.strokes.filter { it.id in state.selectedStrokeIds }
        val selTexts = state.textElements.filter { it.id in state.selectedTextIds }
        if (selStrokes.isEmpty() && selTexts.isEmpty()) return

        val dupStrokes = selStrokes.map { stroke ->
            stroke.copy(
                id = java.util.UUID.randomUUID().toString(),
                points = stroke.points.map { p -> p.copy(x = p.x + 45f, y = p.y + 45f) }
            )
        }
        val dupTexts = selTexts.map { orig ->
            orig.copy(
                id = java.util.UUID.randomUUID().toString(),
                x = orig.x + 45f,
                y = orig.y + 45f
            )
        }

        undoStack.add(CanvasAction.AddElements(dupStrokes, dupTexts))
        redoStack.clear()

        _uiState.update { s ->
            s.copy(
                strokes = s.strokes + dupStrokes,
                textElements = s.textElements + dupTexts,
                selectedStrokeIds = dupStrokes.map { it.id }.toSet(),
                selectedTextIds = dupTexts.map { it.id }.toSet(),
                canUndo = true,
                canRedo = false
            )
        }
    }

    fun deleteSelectedElement() {
        val state = _uiState.value
        val delStrokes = state.strokes.filter { it.id in state.selectedStrokeIds }
        val delTexts = state.textElements.filter { it.id in state.selectedTextIds }
        if (delStrokes.isEmpty() && delTexts.isEmpty()) return

        undoStack.add(CanvasAction.DeleteElements(delStrokes, delTexts))
        redoStack.clear()

        val sIds = delStrokes.map { it.id }.toSet()
        val tIds = delTexts.map { it.id }.toSet()
        _uiState.update { s ->
            s.copy(
                strokes = s.strokes.filterNot { it.id in sIds },
                textElements = s.textElements.filterNot { it.id in tIds },
                selectedStrokeIds = emptySet(),
                selectedTextIds = emptySet(),
                isMultiSelectActive = false,
                isTransformMode = false,
                isTrimMode = false,
                selectionMarquee = null,
                canUndo = true,
                canRedo = false
            )
        }
    }

    // SELECT & DELETE STROKES
    fun deleteSelectedStrokes() {
        deleteSelectedElement()
    }

    fun duplicateSelectedStrokes() {
        val selectedIds = _uiState.value.selectedStrokeIds
        if (selectedIds.isEmpty()) return

        val toDuplicate = _uiState.value.strokes.filter { it.id in selectedIds }
        val duplicates = toDuplicate.map { stroke ->
            val offsetPoints = stroke.points.map { p -> p.copy(x = p.x + 45f, y = p.y + 45f) }
            stroke.copy(
                id = java.util.UUID.randomUUID().toString(),
                points = offsetPoints
            )
        }

        undoStack.add(CanvasAction.AddStrokes(duplicates))
        redoStack.clear()

        val newSelectedIds = duplicates.map { it.id }.toSet()
        _uiState.update { state ->
            state.copy(
                strokes = state.strokes + duplicates,
                selectedStrokeIds = newSelectedIds,
                canUndo = true,
                canRedo = false
            )
        }
    }

    fun onTouchStart(virtualX: Float, virtualY: Float, pressure: Float = 1f) {
        if (_uiState.value.isCanvasZoomMode) return
        if (_uiState.value.isSelectMode) {
            marqueeStart = PaintPoint(virtualX, virtualY)
            _uiState.update { it.copy(selectionMarquee = Pair(marqueeStart!!, marqueeStart!!)) }
            return
        }

        inProgressPoints.clear()
        val point = PaintPoint(virtualX, virtualY, pressure)
        inProgressPoints.add(point)
        _uiState.update { it.copy(currentStrokePoints = inProgressPoints.toList()) }
    }

    fun onTouchMove(virtualX: Float, virtualY: Float, pressure: Float = 1f) {
        if (_uiState.value.isCanvasZoomMode) return
        if (_uiState.value.isSelectMode) {
            val start = marqueeStart ?: PaintPoint(virtualX, virtualY)
            _uiState.update { it.copy(selectionMarquee = Pair(start, PaintPoint(virtualX, virtualY))) }
            return
        }

        val useAutoSmooth = _uiState.value.currentBrush.supportsAutoSmooth
        val smoothing = _uiState.value.strokeSmoothing
        val smoothedX: Float
        val smoothedY: Float

        if (useAutoSmooth && smoothing.weight > 0f && inProgressPoints.isNotEmpty()) {
            val lastPoint = inProgressPoints.last()
            smoothedX = lastPoint.x * smoothing.weight + virtualX * (1f - smoothing.weight)
            smoothedY = lastPoint.y * smoothing.weight + virtualY * (1f - smoothing.weight)
        } else {
            smoothedX = virtualX
            smoothedY = virtualY
        }

        val point = PaintPoint(smoothedX, smoothedY, pressure)
        inProgressPoints.add(point)
        _uiState.update { it.copy(currentStrokePoints = inProgressPoints.toList()) }
    }

    fun onTouchEnd() {
        if (_uiState.value.isCanvasZoomMode) {
            inProgressPoints.clear()
            marqueeStart = null
            return
        }
        if (_uiState.value.isSelectMode) {
            val marquee = _uiState.value.selectionMarquee
            if (marquee != null) {
                val p1 = marquee.first
                val p2 = marquee.second
                val minX = minOf(p1.x, p2.x)
                val maxX = maxOf(p1.x, p2.x)
                val minY = minOf(p1.y, p2.y)
                val maxY = maxOf(p1.y, p2.y)

                val isTap = (maxX - minX) < 15f && (maxY - minY) < 15f

                if (isTap) {
                    val hitText = StrokeSmoother.hitTestText(_uiState.value.textElements, p1.x, p1.y, extraTolerance = 35f)
                    if (hitText != null) {
                        _uiState.update { state ->
                            val current = state.selectedTextIds
                            val updated = if (hitText.id in current) current - hitText.id else current + hitText.id
                            state.copy(selectedTextIds = updated, selectionMarquee = null)
                        }
                    } else {
                        val hitStroke = StrokeSmoother.hitTestStroke(_uiState.value.strokes, p1.x, p1.y, extraTolerance = 35f)
                        if (hitStroke != null) {
                            _uiState.update { state ->
                                val current = state.selectedStrokeIds
                                val updated = if (hitStroke.id in current) current - hitStroke.id else current + hitStroke.id
                                state.copy(selectedStrokeIds = updated, selectionMarquee = null)
                            }
                        } else {
                            _uiState.update {
                                it.copy(
                                    selectedStrokeIds = emptySet(),
                                    selectedTextIds = emptySet(),
                                    selectionMarquee = null
                                )
                            }
                        }
                    }
                } else {
                    val enclosedStrokes = _uiState.value.strokes.filter { stroke ->
                        stroke.points.any { pt ->
                            pt.x in minX..maxX && pt.y in minY..maxY
                        }
                    }.map { it.id }.toSet()

                    val enclosedTexts = _uiState.value.textElements.filter { elem ->
                        val b = StrokeSmoother.estimateTextBounds(elem)
                        b[2] >= minX && b[0] <= maxX && b[3] >= minY && b[1] <= maxY
                    }.map { it.id }.toSet()

                    _uiState.update {
                        it.copy(
                            selectedStrokeIds = enclosedStrokes,
                            selectedTextIds = enclosedTexts,
                            selectionMarquee = null
                        )
                    }
                }
            }
            marqueeStart = null
            return
        }

        if (inProgressPoints.isEmpty()) return
        val currentState = _uiState.value
        val rawPts = inProgressPoints.toList()
        val smoothPts = if (currentState.currentBrush.supportsAutoSmooth && rawPts.size >= 3) {
            StrokeSmoother.smoothStroke(rawPts, currentState.strokeSmoothing)
        } else {
            rawPts
        }
        val stroke = PaintStroke(
            brushType = currentState.currentBrush,
            color = if (currentState.currentBrush == BrushType.ERASER) Color.White else currentState.selectedColor,
            strokeWidth = currentState.strokeWidth,
            alpha = currentState.strokeAlpha,
            points = smoothPts,
            drawBehind = currentState.currentBrush == BrushType.FILL_BRUSH && currentState.fillBrushPlacement == FillBrushPlacement.BEHIND,
            gradient = if (currentState.currentBrush == BrushType.ERASER) null else currentState.selectedGradient
        )
        val suggestion = if (currentState.currentBrush.supportsShapeAutoSmooth) {
            ShapeDetector.detect(stroke.copy(points = rawPts))
        } else {
            null
        }
        inProgressPoints.clear()

        undoStack.add(CanvasAction.AddStroke(stroke))
        redoStack.clear()

        _uiState.update { state ->
            state.copy(
                strokes = state.strokes + stroke,
                currentStrokePoints = emptyList(),
                pendingShapeSuggestion = suggestion,
                canUndo = undoStack.isNotEmpty(),
                canRedo = false
            )
        }
    }

    fun commitStroke(stroke: PaintStroke) {
        if (stroke.points.isEmpty()) return
        val polishedStroke = if (stroke.brushType.supportsAutoSmooth && stroke.points.size >= 3) {
            stroke.copy(
                points = StrokeSmoother.smoothStroke(stroke.points, _uiState.value.strokeSmoothing)
            )
        } else {
            stroke
        }
        val suggestion = if (stroke.brushType.supportsShapeAutoSmooth) {
            ShapeDetector.detect(stroke.copy(id = polishedStroke.id))
        } else {
            null
        }

        undoStack.add(CanvasAction.AddStroke(polishedStroke))
        redoStack.clear()

        _uiState.update { state ->
            state.copy(
                strokes = state.strokes + polishedStroke,
                currentStrokePoints = emptyList(),
                pendingShapeSuggestion = suggestion,
                canUndo = true,
                canRedo = false
            )
        }
    }

    fun confirmShapeSuggestion() {
        val suggestion = _uiState.value.pendingShapeSuggestion ?: return
        val target = _uiState.value.strokes.find { it.id == suggestion.strokeId } ?: run {
            dismissShapeSuggestion()
            return
        }
        val after = target.copy(points = suggestion.suggestedPoints)
        undoStack.add(CanvasAction.TransformStrokes(listOf(target), listOf(after)))
        redoStack.clear()

        _uiState.update { state ->
            state.copy(
                strokes = state.strokes.map { if (it.id == target.id) after else it },
                pendingShapeSuggestion = null,
                canUndo = true,
                canRedo = false
            )
        }
    }

    fun dismissShapeSuggestion() {
        if (_uiState.value.pendingShapeSuggestion != null) {
            _uiState.update { it.copy(pendingShapeSuggestion = null) }
        }
    }

    fun undo() {
        if (undoStack.isEmpty()) return
        val lastAction = undoStack.removeAt(undoStack.lastIndex)
        redoStack.add(lastAction)
        _uiState.update { it.copy(pendingShapeSuggestion = null) }

        when (lastAction) {
            is CanvasAction.AddStroke -> {
                _uiState.update { state ->
                    state.copy(
                        strokes = state.strokes.filterNot { it.id == lastAction.stroke.id },
                        selectedStrokeIds = state.selectedStrokeIds - lastAction.stroke.id,
                        canUndo = undoStack.isNotEmpty(),
                        canRedo = true
                    )
                }
            }
            is CanvasAction.AddStrokes -> {
                val addedIds = lastAction.strokes.map { it.id }.toSet()
                _uiState.update { state ->
                    state.copy(
                        strokes = state.strokes.filterNot { it.id in addedIds },
                        selectedStrokeIds = state.selectedStrokeIds - addedIds,
                        canUndo = undoStack.isNotEmpty(),
                        canRedo = true
                    )
                }
            }
            is CanvasAction.DeleteStrokes -> {
                _uiState.update { state ->
                    state.copy(
                        strokes = state.strokes + lastAction.strokes,
                        canUndo = undoStack.isNotEmpty(),
                        canRedo = true
                    )
                }
            }
            is CanvasAction.TransformStrokes -> {
                val beforeMap = lastAction.before.associateBy { it.id }
                _uiState.update { state ->
                    state.copy(
                        strokes = state.strokes.map { beforeMap[it.id] ?: it },
                        canUndo = undoStack.isNotEmpty(),
                        canRedo = true
                    )
                }
            }
            is CanvasAction.ReplaceStroke -> {
                val afterIds = lastAction.after.map { it.id }.toSet()
                _uiState.update { state ->
                    state.copy(
                        strokes = spliceStrokeGroupReplacement(state.strokes, afterIds, listOf(lastAction.before)),
                        selectedStrokeIds = (state.selectedStrokeIds - afterIds) + lastAction.before.id,
                        canUndo = undoStack.isNotEmpty(),
                        canRedo = true
                    )
                }
            }
            is CanvasAction.AddText -> {
                _uiState.update { state ->
                    state.copy(
                        textElements = state.textElements.filterNot { it.id == lastAction.text.id },
                        selectedTextIds = state.selectedTextIds - lastAction.text.id,
                        canUndo = undoStack.isNotEmpty(),
                        canRedo = true
                    )
                }
            }
            is CanvasAction.RemoveText -> {
                _uiState.update { state ->
                    state.copy(
                        textElements = state.textElements + lastAction.text,
                        canUndo = undoStack.isNotEmpty(),
                        canRedo = true
                    )
                }
            }
            is CanvasAction.UpdateText -> {
                _uiState.update { state ->
                    state.copy(
                        textElements = state.textElements.map { if (it.id == lastAction.before.id) lastAction.before else it },
                        canUndo = undoStack.isNotEmpty(),
                        canRedo = true
                    )
                }
            }
            is CanvasAction.MoveText -> {
                _uiState.update { state ->
                    state.copy(
                        textElements = state.textElements.map {
                            if (it.id == lastAction.id) it.copy(x = lastAction.oldX, y = lastAction.oldY) else it
                        },
                        canUndo = undoStack.isNotEmpty(),
                        canRedo = true
                    )
                }
            }
            is CanvasAction.TransformElements -> {
                val sMap = lastAction.beforeStrokes.associateBy { it.id }
                val tMap = lastAction.beforeTexts.associateBy { it.id }
                _uiState.update { state ->
                    state.copy(
                        strokes = if (sMap.isEmpty()) state.strokes else state.strokes.map { sMap[it.id] ?: it },
                        textElements = if (tMap.isEmpty()) state.textElements else state.textElements.map { tMap[it.id] ?: it },
                        canUndo = undoStack.isNotEmpty(),
                        canRedo = true
                    )
                }
            }
            is CanvasAction.AddElements -> {
                val sIds = lastAction.strokes.map { it.id }.toSet()
                val tIds = lastAction.texts.map { it.id }.toSet()
                _uiState.update { state ->
                    state.copy(
                        strokes = state.strokes.filterNot { it.id in sIds },
                        textElements = state.textElements.filterNot { it.id in tIds },
                        selectedStrokeIds = state.selectedStrokeIds - sIds,
                        selectedTextIds = state.selectedTextIds - tIds,
                        canUndo = undoStack.isNotEmpty(),
                        canRedo = true
                    )
                }
            }
            is CanvasAction.DeleteElements -> {
                _uiState.update { state ->
                    state.copy(
                        strokes = state.strokes + lastAction.strokes,
                        textElements = state.textElements + lastAction.texts,
                        canUndo = undoStack.isNotEmpty(),
                        canRedo = true
                    )
                }
            }
            is CanvasAction.ClearCanvas -> {
                _uiState.update { state ->
                    state.copy(
                        strokes = lastAction.oldStrokes,
                        textElements = lastAction.oldTexts,
                        canUndo = undoStack.isNotEmpty(),
                        canRedo = true
                    )
                }
            }
        }
    }

    fun redo() {
        if (redoStack.isEmpty()) return
        val action = redoStack.removeAt(redoStack.lastIndex)
        undoStack.add(action)
        _uiState.update { it.copy(pendingShapeSuggestion = null) }

        when (action) {
            is CanvasAction.AddStroke -> {
                _uiState.update { state ->
                    state.copy(
                        strokes = state.strokes + action.stroke,
                        canUndo = true,
                        canRedo = redoStack.isNotEmpty()
                    )
                }
            }
            is CanvasAction.AddStrokes -> {
                _uiState.update { state ->
                    state.copy(
                        strokes = state.strokes + action.strokes,
                        canUndo = true,
                        canRedo = redoStack.isNotEmpty()
                    )
                }
            }
            is CanvasAction.DeleteStrokes -> {
                val deleteIds = action.strokes.map { it.id }.toSet()
                _uiState.update { state ->
                    state.copy(
                        strokes = state.strokes.filterNot { it.id in deleteIds },
                        selectedStrokeIds = state.selectedStrokeIds - deleteIds,
                        canUndo = true,
                        canRedo = redoStack.isNotEmpty()
                    )
                }
            }
            is CanvasAction.TransformStrokes -> {
                val afterMap = action.after.associateBy { it.id }
                _uiState.update { state ->
                    state.copy(
                        strokes = state.strokes.map { afterMap[it.id] ?: it },
                        canUndo = true,
                        canRedo = redoStack.isNotEmpty()
                    )
                }
            }
            is CanvasAction.ReplaceStroke -> {
                _uiState.update { state ->
                    state.copy(
                        strokes = spliceStrokeReplacement(state.strokes, action.before.id, action.after),
                        selectedStrokeIds = (state.selectedStrokeIds - action.before.id) + action.after.map { it.id },
                        canUndo = true,
                        canRedo = redoStack.isNotEmpty()
                    )
                }
            }
            is CanvasAction.AddText -> {
                _uiState.update { state ->
                    state.copy(
                        textElements = state.textElements + action.text,
                        canUndo = true,
                        canRedo = redoStack.isNotEmpty()
                    )
                }
            }
            is CanvasAction.RemoveText -> {
                _uiState.update { state ->
                    state.copy(
                        textElements = state.textElements.filterNot { it.id == action.text.id },
                        selectedTextIds = state.selectedTextIds - action.text.id,
                        canUndo = true,
                        canRedo = redoStack.isNotEmpty()
                    )
                }
            }
            is CanvasAction.UpdateText -> {
                _uiState.update { state ->
                    state.copy(
                        textElements = state.textElements.map { if (it.id == action.after.id) action.after else it },
                        canUndo = true,
                        canRedo = redoStack.isNotEmpty()
                    )
                }
            }
            is CanvasAction.MoveText -> {
                _uiState.update { state ->
                    state.copy(
                        textElements = state.textElements.map {
                            if (it.id == action.id) it.copy(x = action.newX, y = action.newY) else it
                        },
                        canUndo = true,
                        canRedo = redoStack.isNotEmpty()
                    )
                }
            }
            is CanvasAction.TransformElements -> {
                val sMap = action.afterStrokes.associateBy { it.id }
                val tMap = action.afterTexts.associateBy { it.id }
                _uiState.update { state ->
                    state.copy(
                        strokes = if (sMap.isEmpty()) state.strokes else state.strokes.map { sMap[it.id] ?: it },
                        textElements = if (tMap.isEmpty()) state.textElements else state.textElements.map { tMap[it.id] ?: it },
                        canUndo = true,
                        canRedo = redoStack.isNotEmpty()
                    )
                }
            }
            is CanvasAction.AddElements -> {
                _uiState.update { state ->
                    state.copy(
                        strokes = state.strokes + action.strokes,
                        textElements = state.textElements + action.texts,
                        canUndo = true,
                        canRedo = redoStack.isNotEmpty()
                    )
                }
            }
            is CanvasAction.DeleteElements -> {
                val sIds = action.strokes.map { it.id }.toSet()
                val tIds = action.texts.map { it.id }.toSet()
                _uiState.update { state ->
                    state.copy(
                        strokes = state.strokes.filterNot { it.id in sIds },
                        textElements = state.textElements.filterNot { it.id in tIds },
                        selectedStrokeIds = state.selectedStrokeIds - sIds,
                        selectedTextIds = state.selectedTextIds - tIds,
                        canUndo = true,
                        canRedo = redoStack.isNotEmpty()
                    )
                }
            }
            is CanvasAction.ClearCanvas -> {
                _uiState.update { state ->
                    state.copy(
                        strokes = emptyList(),
                        textElements = emptyList(),
                        canUndo = true,
                        canRedo = redoStack.isNotEmpty()
                    )
                }
            }
        }
    }

    fun clearCanvas() {
        val currentStrokes = _uiState.value.strokes
        val currentTexts = _uiState.value.textElements
        if (currentStrokes.isEmpty() && currentTexts.isEmpty()) return

        undoStack.add(CanvasAction.ClearCanvas(currentStrokes, currentTexts))
        redoStack.clear()

        _uiState.update {
            it.copy(
                strokes = emptyList(),
                textElements = emptyList(),
                currentStrokePoints = emptyList(),
                selectedStrokeIds = emptySet(),
                selectedTextIds = emptySet(),
                isMultiSelectActive = false,
                pendingShapeSuggestion = null,
                canUndo = true,
                canRedo = false
            )
        }
    }

    // REFERENCE IMAGE TRACING LAYER (ZOOM, PAN, OPACITY & LOCK)
    fun loadReferenceImage(context: Context, uri: Uri) {
        viewModelScope.launch(Dispatchers.IO) {
            try {
                val inputStream = context.contentResolver.openInputStream(uri)
                val boundsOptions = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeStream(inputStream, null, boundsOptions)
                inputStream?.close()

                var sampleSize = 1
                val maxDim = 2048
                while (boundsOptions.outWidth / sampleSize > maxDim || boundsOptions.outHeight / sampleSize > maxDim) {
                    sampleSize *= 2
                }

                val decodeOptions = BitmapFactory.Options().apply {
                    inSampleSize = sampleSize
                    inPreferredConfig = Bitmap.Config.ARGB_8888
                }
                val stream = context.contentResolver.openInputStream(uri)
                val bitmap = BitmapFactory.decodeStream(stream, null, decodeOptions)
                stream?.close()

                if (bitmap != null) {
                    withContext(Dispatchers.Main) {
                        _uiState.update {
                            it.copy(
                                referenceLayer = ReferenceLayer(
                                    uri = uri,
                                    bitmap = bitmap,
                                    opacity = 0.5f,
                                    isLocked = false, // Unlocked initially so user can zoom & position on canvas!
                                    isVisible = true,
                                    includeInExport = false,
                                    offsetX = 0f,
                                    offsetY = 0f,
                                    scale = 1f
                                ),
                                isReferenceControlOpen = false
                            )
                        }
                    }
                }
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }
    }

    fun setReferenceOpacity(opacity: Float) {
        _uiState.update { state ->
            state.copy(referenceLayer = state.referenceLayer?.copy(opacity = opacity.coerceIn(0.05f, 1.0f)))
        }
    }

    fun setReferenceScale(scale: Float) {
        _uiState.update { state ->
            state.copy(referenceLayer = state.referenceLayer?.copy(scale = scale.coerceIn(0.25f, 5.0f)))
        }
    }

    fun updateReferenceTransform(offsetX: Float, offsetY: Float, scale: Float) {
        _uiState.update { state ->
            state.copy(
                referenceLayer = state.referenceLayer?.copy(
                    offsetX = offsetX,
                    offsetY = offsetY,
                    scale = scale.coerceIn(0.25f, 5.0f)
                )
            )
        }
    }

    fun resetReferenceTransform() {
        _uiState.update { state ->
            state.copy(
                referenceLayer = state.referenceLayer?.copy(
                    offsetX = 0f,
                    offsetY = 0f,
                    scale = 1f
                )
            )
        }
    }

    fun toggleReferenceLock() {
        _uiState.update { state ->
            state.copy(referenceLayer = state.referenceLayer?.copy(isLocked = !(state.referenceLayer.isLocked)))
        }
    }

    fun toggleReferenceVisibility() {
        _uiState.update { state ->
            state.copy(referenceLayer = state.referenceLayer?.copy(isVisible = !(state.referenceLayer.isVisible)))
        }
    }

    fun removeReferenceImage() {
        _uiState.value.referenceLayer?.bitmap?.recycle()
        _uiState.update { it.copy(referenceLayer = null, isReferenceControlOpen = false) }
    }

    fun toggleReferenceControlSheet() {
        _uiState.update { it.copy(isReferenceControlOpen = !it.isReferenceControlOpen) }
    }

    // TEXT TOOLS
    fun saveTextElement(text: String, fontSize: Float, color: Color, backgroundColor: Color?, isBold: Boolean, isItalic: Boolean) {
        val editing = _uiState.value.editingTextElement
        val (vW, vH) = _uiState.value.canvasSize.getVirtualDimensions()

        if (editing != null) {
            val updated = editing.copy(
                text = text,
                fontSize = fontSize,
                color = color,
                backgroundColor = backgroundColor,
                isBold = isBold,
                isItalic = isItalic
            )
            undoStack.add(CanvasAction.UpdateText(editing, updated))
            redoStack.clear()
            _uiState.update { state ->
                state.copy(
                    textElements = state.textElements.map { if (it.id == editing.id) updated else it },
                    isTextEditorOpen = false,
                    editingTextElement = null,
                    canUndo = true,
                    canRedo = false
                )
            }
        } else {
            val newElement = TextElement(
                text = text,
                x = vW * 0.25f,
                y = vH * 0.45f,
                fontSize = fontSize,
                color = color,
                backgroundColor = backgroundColor,
                isBold = isBold,
                isItalic = isItalic
            )
            undoStack.add(CanvasAction.AddText(newElement))
            redoStack.clear()

            _uiState.update { state ->
                state.copy(
                    textElements = state.textElements + newElement,
                    selectedTextIds = setOf(newElement.id),
                    selectedStrokeIds = emptySet(),
                    isTextEditorOpen = false,
                    editingTextElement = null,
                    canUndo = true,
                    canRedo = false
                )
            }
        }
    }

    fun updateTextPosition(id: String, newX: Float, newY: Float) {
        _uiState.update { state ->
            state.copy(
                textElements = state.textElements.map {
                    if (it.id == id) it.copy(x = newX, y = newY) else it
                }
            )
        }
    }

    fun commitTextMove(id: String, oldX: Float, oldY: Float) {
        val current = _uiState.value.textElements.find { it.id == id } ?: return
        if (hypot(current.x - oldX, current.y - oldY) < 0.5f) return
        undoStack.add(CanvasAction.MoveText(id, oldX, oldY, current.x, current.y))
        redoStack.clear()
        _uiState.update { it.copy(canUndo = true, canRedo = false) }
    }

    fun deleteTextElement(id: String) {
        val elem = _uiState.value.textElements.find { it.id == id } ?: return
        undoStack.add(CanvasAction.RemoveText(elem))
        redoStack.clear()

        _uiState.update { state ->
            state.copy(
                textElements = state.textElements.filterNot { it.id == id },
                selectedTextIds = state.selectedTextIds - id,
                canUndo = true,
                canRedo = false
            )
        }
    }

    fun openTextEditor(element: TextElement? = null) {
        _uiState.update {
            it.copy(
                isTextEditorOpen = true,
                editingTextElement = element
            )
        }
    }

    fun closeTextEditor() {
        _uiState.update {
            it.copy(
                isTextEditorOpen = false,
                editingTextElement = null
            )
        }
    }

    fun openExportDialog() {
        _uiState.update { it.copy(isExportDialogOpen = true, exportResult = null) }
    }

    fun closeExportDialog() {
        _uiState.update { it.copy(isExportDialogOpen = false) }
    }

    fun openArtboardSettings() {
        _uiState.update { it.copy(isArtboardSettingsOpen = true) }
    }

    fun closeArtboardSettings() {
        _uiState.update { it.copy(isArtboardSettingsOpen = false) }
    }

    fun openColorPicker(target: ColorPickerTarget = ColorPickerTarget.BRUSH) {
        _uiState.update { it.copy(isColorPickerOpen = true, colorPickerTarget = target) }
    }

    fun closeColorPicker() {
        _uiState.update { it.copy(isColorPickerOpen = false, colorPickerTarget = ColorPickerTarget.BRUSH) }
    }

    fun openBrushSettings() {
        _uiState.update { it.copy(isBrushSettingsOpen = true) }
    }

    fun closeBrushSettings() {
        _uiState.update { it.copy(isBrushSettingsOpen = false) }
    }

    fun exportArtwork(context: Context, config: ExportConfig) {
        viewModelScope.launch {
            _uiState.update { it.copy(isExporting = true, exportResult = null) }
            val state = _uiState.value
            val result = ArtExporter.exportArtwork(
                context = context,
                aspectRatio = state.aspectRatio,
                artboardBg = state.artboardBackground,
                strokes = state.strokes,
                textElements = state.textElements,
                referenceLayer = state.referenceLayer,
                config = config,
                canvasSize = state.canvasSize
            )
            _uiState.update { it.copy(isExporting = false, exportResult = result) }
        }
    }

    fun exportAndSaveToGallery(context: Context, config: ExportConfig, onDone: (Boolean, String) -> Unit = { _, _ -> }) {
        viewModelScope.launch {
            _uiState.update { it.copy(isExporting = true, exportResult = null) }
            val state = _uiState.value
            val result = ArtExporter.exportArtwork(
                context = context,
                aspectRatio = state.aspectRatio,
                artboardBg = state.artboardBackground,
                strokes = state.strokes,
                textElements = state.textElements,
                referenceLayer = state.referenceLayer,
                config = config,
                canvasSize = state.canvasSize
            )
            if (result.success && result.file != null) {
                val savedUri = ArtExporter.saveToPublicGallery(context, result.file, result.format)
                val finalResult = if (savedUri != null) {
                    result.copy(
                        uri = savedUri,
                        message = "Saved ${result.file.name} (${result.width}x${result.height} • ${config.dpi} DPI)"
                    )
                } else {
                    result.copy(message = "Saved ${result.file.name} (${result.width}x${result.height})")
                }
                _uiState.update { it.copy(isExporting = false, exportResult = finalResult) }
                onDone(true, finalResult.message)
            } else {
                _uiState.update { it.copy(isExporting = false, exportResult = result) }
                onDone(false, result.message)
            }
        }
    }

    fun exportAndShare(context: Context, config: ExportConfig) {
        viewModelScope.launch {
            _uiState.update { it.copy(isExporting = true, exportResult = null) }
            val state = _uiState.value
            val result = ArtExporter.exportArtwork(
                context = context,
                aspectRatio = state.aspectRatio,
                artboardBg = state.artboardBackground,
                strokes = state.strokes,
                textElements = state.textElements,
                referenceLayer = state.referenceLayer,
                config = config,
                canvasSize = state.canvasSize
            )
            _uiState.update { it.copy(isExporting = false, exportResult = result) }
            if (result.success && result.file != null) {
                ArtExporter.shareFile(context, result.file, result.format)
            }
        }
    }

    fun clearExportResult() {
        _uiState.update { it.copy(exportResult = null) }
    }

    private fun spliceStrokeReplacement(
        strokes: List<PaintStroke>,
        targetId: String,
        replacements: List<PaintStroke>
    ): List<PaintStroke> {
        val out = ArrayList<PaintStroke>(strokes.size + replacements.size)
        for (st in strokes) {
            if (st.id == targetId) {
                out.addAll(replacements)
            } else {
                out.add(st)
            }
        }
        return out
    }

    private fun spliceStrokeGroupReplacement(
        strokes: List<PaintStroke>,
        removeIds: Set<String>,
        replacements: List<PaintStroke>
    ): List<PaintStroke> {
        if (removeIds.isEmpty()) return strokes + replacements
        val out = ArrayList<PaintStroke>(strokes.size + replacements.size)
        var inserted = false
        for (st in strokes) {
            if (st.id in removeIds) {
                if (!inserted) {
                    out.addAll(replacements)
                    inserted = true
                }
            } else {
                out.add(st)
            }
        }
        if (!inserted) {
            out.addAll(replacements)
        }
        return out
    }
}
