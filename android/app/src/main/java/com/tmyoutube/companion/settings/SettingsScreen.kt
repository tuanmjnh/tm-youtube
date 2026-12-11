package com.tmyoutube.companion.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AudioFile
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Fingerprint
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.LockOpen
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.UploadFile
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.tmyoutube.companion.BuildConfig
import com.tmyoutube.companion.security.VaultStatusSnapshot

@Composable
fun CompanionSettingsContent(
    trustedOrigin: String,
    isConnectionError: Boolean,
    media3ActiveTitle: String?,
    vaultStatus: VaultStatusSnapshot,
    onRetryWeb: () -> Unit,
    onImportCredential: () -> Unit,
    onUnlockVault: () -> Unit,
    onLockVault: () -> Unit,
    onDeleteVault: () -> Unit,
    onToggleRemember: (Boolean) -> Unit,
    onToggleBiometric: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(
            text = "TM Youtube Android Companion",
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.SemiBold,
        )
        Text(
            text = "Package ${BuildConfig.APPLICATION_ID} • v${BuildConfig.VERSION_NAME}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )

        Card(
            colors = CardDefaults.cardColors(
                containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f)
            )
        ) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    text = "Web App Shell",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = trustedOrigin,
                    style = MaterialTheme.typography.bodySmall,
                    fontFamily = FontFamily.Monospace,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    text = if (isConnectionError) {
                        "Trạng thái: Lỗi tải trang hoặc mất kết nối"
                    } else {
                        "Trạng thái: Đã kết nối an toàn (HTTPS-only)"
                    },
                    style = MaterialTheme.typography.bodySmall,
                )
                OutlinedButton(onClick = onRetryWeb) {
                    Icon(Icons.Outlined.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.size(6.dp))
                    Text("Tải lại trang Web")
                }
            }
        }

        Card(
            colors = CardDefaults.cardColors(
                containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f)
            )
        ) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Outlined.AudioFile, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Text(
                        text = "AndroidX Media3 Background Audio",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                Text(
                    text = if (media3ActiveTitle != null) {
                        "Đang phát nền: $media3ActiveTitle"
                    } else {
                        "Sẵn sàng cho podcast & luồng HTTPS/HLS được cấp phép. File OPFS cục bộ phát trên Web và YouTube Watch luôn dùng trình phát chính thức."
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        Card(
            colors = CardDefaults.cardColors(
                containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f)
            )
        ) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Outlined.Shield, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Text(
                        text = "Kho Credential Mã Hóa (AndroidKeyStore)",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                    )
                }

                val statusText = when (vaultStatus.validationStatus) {
                    "ready" -> "Đã mở khóa trong RAM (${vaultStatus.importedRowCount} dòng / ${vaultStatus.relevantDomainCount} miền)"
                    "locked" -> "Đã mã hóa AES-256-GCM & đang khóa (${vaultStatus.importedRowCount} dòng)"
                    "needs-reimport" -> "Cần nhập lại tệp cookies.txt"
                    else -> "Chưa cấu hình"
                }
                Text(
                    text = statusText,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                HorizontalDivider()

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "Lưu bản mã hóa trên thiết bị",
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.weight(1f),
                    )
                    Switch(
                        checked = vaultStatus.rememberOnDevice,
                        onCheckedChange = onToggleRemember,
                    )
                }

                if (vaultStatus.biometricAvailable) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            modifier = Modifier.weight(1f),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Icon(Icons.Outlined.Fingerprint, contentDescription = null, modifier = Modifier.size(18.dp))
                            Text(
                                text = "Mở khóa bằng Vân tay / Khóa màn hình",
                                style = MaterialTheme.typography.bodySmall,
                            )
                        }
                        Switch(
                            checked = vaultStatus.biometricEnabled,
                            onCheckedChange = onToggleBiometric,
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OutlinedButton(onClick = onImportCredential) {
                        Icon(Icons.Outlined.UploadFile, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.size(6.dp))
                        Text(if (vaultStatus.configured) "Thay tệp" else "Nhập cookies.txt")
                    }

                    if (vaultStatus.configured && vaultStatus.locked) {
                        Button(onClick = onUnlockVault) {
                            Icon(Icons.Outlined.LockOpen, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.size(6.dp))
                            Text("Mở khóa")
                        }
                    } else if (vaultStatus.configured && !vaultStatus.locked) {
                        OutlinedButton(onClick = onLockVault) {
                            Icon(Icons.Outlined.Lock, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.size(6.dp))
                            Text("Khóa")
                        }
                    }
                }

                if (vaultStatus.configured) {
                    OutlinedButton(onClick = onDeleteVault) {
                        Icon(Icons.Outlined.DeleteOutline, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.size(6.dp))
                        Text("Xóa toàn bộ kho Credential")
                    }
                }

                Text(
                    text = "Khóa AES-GCM nằm trong AndroidKeyStore, tệp mã hóa đặt tại noBackupFilesDir (loại khỏi Cloud Backup). Không thu thập dữ liệu hay truyền lên máy chủ ngoài.",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }

        Spacer(Modifier.height(16.dp))
    }
}
