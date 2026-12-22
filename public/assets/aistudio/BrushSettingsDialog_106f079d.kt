package com.example.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.layout.navigationBarsPadding
import com.example.model.BrushType
import com.example.model.FillBrushPlacement
import com.example.model.StrokeSmoothing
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
fun BrushSettingsSheet(
    brush: BrushType,
    currentColor: Color,
    strokeWidth: Float,
    strokeAlpha: Float,
    strokeSmoothing: StrokeSmoothing,
    fillBrushPlacement: FillBrushPlacement = FillBrushPlacement.BEHIND,
    onSelectFillPlacement: (FillBrushPlacement) -> Unit = {},
    onWidthChange: (Float) -> Unit,
    onAlphaChange: (Float) -> Unit,
    onSmoothingChange: (StrokeSmoothing) -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = StudioSurface,
        tonalElevation = 8.dp
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 16.dp)
                .testTag("brush_settings_sheet")
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = brush.title,
                        fontSize = 20.sp,
                        fontWeight = FontWeight.Bold,
                        color = StudioTextPrimary
                    )
                    Text(
                        text = brush.description,
                        fontSize = 12.sp,
                        color = StudioTextSecondary
                    )
                }

                Spacer(modifier = Modifier.size(12.dp))

                // Live stroke tip preview circle
                Box(
                    modifier = Modifier
                        .size(56.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(StudioSurfaceVariant)
                        .border(1.dp, StudioBorder, RoundedCornerShape(12.dp)),
                    contentAlignment = Alignment.Center
                ) {
                    val previewSize = (strokeWidth * 0.35f).coerceIn(4f, 46f).dp
                    Box(
                        modifier = Modifier
                            .size(previewSize)
                            .clip(CircleShape)
                            .background(
                                if (brush == BrushType.ERASER) Color.White.copy(alpha = strokeAlpha)
                                else currentColor.copy(alpha = strokeAlpha)
                            )
                    )
                }
            }

            Spacer(modifier = Modifier.height(20.dp))

            // Stroke Size (1 - 300 px for Paint Brush & all brushes)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Stroke Width (1–300 px)",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = StudioTextPrimary
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Surface(
                        color = StudioSurfaceVariant,
                        shape = RoundedCornerShape(8.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder),
                        modifier = Modifier
                            .size(36.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { onWidthChange((strokeWidth - 5f).coerceIn(1f, 300f)) }
                            .testTag("stroke_width_minus_button")
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Text("−", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = StudioTextPrimary)
                        }
                    }
                    Text(
                        text = "${strokeWidth.toInt()} px",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        color = StudioPrimaryLight
                    )
                    Surface(
                        color = StudioSurfaceVariant,
                        shape = RoundedCornerShape(8.dp),
                        border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder),
                        modifier = Modifier
                            .size(36.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { onWidthChange((strokeWidth + 5f).coerceIn(1f, 300f)) }
                            .testTag("stroke_width_plus_button")
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Text("+", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = StudioTextPrimary)
                        }
                    }
                }
            }
            Slider(
                value = strokeWidth.coerceIn(1f, 300f),
                onValueChange = onWidthChange,
                valueRange = 1f..300f,
                colors = SliderDefaults.colors(
                    thumbColor = StudioPrimary,
                    activeTrackColor = StudioPrimary,
                    inactiveTrackColor = StudioSurfaceVariant
                ),
                modifier = Modifier.testTag("stroke_width_slider")
            )

            // Quick Stroke Width Presets up to 300px
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                listOf(6, 20, 60, 150, 300).forEach { presetPx ->
                    val isPresetActive = kotlin.math.abs(strokeWidth - presetPx) < 1.5f
                    Surface(
                        color = if (isPresetActive) StudioPrimary.copy(alpha = 0.24f) else StudioSurfaceVariant,
                        shape = RoundedCornerShape(8.dp),
                        border = androidx.compose.foundation.BorderStroke(
                            1.dp,
                            if (isPresetActive) StudioPrimary else StudioBorder
                        ),
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { onWidthChange(presetPx.toFloat()) }
                            .testTag("stroke_width_preset_$presetPx")
                    ) {
                        Box(
                            modifier = Modifier.padding(vertical = 6.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "${presetPx}px",
                                fontSize = 11.sp,
                                fontWeight = if (isPresetActive) FontWeight.Bold else FontWeight.Medium,
                                color = if (isPresetActive) StudioPrimaryLight else StudioTextSecondary
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(14.dp))

            // Stroke Opacity
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "Stroke Opacity",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = StudioTextPrimary
                )
                Text(
                    text = "${(strokeAlpha * 100).toInt()}%",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                    color = StudioPrimaryLight
                )
            }
            Slider(
                value = strokeAlpha,
                onValueChange = onAlphaChange,
                valueRange = 0.05f..1f,
                colors = SliderDefaults.colors(
                    thumbColor = StudioPrimary,
                    activeTrackColor = StudioPrimary,
                    inactiveTrackColor = StudioSurfaceVariant
                ),
                modifier = Modifier.testTag("stroke_alpha_slider")
            )

            Spacer(modifier = Modifier.height(14.dp))

            // Stroke Stabilization & Smoothing (Disabled for Fill Color)
            if (brush == BrushType.FILL_BRUSH) {
                Surface(
                    color = StudioSurfaceVariant,
                    shape = RoundedCornerShape(10.dp),
                    border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder),
                    modifier = Modifier.fillMaxWidth().testTag("fill_no_autosmooth_note")
                ) {
                    Text(
                        text = "Auto-Smooth is OFF for Fill Color — strokes paint directly where touched.",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        color = StudioTextSecondary,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                    )
                }
            } else {
                Text(
                    text = "Stroke Stabilization (Auto-Smooth)",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = StudioTextMuted
                )
                Spacer(modifier = Modifier.height(8.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    StrokeSmoothing.values().forEach { smoothing ->
                        val isSelected = smoothing == strokeSmoothing
                        Surface(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onSmoothingChange(smoothing) },
                            color = if (isSelected) StudioPrimary.copy(alpha = 0.22f) else StudioSurfaceVariant,
                            border = androidx.compose.foundation.BorderStroke(
                                1.dp,
                                if (isSelected) StudioPrimary else StudioBorder
                            ),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 10.dp),
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                Text(
                                    text = smoothing.label,
                                    fontSize = 12.sp,
                                    fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                                    color = if (isSelected) StudioPrimaryLight else StudioTextPrimary
                                )
                                Text(
                                    text = smoothing.description,
                                    fontSize = 9.sp,
                                    color = StudioTextMuted,
                                    textAlign = androidx.compose.ui.text.style.TextAlign.Center
                                )
                            }
                        }
                    }
                }
            }

            if (brush == BrushType.FILL_BRUSH) {
                Spacer(modifier = Modifier.height(14.dp))
                Text(
                    text = "Fill Color Layer Placement",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = StudioTextMuted
                )
                Spacer(modifier = Modifier.height(8.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    FillBrushPlacement.values().forEach { placement ->
                        val isSelected = placement == fillBrushPlacement
                        Surface(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onSelectFillPlacement(placement) },
                            color = if (isSelected) StudioSecondary.copy(alpha = 0.22f) else StudioSurfaceVariant,
                            border = androidx.compose.foundation.BorderStroke(
                                1.dp,
                                if (isSelected) StudioSecondary else StudioBorder
                            ),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 10.dp),
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                Text(
                                    text = placement.label,
                                    fontSize = 12.sp,
                                    fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                                    color = if (isSelected) StudioSecondary else StudioTextPrimary
                                )
                                Text(
                                    text = placement.description,
                                    fontSize = 9.sp,
                                    color = StudioTextMuted,
                                    textAlign = androidx.compose.ui.text.style.TextAlign.Center
                                )
                            }
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(24.dp))

            Button(
                onClick = onDismiss,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .testTag("brush_settings_done_button"),
                colors = ButtonDefaults.buttonColors(containerColor = StudioPrimary),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text("Done", fontWeight = FontWeight.Bold, color = Color.White)
            }

            Spacer(modifier = Modifier.height(16.dp))
        }
    }
}
