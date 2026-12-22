package com.example.ui.components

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
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.BorderColor
import androidx.compose.material.icons.filled.Brush
import androidx.compose.material.icons.filled.BubbleChart
import androidx.compose.material.icons.filled.Create
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Draw
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FlipToBack
import androidx.compose.material.icons.filled.FlipToFront
import androidx.compose.material.icons.filled.FormatColorFill
import androidx.compose.material.icons.filled.Grain
import androidx.compose.material.icons.filled.Highlight
import androidx.compose.material.icons.filled.LocalFlorist
import androidx.compose.material.icons.filled.NightsStay
import androidx.compose.material.icons.filled.Spa
import androidx.compose.material.icons.filled.Texture
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.model.BrushType
import com.example.model.FillBrushPlacement
import com.example.ui.theme.StudioBorder
import com.example.ui.theme.StudioPrimary
import com.example.ui.theme.StudioPrimaryLight
import com.example.ui.theme.StudioSecondary
import com.example.ui.theme.StudioSurface
import com.example.ui.theme.StudioSurfaceVariant
import com.example.ui.theme.StudioTextMuted
import com.example.ui.theme.StudioTextPrimary
import com.example.ui.theme.StudioTextSecondary

/**
 * Exact horizontal strip order required:
 * 1. Paint Brush
 * 2. Eraser
 * 3. Size & Opacity Control
 * 4. Remaining textured / utility brushes
 * 5. Stamp / Shape brushes (Love, Space, Bubble, Sparkle, Flower, Leaf) at the end
 */
object BrushPickerOrder {
    val primaryCoreBrushes = listOf(
        BrushType.PAINT_BRUSH,
        BrushType.ERASER
    )

    val secondaryBrushes = listOf(
        BrushType.INK_PEN,
        BrushType.CHARCOAL,
        BrushType.PENCIL,
        BrushType.MARKER,
        BrushType.CALLIGRAPHY,
        BrushType.FILL_BRUSH,
        BrushType.NEON,
        BrushType.HIGHLIGHTER,
        BrushType.AIRBRUSH
    )

    val stampBrushes = listOf(
        BrushType.PATTERN_LOVE,
        BrushType.PATTERN_SPACE,
        BrushType.PATTERN_BUBBLE,
        BrushType.PATTERN_SPARKLE,
        BrushType.PATTERN_FLOWER,
        BrushType.PATTERN_LEAF
    )
}

@Composable
fun BrushPickerBar(
    modifier: Modifier = Modifier,
    selectedBrush: BrushType,
    selectedColor: Color,
    strokeWidth: Float,
    strokeAlpha: Float,
    fillBrushPlacement: FillBrushPlacement = FillBrushPlacement.BEHIND,
    onSelectFillPlacement: (FillBrushPlacement) -> Unit = {},
    onSelectBrush: (BrushType) -> Unit,
    onOpenBrushSettings: () -> Unit
) {
    Surface(
        modifier = modifier
            .fillMaxWidth()
            .testTag("brush_picker_bar"),
        color = StudioSurface,
        tonalElevation = 6.dp,
        border = androidx.compose.foundation.BorderStroke(1.dp, StudioBorder),
        shape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 8.dp)
        ) {
            // Fill Brush Placement Option (Under Elements vs Over Elements) when Fill Color is selected
            AnimatedVisibility(visible = selectedBrush == BrushType.FILL_BRUSH) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = 12.dp, end = 12.dp, bottom = 8.dp)
                        .testTag("fill_placement_options"),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    FillBrushPlacement.values().forEach { placement ->
                        val isActive = placement == fillBrushPlacement
                        val icon = if (placement == FillBrushPlacement.BEHIND) Icons.Default.FlipToBack else Icons.Default.FlipToFront
                        Surface(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onSelectFillPlacement(placement) }
                                .testTag("fill_placement_${placement.name}"),
                            color = if (isActive) StudioSecondary.copy(alpha = 0.22f) else StudioSurfaceVariant,
                            border = androidx.compose.foundation.BorderStroke(
                                1.2.dp,
                                if (isActive) StudioSecondary else StudioBorder
                            ),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.Center
                            ) {
                                Icon(
                                    imageVector = icon,
                                    contentDescription = placement.label,
                                    tint = if (isActive) StudioSecondary else StudioTextMuted,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = placement.label,
                                    fontSize = 11.sp,
                                    fontWeight = if (isActive) FontWeight.Bold else FontWeight.Medium,
                                    color = if (isActive) StudioSecondary else StudioTextSecondary
                                )
                            }
                        }
                    }
                }
            }

            // Horizontal scrollable brushes in user-specified order:
            // [Paint Brush] -> [Eraser] -> [Size Control] -> [Remaining Brushes] | [Love, Space, Bubble, ...]
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                // 1 & 2: Paint Brush and Eraser first
                BrushPickerOrder.primaryCoreBrushes.forEach { brush ->
                    val isSelected = brush == selectedBrush
                    BrushChip(
                        brush = brush,
                        isSelected = isSelected,
                        currentColor = selectedColor,
                        onClick = {
                            if (isSelected) onOpenBrushSettings() else onSelectBrush(brush)
                        }
                    )
                }

                // 3: Brush Size & Opacity Controller right after Eraser
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(14.dp))
                        .background(StudioSurfaceVariant)
                        .border(1.dp, StudioPrimary.copy(alpha = 0.7f), RoundedCornerShape(14.dp))
                        .clickable { onOpenBrushSettings() }
                        .padding(horizontal = 12.dp, vertical = 8.dp)
                        .testTag("brush_settings_button"),
                    contentAlignment = Alignment.Center
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.Tune,
                            contentDescription = "Adjust Brush Size & Opacity",
                            tint = StudioPrimaryLight,
                            modifier = Modifier.size(18.dp)
                        )
                        Text(
                            text = "${strokeWidth.toInt()}px",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = StudioTextPrimary
                        )
                    }
                }

                // 4: Remaining Hand-Drawn & Utility Brushes
                BrushPickerOrder.secondaryBrushes.forEach { brush ->
                    val isSelected = brush == selectedBrush
                    BrushChip(
                        brush = brush,
                        isSelected = isSelected,
                        currentColor = selectedColor,
                        onClick = {
                            if (isSelected) onOpenBrushSettings() else onSelectBrush(brush)
                        }
                    )
                }

                // Divider separating Pattern Stamp Brushes at the end
                Box(
                    modifier = Modifier
                        .width(1.dp)
                        .height(24.dp)
                        .background(StudioBorder)
                )

                // 5: Stamp / Decorative Shape Brushes (Love, Space, Bubble, Sparkle, Flower, Leaf)
                BrushPickerOrder.stampBrushes.forEach { brush ->
                    val isSelected = brush == selectedBrush
                    BrushChip(
                        brush = brush,
                        isSelected = isSelected,
                        currentColor = selectedColor,
                        onClick = {
                            if (isSelected) onOpenBrushSettings() else onSelectBrush(brush)
                        }
                    )
                }
            }
        }
    }
}

