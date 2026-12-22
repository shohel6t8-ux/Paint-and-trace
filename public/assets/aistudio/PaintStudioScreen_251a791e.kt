package com.example.ui

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Redo
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.AddPhotoAlternate
import androidx.compose.material.icons.filled.AspectRatio
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Brush
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ColorLens
import androidx.compose.material.icons.filled.DeleteSweep
import androidx.compose.material.icons.filled.FileDownload
import androidx.compose.material.icons.filled.Layers
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.LockOpen
import androidx.compose.material.icons.filled.NearMe
import androidx.compose.material.icons.filled.PanTool
import androidx.compose.material.icons.filled.TextFields
import androidx.compose.material.icons.filled.ZoomIn
import androidx.compose.material.icons.filled.ZoomOut
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.model.BrushType
import com.example.model.ColorShadeGenerator
import com.example.model.PaintGradient
import com.example.model.StrokeTrimUtils
import com.example.export.ArtExporter
import com.example.ui.components.ArtboardSettingsSheet
import com.example.ui.components.BrushPickerBar
import com.example.ui.components.BrushSettingsSheet
import com.example.ui.components.CanvasView
import com.example.ui.components.ColorPickerSheet
import com.example.ui.components.ElementTransformBar
import com.example.ui.components.ExportSheet
import com.example.ui.components.ReferenceLayerSheet
import com.example.ui.components.ShapeSuggestionPopup
import com.example.ui.components.TextEditorSheet
import com.example.ui.theme.StudioBackground
import com.example.ui.theme.StudioBorder
import com.example.ui.theme.StudioPrimary
import com.example.ui.theme.StudioPrimaryLight
import com.example.ui.theme.StudioSecondary
import com.example.ui.theme.StudioSurface
import com.example.ui.theme.StudioSurfaceVariant
import com.example.ui.theme.StudioTextMuted
import com.example.ui.theme.StudioTextPrimary
import com.example.ui.theme.StudioTextSecondary

