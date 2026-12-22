package com.example.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddCircleOutline
import androidx.compose.material.icons.filled.BlurOn
import androidx.compose.material.icons.filled.Brush
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ColorLens
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.ContentCut
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.OpenWith
import androidx.compose.material.icons.filled.SelectAll
import androidx.compose.material.icons.filled.Transform
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.model.ColorShadeGenerator
import com.example.model.ElementShadow
import com.example.model.PaintStroke
import com.example.model.ShadowDirection
import com.example.model.TextElement
import com.example.ui.theme.StudioBorder
import com.example.ui.theme.StudioPrimary
import com.example.ui.theme.StudioPrimaryLight
import com.example.ui.theme.StudioSecondary
import com.example.ui.theme.StudioSurface
import com.example.ui.theme.StudioSurfaceVariant
import com.example.ui.theme.StudioTextMuted
import com.example.ui.theme.StudioTextPrimary
import com.example.ui.theme.StudioTextSecondary

private enum class ElementToolTab(val label: String) {
    COLOR("Size & Color"),
    TRANSFORM("Transform"),
    TRIM("Trim Side"),
    TAPER("Brush Tip"),
    SHADOW("Shadow")
}

@Composable
fun ElementTransformBar(
    selectedStrokes: List<PaintStroke>,
    selectedTexts: List<TextElement>,
    isMultiSelectActive: Boolean,
    isTransformMode: Boolean,
    isTrimMode: Boolean = false,
    junctionCount: Int = 0,
    onSetTransformMode: (Boolean) -> Unit,
    onSetTrimMode: (Boolean) -> Unit = {},
    onToggleMultiSelect: () -> Unit,
    onSelectAll: () -> Unit,
    onDuplicate: () -> Unit,
    onDelete: () -> Unit,
    onDone: () -> Unit,
    onEditText: (TextElement) -> Unit,
    onOpenColorPicker: () -> Unit,
    onSelectColor: (Color) -> Unit,
    onOpenShadowColorPicker: () -> Unit,
    onApplyShadowImmediate: (ElementShadow) -> Unit,
    onUpdateShadowLive: (ElementShadow) -> Unit,
    onCommitTextShadow: (baseText: TextElement) -> Unit,
    onFreeTransformLive: (
        baseStrokes: List<PaintStroke>,
        baseTexts: List<TextElement>,
        scaleX: Float,
        scaleY: Float,
        rotationDegrees: Float,
        skewX: Float
    ) -> Unit,
    onCommitElementsTransform: (baseStrokes: List<PaintStroke>, baseTexts: List<TextElement>) -> Unit,
    onFlipElements: (horizontal: Boolean) -> Unit,
    onUpdateStrokeTaperLive: (startScale: Float, endScale: Float, strokeWidth: Float?) -> Unit,
    onApplyStrokeTaperImmediate: (startScale: Float, endScale: Float, strokeWidth: Float?) -> Unit
) {
    val hasStrokes = selectedStrokes.isNotEmpty()
    val singleText = selectedTexts.singleOrNull()?.takeIf { selectedStrokes.isEmpty() }

    val availableTabs = remember(hasStrokes) {
        if (hasStrokes) {
            listOf(ElementToolTab.COLOR, ElementToolTab.TRANSFORM, ElementToolTab.TRIM, ElementToolTab.TAPER, ElementToolTab.SHADOW)
        } else {
            listOf(ElementToolTab.COLOR, ElementToolTab.TRANSFORM, ElementToolTab.SHADOW)
        }
    }
    var activeTab by remember {
        mutableStateOf(
            when {
                isTrimMode && hasStrokes -> ElementToolTab.TRIM
                isTransformMode -> ElementToolTab.TRANSFORM
                else -> ElementToolTab.COLOR
            }
        )
    }
    LaunchedEffect(isTransformMode, isTrimMode) {
        when {
            isTrimMode && hasStrokes -> activeTab = ElementToolTab.TRIM
            isTransformMode -> activeTab = ElementToolTab.TRANSFORM
            activeTab == ElementToolTab.TRANSFORM && !isTransformMode -> activeTab = ElementToolTab.COLOR
            activeTab == ElementToolTab.TRIM && !isTrimMode -> activeTab = ElementToolTab.COLOR
        }
    }
    LaunchedEffect(hasStrokes) {
        if (!hasStrokes && (activeTab == ElementToolTab.TAPER || activeTab == ElementToolTab.TRIM)) {
            activeTab = ElementToolTab.COLOR
            onSetTransformMode(false)
            onSetTrimMode(false)
        }
    }

    val selectionKey = remember(selectedStrokes.map { it.id }, selectedTexts.map { it.id }) {
        selectedStrokes.joinToString(",") { it.id } + "|" + selectedTexts.joinToString(",") { it.id }
    }

    var freeScaleX by remember(selectionKey) { mutableFloatStateOf(1f) }
    var freeScaleY by remember(selectionKey) { mutableFloatStateOf(1f) }
    var freeRotation by remember(selectionKey) { mutableFloatStateOf(0f) }
    var freeSkewX by remember(selectionKey) { mutableFloatStateOf(0f) }
    var baseStrokesSnapshot by remember(selectionKey) { mutableStateOf(selectedStrokes) }
    var baseTextsSnapshot by remember(selectionKey) { mutableStateOf(selectedTexts) }
    var snapshotVersion by remember(selectionKey) { mutableIntStateOf(0) }

    LaunchedEffect(selectedStrokes, selectedTexts, snapshotVersion) {
        if (freeScaleX == 1f && freeScaleY == 1f && freeRotation == 0f && freeSkewX == 0f) {
            baseStrokesSnapshot = selectedStrokes
            baseTextsSnapshot = selectedTexts
        }
    }

    // Taper controller state
    val firstStroke = selectedStrokes.firstOrNull()
    var startTaper by remember(selectionKey, firstStroke?.startWidthScale) {
        mutableFloatStateOf(firstStroke?.startWidthScale ?: 1f)
    }
    var endTaper by remember(selectionKey, firstStroke?.endWidthScale) {
        mutableFloatStateOf(firstStroke?.endWidthScale ?: 1f)
    }
    var baseStrokeWidth by remember(selectionKey, firstStroke?.strokeWidth) {
        mutableFloatStateOf(firstStroke?.strokeWidth ?: 14f)
    }
    var taperSnapshotStrokes by remember(selectionKey) { mutableStateOf<List<PaintStroke>?>(null) }

    val currentShadow = selectedStrokes.firstOrNull()?.shadow
        ?: selectedTexts.firstOrNull()?.shadow
        ?: ElementShadow(enabled = false)
    var shadowSnapshotStrokes by remember(selectionKey) { mutableStateOf<List<PaintStroke>?>(null) }
    var shadowSnapshotTexts by remember(selectionKey) { mutableStateOf<List<TextElement>?>(null) }

    val titleText = when {
        selectedStrokes.isNotEmpty() && selectedTexts.isNotEmpty() ->
            "${selectedStrokes.size + selectedTexts.size} Elements Selected"
        selectedStrokes.size > 1 -> "${selectedStrokes.size} Strokes Selected"
        selectedStrokes.size == 1 -> "1 Stroke Selected"
        selectedTexts.size > 1 -> "${selectedTexts.size} Texts Selected"
        else -> "Text Element"
    }

    Surface(
        modifier = Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .testTag("element_transform_bar"),
        color = StudioSurface,
        tonalElevation = 8.dp,
        border = androidx.compose.foundation.BorderStroke(1.dp, StudioSecondary.copy(alpha = 0.7f)),
        shape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 8.dp)
        ) {
            // Top Action Row: Count, Multi-Select, Select All, Edit(Text), Duplicate, Delete, Done
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(
                        imageVector = Icons.Default.OpenWith,
                        contentDescription = null,
                        tint = StudioSecondary,
                        modifier = Modifier.size(15.dp)
                    )
                    Column {
                        Text(
                            text = titleText,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = StudioTextPrimary,
                            maxLines = 1
                        )
                        Text(
                            text = when {
                                isTrimMode -> "Trim ON: Tap side of junction dot to delete"
                                isTransformMode -> "Transform ON: Stretch, Rotate, Skew & Flip"
                                else -> "Drag to Move • Drag Corners to Resize"
                            },
                            fontSize = 9.sp,
                            color = if (isTrimMode) Color(0xFFFBBF24) else StudioSecondary,
                            maxLines = 1
                        )
                    }
                }

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(3.dp)
                ) {
                    if (singleText != null) {
                        IconButton(
                            onClick = { onEditText(singleText) },
                            modifier = Modifier.size(32.dp).testTag("element_edit_text_button")
                        ) {
                            Icon(Icons.Default.Edit, contentDescription = "Edit Text", tint = StudioPrimaryLight, modifier = Modifier.size(17.dp))
                        }
                    }

                    IconButton(
                        onClick = onDuplicate,
                        modifier = Modifier.size(32.dp).testTag("element_duplicate_button")
                    ) {
                        Icon(Icons.Default.ContentCopy, contentDescription = "Duplicate", tint = Color.White, modifier = Modifier.size(17.dp))
                    }

                    IconButton(
                        onClick = onDelete,
                        modifier = Modifier.size(32.dp).testTag("element_delete_button")
                    ) {
                        Icon(Icons.Default.Delete, contentDescription = "Delete", tint = Color(0xFFF43F5E), modifier = Modifier.size(18.dp))
                    }

                    Button(
                        onClick = onDone,
                        colors = ButtonDefaults.buttonColors(containerColor = StudioPrimary),
                        shape = RoundedCornerShape(10.dp),
                        contentPadding = PaddingValues(horizontal = 9.dp, vertical = 2.dp),
                        modifier = Modifier.height(30.dp).testTag("element_done_button")
                    ) {
                        Icon(Icons.Default.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(14.dp))
                        Spacer(modifier = Modifier.width(3.dp))
                        Text("Done", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Color.White)
                    }
                }
            }

            Spacer(modifier = Modifier.height(6.dp))

            // Multi-Select Controls + Tabs Row
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                // + Multi-Select toggle pill
                Surface(
                    color = if (isMultiSelectActive) StudioSecondary.copy(alpha = 0.25f) else StudioSurfaceVariant,
                    shape = RoundedCornerShape(10.dp),
                    border = androidx.compose.foundation.BorderStroke(
                        1.dp,
                        if (isMultiSelectActive) StudioSecondary else StudioBorder
                    ),
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .clickable { onToggleMultiSelect() }
                        .testTag("element_multi_select_toggle")
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.AddCircleOutline,
                            contentDescription = "Multi Select",
                            tint = if (isMultiSelectActive) StudioSecondary else StudioTextSecondary,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = if (isMultiSelectActive) "Multi ON" else "+ Multi",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (isMultiSelectActive) StudioSecondary else StudioTextPrimary
                        )
                    }
                }

                // Select All button
                Surface(
                    color = StudioSurfaceVariant,
                    shape = RoundedCornerShape(10.dp),
                    border = androidx.compose.foundation.BorderStroke(1.dp, StudioPrimary.copy(alpha = 0.65f)),
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .clickable { onSelectAll() }
                        .testTag("element_select_all_button")
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.SelectAll,
                            contentDescription = "Select All Elements",
                            tint = StudioPrimaryLight,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = "Select All",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = StudioPrimaryLight
                        )
                    }
                }

                availableTabs.forEach { tab ->
                    val isSelected = activeTab == tab
                    val icon = when (tab) {
                        ElementToolTab.COLOR -> Icons.Default.ColorLens
                        ElementToolTab.TRANSFORM -> Icons.Default.Transform
                        ElementToolTab.TRIM -> Icons.Default.ContentCut
                        ElementToolTab.TAPER -> Icons.Default.Brush
                        ElementToolTab.SHADOW -> Icons.Default.BlurOn
                    }
                    Surface(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .clickable {
                                if ((tab == ElementToolTab.TRANSFORM && activeTab == ElementToolTab.TRANSFORM) ||
                                    (tab == ElementToolTab.TRIM && activeTab == ElementToolTab.TRIM)
                                ) {
                                    activeTab = ElementToolTab.COLOR
                                    onSetTransformMode(false)
                                    onSetTrimMode(false)
                                } else {
                                    activeTab = tab
                                    onSetTransformMode(tab == ElementToolTab.TRANSFORM)
                                    onSetTrimMode(tab == ElementToolTab.TRIM)
                                }
                            }
                            .testTag(if (tab == ElementToolTab.TRIM) "element_trim_junction_button" else "element_tab_${tab.name}"),
                        color = when {
                            isSelected && tab == ElementToolTab.TRIM -> Color(0xFFF59E0B).copy(alpha = 0.25f)
                            isSelected -> StudioPrimary.copy(alpha = 0.24f)
                            else -> StudioSurfaceVariant
                        },
                        border = androidx.compose.foundation.BorderStroke(
                            1.dp,
                            when {
                                isSelected && tab == ElementToolTab.TRIM -> Color(0xFFF59E0B)
                                isSelected -> StudioPrimary
                                else -> StudioBorder
                            }
                        ),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                imageVector = icon,
                                contentDescription = tab.label,
                                tint = when {
                                    isSelected && tab == ElementToolTab.TRIM -> Color(0xFFFBBF24)
                                    isSelected -> StudioPrimaryLight
                                    else -> StudioTextMuted
                                },
                                modifier = Modifier.size(14.dp)
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(
                                text = tab.label,
                                fontSize = 11.sp,
                                fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                                color = when {
                                    isSelected && tab == ElementToolTab.TRIM -> Color(0xFFFDE68A)
                                    isSelected -> StudioPrimaryLight
                                    else -> StudioTextSecondary
                                }
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            // Active Tool Controls
            when (activeTab) {
                ElementToolTab.COLOR -> {
                    val activeElemColor = selectedStrokes.firstOrNull()?.color
                        ?: selectedTexts.firstOrNull()?.color
                        ?: Color.White
                    var uniformScale by remember(selectionKey, snapshotVersion) { mutableFloatStateOf(1f) }
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        // Default Proportional Size (Actual Size Choto-Boro) Slider
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                text = "Size ${(uniformScale * 100).toInt()}%",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = StudioSecondary,
                                modifier = Modifier.width(64.dp)
                            )
                            Slider(
                                value = uniformScale,
                                onValueChange = { ns ->
                                    uniformScale = ns
                                    onFreeTransformLive(baseStrokesSnapshot, baseTextsSnapshot, ns, ns, 0f, 0f)
                                },
                                onValueChangeFinished = {
                                    onCommitElementsTransform(baseStrokesSnapshot, baseTextsSnapshot)
                                    baseStrokesSnapshot = selectedStrokes
                                    baseTextsSnapshot = selectedTexts
                                    uniformScale = 1f
                                    freeScaleX = 1f
                                    freeScaleY = 1f
                                    freeRotation = 0f
                                    freeSkewX = 0f
                                    snapshotVersion++
                                },
                                valueRange = 0.25f..2.5f,
                                colors = SliderDefaults.colors(
                                    thumbColor = StudioSecondary,
                                    activeTrackColor = StudioSecondary,
                                    inactiveTrackColor = StudioSurfaceVariant
                                ),
                                modifier = Modifier.weight(1f).height(26.dp).testTag("element_uniform_size_slider")
                            )
                        }

                        // Quick Shades of Element Color
                        var elemShadeAnchor by remember(selectionKey) { mutableStateOf(activeElemColor) }
                        val elemShades = remember(elemShadeAnchor) {
                            ColorShadeGenerator.generateShades(elemShadeAnchor, count = 9)
                        }
                        LaunchedEffect(activeElemColor) {
                            if (elemShades.none { ColorShadeGenerator.colorsClose(it, activeElemColor) }) {
                                elemShadeAnchor = activeElemColor
                            }
                        }
                        val activeElemGradient = selectedStrokes.firstOrNull()?.gradient
                            ?: selectedTexts.firstOrNull()?.gradient

                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(32.dp)
                                    .clip(CircleShape)
                                    .background(StudioSurfaceVariant)
                                    .border(1.5.dp, StudioPrimary, CircleShape)
                                    .clickable { onOpenColorPicker() }
                                    .testTag("element_color_picker_button"),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(Icons.Default.ColorLens, contentDescription = "Custom Color or Gradient", tint = StudioPrimaryLight, modifier = Modifier.size(17.dp))
                            }

                            Box(
                                modifier = Modifier
                                    .size(28.dp)
                                    .clip(CircleShape)
                                    .then(
                                        if (activeElemGradient != null) {
                                            Modifier.background(Brush.linearGradient(activeElemGradient.smoothColors(4)))
                                        } else {
                                            Modifier.background(activeElemColor)
                                        }
                                    )
                                    .border(2.dp, Color.White, CircleShape)
                                    .clickable { onOpenColorPicker() }
                            )

                            elemShades.forEach { shadeColor ->
                                val isSel = ColorShadeGenerator.colorsClose(shadeColor, activeElemColor)
                                Box(
                                    modifier = Modifier
                                        .size(26.dp)
                                        .clip(CircleShape)
                                        .background(shadeColor)
                                        .border(
                                            width = if (isSel) 2.5.dp else 1.dp,
                                            color = if (isSel) StudioPrimaryLight else StudioBorder,
                                            shape = CircleShape
                                        )
                                        .clickable { onSelectColor(shadeColor) }
                                )
                            }
                        }
                    }
                }

                ElementToolTab.TRANSFORM -> {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        // Quick Free-Transform Actions: Flip H, Flip V, -45°, +45°, Uniform Scale Reset
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            TransformChip("Flip H", "free_transform_flip_h") {
                                onFlipElements(true)
                            }
                            TransformChip("Flip V", "free_transform_flip_v") {
                                onFlipElements(false)
                            }
                            TransformChip("-45°", "free_transform_rot_minus45") {
                                val sSnap = selectedStrokes
                                val tSnap = selectedTexts
                                onFreeTransformLive(sSnap, tSnap, 1f, 1f, -45f, 0f)
                                onCommitElementsTransform(sSnap, tSnap)
                                freeScaleX = 1f
                                freeScaleY = 1f
                                freeRotation = 0f
                                freeSkewX = 0f
                                snapshotVersion++
                            }
                            TransformChip("+45°", "free_transform_rot_plus45") {
                                val sSnap = selectedStrokes
                                val tSnap = selectedTexts
                                onFreeTransformLive(sSnap, tSnap, 1f, 1f, 45f, 0f)
                                onCommitElementsTransform(sSnap, tSnap)
                                freeScaleX = 1f
                                freeScaleY = 1f
                                freeRotation = 0f
                                freeSkewX = 0f
                                snapshotVersion++
                            }
                        }

                        // Width (Scale X) & Height (Scale Y) Sliders
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                text = "W ${(freeScaleX * 100).toInt()}%",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = StudioPrimaryLight,
                                modifier = Modifier.width(50.dp)
                            )
                            Slider(
                                value = freeScaleX,
                                onValueChange = { nx ->
                                    freeScaleX = nx
                                    onFreeTransformLive(baseStrokesSnapshot, baseTextsSnapshot, freeScaleX, freeScaleY, freeRotation, freeSkewX)
                                },
                                onValueChangeFinished = {
                                    onCommitElementsTransform(baseStrokesSnapshot, baseTextsSnapshot)
                                    baseStrokesSnapshot = selectedStrokes
                                    baseTextsSnapshot = selectedTexts
                                    freeScaleX = 1f
                                    freeScaleY = 1f
                                    freeRotation = 0f
                                    freeSkewX = 0f
                                    snapshotVersion++
                                },
                                valueRange = 0.25f..2.5f,
                                colors = SliderDefaults.colors(
                                    thumbColor = StudioPrimary,
                                    activeTrackColor = StudioPrimary,
                                    inactiveTrackColor = StudioSurfaceVariant
                                ),
                                modifier = Modifier.weight(1f).height(26.dp).testTag("free_transform_scale_x_slider")
                            )

                            Text(
                                text = "H ${(freeScaleY * 100).toInt()}%",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = StudioSecondary,
                                modifier = Modifier.width(50.dp)
                            )
                            Slider(
                                value = freeScaleY,
                                onValueChange = { ny ->
                                    freeScaleY = ny
                                    onFreeTransformLive(baseStrokesSnapshot, baseTextsSnapshot, freeScaleX, freeScaleY, freeRotation, freeSkewX)
                                },
                                onValueChangeFinished = {
                                    onCommitElementsTransform(baseStrokesSnapshot, baseTextsSnapshot)
                                    baseStrokesSnapshot = selectedStrokes
                                    baseTextsSnapshot = selectedTexts
                                    freeScaleX = 1f
                                    freeScaleY = 1f
                                    freeRotation = 0f
                                    freeSkewX = 0f
                                    snapshotVersion++
                                },
                                valueRange = 0.25f..2.5f,
                                colors = SliderDefaults.colors(
                                    thumbColor = StudioSecondary,
                                    activeTrackColor = StudioSecondary,
                                    inactiveTrackColor = StudioSurfaceVariant
                                ),
                                modifier = Modifier.weight(1f).height(26.dp).testTag("free_transform_scale_y_slider")
                            )
                        }

                        // Rotate & Skew Sliders
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                text = "Rot ${freeRotation.toInt()}°",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = StudioSecondary,
                                modifier = Modifier.width(54.dp)
                            )
                            Slider(
                                value = freeRotation,
                                onValueChange = { deg ->
                                    freeRotation = deg
                                    onFreeTransformLive(baseStrokesSnapshot, baseTextsSnapshot, freeScaleX, freeScaleY, freeRotation, freeSkewX)
                                },
                                onValueChangeFinished = {
                                    onCommitElementsTransform(baseStrokesSnapshot, baseTextsSnapshot)
                                    baseStrokesSnapshot = selectedStrokes
                                    baseTextsSnapshot = selectedTexts
                                    freeScaleX = 1f
                                    freeScaleY = 1f
                                    freeRotation = 0f
                                    freeSkewX = 0f
                                    snapshotVersion++
                                },
                                valueRange = -180f..180f,
                                colors = SliderDefaults.colors(
                                    thumbColor = StudioSecondary,
                                    activeTrackColor = StudioSecondary,
                                    inactiveTrackColor = StudioSurfaceVariant
                                ),
                                modifier = Modifier.weight(1f).height(26.dp).testTag("element_rotation_slider")
                            )

                            Text(
                                text = "Skew ${(freeSkewX * 100).toInt()}%",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = StudioPrimaryLight,
                                modifier = Modifier.width(58.dp)
                            )
                            Slider(
                                value = freeSkewX,
                                onValueChange = { sk ->
                                    freeSkewX = sk
                                    onFreeTransformLive(baseStrokesSnapshot, baseTextsSnapshot, freeScaleX, freeScaleY, freeRotation, freeSkewX)
                                },
                                onValueChangeFinished = {
                                    onCommitElementsTransform(baseStrokesSnapshot, baseTextsSnapshot)
                                    baseStrokesSnapshot = selectedStrokes
                                    baseTextsSnapshot = selectedTexts
                                    freeScaleX = 1f
                                    freeScaleY = 1f
                                    freeRotation = 0f
                                    freeSkewX = 0f
                                    snapshotVersion++
                                },
                                valueRange = -0.8f..0.8f,
                                colors = SliderDefaults.colors(
                                    thumbColor = StudioPrimary,
                                    activeTrackColor = StudioPrimary,
                                    inactiveTrackColor = StudioSurfaceVariant
                                ),
                                modifier = Modifier.weight(1f).height(26.dp).testTag("free_transform_skew_slider")
                            )
                        }
                    }
                }

                ElementToolTab.TRIM -> {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(
                            modifier = Modifier.weight(1f).padding(end = 8.dp),
                            verticalArrangement = Arrangement.spacedBy(2.dp)
                        ) {
                            Text(
                                text = if (junctionCount > 0) {
                                    "$junctionCount Junction${if (junctionCount > 1) "s" else ""} Ready to Cut"
                                } else {
                                    "No Crossing Junction Found"
                                },
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (junctionCount > 0) Color(0xFFFBBF24) else StudioTextPrimary
                            )
                            Text(
                                text = if (junctionCount > 0) {
                                    "Tap any overhanging side or segment next to a glowing junction dot to delete it."
                                } else {
                                    "Draw or select strokes that cross each other, then tap any side overhang to remove it."
                                },
                                fontSize = 10.sp,
                                color = StudioTextSecondary
                            )
                        }
                        TransformChip("Exit Trim", "element_exit_trim_button") {
                            activeTab = ElementToolTab.COLOR
                            onSetTrimMode(false)
                        }
                    }
                }

                ElementToolTab.TAPER -> {
                    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        // Taper Quick Presets
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            data class TaperPreset(val label: String, val s: Float, val e: Float, val tag: String)
                            val presets = listOf(
                                TaperPreset("Normal", 1f, 1f, "taper_preset_normal"),
                                TaperPreset("Thick → Thin", 1.75f, 0.14f, "taper_preset_thick_thin"),
                                TaperPreset("Thin → Thick", 0.14f, 1.75f, "taper_preset_thin_thick"),
                                TaperPreset("Taper Both", 0.14f, 0.14f, "taper_preset_both"),
                                TaperPreset("Flared Ends", 1.7f, 1.7f, "taper_preset_flared")
                            )
                            presets.forEach { preset ->
                                val isPresetActive = kotlin.math.abs(startTaper - preset.s) < 0.08f &&
                                    kotlin.math.abs(endTaper - preset.e) < 0.08f
                                Surface(
                                    color = if (isPresetActive) StudioSecondary.copy(alpha = 0.24f) else StudioSurfaceVariant,
                                    shape = RoundedCornerShape(8.dp),
                                    border = androidx.compose.foundation.BorderStroke(
                                        1.dp,
                                        if (isPresetActive) StudioSecondary else StudioBorder
                                    ),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable {
                                            startTaper = preset.s
                                            endTaper = preset.e
                                            onApplyStrokeTaperImmediate(preset.s, preset.e, null)
                                        }
                                        .testTag(preset.tag)
                                ) {
                                    Text(
                                        text = preset.label,
                                        fontSize = 11.sp,
                                        fontWeight = if (isPresetActive) FontWeight.Bold else FontWeight.Medium,
                                        color = if (isPresetActive) StudioSecondary else StudioTextPrimary,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                    )
                                }
                            }
                        }

                        // Start Tip Thickness Slider
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            val startDesc = when {
                                startTaper < 0.85f -> "Thin"
                                startTaper > 1.15f -> "Thick"
                                else -> "Normal"
                            }
                            Text(
                                text = "Start $startDesc ${(startTaper * 100).toInt()}%",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = StudioPrimaryLight,
                                modifier = Modifier.width(102.dp)
                            )
                            Slider(
                                value = startTaper,
                                onValueChange = { v ->
                                    if (taperSnapshotStrokes == null) taperSnapshotStrokes = selectedStrokes
                                    startTaper = v
                                    onUpdateStrokeTaperLive(startTaper, endTaper, null)
                                },
                                onValueChangeFinished = {
                                    taperSnapshotStrokes?.let { onCommitElementsTransform(it, emptyList()) }
                                    taperSnapshotStrokes = null
                                },
                                valueRange = 0.08f..2.2f,
                                colors = SliderDefaults.colors(
                                    thumbColor = StudioPrimary,
                                    activeTrackColor = StudioPrimary,
                                    inactiveTrackColor = StudioSurfaceVariant
                                ),
                                modifier = Modifier.weight(1f).height(26.dp).testTag("stroke_start_taper_slider")
                            )
                        }

                        // End Tip Thickness Slider
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            val endDesc = when {
                                endTaper < 0.85f -> "Thin"
                                endTaper > 1.15f -> "Thick"
                                else -> "Normal"
                            }
                            Text(
                                text = "End $endDesc ${(endTaper * 100).toInt()}%",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = StudioSecondary,
                                modifier = Modifier.width(102.dp)
                            )
                            Slider(
                                value = endTaper,
                                onValueChange = { v ->
                                    if (taperSnapshotStrokes == null) taperSnapshotStrokes = selectedStrokes
                                    endTaper = v
                                    onUpdateStrokeTaperLive(startTaper, endTaper, null)
                                },
                                onValueChangeFinished = {
                                    taperSnapshotStrokes?.let { onCommitElementsTransform(it, emptyList()) }
                                    taperSnapshotStrokes = null
                                },
                                valueRange = 0.08f..2.2f,
                                colors = SliderDefaults.colors(
                                    thumbColor = StudioSecondary,
                                    activeTrackColor = StudioSecondary,
                                    inactiveTrackColor = StudioSurfaceVariant
                                ),
                                modifier = Modifier.weight(1f).height(26.dp).testTag("stroke_end_taper_slider")
                            )
                        }

                        // Base Brush Width Slider
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                text = "Body ${baseStrokeWidth.toInt()}px",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = StudioTextSecondary,
                                modifier = Modifier.width(102.dp)
                            )
                            Slider(
                                value = baseStrokeWidth.coerceIn(2f, 300f),
                                onValueChange = { w ->
                                    if (taperSnapshotStrokes == null) taperSnapshotStrokes = selectedStrokes
                                    baseStrokeWidth = w
                                    onUpdateStrokeTaperLive(startTaper, endTaper, w)
                                },
                                onValueChangeFinished = {
                                    taperSnapshotStrokes?.let { onCommitElementsTransform(it, emptyList()) }
                                    taperSnapshotStrokes = null
                                },
                                valueRange = 2f..300f,
                                colors = SliderDefaults.colors(
                                    thumbColor = Color.White,
                                    activeTrackColor = StudioPrimaryLight,
                                    inactiveTrackColor = StudioSurfaceVariant
                                ),
                                modifier = Modifier.weight(1f).height(26.dp).testTag("stroke_taper_base_width_slider")
                            )
                        }
                    }
                }

                ElementToolTab.SHADOW -> {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        // 1. Enable/Disable + Outer/Inner Mode + Direction Selector
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Surface(
                                color = if (currentShadow.enabled) Color(0xFF10B981).copy(alpha = 0.22f) else StudioSurfaceVariant,
                                shape = RoundedCornerShape(8.dp),
                                border = androidx.compose.foundation.BorderStroke(
                                    1.dp,
                                    if (currentShadow.enabled) Color(0xFF10B981) else StudioBorder
                                ),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable {
                                        onApplyShadowImmediate(currentShadow.copy(enabled = !currentShadow.enabled))
                                    }
                                    .testTag("element_shadow_toggle")
                            ) {
                                Text(
                                    text = if (currentShadow.enabled) "Shadow ON" else "Shadow OFF",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (currentShadow.enabled) Color(0xFF34D399) else StudioTextMuted,
                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
                                )
                            }

                            // Outer vs Inner Shadow Type Pills
                            val isOuterActive = currentShadow.enabled && !currentShadow.isInner
                            Surface(
                                color = if (isOuterActive) StudioPrimary.copy(alpha = 0.25f) else StudioSurfaceVariant,
                                shape = RoundedCornerShape(8.dp),
                                border = androidx.compose.foundation.BorderStroke(
                                    1.dp,
                                    if (isOuterActive) StudioPrimaryLight else StudioBorder
                                ),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable {
                                        onApplyShadowImmediate(currentShadow.copy(enabled = true, isInner = false))
                                    }
                                    .testTag("element_shadow_outer")
                            ) {
                                Text(
                                    text = "Outer",
                                    fontSize = 11.sp,
                                    fontWeight = if (isOuterActive) FontWeight.Bold else FontWeight.Medium,
                                    color = if (isOuterActive) StudioPrimaryLight else StudioTextSecondary,
                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
                                )
                            }

                            val isInnerActive = currentShadow.enabled && currentShadow.isInner
                            Surface(
                                color = if (isInnerActive) StudioPrimary.copy(alpha = 0.28f) else StudioSurfaceVariant,
                                shape = RoundedCornerShape(8.dp),
                                border = androidx.compose.foundation.BorderStroke(
                                    1.dp,
                                    if (isInnerActive) StudioSecondary else StudioBorder
                                ),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable {
                                        onApplyShadowImmediate(currentShadow.copy(enabled = true, isInner = true))
                                    }
                                    .testTag("element_shadow_inner")
                            ) {
                                Text(
                                    text = "Inner Shadow",
                                    fontSize = 11.sp,
                                    fontWeight = if (isInnerActive) FontWeight.Bold else FontWeight.Medium,
                                    color = if (isInnerActive) StudioSecondary else StudioTextSecondary,
                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
                                )
                            }

                            ShadowDirection.values().forEach { dir ->
                                val isDirSelected = currentShadow.enabled && currentShadow.direction == dir
                                Surface(
                                    color = if (isDirSelected) StudioSecondary.copy(alpha = 0.22f) else StudioSurfaceVariant,
                                    shape = RoundedCornerShape(8.dp),
                                    border = androidx.compose.foundation.BorderStroke(
                                        1.dp,
                                        if (isDirSelected) StudioSecondary else StudioBorder
                                    ),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable {
                                            onApplyShadowImmediate(
                                                currentShadow.copy(enabled = true, direction = dir)
                                            )
                                        }
                                        .testTag("element_shadow_dir_${dir.name}")
                                ) {
                                    Text(
                                        text = dir.shortLabel,
                                        fontSize = 11.sp,
                                        fontWeight = if (isDirSelected) FontWeight.Bold else FontWeight.Medium,
                                        color = if (isDirSelected) StudioSecondary else StudioTextSecondary,
                                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)
                                    )
                                }
                            }
                        }

                        // 2. Opacity & Spread Sliders
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Text(
                                text = "Opacity ${(currentShadow.opacity * 100).toInt()}%",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = StudioTextSecondary,
                                modifier = Modifier.width(74.dp)
                            )
                            Slider(
                                value = if (currentShadow.enabled) currentShadow.opacity else 0f,
                                onValueChange = { newOpacity ->
                                    if (shadowSnapshotStrokes == null && selectedStrokes.isNotEmpty()) {
                                        shadowSnapshotStrokes = selectedStrokes
                                    }
                                    if (shadowSnapshotTexts == null && selectedTexts.isNotEmpty()) {
                                        shadowSnapshotTexts = selectedTexts
                                    }
                                    onUpdateShadowLive(
                                        currentShadow.copy(
                                            enabled = newOpacity > 0.01f,
                                            opacity = newOpacity.coerceIn(0f, 1f)
                                        )
                                    )
                                },
                                onValueChangeFinished = {
                                    val sSnap = shadowSnapshotStrokes ?: emptyList()
                                    val tSnap = shadowSnapshotTexts ?: emptyList()
                                    if (sSnap.isNotEmpty() || tSnap.isNotEmpty()) {
                                        onCommitElementsTransform(sSnap, tSnap)
                                    }
                                    shadowSnapshotStrokes = null
                                    shadowSnapshotTexts = null
                                },
                                valueRange = 0f..1f,
                                colors = SliderDefaults.colors(
                                    thumbColor = StudioSecondary,
                                    activeTrackColor = StudioSecondary,
                                    inactiveTrackColor = StudioSurfaceVariant
                                ),
                                modifier = Modifier.weight(1f).height(26.dp).testTag("element_shadow_opacity_slider")
                            )
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Text(
                                text = "Spread ${currentShadow.blurRadius.toInt()}",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = StudioTextSecondary,
                                modifier = Modifier.width(74.dp)
                            )
                            Slider(
                                value = currentShadow.blurRadius.coerceIn(4f, 64f),
                                onValueChange = { newBlur ->
                                    if (shadowSnapshotStrokes == null && selectedStrokes.isNotEmpty()) {
                                        shadowSnapshotStrokes = selectedStrokes
                                    }
                                    if (shadowSnapshotTexts == null && selectedTexts.isNotEmpty()) {
                                        shadowSnapshotTexts = selectedTexts
                                    }
                                    onUpdateShadowLive(
                                        currentShadow.copy(
                                            enabled = true,
                                            blurRadius = newBlur,
                                            distance = (newBlur * 0.85f).coerceIn(6f, 54f)
                                        )
                                    )
                                },
                                onValueChangeFinished = {
                                    val sSnap = shadowSnapshotStrokes ?: emptyList()
                                    val tSnap = shadowSnapshotTexts ?: emptyList()
                                    if (sSnap.isNotEmpty() || tSnap.isNotEmpty()) {
                                        onCommitElementsTransform(sSnap, tSnap)
                                    }
                                    shadowSnapshotStrokes = null
                                    shadowSnapshotTexts = null
                                },
                                valueRange = 4f..64f,
                                colors = SliderDefaults.colors(
                                    thumbColor = StudioPrimary,
                                    activeTrackColor = StudioPrimary,
                                    inactiveTrackColor = StudioSurfaceVariant
                                ),
                                modifier = Modifier.weight(1f).height(26.dp).testTag("element_shadow_blur_slider")
                            )
                        }

                        // 3. Shadow Color Wheel + Quick Shadow Swatches
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(30.dp)
                                    .clip(CircleShape)
                                    .background(StudioSurfaceVariant)
                                    .border(1.5.dp, StudioSecondary, CircleShape)
                                    .clickable { onOpenShadowColorPicker() }
                                    .testTag("element_shadow_color_picker_button"),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    Icons.Default.ColorLens,
                                    contentDescription = "Shadow Color Picker",
                                    tint = StudioSecondary,
                                    modifier = Modifier.size(16.dp)
                                )
                            }

                            val shadowPalette = listOf(
                                Color.Black,
                                Color.White,
                                Color(0xFF475569),
                                Color(0xFFEF4444),
                                Color(0xFFF97316),
                                Color(0xFFFBBF24),
                                Color(0xFF10B981),
                                Color(0xFF06B6D4),
                                Color(0xFF6366F1),
                                Color(0xFFEC4899)
                            )
                            shadowPalette.forEach { shColor ->
                                val isColorSel = currentShadow.enabled && currentShadow.color == shColor
                                Box(
                                    modifier = Modifier
                                        .size(25.dp)
                                        .clip(CircleShape)
                                        .background(shColor)
                                        .border(
                                            width = if (isColorSel) 2.5.dp else 1.dp,
                                            color = if (isColorSel) StudioSecondary else StudioBorder,
                                            shape = CircleShape
                                        )
                                        .clickable {
                                            onApplyShadowImmediate(
                                                currentShadow.copy(enabled = true, color = shColor)
                                            )
                                        }
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TransformChip(
    label: String,
    tag: String,
    onClick: () -> Unit
) {
    Surface(
        color = StudioSurfaceVariant,
        shape = RoundedCornerShape(8.dp),
        border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder),
        modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .clickable(onClick = onClick)
            .testTag(tag)
    ) {
        Text(
            text = label,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = StudioTextPrimary,
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
        )
    }
}