@Composable
fun BrushChip(
    brush: BrushType,
    isSelected: Boolean,
    currentColor: Color,
    onClick: () -> Unit
) {
    val icon: ImageVector = when (brush) {
        BrushType.PAINT_BRUSH -> Icons.Default.Brush
        BrushType.INK_PEN -> Icons.Default.Draw
        BrushType.CHARCOAL -> Icons.Default.Texture
        BrushType.MARKER -> Icons.Default.BorderColor
        BrushType.FILL_BRUSH -> Icons.Default.FormatColorFill
        BrushType.PENCIL -> Icons.Default.Edit
        BrushType.CALLIGRAPHY -> Icons.Default.Create
        BrushType.NEON -> Icons.Default.Bolt
        BrushType.HIGHLIGHTER -> Icons.Default.Highlight
        BrushType.AIRBRUSH -> Icons.Default.Grain
        BrushType.ERASER -> Icons.Default.Delete
        BrushType.PATTERN_LOVE -> Icons.Default.Favorite
        BrushType.PATTERN_SPACE -> Icons.Default.NightsStay
        BrushType.PATTERN_BUBBLE -> Icons.Default.BubbleChart
        BrushType.PATTERN_SPARKLE -> Icons.Default.AutoAwesome
        BrushType.PATTERN_FLOWER -> Icons.Default.LocalFlorist
        BrushType.PATTERN_LEAF -> Icons.Default.Spa
    }

    val accent = if (brush.isStampPattern) StudioSecondary else StudioPrimary
    val accentLight = if (brush.isStampPattern) StudioSecondary else StudioPrimaryLight
    val bg = if (isSelected) accent.copy(alpha = 0.22f) else StudioSurfaceVariant
    val borderColor = if (isSelected) accent else StudioBorder
    val contentColor = if (isSelected) accentLight else StudioTextMuted

    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(14.dp))
            .background(bg)
            .border(1.dp, borderColor, RoundedCornerShape(14.dp))
            .clickable { onClick() }
            .padding(horizontal = 12.dp, vertical = 8.dp)
            .testTag("brush_chip_${brush.name}"),
        contentAlignment = Alignment.Center
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Icon(
                imageVector = icon,
                contentDescription = brush.title,
                tint = if (isSelected) accentLight else contentColor,
                modifier = Modifier.size(18.dp)
            )
            Text(
                text = brush.title,
                fontSize = 12.sp,
                fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                color = if (isSelected) StudioTextPrimary else contentColor
            )
        }
    }
}