@Composable
fun PaintStudioScreen(
    viewModel: PaintViewModel
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var showClearDialog by remember { mutableStateOf(false) }

    val hasElementSelected = state.hasAnySelection

    BackHandler(enabled = hasElementSelected || state.isSelectMode) {
        if (hasElementSelected) {
            viewModel.clearSelection()
        } else if (state.isSelectMode) {
            viewModel.toggleSelectMode()
        }
    }

    val photoPickerLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia()
    ) { uri ->
        if (uri != null) {
            viewModel.loadReferenceImage(context, uri)
            Toast.makeText(context, "Reference photo loaded! Pinch & drag to zoom/set, then Lock & Draw.", Toast.LENGTH_LONG).show()
        }
    }

    Scaffold(
        modifier = Modifier
            .fillMaxSize()
            .background(StudioBackground),
        containerColor = StudioBackground,
        contentWindowInsets = WindowInsets(0, 0, 0, 0)
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .statusBarsPadding()
        ) {
            // TOP MAIN APP HEADER (Branding, Tracing Layer, Add Text, Clear)
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("studio_top_header"),
                color = StudioSurface,
                border = androidx.compose.foundation.BorderStroke(0.5.dp, StudioBorder)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Paint Studio",
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Black,
                        color = StudioTextPrimary
                    )

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        // Reference Tracing Photo Layer button
                        IconButton(
                            onClick = {
                                if (state.referenceLayer == null) {
                                    photoPickerLauncher.launch(
                                        PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                                    )
                                } else {
                                    viewModel.toggleReferenceControlSheet()
                                }
                            },
                            modifier = Modifier.size(34.dp).testTag("reference_photo_button")
                        ) {
                            Icon(
                                imageVector = Icons.Default.AddPhotoAlternate,
                                contentDescription = "Tracing Layer",
                                tint = if (state.referenceLayer != null) StudioSecondary else StudioTextSecondary,
                                modifier = Modifier.size(19.dp)
                            )
                        }

                        // Add Text
                        IconButton(
                            onClick = { viewModel.openTextEditor() },
                            modifier = Modifier.size(34.dp).testTag("add_text_button")
                        ) {
                            Icon(
                                imageVector = Icons.Default.TextFields,
                                contentDescription = "Add Text",
                                tint = StudioPrimaryLight,
                                modifier = Modifier.size(19.dp)
                            )
                        }

                        // Clear Canvas
                        IconButton(
                            onClick = { showClearDialog = true },
                            modifier = Modifier.size(34.dp).testTag("clear_canvas_button")
                        ) {
                            Icon(
                                imageVector = Icons.Default.DeleteSweep,
                                contentDescription = "Clear Canvas",
                                tint = StudioTextSecondary,
                                modifier = Modifier.size(19.dp)
                            )
                        }
                    }
                }
            }

            // TOOLBAR DIRECTLY ABOVE ARTBOARD WITH WORK/ZOOM MODE & EXPORT BUTTON
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 4.dp)
                    .testTag("artboard_top_bar"),
                color = StudioSurfaceVariant.copy(alpha = 0.9f),
                shape = RoundedCornerShape(12.dp),
                border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder)
            ) {
                Column(modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        // Top-left tools: Ratio, Undo, Redo, Select
                        Row(
                            modifier = Modifier
                                .weight(1f)
                                .horizontalScroll(rememberScrollState()),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(3.dp)
                        ) {
                            // Aspect Ratio & Canvas Size Badge
                            Surface(
                                color = StudioPrimary.copy(alpha = 0.2f),
                                shape = RoundedCornerShape(8.dp),
                                border = androidx.compose.foundation.BorderStroke(1.dp, StudioPrimary.copy(alpha = 0.5f)),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable { viewModel.openArtboardSettings() }
                                    .testTag("artboard_ratio_pill")
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(3.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.AspectRatio,
                                        contentDescription = "Canvas Ratio",
                                        tint = StudioPrimaryLight,
                                        modifier = Modifier.size(13.dp)
                                    )
                                    Text(
                                        text = "${state.canvasSize.label} px",
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = StudioPrimaryLight
                                    )
                                }
                            }

                            // Undo
                            IconButton(
                                onClick = { viewModel.undo() },
                                enabled = state.canUndo,
                                modifier = Modifier.size(30.dp).testTag("undo_button")
                            ) {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Filled.Undo,
                                    contentDescription = "Undo",
                                    tint = if (state.canUndo) StudioTextPrimary else StudioTextMuted.copy(alpha = 0.35f),
                                    modifier = Modifier.size(17.dp)
                                )
                            }

                            // Redo
                            IconButton(
                                onClick = { viewModel.redo() },
                                enabled = state.canRedo,
                                modifier = Modifier.size(30.dp).testTag("redo_button")
                            ) {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Filled.Redo,
                                    contentDescription = "Redo",
                                    tint = if (state.canRedo) StudioTextPrimary else StudioTextMuted.copy(alpha = 0.35f),
                                    modifier = Modifier.size(17.dp)
                                )
                            }

                            // Select / Lasso Tool
                            IconButton(
                                onClick = {
                                    viewModel.toggleSelectMode()
                                    if (!state.isSelectMode) {
                                        Toast.makeText(context, "Select Mode: Tap, drag box, or long-press any element!", Toast.LENGTH_SHORT).show()
                                    }
                                },
                                modifier = Modifier
                                    .size(30.dp)
                                    .clip(CircleShape)
                                    .background(if (state.isSelectMode) StudioSecondary.copy(alpha = 0.25f) else Color.Transparent)
                                    .testTag("select_tool_button")
                            ) {
                                Icon(
                                    imageVector = Icons.Default.NearMe,
                                    contentDescription = "Select & Edit",
                                    tint = if (state.isSelectMode) StudioSecondary else StudioTextMuted,
                                    modifier = Modifier.size(17.dp)
                                )
                            }
                        }

                        Spacer(modifier = Modifier.width(6.dp))

                        // PROMINENT EXPORT BUTTON DIRECTLY ABOVE THE ARTBOARD
                        Button(
                            onClick = { viewModel.openExportDialog() },
                            colors = ButtonDefaults.buttonColors(containerColor = StudioPrimary),
                            shape = RoundedCornerShape(10.dp),
                            contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                            modifier = Modifier
                                .height(32.dp)
                                .testTag("export_button")
                        ) {
                            Icon(
                                imageVector = Icons.Default.FileDownload,
                                contentDescription = null,
                                tint = Color.White,
                                modifier = Modifier.size(15.dp)
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(
                                text = "Export",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color.White
                            )
                        }
                    }

                    HorizontalDivider(color = StudioBorder.copy(alpha = 0.55f), thickness = 1.dp)

                    // Second row: Work Mode vs Zoom Mode toggle + Zoom percentage controls
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        // WORK MODE vs ZOOM MODE Switcher
                        Surface(
                            color = StudioSurface,
                            shape = RoundedCornerShape(9.dp),
                            border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder)
                        ) {
                            Row(
                                modifier = Modifier.padding(2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(3.dp)
                            ) {
                                Surface(
                                    color = if (!state.isCanvasZoomMode) StudioPrimary else Color.Transparent,
                                    shape = RoundedCornerShape(7.dp),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(7.dp))
                                        .clickable { viewModel.setCanvasZoomMode(false) }
                                        .testTag("canvas_work_mode_button")
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Default.Brush,
                                            contentDescription = "Work Mode",
                                            tint = if (!state.isCanvasZoomMode) Color.White else StudioTextMuted,
                                            modifier = Modifier.size(13.dp)
                                        )
                                        Text(
                                            text = "Work Mode",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold,
                                            maxLines = 1,
                                            color = if (!state.isCanvasZoomMode) Color.White else StudioTextMuted
                                        )
                                    }
                                }

                                Surface(
                                    color = if (state.isCanvasZoomMode && !state.isCanvasLocked) Color(0xFFF59E0B) else Color.Transparent,
                                    shape = RoundedCornerShape(7.dp),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(7.dp))
                                        .clickable(enabled = !state.isCanvasLocked) { viewModel.setCanvasZoomMode(true) }
                                        .testTag("canvas_zoom_mode_button")
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Default.PanTool,
                                            contentDescription = "Zoom Mode",
                                            tint = when {
                                                state.isCanvasLocked -> StudioTextMuted.copy(alpha = 0.35f)
                                                state.isCanvasZoomMode -> Color.Black
                                                else -> StudioTextMuted
                                            },
                                            modifier = Modifier.size(13.dp)
                                        )
                                        Text(
                                            text = "Zoom Mode",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold,
                                            maxLines = 1,
                                            color = when {
                                                state.isCanvasLocked -> StudioTextMuted.copy(alpha = 0.35f)
                                                state.isCanvasZoomMode -> Color.Black
                                                else -> StudioTextMuted
                                            }
                                        )
                                    }
                                }
                            }
                        }

                        // Canvas Zoom Out / % / Zoom In
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(2.dp)
                        ) {
                            IconButton(
                                onClick = { viewModel.zoomCanvasOut() },
                                enabled = !state.isCanvasLocked,
                                modifier = Modifier.size(28.dp).testTag("canvas_zoom_out_button")
                            ) {
                                Icon(
                                    imageVector = Icons.Default.ZoomOut,
                                    contentDescription = "Zoom Out Canvas",
                                    tint = if (state.isCanvasLocked) StudioTextMuted.copy(alpha = 0.3f) else StudioTextSecondary,
                                    modifier = Modifier.size(16.dp)
                                )
                            }

                            Surface(
                                color = if (state.canvasZoom != 1f) StudioSecondary.copy(alpha = 0.2f) else StudioSurface,
                                shape = RoundedCornerShape(6.dp),
                                border = androidx.compose.foundation.BorderStroke(
                                    1.dp,
                                    if (state.canvasZoom != 1f) StudioSecondary else StudioBorder
                                ),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .clickable(enabled = !state.isCanvasLocked) { viewModel.resetCanvasZoom() }
                                    .testTag("canvas_zoom_reset_pill")
                            ) {
                                Text(
                                    text = "${(state.canvasZoom * 100).toInt()}%",
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = when {
                                        state.isCanvasLocked -> StudioTextMuted.copy(alpha = 0.5f)
                                        state.canvasZoom != 1f -> StudioSecondary
                                        else -> StudioTextSecondary
                                    },
                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 3.dp)
                                )
                            }

                            IconButton(
                                onClick = { viewModel.zoomCanvasIn() },
                                enabled = !state.isCanvasLocked,
                                modifier = Modifier.size(28.dp).testTag("canvas_zoom_in_button")
                            ) {
                                Icon(
                                    imageVector = Icons.Default.ZoomIn,
                                    contentDescription = "Zoom In Canvas",
                                    tint = if (state.isCanvasLocked) StudioTextMuted.copy(alpha = 0.3f) else StudioTextSecondary,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        }
                    }
                }
            }

            // SELECT MODE NOTIFICATION BAR
            AnimatedVisibility(visible = state.isSelectMode) {
                Surface(
                    color = Color(0xFF0C2A38),
                    border = androidx.compose.foundation.BorderStroke(1.dp, StudioSecondary),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 2.dp),
                    shape = RoundedCornerShape(8.dp)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 5.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            modifier = Modifier.weight(1f),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(Icons.Default.NearMe, contentDescription = null, tint = StudioSecondary, modifier = Modifier.size(15.dp))
                            Text(
                                text = "Tap/drag box to select elements",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = StudioSecondary
                            )
                        }

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            TextButton(
                                onClick = { viewModel.selectAllElements() },
                                contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                                modifier = Modifier.testTag("select_mode_select_all_button")
                            ) {
                                Text("Select All", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = StudioPrimaryLight)
                            }
                            TextButton(
                                onClick = { viewModel.toggleSelectMode() },
                                contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 6.dp, vertical = 2.dp)
                            ) {
                                Text("Done", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Color.White)
                            }
                        }
                    }
                }
            }

            // MAIN ARTBOARD CANVAS VIEWPORT (ZOOMABLE, SMOOTH CURVES, LONG-PRESS ELEMENT EDITING)
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
            ) {
                CanvasView(
                    modifier = Modifier.fillMaxSize(),
                    aspectRatio = state.aspectRatio,
                    canvasSize = state.canvasSize,
                    artboardBackground = state.artboardBackground,
                    referenceLayer = state.referenceLayer,
                    strokes = state.strokes,
                    currentBrush = state.currentBrush,
                    fillBrushPlacement = state.fillBrushPlacement,
                    currentColor = state.selectedColor,
                    currentGradient = state.selectedGradient,
                    strokeWidth = state.strokeWidth,
                    strokeAlpha = state.strokeAlpha,
                    strokeSmoothing = state.strokeSmoothing,
                    textElements = state.textElements,
                    selectedTextIds = state.selectedTextIds,
                    isSelectMode = state.isSelectMode,
                    isMultiSelectActive = state.isMultiSelectActive,
                    isTransformMode = state.isTransformMode,
                    isTrimMode = state.isTrimMode,
                    isCanvasZoomMode = state.isCanvasZoomMode,
                    isCanvasLocked = state.isCanvasLocked,
                    selectedStrokeIds = state.selectedStrokeIds,
                    pendingShapeSuggestion = state.pendingShapeSuggestion,
                    selectionMarquee = state.selectionMarquee,
                    canvasZoom = state.canvasZoom,
                    canvasPanX = state.canvasPanX,
                    canvasPanY = state.canvasPanY,
                    onCanvasTransform = { z, px, py -> viewModel.setCanvasTransform(z, px, py) },
                    onUpdateReferenceTransform = { ox, oy, sc -> viewModel.updateReferenceTransform(ox, oy, sc) },
                    onLockReference = {
                        viewModel.toggleReferenceLock()
                        Toast.makeText(context, "Reference locked! You can now draw over it.", Toast.LENGTH_SHORT).show()
                    },
                    onOpenReferenceSheet = { viewModel.toggleReferenceControlSheet() },
                    onCommitStroke = { stroke -> viewModel.commitStroke(stroke) },
                    onBeginDrawStroke = { viewModel.dismissShapeSuggestion() },
                    onLongPressAt = { vx, vy -> viewModel.longPressAt(vx, vy) },
                    onTapWhileSelected = { vx, vy -> viewModel.tapWhileSelected(vx, vy) },
                    onTrimAt = { vx, vy ->
                        val ok = viewModel.trimSelectedStrokeAt(vx, vy)
                        if (!ok) {
                            Toast.makeText(context, "Tap near a crossing segment of the selected element", Toast.LENGTH_SHORT).show()
                        }
                        ok
                    },
                    onMoveSelectedElements = { dx, dy -> viewModel.moveSelectedElementsLive(dx, dy) },
                    onFreeTransformLive = { bs, bt, px, py, sx, sy, rot ->
                        viewModel.applyFreeTransformLive(bs, bt, px, py, sx, sy, rot, 0f)
                    },
                    onCommitElementsTransform = { bs, bt -> viewModel.commitElementsTransform(bs, bt) },
                    onClearSelection = { viewModel.clearSelection() },
                    onTouchStart = { vx, vy -> viewModel.onTouchStart(vx, vy) },
                    onTouchMove = { vx, vy -> viewModel.onTouchMove(vx, vy) },
                    onTouchEnd = { viewModel.onTouchEnd() },
                    onSelectText = { id, add -> viewModel.selectText(id, add) },
                    onMoveText = { id, x, y -> viewModel.updateTextPosition(id, x, y) },
                    onCommitTextMove = { id, oldX, oldY -> viewModel.commitTextMove(id, oldX, oldY) }
                )

                // Floating quick reference badge on top-left of canvas when reference photo active
                if (state.referenceLayer != null) {
                    val isLocked = state.referenceLayer?.isLocked == true
                    Surface(
                        modifier = Modifier
                            .align(Alignment.TopStart)
                            .padding(start = 12.dp, top = 8.dp)
                            .clip(RoundedCornerShape(20.dp))
                            .clickable { viewModel.toggleReferenceControlSheet() }
                            .testTag("reference_active_pill"),
                        color = StudioSurface.copy(alpha = 0.92f),
                        border = androidx.compose.foundation.BorderStroke(1.dp, if (isLocked) StudioSecondary else StudioPrimaryLight),
                        shape = RoundedCornerShape(20.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(
                                imageVector = if (isLocked) Icons.Default.Lock else Icons.Default.LockOpen,
                                contentDescription = null,
                                tint = if (isLocked) StudioSecondary else StudioPrimaryLight,
                                modifier = Modifier.size(14.dp)
                            )
                            Text(
                                text = "Ref ${((state.referenceLayer?.opacity ?: 0.5f) * 100).toInt()}% • ${String.format("%.1f", state.referenceLayer?.scale ?: 1f)}x",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (isLocked) StudioSecondary else StudioPrimaryLight
                            )
                        }
                    }
                }

                // Floating Zoom Mode / C.Lock indicator pill on top-end of canvas
                if (state.isCanvasLocked) {
                    Surface(
                        color = Color(0xFF450A0A).copy(alpha = 0.94f),
                        shape = RoundedCornerShape(16.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, Color(0xFFEF4444)),
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(end = 12.dp, top = 8.dp)
                            .clip(RoundedCornerShape(16.dp))
                            .clickable { viewModel.setCanvasLocked(false) }
                            .testTag("canvas_locked_pill")
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Lock,
                                contentDescription = "Canvas Locked",
                                tint = Color(0xFFFCA5A5),
                                modifier = Modifier.size(12.dp)
                            )
                            Text(
                                text = "C.Lock ON (Tap to Unlock)",
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFFFECACA)
                            )
                        }
                    }
                } else if (state.isCanvasZoomMode) {
                    Surface(
                        color = Color(0xFF451A03).copy(alpha = 0.94f),
                        shape = RoundedCornerShape(16.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, Color(0xFFF59E0B)),
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(end = 12.dp, top = 8.dp)
                            .clip(RoundedCornerShape(16.dp))
                            .clickable { viewModel.setCanvasZoomMode(false) }
                            .testTag("zoom_mode_active_pill")
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.PanTool,
                                contentDescription = "Zoom Mode Active",
                                tint = Color(0xFFFBBF24),
                                modifier = Modifier.size(12.dp)
                            )
                            Text(
                                text = "Zoom Mode (Tap to Paint)",
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFFFDE68A)
                            )
                        }
                    }
                }

                // Floating Smart Shape Auto-Convert Permission Prompt (Live Preview + Shape Name + Cancel / OK)
                val shapeSuggestion = state.pendingShapeSuggestion
                androidx.compose.animation.AnimatedVisibility(
                    visible = shapeSuggestion != null && !hasElementSelected,
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = 8.dp, start = 12.dp, end = 12.dp)
                ) {
                    if (shapeSuggestion != null) {
                        ShapeSuggestionPopup(
                            suggestion = shapeSuggestion,
                            onConfirm = { viewModel.confirmShapeSuggestion() },
                            onDismiss = { viewModel.dismissShapeSuggestion() }
                        )
                    }
                }
            }

            // BOTTOM DOCK: Either Element Transform Bar (when element selected) OR Palette + Brushes
            if (hasElementSelected) {
                val selectedStrokesList = remember(state.strokes, state.selectedStrokeIds) {
                    state.strokes.filter { it.id in state.selectedStrokeIds }
                }
                val selectedTextsList = remember(state.textElements, state.selectedTextIds) {
                    state.textElements.filter { it.id in state.selectedTextIds }
                }
                val trimJunctionCount = remember(state.isTrimMode, state.selectedStrokeIds, state.strokes) {
                    if (state.isTrimMode && state.selectedStrokeIds.isNotEmpty()) {
                        StrokeTrimUtils.findAllJunctionPoints(state.selectedStrokeIds, state.strokes).size
                    } else 0
                }
                ElementTransformBar(
                    selectedStrokes = selectedStrokesList,
                    selectedTexts = selectedTextsList,
                    isMultiSelectActive = state.isMultiSelectActive,
                    isTransformMode = state.isTransformMode,
                    isTrimMode = state.isTrimMode,
                    junctionCount = trimJunctionCount,
                    onSetTransformMode = { viewModel.setTransformMode(it) },
                    onSetTrimMode = { viewModel.setTrimMode(it) },
                    onToggleMultiSelect = { viewModel.toggleMultiSelectActive() },
                    onSelectAll = { viewModel.selectAllElements() },
                    onDuplicate = {
                        viewModel.duplicateSelectedElement()
                        Toast.makeText(context, "Element duplicated!", Toast.LENGTH_SHORT).show()
                    },
                    onDelete = {
                        viewModel.deleteSelectedElement()
                        Toast.makeText(context, "Element deleted!", Toast.LENGTH_SHORT).show()
                    },
                    onDone = { viewModel.clearSelection() },
                    onEditText = { elem -> viewModel.openTextEditor(elem) },
                    onOpenColorPicker = { viewModel.openColorPicker(ColorPickerTarget.ELEMENT_COLOR) },
                    onSelectColor = { color -> viewModel.updateSelectedElementColor(color) },
                    onOpenShadowColorPicker = { viewModel.openColorPicker(ColorPickerTarget.ELEMENT_SHADOW) },
                    onApplyShadowImmediate = { sh -> viewModel.applySelectedElementShadow(sh) },
                    onUpdateShadowLive = { sh -> viewModel.updateSelectedElementShadowLive(sh) },
                    onCommitTextShadow = { beforeText -> viewModel.commitTextTransform(beforeText) },
                    onFreeTransformLive = { bs, bt, sx, sy, rot, skew ->
                        viewModel.applyFreeTransformLive(bs, bt, scaleX = sx, scaleY = sy, rotationDegrees = rot, skewX = skew)
                    },
                    onCommitElementsTransform = { bs, bt -> viewModel.commitElementsTransform(bs, bt) },
                    onFlipElements = { horizontal -> viewModel.flipSelectedElements(horizontal) },
                    onUpdateStrokeTaperLive = { sScale, eScale, width ->
                        viewModel.updateSelectedStrokeTaperLive(sScale, eScale, width)
                    },
                    onApplyStrokeTaperImmediate = { sScale, eScale, width ->
                        viewModel.applySelectedStrokeTaperImmediate(sScale, eScale, width)
                    }
                )
            } else {
                // QUICK COLOR & C.LOCK ROW
                QuickPaletteRow(
                    selectedColor = state.selectedColor,
                    selectedGradient = state.selectedGradient,
                    isCanvasLocked = state.isCanvasLocked,
                    onToggleCanvasLock = {
                        val nextLocked = !state.isCanvasLocked
                        viewModel.setCanvasLocked(nextLocked)
                        val msg = if (nextLocked) {
                            "C.Lock ON — Canvas position & zoom locked"
                        } else {
                            "C.Lock OFF — Canvas unlocked"
                        }
                        Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
                    },
                    onColorSelected = { viewModel.selectColor(it) },
                    onOpenFullColorPicker = { viewModel.openColorPicker(ColorPickerTarget.BRUSH) }
                )

                // BOTTOM BRUSH PICKER BAR
                BrushPickerBar(
                    modifier = Modifier.navigationBarsPadding(),
                    selectedBrush = state.currentBrush,
                    selectedColor = state.selectedColor,
                    strokeWidth = state.strokeWidth,
                    strokeAlpha = state.strokeAlpha,
                    fillBrushPlacement = state.fillBrushPlacement,
                    onSelectFillPlacement = { viewModel.setFillBrushPlacement(it) },
                    onSelectBrush = { viewModel.selectBrush(it) },
                    onOpenBrushSettings = { viewModel.openBrushSettings() }
                )
            }
        }
    }

    // MODAL SHEETS & DIALOGS

    // 1. Reference Layer Control Sheet
    if (state.isReferenceControlOpen) {
        ReferenceLayerSheet(
            referenceLayer = state.referenceLayer,
            onPickNewImage = {
                photoPickerLauncher.launch(
                    PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                )
            },
            onOpacityChange = { viewModel.setReferenceOpacity(it) },
            onScaleChange = { viewModel.setReferenceScale(it) },
            onResetTransform = { viewModel.resetReferenceTransform() },
            onToggleLock = { viewModel.toggleReferenceLock() },
            onToggleVisibility = { viewModel.toggleReferenceVisibility() },
            onRemoveImage = { viewModel.removeReferenceImage() },
            onDismiss = { viewModel.toggleReferenceControlSheet() }
        )
    }

    // 2. Artboard Settings
    if (state.isArtboardSettingsOpen) {
        ArtboardSettingsSheet(
            currentRatio = state.aspectRatio,
            currentCanvasSize = state.canvasSize,
            currentBackground = state.artboardBackground,
            onRatioSelected = { viewModel.setAspectRatio(it) },
            onCustomSizeApplied = { w, h -> viewModel.setCustomCanvasSize(w, h) },
            onBackgroundSelected = { viewModel.setArtboardBackground(it) },
            onDismiss = { viewModel.closeArtboardSettings() }
        )
    }

    // 3. Brush Settings
    if (state.isBrushSettingsOpen) {
        BrushSettingsSheet(
            brush = state.currentBrush,
            currentColor = state.selectedColor,
            strokeWidth = state.strokeWidth,
            strokeAlpha = state.strokeAlpha,
            strokeSmoothing = state.strokeSmoothing,
            fillBrushPlacement = state.fillBrushPlacement,
            onSelectFillPlacement = { viewModel.setFillBrushPlacement(it) },
            onWidthChange = { viewModel.setStrokeWidth(it) },
            onAlphaChange = { viewModel.setStrokeAlpha(it) },
            onSmoothingChange = { viewModel.setStrokeSmoothing(it) },
            onDismiss = { viewModel.closeBrushSettings() }
        )
    }

    // 4. Color Picker Sheet
    if (state.isColorPickerOpen) {
        val pickerInitialColor = when (state.colorPickerTarget) {
            ColorPickerTarget.ELEMENT_COLOR -> {
                state.strokes.firstOrNull { it.id in state.selectedStrokeIds }?.color
                    ?: state.textElements.firstOrNull { it.id in state.selectedTextIds }?.color
                    ?: state.selectedColor
            }
            ColorPickerTarget.ELEMENT_SHADOW -> {
                state.strokes.firstOrNull { it.id in state.selectedStrokeIds }?.shadow?.color
                    ?: state.textElements.firstOrNull { it.id in state.selectedTextIds }?.shadow?.color
                    ?: Color.Black
            }
            ColorPickerTarget.BRUSH -> state.selectedColor
        }
        val pickerInitialGradient = when (state.colorPickerTarget) {
            ColorPickerTarget.ELEMENT_COLOR -> {
                state.strokes.firstOrNull { it.id in state.selectedStrokeIds }?.gradient
                    ?: state.textElements.firstOrNull { it.id in state.selectedTextIds }?.gradient
            }
            ColorPickerTarget.ELEMENT_SHADOW -> null
            ColorPickerTarget.BRUSH -> state.selectedGradient
        }
        ColorPickerSheet(
            currentColor = pickerInitialColor,
            currentGradient = pickerInitialGradient,
            allowGradient = state.colorPickerTarget != ColorPickerTarget.ELEMENT_SHADOW,
            onColorSelected = { color ->
                when (state.colorPickerTarget) {
                    ColorPickerTarget.ELEMENT_COLOR -> viewModel.updateSelectedElementColor(color)
                    ColorPickerTarget.ELEMENT_SHADOW -> viewModel.updateSelectedShadowColor(color)
                    ColorPickerTarget.BRUSH -> viewModel.selectColor(color)
                }
            },
            onGradientSelected = { gradient ->
                when (state.colorPickerTarget) {
                    ColorPickerTarget.ELEMENT_COLOR -> viewModel.updateSelectedElementGradient(gradient)
                    ColorPickerTarget.BRUSH -> viewModel.selectGradient(gradient)
                    ColorPickerTarget.ELEMENT_SHADOW -> Unit
                }
            },
            onDismiss = { viewModel.closeColorPicker() }
        )
    }

    // 5. Text Editor Dialog
    if (state.isTextEditorOpen) {
        TextEditorSheet(
            initialElement = state.editingTextElement,
            onSaveText = { text, fontSize, color, bg, bold, italic ->
                viewModel.saveTextElement(text, fontSize, color, bg, bold, italic)
            },
            onDismiss = { viewModel.closeTextEditor() }
        )
    }

    // 6. Export Sheet
    if (state.isExportDialogOpen) {
        ExportSheet(
            aspectRatio = state.aspectRatio,
            canvasSize = state.canvasSize,
            artboardBg = state.artboardBackground,
            hasReferenceLayer = state.referenceLayer != null,
            isExporting = state.isExporting,
            exportResult = state.exportResult,
            onExportRequested = { config -> viewModel.exportArtwork(context, config) },
            onSaveDirectly = { config ->
                viewModel.exportAndSaveToGallery(context, config) { success, msg ->
                    Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
                }
            },
            onShareDirectly = { config ->
                viewModel.exportAndShare(context, config)
            },
            onSaveToGallery = { res ->
                if (res.file != null) {
                    val uri = ArtExporter.saveToPublicGallery(context, res.file, res.format)
                    if (uri != null) {
                        Toast.makeText(context, "Saved ${res.file.name}!", Toast.LENGTH_LONG).show()
                    } else {
                        Toast.makeText(context, "Saved ${res.file.name} to device storage!", Toast.LENGTH_SHORT).show()
                    }
                }
            },
            onShareFile = { res ->
                if (res.file != null) {
                    ArtExporter.shareFile(context, res.file, res.format)
                }
            },
            onDismiss = { viewModel.closeExportDialog() }
        )
    }

    // 7. Clear Artboard Confirmation Dialog
    if (showClearDialog) {
        AlertDialog(
            onDismissRequest = { showClearDialog = false },
            title = { Text("Clear Artboard?", fontWeight = FontWeight.Bold, color = StudioTextPrimary) },
            text = { Text("This will clear all active strokes and text. Reference image is preserved.", color = StudioTextSecondary) },
            containerColor = StudioSurface,
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.clearCanvas()
                        showClearDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFEF4444))
                ) {
                    Text("Clear All", color = Color.White, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showClearDialog = false }) {
                    Text("Cancel", color = StudioTextMuted)
                }
            }
        )
    }
}

