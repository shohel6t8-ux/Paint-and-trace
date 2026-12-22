package com.example.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.model.PaintGradient
import com.example.ui.theme.PaletteColors
import com.example.ui.theme.StudioBorder
import com.example.ui.theme.StudioPrimary
import com.example.ui.theme.StudioPrimaryLight
import com.example.ui.theme.StudioSecondary
import com.example.ui.theme.StudioSurface
import com.example.ui.theme.StudioSurfaceVariant
import com.example.ui.theme.StudioTextMuted
import com.example.ui.theme.StudioTextPrimary
import com.example.ui.theme.StudioTextSecondary

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun ColorPickerSheet(
    currentColor: Color,
    currentGradient: PaintGradient? = null,
    allowGradient: Boolean = true,
    onColorSelected: (Color) -> Unit,
    onGradientSelected: (PaintGradient) -> Unit = {},
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var isGradientMode by remember { mutableStateOf(allowGradient && currentGradient != null) }
    var gradStops by remember {
        mutableStateOf(
            currentGradient?.colors?.takeIf { it.size >= 2 }
                ?: listOf(currentColor, Color(0xFF06B6D4))
        )
    }
    var activeStopIndex by remember { mutableIntStateOf(0) }
    var gradAngle by remember { mutableFloatStateOf(currentGradient?.angleDeg ?: 45f) }
    var gradIsRadial by remember { mutableStateOf(currentGradient?.isRadial ?: false) }

    val seedColor = if (isGradientMode) {
        gradStops.getOrElse(activeStopIndex) { currentColor }
    } else {
        currentColor
    }

    val initialHsv = FloatArray(3)
    android.graphics.Color.colorToHSV(seedColor.toArgb(), initialHsv)

    var hue by remember { mutableFloatStateOf(initialHsv[0]) }
    var saturation by remember { mutableFloatStateOf(if (initialHsv[1] == 0f && initialHsv[2] > 0.1f) 1f else initialHsv[1]) }
    var value by remember { mutableFloatStateOf(if (initialHsv[2] == 0f) 0.9f else initialHsv[2]) }

    val activeColor = remember(hue, saturation, value) {
        Color(android.graphics.Color.HSVToColor(floatArrayOf(hue, saturation, value)))
    }

    fun loadSliders(color: Color) {
        val hsv = FloatArray(3)
        android.graphics.Color.colorToHSV(color.toArgb(), hsv)
        hue = hsv[0]
        saturation = hsv[1]
        value = hsv[2]
    }

    fun applyColorToActiveTarget(newColor: Color) {
        if (isGradientMode) {
            val updated = gradStops.toMutableList()
            val idx = activeStopIndex.coerceIn(0, updated.lastIndex)
            updated[idx] = newColor
            gradStops = updated
            onGradientSelected(PaintGradient(updated, gradAngle, gradIsRadial))
        } else {
            onColorSelected(newColor)
        }
    }

    val activeGradient = remember(gradStops, gradAngle, gradIsRadial) {
        PaintGradient(gradStops, gradAngle, gradIsRadial)
    }

    val smoothPreviewBrush = remember(activeGradient) {
        val smooth = activeGradient.smoothColors(6)
        if (activeGradient.isRadial) {
            Brush.radialGradient(colors = smooth)
        } else {
            when (((activeGradient.angleDeg % 360f) + 360f) % 360f) {
                0f -> Brush.horizontalGradient(colors = smooth)
                90f -> Brush.verticalGradient(colors = smooth)
                135f -> Brush.linearGradient(colors = smooth, start = Offset(600f, 0f), end = Offset(0f, 600f))
                else -> Brush.linearGradient(colors = smooth, start = Offset.Zero, end = Offset(600f, 600f))
            }
        }
    }

    val hexText = remember(activeColor) {
        val argb = activeColor.toArgb()
        String.format("#%02X%02X%02X", (argb shr 16) and 0xFF, (argb shr 8) and 0xFF, argb and 0xFF)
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
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 14.dp)
                .testTag("color_picker_sheet"),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            // Header + Current Color / Gradient Preview + Mode Switch
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (isGradientMode) "Gradient Studio" else "Color Palette",
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = StudioTextPrimary
                )

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (allowGradient) {
                        Surface(
                            color = StudioSurfaceVariant,
                            shape = RoundedCornerShape(9.dp),
                            border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder)
                        ) {
                            Row(
                                modifier = Modifier.padding(2.dp),
                                horizontalArrangement = Arrangement.spacedBy(2.dp)
                            ) {
                                Surface(
                                    color = if (!isGradientMode) StudioPrimary else Color.Transparent,
                                    shape = RoundedCornerShape(7.dp),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(7.dp))
                                        .clickable {
                                            isGradientMode = false
                                            onColorSelected(activeColor)
                                        }
                                        .testTag("color_mode_solid_tab")
                                ) {
                                    Text(
                                        text = "Solid",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = if (!isGradientMode) Color.White else StudioTextMuted,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                    )
                                }
                                Surface(
                                    color = if (isGradientMode) StudioPrimary else Color.Transparent,
                                    shape = RoundedCornerShape(7.dp),
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(7.dp))
                                        .clickable {
                                            isGradientMode = true
                                            loadSliders(gradStops.getOrElse(activeStopIndex) { activeColor })
                                            onGradientSelected(activeGradient)
                                        }
                                        .testTag("color_mode_gradient_tab")
                                ) {
                                    Text(
                                        text = "Gradient",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = if (isGradientMode) Color.White else StudioTextMuted,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                    )
                                }
                            }
                        }
                    } else {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(30.dp)
                                    .clip(CircleShape)
                                    .background(activeColor)
                                    .border(2.dp, StudioBorder, CircleShape)
                            )
                            Text(
                                text = hexText,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = StudioTextSecondary
                            )
                        }
                    }
                }
            }

            // Gradient Controls Panel
            if (isGradientMode) {
                // Silky Smooth Preview Banner
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(34.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(smoothPreviewBrush)
                        .border(1.5.dp, Color.White.copy(alpha = 0.7f), RoundedCornerShape(10.dp))
                        .testTag("gradient_preview_bar")
                )

                // Preset Silky Gradients Strip
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    PaintGradient.PRESETS.forEachIndexed { idx, (name, preset) ->
                        val presetBrush = remember(preset) {
                            val smooth = preset.smoothColors(5)
                            if (preset.isRadial) Brush.radialGradient(smooth) else Brush.horizontalGradient(smooth)
                        }
                        Surface(
                            color = StudioSurfaceVariant,
                            shape = RoundedCornerShape(9.dp),
                            border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder),
                            modifier = Modifier
                                .clip(RoundedCornerShape(9.dp))
                                .clickable {
                                    gradStops = preset.colors
                                    gradAngle = preset.angleDeg
                                    gradIsRadial = preset.isRadial
                                    activeStopIndex = 0
                                    loadSliders(preset.colors.first())
                                    onGradientSelected(preset)
                                }
                                .testTag("gradient_preset_$idx")
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(18.dp)
                                        .clip(CircleShape)
                                        .background(presetBrush)
                                        .border(1.dp, Color.White.copy(alpha = 0.6f), CircleShape)
                                )
                                Text(
                                    text = name,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = StudioTextSecondary
                                )
                            }
                        }
                    }
                }

                // Stop Selector + Blend Angle / Radial Controls
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    // Color Stops
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        gradStops.forEachIndexed { idx, stopColor ->
                            val isStopSel = idx == activeStopIndex
                            Surface(
                                color = if (isStopSel) StudioPrimary.copy(alpha = 0.25f) else StudioSurfaceVariant,
                                shape = RoundedCornerShape(8.dp),
                                border = androidx.compose.foundation.BorderStroke(
                                    if (isStopSel) 1.5.dp else 1.dp,
                                    if (isStopSel) StudioPrimaryLight else StudioBorder
                                ),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable {
                                        activeStopIndex = idx
                                        loadSliders(stopColor)
                                    }
                                    .testTag("gradient_stop_chip_$idx")
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(16.dp)
                                            .clip(CircleShape)
                                            .background(stopColor)
                                            .border(1.dp, Color.White, CircleShape)
                                    )
                                    Text(
                                        text = "S${idx + 1}",
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = if (isStopSel) StudioPrimaryLight else StudioTextSecondary
                                    )
                                    if (gradStops.size > 2) {
                                        Icon(
                                            imageVector = Icons.Default.Close,
                                            contentDescription = "Remove Stop",
                                            tint = StudioTextMuted,
                                            modifier = Modifier
                                                .size(12.dp)
                                                .clickable {
                                                    val next = gradStops.toMutableList().apply { removeAt(idx) }
                                                    gradStops = next
                                                    activeStopIndex = activeStopIndex.coerceIn(0, next.lastIndex)
                                                    loadSliders(next[activeStopIndex])
                                                    onGradientSelected(PaintGradient(next, gradAngle, gradIsRadial))
                                                }
                                        )
                                    }
                                }
                            }
                        }
                        if (gradStops.size < 3) {
                            Surface(
                                color = StudioSurfaceVariant,
                                shape = RoundedCornerShape(8.dp),
                                border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable {
                                        val midColor = activeGradient.smoothColors(2)[1]
                                        val next = listOf(gradStops[0], midColor, gradStops[1])
                                        gradStops = next
                                        activeStopIndex = 1
                                        loadSliders(midColor)
                                        onGradientSelected(PaintGradient(next, gradAngle, gradIsRadial))
                                    }
                                    .testTag("gradient_add_stop_button")
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Icon(Icons.Default.Add, contentDescription = "Add Stop", tint = StudioSecondary, modifier = Modifier.size(14.dp))
                                }
                            }
                        }
                    }

                    // Direction / Style Chips
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        val styles = listOf(
                            Triple("↘", 45f, false),
                            Triple("→", 0f, false),
                            Triple("↓", 90f, false),
                            Triple("◎", 0f, true)
                        )
                        styles.forEachIndexed { sIdx, (sym, ang, radial) ->
                            val isSel = (radial && gradIsRadial) || (!radial && !gradIsRadial && kotlin.math.abs(gradAngle - ang) < 5f)
                            Surface(
                                color = if (isSel) StudioSecondary.copy(alpha = 0.24f) else StudioSurfaceVariant,
                                shape = RoundedCornerShape(7.dp),
                                border = androidx.compose.foundation.BorderStroke(
                                    1.dp,
                                    if (isSel) StudioSecondary else StudioBorder
                                ),
                                modifier = Modifier
                                    .clip(RoundedCornerShape(7.dp))
                                    .clickable {
                                        gradAngle = ang
                                        gradIsRadial = radial
                                        onGradientSelected(PaintGradient(gradStops, ang, radial))
                                    }
                                    .testTag("gradient_dir_$sIdx")
                            ) {
                                Text(
                                    text = sym,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (isSel) StudioSecondary else StudioTextSecondary,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                )
                            }
                        }
                    }
                }
            }

            // Solid Swatches (either picks solid color OR edits selected gradient stop!)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (isGradientMode) "Edit Stop ${activeStopIndex + 1} Color ($hexText)" else "Preset Swatches ($hexText)",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = StudioTextMuted
                )
            }

            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                PaletteColors.forEach { color ->
                    val isSelected = color == activeColor
                    Box(
                        modifier = Modifier
                            .size(34.dp)
                            .clip(CircleShape)
                            .background(color)
                            .border(
                                width = if (isSelected) 3.dp else 1.dp,
                                color = if (isSelected) StudioPrimary else StudioBorder,
                                shape = CircleShape
                            )
                            .clickable {
                                loadSliders(color)
                                applyColorToActiveTarget(color)
                            }
                            .testTag("color_swatch_${color.toArgb()}"),
                        contentAlignment = Alignment.Center
                    ) {
                        if (isSelected) {
                            Icon(
                                imageVector = Icons.Default.Check,
                                contentDescription = "Selected",
                                tint = if (color == Color.White) Color.Black else Color.White,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }
                }
            }

            // Spectrum Hue Slider
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = "Hue Spectrum",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = StudioTextMuted
                )
                val hueRainbow = listOf(
                    Color.Red, Color.Yellow, Color.Green, Color.Cyan, Color.Blue, Color.Magenta, Color.Red
                )
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(12.dp)
                        .clip(RoundedCornerShape(6.dp))
                        .background(Brush.horizontalGradient(hueRainbow))
                )
                Slider(
                    value = hue,
                    onValueChange = {
                        hue = it
                        val c = Color(android.graphics.Color.HSVToColor(floatArrayOf(it, saturation, value)))
                        applyColorToActiveTarget(c)
                    },
                    valueRange = 0f..360f,
                    colors = SliderDefaults.colors(
                        thumbColor = Color.White,
                        activeTrackColor = Color.Transparent,
                        inactiveTrackColor = Color.Transparent
                    ),
                    modifier = Modifier.height(30.dp)
                )
            }

            // Brightness & Saturation Compact Sliders
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Brightness ${(value * 100).toInt()}%",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = StudioTextMuted
                    )
                    Slider(
                        value = value,
                        onValueChange = {
                            value = it
                            val c = Color(android.graphics.Color.HSVToColor(floatArrayOf(hue, saturation, it)))
                            applyColorToActiveTarget(c)
                        },
                        valueRange = 0f..1f,
                        colors = SliderDefaults.colors(
                            thumbColor = StudioPrimary,
                            activeTrackColor = StudioPrimary,
                            inactiveTrackColor = StudioSurfaceVariant
                        ),
                        modifier = Modifier.height(30.dp)
                    )
                }

                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Saturation ${(saturation * 100).toInt()}%",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = StudioTextMuted
                    )
                    Slider(
                        value = saturation,
                        onValueChange = {
                            saturation = it
                            val c = Color(android.graphics.Color.HSVToColor(floatArrayOf(hue, it, value)))
                            applyColorToActiveTarget(c)
                        },
                        valueRange = 0f..1f,
                        colors = SliderDefaults.colors(
                            thumbColor = StudioSecondary,
                            activeTrackColor = StudioSecondary,
                            inactiveTrackColor = StudioSurfaceVariant
                        ),
                        modifier = Modifier.height(30.dp)
                    )
                }
            }

            Button(
                onClick = {
                    if (isGradientMode) {
                        onGradientSelected(activeGradient)
                    } else {
                        onColorSelected(activeColor)
                    }
                    onDismiss()
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(46.dp)
                    .testTag("apply_color_button"),
                colors = ButtonDefaults.buttonColors(containerColor = StudioPrimary),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text(
                    text = if (isGradientMode) "Apply Smooth Gradient" else "Select Color",
                    fontWeight = FontWeight.Bold,
                    color = Color.White
                )
            }
        }
    }
}
