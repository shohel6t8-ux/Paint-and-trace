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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.FormatBold
import androidx.compose.material.icons.filled.FormatItalic
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.model.TextElement
import com.example.ui.theme.PaletteColors
import com.example.ui.theme.StudioBorder
import com.example.ui.theme.StudioPrimary
import com.example.ui.theme.StudioPrimaryLight
import com.example.ui.theme.StudioSurface
import com.example.ui.theme.StudioSurfaceVariant
import com.example.ui.theme.StudioTextMuted
import com.example.ui.theme.StudioTextPrimary
import com.example.ui.theme.StudioTextSecondary

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TextEditorSheet(
    initialElement: TextElement? = null,
    onSaveText: (text: String, fontSize: Float, color: Color, backgroundColor: Color?, isBold: Boolean, isItalic: Boolean) -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var textContent by remember { mutableStateOf(initialElement?.text ?: "") }
    var fontSize by remember { mutableFloatStateOf(initialElement?.fontSize ?: 64f) }
    var textColor by remember { mutableStateOf(initialElement?.color ?: Color.White) }
    var hasBackground by remember { mutableStateOf(initialElement?.backgroundColor != null) }
    var bgColor by remember { mutableStateOf(initialElement?.backgroundColor ?: Color(0xCC18181B)) }
    var isBold by remember { mutableStateOf(initialElement?.isBold ?: false) }
    var isItalic by remember { mutableStateOf(initialElement?.isItalic ?: false) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = StudioSurface,
        tonalElevation = 8.dp
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp, vertical = 16.dp)
                .testTag("text_editor_sheet")
        ) {
            Text(
                text = if (initialElement == null) "Add Text to Canvas" else "Edit Text Element",
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold,
                color = StudioTextPrimary
            )
            Text(
                text = "Type your text, adjust size, colors and style",
                fontSize = 12.sp,
                color = StudioTextSecondary
            )

            Spacer(modifier = Modifier.height(16.dp))

            // Text Input Field
            OutlinedTextField(
                value = textContent,
                onValueChange = { textContent = it },
                label = { Text("Your Text") },
                placeholder = { Text("Enter text here...") },
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("text_input_field"),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = StudioPrimary,
                    unfocusedBorderColor = StudioBorder,
                    focusedTextColor = StudioTextPrimary,
                    unfocusedTextColor = StudioTextPrimary,
                    focusedContainerColor = StudioSurfaceVariant,
                    unfocusedContainerColor = StudioSurfaceVariant
                ),
                shape = RoundedCornerShape(12.dp),
                maxLines = 3
            )

            Spacer(modifier = Modifier.height(16.dp))

            // Live Text Preview Box
            Text(
                text = "Live Preview",
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = StudioTextMuted
            )
            Spacer(modifier = Modifier.height(6.dp))
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(68.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(StudioSurfaceVariant)
                    .border(1.dp, StudioBorder, RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.Center
            ) {
                Surface(
                    color = if (hasBackground) bgColor else Color.Transparent,
                    shape = RoundedCornerShape(6.dp),
                    modifier = Modifier.padding(4.dp)
                ) {
                    Text(
                        text = if (textContent.isEmpty()) "Sample Text" else textContent,
                        color = textColor,
                        fontSize = (fontSize * 0.35f).coerceIn(14f, 32f).sp,
                        fontWeight = if (isBold) FontWeight.Bold else FontWeight.Normal,
                        fontStyle = if (isItalic) androidx.compose.ui.text.font.FontStyle.Italic else androidx.compose.ui.text.font.FontStyle.Normal,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                    )
                }
            }

            Spacer(modifier = Modifier.height(16.dp))

            // Font Size Slider
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "Font Size",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = StudioTextPrimary
                )
                Text(
                    text = "${fontSize.toInt()} px",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = StudioPrimaryLight
                )
            }
            Slider(
                value = fontSize,
                onValueChange = { fontSize = it },
                valueRange = 24f..160f,
                colors = SliderDefaults.colors(
                    thumbColor = StudioPrimary,
                    activeTrackColor = StudioPrimary,
                    inactiveTrackColor = StudioSurfaceVariant
                ),
                modifier = Modifier.testTag("font_size_slider")
            )

            Spacer(modifier = Modifier.height(12.dp))

            // Style Toggles: Bold, Italic & Text Colors
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Surface(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { isBold = !isBold },
                        color = if (isBold) StudioPrimary.copy(alpha = 0.25f) else StudioSurfaceVariant,
                        border = androidx.compose.foundation.BorderStroke(1.dp, if (isBold) StudioPrimary else StudioBorder),
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.FormatBold,
                            contentDescription = "Bold",
                            tint = if (isBold) StudioPrimaryLight else StudioTextPrimary,
                            modifier = Modifier.padding(8.dp).size(20.dp)
                        )
                    }

                    Surface(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { isItalic = !isItalic },
                        color = if (isItalic) StudioPrimary.copy(alpha = 0.25f) else StudioSurfaceVariant,
                        border = androidx.compose.foundation.BorderStroke(1.dp, if (isItalic) StudioPrimary else StudioBorder),
                        shape = RoundedCornerShape(8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.FormatItalic,
                            contentDescription = "Italic",
                            tint = if (isItalic) StudioPrimaryLight else StudioTextPrimary,
                            modifier = Modifier.padding(8.dp).size(20.dp)
                        )
                    }
                }

                // Text Background Toggle
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text(
                        text = "Badge Pill",
                        fontSize = 12.sp,
                        color = StudioTextPrimary
                    )
                    Switch(
                        checked = hasBackground,
                        onCheckedChange = { hasBackground = it },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = Color.White,
                            checkedTrackColor = StudioPrimary,
                            uncheckedTrackColor = StudioSurfaceVariant
                        )
                    )
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Color Swatches for text
            Text(
                text = "Text Color",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = StudioTextMuted
            )
            Spacer(modifier = Modifier.height(6.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                val textSwatches = listOf(
                    Color.White, Color.Black, Color(0xFFEF4444), Color(0xFFFBBF24),
                    Color(0xFF10B981), Color(0xFF06B6D4), Color(0xFF6366F1), Color(0xFFEC4899)
                )
                textSwatches.forEach { color ->
                    val isSelected = color == textColor
                    Box(
                        modifier = Modifier
                            .size(32.dp)
                            .clip(CircleShape)
                            .background(color)
                            .border(
                                width = if (isSelected) 2.5.dp else 1.dp,
                                color = if (isSelected) StudioPrimaryLight else StudioBorder,
                                shape = CircleShape
                            )
                            .clickable { textColor = color }
                    )
                }
            }

            Spacer(modifier = Modifier.height(24.dp))

            Button(
                onClick = {
                    if (textContent.isNotBlank()) {
                        onSaveText(
                            textContent,
                            fontSize,
                            textColor,
                            if (hasBackground) bgColor else null,
                            isBold,
                            isItalic
                        )
                    }
                },
                enabled = textContent.isNotBlank(),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .testTag("save_text_button"),
                colors = ButtonDefaults.buttonColors(containerColor = StudioPrimary),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text(
                    text = if (initialElement == null) "Place on Canvas" else "Save Changes",
                    fontWeight = FontWeight.Bold,
                    color = Color.White
                )
            }

            Spacer(modifier = Modifier.height(16.dp))
        }
    }
}
