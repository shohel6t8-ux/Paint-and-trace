package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.model.ShapeSuggestion
import com.example.ui.theme.StudioBackground
import com.example.ui.theme.StudioBorder
import com.example.ui.theme.StudioSecondary
import com.example.ui.theme.StudioSurface
import com.example.ui.theme.StudioTextMuted
import com.example.ui.theme.StudioTextPrimary

/**
 * Compact top-of-canvas Shape Recognition popup with a live miniature geometry preview,
 * detected shape name, and explicit OK / Cancel actions.
 */
@Composable
fun ShapeSuggestionPopup(
    suggestion: ShapeSuggestion,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        color = StudioSurface.copy(alpha = 0.96f),
        shape = RoundedCornerShape(16.dp),
        shadowElevation = 10.dp,
        tonalElevation = 4.dp,
        border = BorderStroke(1.2.dp, StudioSecondary),
        modifier = modifier.testTag("shape_permission_banner")
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            // Miniature live geometric preview
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(StudioBackground)
                    .border(1.dp, StudioBorder, RoundedCornerShape(10.dp))
                    .testTag("shape_preview_box"),
                contentAlignment = Alignment.Center
            ) {
                Canvas(modifier = Modifier.size(30.dp)) {
                    val pts = suggestion.suggestedPoints
                    if (pts.size >= 2) {
                        var minX = Float.MAX_VALUE
                        var minY = Float.MAX_VALUE
                        var maxX = -Float.MAX_VALUE
                        var maxY = -Float.MAX_VALUE
                        for (p in pts) {
                            if (p.x < minX) minX = p.x
                            if (p.x > maxX) maxX = p.x
                            if (p.y < minY) minY = p.y
                            if (p.y > maxY) maxY = p.y
                        }
                        val spanW = (maxX - minX).coerceAtLeast(1f)
                        val spanH = (maxY - minY).coerceAtLeast(1f)
                        val pad = 3.dp.toPx()
                        val availW = size.width - pad * 2f
                        val availH = size.height - pad * 2f
                        val fitScale = minOf(availW / spanW, availH / spanH)
                        val offX = (size.width - spanW * fitScale) / 2f - minX * fitScale
                        val offY = (size.height - spanH * fitScale) / 2f - minY * fitScale

                        val previewPath = Path().apply {
                            moveTo(pts[0].x * fitScale + offX, pts[0].y * fitScale + offY)
                            if (suggestion.shapeType.isCrispGeometry) {
                                for (i in 1 until pts.size) {
                                    lineTo(pts[i].x * fitScale + offX, pts[i].y * fitScale + offY)
                                }
                            } else {
                                for (i in 1 until pts.size) {
                                    val prev = pts[i - 1]
                                    val curr = pts[i]
                                    val mx = ((prev.x + curr.x) * 0.5f) * fitScale + offX
                                    val my = ((prev.y + curr.y) * 0.5f) * fitScale + offY
                                    quadraticTo(
                                        prev.x * fitScale + offX,
                                        prev.y * fitScale + offY,
                                        mx,
                                        my
                                    )
                                }
                                lineTo(pts.last().x * fitScale + offX, pts.last().y * fitScale + offY)
                            }
                        }

                        drawPath(
                            path = previewPath,
                            color = StudioSecondary,
                            style = Stroke(
                                width = 2.2.dp.toPx(),
                                cap = StrokeCap.Round,
                                join = StrokeJoin.Round
                            )
                        )
                    }
                }
            }

            // Detected shape label & preview caption
            Column(
                verticalArrangement = Arrangement.Center
            ) {
                Text(
                    text = suggestion.shapeType.label,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = StudioTextPrimary,
                    maxLines = 1
                )
                Text(
                    text = "Shape Preview",
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Medium,
                    color = StudioTextMuted,
                    maxLines = 1
                )
            }

            // Explicit Cancel & OK action buttons
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                OutlinedButton(
                    onClick = onDismiss,
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, StudioBorder),
                    contentPadding = PaddingValues(horizontal = 9.dp, vertical = 2.dp),
                    modifier = Modifier
                        .height(32.dp)
                        .testTag("shape_permission_dismiss_button")
                ) {
                    Icon(
                        imageVector = Icons.Default.Close,
                        contentDescription = "Cancel",
                        tint = StudioTextMuted,
                        modifier = Modifier.size(13.dp)
                    )
                    Spacer(modifier = Modifier.width(3.dp))
                    Text(
                        text = "Cancel",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = StudioTextPrimary
                    )
                }

                Button(
                    onClick = onConfirm,
                    colors = ButtonDefaults.buttonColors(containerColor = StudioSecondary),
                    shape = RoundedCornerShape(10.dp),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp),
                    modifier = Modifier
                        .height(32.dp)
                        .testTag("shape_permission_ok_button")
                ) {
                    Icon(
                        imageVector = Icons.Default.Check,
                        contentDescription = "OK",
                        tint = Color.Black,
                        modifier = Modifier.size(14.dp)
                    )
                    Spacer(modifier = Modifier.width(3.dp))
                    Text(
                        text = "OK",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color.Black
                    )
                }
            }
        }
    }
}