@Composable
fun QuickPaletteRow(
    selectedColor: Color,
    selectedGradient: PaintGradient? = null,
    isCanvasLocked: Boolean,
    onToggleCanvasLock: () -> Unit,
    onColorSelected: (Color) -> Unit,
    onOpenFullColorPicker: () -> Unit
) {
    var shadeAnchorColor by remember { mutableStateOf(selectedColor) }
    val currentShades = remember(shadeAnchorColor) {
        ColorShadeGenerator.generateShades(shadeAnchorColor, count = 9)
    }
    androidx.compose.runtime.LaunchedEffect(selectedColor) {
        if (currentShades.none { ColorShadeGenerator.colorsClose(it, selectedColor) }) {
            shadeAnchorColor = selectedColor
        }
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = StudioSurface.copy(alpha = 0.95f),
        border = androidx.compose.foundation.BorderStroke(0.5.dp, StudioBorder)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .weight(1f)
                    .horizontalScroll(rememberScrollState())
            ) {
                // Color Wheel launcher
                Box(
                    modifier = Modifier
                        .size(32.dp)
                        .clip(CircleShape)
                        .background(StudioSurfaceVariant)
                        .border(1.5.dp, StudioPrimary, CircleShape)
                        .clickable { onOpenFullColorPicker() }
                        .testTag("open_color_picker_button"),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Default.ColorLens,
                        contentDescription = "Color Wheel",
                        tint = StudioPrimaryLight,
                        modifier = Modifier.size(18.dp)
                    )
                }

                // Current Color / Gradient indicator
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(CircleShape)
                        .then(
                            if (selectedGradient != null) {
                                Modifier.background(Brush.linearGradient(selectedGradient.smoothColors(4)))
                            } else {
                                Modifier.background(selectedColor)
                            }
                        )
                        .border(
                            width = 2.dp,
                            color = if (selectedGradient != null) StudioSecondary else Color.White,
                            shape = CircleShape
                        )
                        .clickable { onOpenFullColorPicker() }
                        .testTag("selected_color_indicator")
                )

                Box(
                    modifier = Modifier
                        .width(1.dp)
                        .height(18.dp)
                        .background(StudioBorder)
                )

                // Dynamic Shades of Selected Color
                currentShades.forEachIndexed { index, shadeColor ->
                    val isSelected = ColorShadeGenerator.colorsClose(shadeColor, selectedColor)
                    Box(
                        modifier = Modifier
                            .size(26.dp)
                            .clip(CircleShape)
                            .background(shadeColor)
                            .border(
                                width = if (isSelected) 2.5.dp else 1.dp,
                                color = if (isSelected) StudioPrimaryLight else StudioBorder,
                                shape = CircleShape
                            )
                            .clickable { onColorSelected(shadeColor) }
                            .testTag("shade_swatch_$index")
                    )
                }
            }

            // C.Lock toggle (replaces the 3 redundant quick-action icons)
            Surface(
                color = if (isCanvasLocked) Color(0xFFEF4444).copy(alpha = 0.24f) else StudioSurfaceVariant,
                shape = RoundedCornerShape(10.dp),
                border = androidx.compose.foundation.BorderStroke(
                    if (isCanvasLocked) 1.5.dp else 1.dp,
                    if (isCanvasLocked) Color(0xFFEF4444) else StudioBorder
                ),
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .clickable { onToggleCanvasLock() }
                    .testTag("canvas_lock_button")
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Icon(
                        imageVector = if (isCanvasLocked) Icons.Default.Lock else Icons.Default.LockOpen,
                        contentDescription = "Canvas Lock",
                        tint = if (isCanvasLocked) Color(0xFFFCA5A5) else StudioTextSecondary,
                        modifier = Modifier.size(14.dp)
                    )
                    Text(
                        text = "C.Lock",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        color = if (isCanvasLocked) Color(0xFFFECACA) else StudioTextSecondary
                    )
                }
            }
        }
    }
}
