package com.tmyoutube.companion.security

import android.content.Context
import android.net.Uri
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.tmyoutube.companion.data.CredentialMetadataStore
import com.tmyoutube.companion.data.VaultMetadata
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.charset.StandardCharsets
import java.util.Arrays
import kotlin.coroutines.resume

data class VaultStatusSnapshot(
    val configured: Boolean,
    val locked: Boolean,
    val rememberOnDevice: Boolean,
    val biometricAvailable: Boolean,
    val biometricEnabled: Boolean,
    val importedRowCount: Int,
    val relevantDomainCount: Int,
    val lastImportedAt: Long?,
    val providerScope: List<String>,
    val validationStatus: String,
) {
    fun toJson(): JSONObject {
        val scopeArray = JSONArray()
        providerScope.forEach { scopeArray.put(it) }
        return JSONObject()
            .put("configured", configured)
            .put("locked", locked)
            .put("rememberOnDevice", rememberOnDevice)
            .put("biometricAvailable", biometricAvailable)
            .put("biometricEnabled", biometricEnabled)
            .put("importedRowCount", importedRowCount)
            .put("relevantDomainCount", relevantDomainCount)
            .put("lastImportedAt", lastImportedAt ?: JSONObject.NULL)
            .put("providerScope", scopeArray)
            .put("validationStatus", validationStatus)
    }
}

