package com.example.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.FolderZip
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.export.ArtExporter
import com.example.model.ArtboardBackground
import com.example.model.AspectRatio
import com.example.model.CanvasSize
import com.example.model.ExportBackgroundMode
import com.example.model.ExportColorMode
import com.example.model.ExportConfig
import com.example.model.ExportFormat
import com.example.model.ExportResolution
import com.example.ui.theme.StudioAccentLime
import com.example.ui.theme.StudioBorder
import com.example.ui.theme.StudioPrimary
import com.example.ui.theme.StudioPrimaryLight
import com.example.ui.theme.StudioSecondary
import com.example.ui.theme.StudioSurface
import com.example.ui.theme.StudioSurfaceVariant
import com.example.ui.theme.StudioTextMuted
import com.example.ui.theme.StudioTextPrimary
import com.example.ui.theme.StudioTextSecondary

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ExportSheet(
    aspectRatio: AspectRatio,
    canvasSize: CanvasSize = CanvasSize.fromAspectRatio(aspectRatio),
    artboardBg: ArtboardBackground,
    hasReferenceLayer: Boolean = false,
    isExporting: Boolean,
    exportResult: ArtExporter.ExportResult?,
    onExportRequested: (ExportConfig) -> Unit,
    onSaveDirectly: (ExportConfig) -> Unit,
    onShareDirectly: (ExportConfig) -> Unit,
    onSaveToGallery: (ArtExporter.ExportResult) -> Unit,
    onShareFile: (ArtExporter.ExportResult) -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var selectedFormat by remember { mutableStateOf(ExportFormat.PNG) }
    var selectedResolution by remember { mutableStateOf(ExportResolution.ORIGINAL) }
    var selectedBgMode by remember { mutableStateOf(ExportBackgroundMode.TRANSPARENT) }
    var selectedColorMode by remember { mutableStateOf(ExportColorMode.SRGB) }
    var selectedDpi by remember { mutableIntStateOf(300) }
    var customDpiMode by remember { mutableStateOf(false) }
    var customDpiInput by remember { mutableStateOf("300") }
    var includeRefLayer by remember { mutableStateOf(false) }
    var compressToZip by remember { mutableStateOf(false) }

    val effectiveDpi = if (customDpiMode) {
        (customDpiInput.toIntOrNull() ?: selectedDpi).coerceIn(36, 2400)
    } else {
        selectedDpi
    }

    val (currentExportW, currentExportH) = canvasSize.getExportDimensions(selectedResolution)
    val effectiveZip = compressToZip || selectedFormat == ExportFormat.ALL_ZIP

    fun getCurrentConfig(): ExportConfig {
        return ExportConfig(
            format = selectedFormat,
            resolution = selectedResolution,
            backgroundMode = if (selectedFormat == ExportFormat.JPEG) ExportBackgroundMode.ARTBOARD_COLOR else selectedBgMode,
            includeReferenceLayer = includeRefLayer,
            colorMode = selectedColorMode,
            dpi = effectiveDpi,
            compressToZip = effectiveZip
        )
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        dragHandle = null,
        containerColor = StudioSurface,
        tonalElevation = 8.dp
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .imePadding()
                .navigationBarsPadding()
                .padding(horizontal = 16.dp, vertical = 10.dp)
                .testTag("export_sheet"),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            // 1. Compact Header Row
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        text = "Export Artwork",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = StudioTextPrimary
                    )
                    Surface(
                        color = StudioPrimary.copy(alpha = 0.2f),
                        shape = RoundedCornerShape(6.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, StudioPrimary.copy(alpha = 0.5f))
                    ) {
                        val sizeBadgeText = when {
                            selectedFormat == ExportFormat.SVG -> "Vector • ${canvasSize.label}"
                            selectedFormat == ExportFormat.ALL_ZIP -> "PNG+JPG+SVG • ${currentExportW}×${currentExportH}"
                            else -> "${currentExportW}×${currentExportH} px"
                        }
                        Text(
                            text = sizeBadgeText,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            color = StudioPrimaryLight,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                }

                IconButton(
                    onClick = onDismiss,
                    modifier = Modifier.size(28.dp).testTag("close_export_sheet_button")
                ) {
                    Icon(
                        imageVector = Icons.Default.Close,
                        contentDescription = "Close Export",
                        tint = StudioTextMuted,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }

            // 2. Format Selector Row (PNG | JPEG | SVG | All ZIP)
            val formatTabs = listOf(
                ExportFormat.PNG to "PNG",
                ExportFormat.JPEG to "JPEG",
                ExportFormat.SVG to "SVG",
                ExportFormat.ALL_ZIP to "All ZIP"
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                formatTabs.forEach { (format, label) ->
                    val isSel = format == selectedFormat
                    val activeAccent = if (format == ExportFormat.ALL_ZIP) StudioSecondary else StudioPrimaryLight
                    val activeBg = if (format == ExportFormat.ALL_ZIP) StudioSecondary.copy(alpha = 0.22f) else StudioPrimary.copy(alpha = 0.25f)
                    Surface(
                        color = if (isSel) activeBg else StudioSurfaceVariant,
                        shape = RoundedCornerShape(10.dp),
                        border = androidx.compose.foundation.BorderStroke(
                            if (isSel) 1.5.dp else 1.dp,
                            if (isSel) activeAccent else StudioBorder
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .clickable {
                                selectedFormat = format
                                if (format == ExportFormat.PNG && selectedBgMode != ExportBackgroundMode.TRANSPARENT) {
                                    selectedBgMode = ExportBackgroundMode.TRANSPARENT
                                }
                            }
                            .testTag("export_format_${format.name}")
                    ) {
                        Box(
                            modifier = Modifier.padding(vertical = 7.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = label,
                                fontSize = 11.sp,
                                fontWeight = if (isSel) FontWeight.Bold else FontWeight.Medium,
                                color = if (isSel) activeAccent else StudioTextSecondary,
                                maxLines = 1
                            )
                        }
                    }
                }
            }

            // 3. Resolution / Size 2x2 Grid OR SVG Info
            if (selectedFormat != ExportFormat.SVG) {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    val resRows = listOf(
                        listOf(ExportResolution.ORIGINAL, ExportResolution.STANDARD),
                        listOf(ExportResolution.FOUR_K, ExportResolution.EIGHT_K)
                    )
                    resRows.forEach { rowItems ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            rowItems.forEach { res ->
                                val isSel = res == selectedResolution
                                val (rw, rh) = canvasSize.getExportDimensions(res)
                                Surface(
                                    color = if (isSel) StudioPrimary.copy(alpha = 0.22f) else StudioSurfaceVariant,
                                    shape = RoundedCornerShape(10.dp),
                                    border = androidx.compose.foundation.BorderStroke(
                                        if (isSel) 1.5.dp else 1.dp,
                                        if (isSel) StudioPrimaryLight else StudioBorder
                                    ),
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable { selectedResolution = res }
                                        .testTag("resolution_chip_${res.name}")
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 6.dp),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Column {
                                            Text(
                                                text = res.shortLabel,
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = if (isSel) StudioPrimaryLight else StudioTextPrimary
                                            )
                                            Text(
                                                text = if (res == ExportResolution.ORIGINAL) "Canvas size" else res.label,
                                                fontSize = 9.sp,
                                                color = if (res == ExportResolution.ORIGINAL && isSel) StudioAccentLime else StudioTextMuted
                                            )
                                        }
                                        Surface(
                                            color = if (isSel) StudioPrimary else StudioBorder.copy(alpha = 0.7f),
                                            shape = RoundedCornerShape(6.dp)
                                        ) {
                                            Text(
                                                text = "${rw}×${rh}",
                                                fontSize = 9.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = Color.White,
                                                modifier = Modifier.padding(horizontal = 5.dp, vertical = 2.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                Surface(
                    color = StudioSurfaceVariant,
                    shape = RoundedCornerShape(10.dp),
                    border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "Scalable SVG Vector (${canvasSize.label} viewBox) — lossless paths & editable layers",
                        fontSize = 11.sp,
                        color = StudioTextSecondary,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                    )
                }
            }

            // 4. Color Mode (sRGB vs RGB) & DPI Selector Compact Row
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        text = "Color:",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = StudioTextSecondary,
                        modifier = Modifier.width(42.dp)
                    )
                    ExportColorMode.values().forEach { mode ->
                        val isSel = selectedColorMode == mode
                        Surface(
                            color = if (isSel) StudioSecondary.copy(alpha = 0.22f) else StudioSurfaceVariant,
                            shape = RoundedCornerShape(8.dp),
                            border = androidx.compose.foundation.BorderStroke(
                                if (isSel) 1.5.dp else 1.dp,
                                if (isSel) StudioSecondary else StudioBorder
                            ),
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(8.dp))
                                .clickable { selectedColorMode = mode }
                                .testTag("color_mode_${mode.name}")
                        ) {
                            Box(
                                modifier = Modifier.padding(vertical = 5.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = mode.label,
                                    fontSize = 11.sp,
                                    fontWeight = if (isSel) FontWeight.Bold else FontWeight.Medium,
                                    color = if (isSel) StudioSecondary else StudioTextPrimary
                                )
                            }
                        }
                    }
                }

                // DPI Row
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp)
                ) {
                    Text(
                        text = "DPI:",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = StudioTextSecondary,
                        modifier = Modifier.width(42.dp)
                    )
                    val dpiPresets = listOf(72, 150, 300, 600)
                    dpiPresets.forEach { dpiVal ->
                        val isSel = !customDpiMode && selectedDpi == dpiVal
                        Surface(
                            color = if (isSel) StudioPrimary.copy(alpha = 0.24f) else StudioSurfaceVariant,
                            shape = RoundedCornerShape(8.dp),
                            border = androidx.compose.foundation.BorderStroke(
                                if (isSel) 1.5.dp else 1.dp,
                                if (isSel) StudioPrimaryLight else StudioBorder
                            ),
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(8.dp))
                                .clickable {
                                    customDpiMode = false
                                    selectedDpi = dpiVal
                                    customDpiInput = dpiVal.toString()
                                }
                                .testTag("dpi_chip_$dpiVal")
                        ) {
                            Box(
                                modifier = Modifier.padding(vertical = 5.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = "$dpiVal",
                                    fontSize = 11.sp,
                                    fontWeight = if (isSel) FontWeight.Bold else FontWeight.Medium,
                                    color = if (isSel) StudioPrimaryLight else StudioTextPrimary
                                )
                            }
                        }
                    }

                    // Custom DPI chip / inline input
                    Surface(
                        color = if (customDpiMode) StudioPrimary.copy(alpha = 0.24f) else StudioSurfaceVariant,
                        shape = RoundedCornerShape(8.dp),
                        border = androidx.compose.foundation.BorderStroke(
                            if (customDpiMode) 1.5.dp else 1.dp,
                            if (customDpiMode) StudioPrimaryLight else StudioBorder
                        ),
                        modifier = Modifier
                            .weight(1.25f)
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { customDpiMode = true }
                            .testTag("dpi_custom_chip")
                    ) {
                        Box(
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 5.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            if (customDpiMode) {
                                BasicTextField(
                                    value = customDpiInput,
                                    onValueChange = { txt ->
                                        customDpiInput = txt.filter { it.isDigit() }.take(4)
                                    },
                                    singleLine = true,
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                    textStyle = TextStyle(
                                        color = StudioPrimaryLight,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold
                                    ),
                                    cursorBrush = SolidColor(StudioPrimaryLight),
                                    modifier = Modifier.fillMaxWidth().testTag("dpi_custom_input")
                                )
                            } else {
                                Text(
                                    text = "Custom",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = StudioTextMuted
                                )
                            }
                        }
                    }
                }
            }

            // 5. Background Mode Row (PNG, SVG, ALL_ZIP)
            if (selectedFormat != ExportFormat.JPEG) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    val isTrans = selectedBgMode == ExportBackgroundMode.TRANSPARENT
                    Surface(
                        color = if (isTrans) StudioPrimary.copy(alpha = 0.22f) else StudioSurfaceVariant,
                        shape = RoundedCornerShape(8.dp),
                        border = androidx.compose.foundation.BorderStroke(
                            if (isTrans) 1.5.dp else 1.dp,
                            if (isTrans) StudioPrimaryLight else StudioBorder
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { selectedBgMode = ExportBackgroundMode.TRANSPARENT }
                            .testTag("bg_mode_transparent")
                    ) {
                        Box(
                            modifier = Modifier.padding(vertical = 5.dp, horizontal = 8.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "Transparent BG",
                                fontSize = 11.sp,
                                fontWeight = if (isTrans) FontWeight.Bold else FontWeight.Medium,
                                color = if (isTrans) StudioAccentLime else StudioTextPrimary
                            )
                        }
                    }

                    val isColor = selectedBgMode == ExportBackgroundMode.ARTBOARD_COLOR
                    Surface(
                        color = if (isColor) StudioPrimary.copy(alpha = 0.22f) else StudioSurfaceVariant,
                        shape = RoundedCornerShape(8.dp),
                        border = androidx.compose.foundation.BorderStroke(
                            if (isColor) 1.5.dp else 1.dp,
                            if (isColor) StudioPrimaryLight else StudioBorder
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { selectedBgMode = ExportBackgroundMode.ARTBOARD_COLOR }
                            .testTag("bg_mode_artboard_color")
                    ) {
                        Box(
                            modifier = Modifier.padding(vertical = 5.dp, horizontal = 8.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "Artboard (${artboardBg.name})",
                                fontSize = 11.sp,
                                fontWeight = if (isColor) FontWeight.Bold else FontWeight.Medium,
                                color = if (isColor) StudioPrimaryLight else StudioTextPrimary,
                                maxLines = 1
                            )
                        }
                    }
                }
            }

            // 6. Export Compress (ZIP) Switch Row
            Surface(
                color = if (effectiveZip) StudioSecondary.copy(alpha = 0.14f) else StudioSurfaceVariant,
                shape = RoundedCornerShape(8.dp),
                border = androidx.compose.foundation.BorderStroke(
                    1.dp,
                    if (effectiveZip) StudioSecondary.copy(alpha = 0.65f) else StudioBorder
                ),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(enabled = selectedFormat != ExportFormat.ALL_ZIP) {
                            compressToZip = !compressToZip
                        }
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(7.dp),
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(
                            imageVector = Icons.Default.FolderZip,
                            contentDescription = "Export Compress ZIP",
                            tint = if (effectiveZip) StudioSecondary else StudioTextMuted,
                            modifier = Modifier.size(16.dp)
                        )
                        Column {
                            Text(
                                text = "Export Compress (ZIP)",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (effectiveZip) StudioSecondary else StudioTextPrimary
                            )
                            Text(
                                text = if (selectedFormat == ExportFormat.ALL_ZIP) {
                                    "Packages PNG + JPG + SVG with same numeric name"
                                } else {
                                    "Saves ${selectedFormat.label} inside a .zip preserving full quality"
                                },
                                fontSize = 9.sp,
                                color = StudioTextMuted,
                                maxLines = 1
                            )
                        }
                    }
                    Switch(
                        checked = effectiveZip,
                        onCheckedChange = {
                            if (selectedFormat != ExportFormat.ALL_ZIP) compressToZip = it
                        },
                        enabled = selectedFormat != ExportFormat.ALL_ZIP,
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = Color.White,
                            checkedTrackColor = StudioSecondary,
                            disabledCheckedThumbColor = Color.White,
                            disabledCheckedTrackColor = StudioSecondary.copy(alpha = 0.8f),
                            uncheckedTrackColor = StudioBorder
                        ),
                        modifier = Modifier.height(26.dp).testTag("export_compress_switch")
                    )
                }
            }

            // Optional Reference Photo Include Switch (compact 1-line)
            if (hasReferenceLayer) {
                Surface(
                    color = StudioSurfaceVariant,
                    shape = RoundedCornerShape(8.dp),
                    border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 10.dp, vertical = 3.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "Include Reference Photo",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = StudioTextPrimary
                        )
                        Switch(
                            checked = includeRefLayer,
                            onCheckedChange = { includeRefLayer = it },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = StudioPrimary,
                                uncheckedTrackColor = StudioBorder
                            ),
                            modifier = Modifier.height(26.dp).testTag("include_reference_switch")
                        )
                    }
                }
            }

            // 7. Compact Export Summary Strip
            val bgLabel = if (selectedFormat == ExportFormat.JPEG) "Solid BG" else if (selectedBgMode == ExportBackgroundMode.TRANSPARENT) "Transparent" else artboardBg.name
            val fmtBadge = when {
                selectedFormat == ExportFormat.ALL_ZIP -> "ALL ZIP (PNG+JPG+SVG)"
                effectiveZip -> "${selectedFormat.label} ZIP"
                else -> selectedFormat.label
            }
            Surface(
                color = StudioSurfaceVariant.copy(alpha = 0.65f),
                shape = RoundedCornerShape(8.dp),
                border = androidx.compose.foundation.BorderStroke(0.5.dp, StudioBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = "$fmtBadge • ${currentExportW}×${currentExportH} px • ${effectiveDpi} DPI • ${selectedColorMode.shortLabel} • $bgLabel • Numeric Name",
                    fontSize = 10.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = StudioPrimaryLight,
                    maxLines = 1,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                )
            }

            // Compact Result Banner (if present)
            if (exportResult != null) {
                Surface(
                    color = if (exportResult.success) Color(0xFF064E3B) else Color(0xFF4C0519),
                    shape = RoundedCornerShape(8.dp),
                    border = androidx.compose.foundation.BorderStroke(
                        1.dp,
                        if (exportResult.success) StudioAccentLime else Color(0xFFF43F5E)
                    ),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            modifier = Modifier.weight(1f),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            if (exportResult.success) {
                                Icon(Icons.Default.CheckCircle, contentDescription = null, tint = StudioAccentLime, modifier = Modifier.size(16.dp))
                            }
                            Text(
                                text = exportResult.message,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color.White,
                                maxLines = 1
                            )
                        }
                        if (exportResult.success) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                IconButton(
                                    onClick = { onSaveToGallery(exportResult) },
                                    modifier = Modifier.size(26.dp).testTag("save_gallery_button")
                                ) {
                                    Icon(Icons.Default.Download, contentDescription = "Save Again", tint = StudioAccentLime, modifier = Modifier.size(16.dp))
                                }
                                IconButton(
                                    onClick = { onShareFile(exportResult) },
                                    modifier = Modifier.size(26.dp).testTag("share_export_button")
                                ) {
                                    Icon(Icons.Default.Share, contentDescription = "Share File", tint = Color.White, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }
            }

            // 8. Side-by-Side Primary Save + Direct Share Buttons (Zero Scroll!)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                val saveButtonText = when {
                    selectedFormat == ExportFormat.ALL_ZIP -> "Save All ZIP"
                    effectiveZip -> "Save ${selectedFormat.label} ZIP"
                    else -> "Save ${selectedFormat.label}"
                }
                Button(
                    onClick = { onSaveDirectly(getCurrentConfig()) },
                    enabled = !isExporting,
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                    modifier = Modifier
                        .weight(1.5f)
                        .height(44.dp)
                        .testTag("render_export_button"),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (effectiveZip) StudioSecondary else StudioPrimary
                    ),
                    shape = RoundedCornerShape(10.dp)
                ) {
                    if (isExporting) {
                        CircularProgressIndicator(
                            color = Color.White,
                            modifier = Modifier.size(17.dp),
                            strokeWidth = 2.dp
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Saving...", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Color.White)
                    } else {
                        Icon(
                            imageVector = if (effectiveZip) Icons.Default.FolderZip else Icons.Default.Download,
                            contentDescription = null,
                            tint = if (effectiveZip) Color.Black else Color.White,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = saveButtonText,
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.sp,
                            color = if (effectiveZip) Color.Black else Color.White
                        )
                    }
                }

                OutlinedButton(
                    onClick = { onShareDirectly(getCurrentConfig()) },
                    enabled = !isExporting,
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                    modifier = Modifier
                        .weight(1f)
                        .height(44.dp)
                        .testTag("share_direct_button"),
                    shape = RoundedCornerShape(10.dp),
                    border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder)
                ) {
                    Icon(Icons.Default.Share, contentDescription = null, tint = StudioPrimaryLight, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(5.dp))
                    Text("Share", fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = StudioPrimaryLight)
                }
            }
        }
    }
}
