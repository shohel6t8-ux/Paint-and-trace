package com.example.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.SwapHoriz
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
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
import com.example.model.ArtboardBackground
import com.example.model.AspectRatio
import com.example.model.CanvasSize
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
fun ArtboardSettingsSheet(
    currentRatio: AspectRatio,
    currentCanvasSize: CanvasSize,
    currentBackground: ArtboardBackground,
    onRatioSelected: (AspectRatio) -> Unit,
    onCustomSizeApplied: (widthPx: Int, heightPx: Int) -> Unit,
    onBackgroundSelected: (ArtboardBackground) -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var selectedRatio by remember { mutableStateOf(currentRatio) }
    var isCustomSizeMode by remember { mutableStateOf(currentCanvasSize.isCustom) }
    var widthInput by remember { mutableStateOf(currentCanvasSize.widthPx.toString()) }
    var heightInput by remember { mutableStateOf(currentCanvasSize.heightPx.toString()) }
    var selectedBg by remember { mutableStateOf(currentBackground) }

    val parsedW = (widthInput.toIntOrNull() ?: currentCanvasSize.widthPx).coerceIn(100, 8192)
    val parsedH = (heightInput.toIntOrNull() ?: currentCanvasSize.heightPx).coerceIn(100, 8192)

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
                .padding(horizontal = 16.dp, vertical = 12.dp)
                .testTag("artboard_settings_sheet"),
            verticalArrangement = Arrangement.spacedBy(9.dp)
        ) {
            // 1. Compact Header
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
                        text = "Canvas Size & BG",
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        color = StudioTextPrimary
                    )
                    Surface(
                        color = StudioPrimary.copy(alpha = 0.2f),
                        shape = RoundedCornerShape(6.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, StudioPrimary.copy(alpha = 0.5f))
                    ) {
                        Text(
                            text = "${parsedW}×${parsedH} px",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            color = StudioPrimaryLight,
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp)
                        )
                    }
                }

                IconButton(
                    onClick = onDismiss,
                    modifier = Modifier.size(28.dp).testTag("close_artboard_settings_button")
                ) {
                    Icon(
                        imageVector = Icons.Default.Close,
                        contentDescription = "Close Size Settings",
                        tint = StudioTextMuted,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }

            // 2. Manual Width × Height Input Row
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                CompactPxInputBox(
                    label = "Width (px)",
                    value = widthInput,
                    testTag = "manual_canvas_width_input",
                    onValueChange = { txt ->
                        widthInput = txt.filter { it.isDigit() }.take(4)
                        isCustomSizeMode = true
                    },
                    modifier = Modifier.weight(1f)
                )

                IconButton(
                    onClick = {
                        val oldW = widthInput
                        widthInput = heightInput
                        heightInput = oldW
                        isCustomSizeMode = true
                    },
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(StudioSurfaceVariant)
                        .border(1.dp, StudioBorder, CircleShape)
                        .testTag("swap_canvas_dimensions_button")
                ) {
                    Icon(
                        imageVector = Icons.Default.SwapHoriz,
                        contentDescription = "Swap Width and Height",
                        tint = StudioSecondary,
                        modifier = Modifier.size(18.dp)
                    )
                }

                CompactPxInputBox(
                    label = "Height (px)",
                    value = heightInput,
                    testTag = "manual_canvas_height_input",
                    onValueChange = { txt ->
                        heightInput = txt.filter { it.isDigit() }.take(4)
                        isCustomSizeMode = true
                    },
                    modifier = Modifier.weight(1f)
                )
            }

            // 3. Quick Pixel Size Presets Strip
            val quickPxPresets = listOf(
                Triple("3840×2160", 3840, 2160),
                Triple("1080×1080", 1080, 1080),
                Triple("1080×1350", 1080, 1350),
                Triple("1920×1080", 1920, 1080),
                Triple("2480×3508", 2480, 3508),
                Triple("3000×3000", 3000, 3000)
            )
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                quickPxPresets.forEach { (lbl, pw, ph) ->
                    val isMatched = parsedW == pw && parsedH == ph
                    Surface(
                        color = if (isMatched) StudioSecondary.copy(alpha = 0.22f) else StudioSurfaceVariant,
                        shape = RoundedCornerShape(8.dp),
                        border = androidx.compose.foundation.BorderStroke(
                            1.dp,
                            if (isMatched) StudioSecondary else StudioBorder
                        ),
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable {
                                widthInput = pw.toString()
                                heightInput = ph.toString()
                                isCustomSizeMode = true
                            }
                            .testTag("quick_px_${pw}x${ph}")
                    ) {
                        Text(
                            text = lbl,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (isMatched) StudioSecondary else StudioTextSecondary,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                        )
                    }
                }
            }

            // 4. Aspect Ratio Single Row (5 chips side-by-side)
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(
                    text = "Aspect Ratio",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = StudioTextSecondary
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    AspectRatio.values().forEach { ratio ->
                        val isSelected = !isCustomSizeMode && ratio == selectedRatio
                        Surface(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(9.dp))
                                .clickable {
                                    selectedRatio = ratio
                                    isCustomSizeMode = false
                                    val (dw, dh) = ratio.getDefaultPixelSize()
                                    widthInput = dw.toString()
                                    heightInput = dh.toString()
                                }
                                .testTag("ratio_chip_${ratio.name}"),
                            color = if (isSelected) StudioPrimary.copy(alpha = 0.22f) else StudioSurfaceVariant,
                            border = androidx.compose.foundation.BorderStroke(
                                if (isSelected) 1.5.dp else 1.dp,
                                if (isSelected) StudioPrimary else StudioBorder
                            ),
                            shape = RoundedCornerShape(9.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(vertical = 7.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                val boxW = when (ratio) {
                                    AspectRatio.RATIO_1_1 -> 13.dp
                                    AspectRatio.RATIO_3_4 -> 10.dp
                                    AspectRatio.RATIO_4_3 -> 15.dp
                                    AspectRatio.RATIO_16_9 -> 17.dp
                                    AspectRatio.RATIO_9_16 -> 8.dp
                                }
                                val boxH = when (ratio) {
                                    AspectRatio.RATIO_1_1 -> 13.dp
                                    AspectRatio.RATIO_3_4 -> 13.dp
                                    AspectRatio.RATIO_4_3 -> 11.dp
                                    AspectRatio.RATIO_16_9 -> 10.dp
                                    AspectRatio.RATIO_9_16 -> 14.dp
                                }
                                Box(
                                    modifier = Modifier
                                        .size(boxW, boxH)
                                        .background(if (isSelected) StudioPrimaryLight else StudioTextMuted, RoundedCornerShape(2.dp))
                                )
                                Text(
                                    text = ratio.label,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (isSelected) StudioPrimaryLight else StudioTextPrimary
                                )
                            }
                        }
                    }
                }
            }

            // 5. Background Color Presets (Compact Single Horizontal Strip)
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(
                    text = "Background: ${selectedBg.name}",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = StudioTextSecondary
                )
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    ArtboardBackground.PRESETS.forEach { bgPreset ->
                        val isSelected = bgPreset.name == selectedBg.name
                        Surface(
                            modifier = Modifier
                                .clip(RoundedCornerShape(9.dp))
                                .clickable { selectedBg = bgPreset }
                                .testTag("bg_chip_${bgPreset.name.replace(" ", "_")}"),
                            color = if (isSelected) StudioPrimary.copy(alpha = 0.22f) else StudioSurfaceVariant,
                            border = androidx.compose.foundation.BorderStroke(
                                if (isSelected) 1.5.dp else 1.dp,
                                if (isSelected) StudioPrimary else StudioBorder
                            ),
                            shape = RoundedCornerShape(9.dp)
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp)
                            ) {
                                if (bgPreset.isTransparent) {
                                    Box(
                                        modifier = Modifier
                                            .size(16.dp)
                                            .clip(CircleShape)
                                            .border(1.dp, StudioBorder, CircleShape)
                                            .background(Color(0xFF2B2D42)),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Text("🏁", fontSize = 8.sp)
                                    }
                                } else {
                                    Box(
                                        modifier = Modifier
                                            .size(16.dp)
                                            .clip(CircleShape)
                                            .background(bgPreset.color)
                                            .border(1.dp, StudioBorder, CircleShape)
                                    )
                                }
                                Text(
                                    text = bgPreset.name.substringBefore(" "),
                                    fontSize = 10.sp,
                                    fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                                    color = if (isSelected) StudioPrimaryLight else StudioTextPrimary
                                )
                            }
                        }
                    }
                }
            }

            // 6. Apply Button (Zero Scroll!)
            Button(
                onClick = {
                    if (isCustomSizeMode) {
                        onCustomSizeApplied(parsedW, parsedH)
                    } else {
                        onRatioSelected(selectedRatio)
                    }
                    onBackgroundSelected(selectedBg)
                    onDismiss()
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(46.dp)
                    .testTag("apply_artboard_settings_button"),
                colors = ButtonDefaults.buttonColors(containerColor = StudioPrimary),
                shape = RoundedCornerShape(10.dp)
            ) {
                Text("Apply (${parsedW}×${parsedH} px)", fontWeight = FontWeight.Bold, color = Color.White)
            }
        }
    }
}

@Composable
private fun CompactPxInputBox(
    label: String,
    value: String,
    testTag: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        color = StudioSurfaceVariant,
        shape = RoundedCornerShape(10.dp),
        border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder),
        modifier = modifier
    ) {
        Column(modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)) {
            Text(
                text = label,
                fontSize = 9.sp,
                fontWeight = FontWeight.SemiBold,
                color = StudioTextMuted
            )
            Spacer(modifier = Modifier.height(2.dp))
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                textStyle = TextStyle(
                    color = StudioTextPrimary,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold
                ),
                cursorBrush = SolidColor(StudioSecondary),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag(testTag)
            )
        }
    }
}