class LocalCookieVault(
    context: Context,
    private val onStatusChanged: (VaultStatusSnapshot) -> Unit = {},
) {
    private val appContext = context.applicationContext
    private val crypto = AndroidKeystoreCrypto()
    private val metadataStore = CredentialMetadataStore(appContext)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private var unlockedBytes: ByteArray? = null
    private var autoLockJob: Job? = null
    private val vaultFile: File
        get() = File(appContext.noBackupFilesDir, VAULT_FILE_NAME)

    private val _status = MutableStateFlow(buildStatusSnapshot(VaultMetadata()))
    val status: StateFlow<VaultStatusSnapshot> = _status.asStateFlow()

    suspend fun initialize(): VaultStatusSnapshot {
        val meta = withContext(Dispatchers.IO) { metadataStore.read() }
        val fileExists = withContext(Dispatchers.IO) { vaultFile.exists() }
        val reconciled = if (meta.configured && meta.rememberOnDevice && !fileExists) {
            meta.copy(needsReimport = true)
        } else {
            meta
        }
        return publish(reconciled)
    }

    fun isBiometricAvailable(): Boolean {
        val manager = BiometricManager.from(appContext)
        val result = manager.canAuthenticate(
            BiometricManager.Authenticators.BIOMETRIC_STRONG or
                BiometricManager.Authenticators.DEVICE_CREDENTIAL
        )
        return result == BiometricManager.BIOMETRIC_SUCCESS
    }

    suspend fun importFromUri(
        uri: Uri,
        providerScope: List<String> = listOf("youtube.com"),
    ): Result<VaultStatusSnapshot> {
        val rawText = withContext(Dispatchers.IO) {
            appContext.contentResolver.openInputStream(uri)?.use { stream ->
                val limited = ByteArray(NetscapeCookieParser.MAX_COOKIE_FILE_BYTES + 1)
                var totalRead = 0
                while (totalRead < limited.size) {
                    val read = stream.read(limited, totalRead, limited.size - totalRead)
                    if (read <= 0) break
                    totalRead += read
                }
                if (totalRead > NetscapeCookieParser.MAX_COOKIE_FILE_BYTES) {
                    null
                } else {
                    String(limited, 0, totalRead, StandardCharsets.UTF_8)
                }
            }
        } ?: return Result.failure(IllegalArgumentException("COOKIE_FILE_INVALID: Unable to read file or file exceeds 2 MB limit."))

        val parsed = NetscapeCookieParser.parseAndFilter(rawText, providerScope)
            .getOrElse { return Result.failure(it) }

        val currentMeta = withContext(Dispatchers.IO) { metadataStore.read() }
        val plainBytes = parsed.filteredNetscapeText.toByteArray(StandardCharsets.UTF_8)

        withContext(Dispatchers.IO) {
            if (currentMeta.rememberOnDevice) {
                val ciphertext = crypto.encrypt(plainBytes)
                vaultFile.parentFile?.mkdirs()
                vaultFile.writeBytes(ciphertext)
            } else if (vaultFile.exists()) {
                vaultFile.delete()
            }
        }

        zeroizeInMemory()
        unlockedBytes = plainBytes
        scheduleAutoLock()

        val nextMeta = currentMeta.copy(
            configured = true,
            importedRowCount = parsed.importedRowCount,
            relevantDomainCount = parsed.relevantDomainCount,
            lastImportedAt = System.currentTimeMillis(),
            providerScope = providerScope.ifEmpty { listOf("youtube.com") },
            needsReimport = false,
        )
        withContext(Dispatchers.IO) { metadataStore.save(nextMeta) }
        return Result.success(publish(nextMeta))
    }

    suspend fun unlock(activity: FragmentActivity?): Result<VaultStatusSnapshot> {
        val meta = withContext(Dispatchers.IO) { metadataStore.read() }
        if (!meta.configured) {
            return Result.failure(IllegalStateException("NOT_CONFIGURED"))
        }
        if (unlockedBytes != null) {
            scheduleAutoLock()
            return Result.success(publish(meta))
        }
        if (!meta.rememberOnDevice) {
            return Result.failure(IllegalStateException("NEEDS_REIMPORT"))
        }

        if (meta.biometricEnabled && isBiometricAvailable()) {
            if (activity == null) {
                return Result.failure(IllegalStateException("BIOMETRIC_ACTIVITY_REQUIRED"))
            }
            val verified = promptBiometricUnlock(activity)
            if (!verified) {
                return Result.failure(SecurityException("PERMISSION_DENIED: Biometric or screen lock cancelled."))
            }
        }

        val fileExists = withContext(Dispatchers.IO) { vaultFile.exists() }
        if (!fileExists) {
            val invalidated = meta.copy(needsReimport = true)
            withContext(Dispatchers.IO) { metadataStore.save(invalidated) }
            publish(invalidated)
            return Result.failure(IllegalStateException("NEEDS_REIMPORT"))
        }

        val decrypted = withContext(Dispatchers.IO) {
            val cipherBytes = vaultFile.readBytes()
            crypto.decrypt(cipherBytes)
        }

        return when (decrypted) {
            is CryptoUnlockResult.Success -> {
                zeroizeInMemory()
                unlockedBytes = decrypted.plaintext
                scheduleAutoLock()
                Result.success(publish(meta.copy(needsReimport = false)))
            }
            CryptoUnlockResult.KeyInvalidated -> {
                val invalidated = meta.copy(needsReimport = true)
                withContext(Dispatchers.IO) { metadataStore.save(invalidated) }
                publish(invalidated)
                Result.failure(IllegalStateException("NEEDS_REIMPORT"))
            }
            is CryptoUnlockResult.Failed -> {
                Result.failure(SecurityException(decrypted.reason))
            }
        }
    }

    suspend fun lock(): VaultStatusSnapshot {
        autoLockJob?.cancel()
        autoLockJob = null
        zeroizeInMemory()
        val meta = withContext(Dispatchers.IO) { metadataStore.read() }
        return publish(meta)
    }

    suspend fun setOptions(
        rememberOnDevice: Boolean?,
        biometricEnabled: Boolean?,
    ): VaultStatusSnapshot {
        val current = withContext(Dispatchers.IO) { metadataStore.read() }
        val nextRemember = rememberOnDevice ?: current.rememberOnDevice
        val nextBiometric = biometricEnabled ?: current.biometricEnabled

        withContext(Dispatchers.IO) {
            if (!nextRemember && vaultFile.exists()) {
                vaultFile.delete()
            } else if (nextRemember && !current.rememberOnDevice && unlockedBytes != null) {
                val cipher = crypto.encrypt(unlockedBytes!!)
                vaultFile.parentFile?.mkdirs()
                vaultFile.writeBytes(cipher)
            }
        }

        val updated = current.copy(
            rememberOnDevice = nextRemember,
            biometricEnabled = nextBiometric && isBiometricAvailable(),
        )
        withContext(Dispatchers.IO) { metadataStore.save(updated) }
        return publish(updated)
    }

    suspend fun deleteVault(): VaultStatusSnapshot {
        autoLockJob?.cancel()
        autoLockJob = null
        zeroizeInMemory()
        withContext(Dispatchers.IO) {
            if (vaultFile.exists()) vaultFile.delete()
            crypto.deleteKey()
            metadataStore.clearKeepingPreferences()
        }
        val cleared = withContext(Dispatchers.IO) { metadataStore.read() }
        return publish(cleared)
    }

    private suspend fun promptBiometricUnlock(activity: FragmentActivity): Boolean =
        suspendCancellableCoroutine { continuation ->
            val executor = ContextCompat.getMainExecutor(activity)
            val prompt = BiometricPrompt(
                activity,
                executor,
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        if (continuation.isActive) continuation.resume(true)
                    }

                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                        if (continuation.isActive) continuation.resume(false)
                    }
                }
            )
            val info = BiometricPrompt.PromptInfo.Builder()
                .setTitle("Mở khóa kho Credential cục bộ")
                .setSubtitle("Xác nhận vân tay hoặc khóa màn hình để mở khóa tạm thời trong RAM")
                .setAllowedAuthenticators(
                    BiometricManager.Authenticators.BIOMETRIC_STRONG or
                        BiometricManager.Authenticators.DEVICE_CREDENTIAL
                )
                .build()
            prompt.authenticate(info)
        }

    private fun scheduleAutoLock() {
        autoLockJob?.cancel()
        autoLockJob = scope.launch {
            delay(AUTO_LOCK_IDLE_MS)
            lock()
        }
    }

    private fun zeroizeInMemory() {
        unlockedBytes?.let { Arrays.fill(it, 0.toByte()) }
        unlockedBytes = null
    }

    private fun publish(meta: VaultMetadata): VaultStatusSnapshot {
        val snap = buildStatusSnapshot(meta)
        _status.value = snap
        onStatusChanged(snap)
        return snap
    }

    private fun buildStatusSnapshot(meta: VaultMetadata): VaultStatusSnapshot {
        val isUnlocked = unlockedBytes != null
        val validationStatus = when {
            !meta.configured -> "not-configured"
            meta.needsReimport -> "needs-reimport"
            isUnlocked -> "ready"
            else -> "locked"
        }
        return VaultStatusSnapshot(
            configured = meta.configured,
            locked = !isUnlocked,
            rememberOnDevice = meta.rememberOnDevice,
            biometricAvailable = isBiometricAvailable(),
            biometricEnabled = meta.biometricEnabled,
            importedRowCount = meta.importedRowCount,
            relevantDomainCount = meta.relevantDomainCount,
            lastImportedAt = meta.lastImportedAt,
            providerScope = meta.providerScope,
            validationStatus = validationStatus,
        )
    }

    fun release() {
        autoLockJob?.cancel()
        zeroizeInMemory()
        scope.cancel()
    }

    companion object {
        private const val VAULT_FILE_NAME = "tm_credential_vault.bin"
        private const val AUTO_LOCK_IDLE_MS = 15 * 60 * 1000L
    }
}
