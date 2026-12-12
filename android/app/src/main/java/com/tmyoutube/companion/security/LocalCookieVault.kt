package com.tmyoutube.companion.security

import android.content.Context
import android.net.Uri
import android.os.Build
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
import javax.crypto.Cipher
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
    val revision: Long,
    val biometricKeyBound: Boolean,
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
            .put("revision", revision)
            .put("biometricKeyBound", biometricKeyBound)
    }
}

/**
 * Native credential vault. It is the only credential source for the APK extractor.
 *
 * The decrypted jar exists as a byte array in RAM only. It is released to the WebView
 * extractor on explicit request, never persisted in Web storage, never logged, and
 * never included in a status snapshot or an error message.
 */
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
    private var revision: Long = 0L
    private var encryptedWithAuthBoundKey: Boolean = false
    private val vaultFile: File
        get() = File(appContext.noBackupFilesDir, VAULT_FILE_NAME)

    private val _status = MutableStateFlow(buildStatusSnapshot(VaultMetadata()))
    val status: StateFlow<VaultStatusSnapshot> = _status.asStateFlow()

    suspend fun initialize(): VaultStatusSnapshot {
        val meta = withContext(Dispatchers.IO) { metadataStore.read() }
        val fileExists = withContext(Dispatchers.IO) { vaultFile.exists() }
        val reconciled = when {
            !meta.configured -> meta
            meta.rememberOnDevice && !fileExists -> meta.copy(needsReimport = true)
            // A session-only import cannot survive a lock or a process restart.
            !meta.rememberOnDevice && unlockedBytes == null -> meta.copy(needsReimport = true)
            else -> meta
        }
        if (reconciled != meta) {
            withContext(Dispatchers.IO) { metadataStore.save(reconciled) }
        }
        return publish(reconciled)
    }

    fun isBiometricAvailable(): Boolean {
        val manager = BiometricManager.from(appContext)
        val result = manager.canAuthenticate(
            authenticatorSet(deviceCredentialSupported(withCrypto = false))
        )
        return result == BiometricManager.BIOMETRIC_SUCCESS
    }

    suspend fun importFromUri(
        uri: Uri,
        providerScope: List<String> = listOf("youtube.com"),
        activity: FragmentActivity? = null,
    ): Result<VaultStatusSnapshot> {
        val rawText = withContext(Dispatchers.IO) {
            // A dead SAF URI must become a readable error, not an uncaught crash.
            runCatching {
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
            }.getOrNull()
        } ?: return Result.failure(IllegalArgumentException("COOKIE_FILE_INVALID: Unable to read file or file exceeds 2 MB limit."))

        val parsed = NetscapeCookieParser.parseAndFilter(rawText, providerScope)
            .getOrElse { return Result.failure(it) }

        val currentMeta = withContext(Dispatchers.IO) { metadataStore.read() }
        val plainBytes = parsed.filteredNetscapeText.toByteArray(StandardCharsets.UTF_8)
        // Encryption may show a BiometricPrompt, so it runs on the main dispatcher.
        val encrypted = if (currentMeta.rememberOnDevice) {
            encryptForStorage(plainBytes, currentMeta, activity)
        } else {
            null
        }
        val authBound = encrypted?.second ?: false

        withContext(Dispatchers.IO) {
            runCatching {
                if (encrypted != null) {
                    vaultFile.parentFile?.mkdirs()
                    vaultFile.writeBytes(encrypted.first)
                } else if (vaultFile.exists()) {
                    vaultFile.delete()
                }
            }
        }

        zeroizeInMemory()
        unlockedBytes = plainBytes
        encryptedWithAuthBoundKey = authBound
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
        bumpRevision()
        return Result.success(publish(nextMeta))
    }

    /**
     * Encrypts with an authentication-bound key when biometric unlock is enabled and a
     * foreground activity can show the prompt. Falls back to the device key otherwise.
     */
    private suspend fun encryptForStorage(
        plainBytes: ByteArray,
        meta: VaultMetadata,
        activity: FragmentActivity?,
    ): Pair<ByteArray, Boolean>? {
        if (meta.biometricEnabled && activity != null && isBiometricAvailable()) {
            val cipher = crypto.prepareAuthBoundEncryptCipher()
            if (cipher != null) {
                val authenticated = promptBiometricUnlock(activity, cipher)
                if (authenticated) {
                    val blob = runCatching { crypto.finishAuthBoundEncrypt(cipher, plainBytes) }.getOrNull()
                    if (blob != null) return blob to true
                }
            }
        }
        // A Keystore failure must not crash the import; the jar stays in RAM only.
        val deviceBlob = runCatching { crypto.encrypt(plainBytes) }.getOrNull() ?: return null
        return deviceBlob to false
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
            markNeedsReimport(meta)
            return Result.failure(IllegalStateException("NEEDS_REIMPORT"))
        }

        val fileExists = withContext(Dispatchers.IO) { vaultFile.exists() }
        if (!fileExists) {
            markNeedsReimport(meta)
            return Result.failure(IllegalStateException("NEEDS_REIMPORT"))
        }

        val blob = withContext(Dispatchers.IO) { runCatching { vaultFile.readBytes() }.getOrNull() }
        if (blob == null) {
            markNeedsReimport(meta)
            return Result.failure(IllegalStateException("NEEDS_REIMPORT"))
        }

        val keyKind = crypto.keyKindOf(blob)
        val result: CryptoUnlockResult = when (keyKind) {
            VaultKeyKind.AUTH_BOUND -> {
                if (activity == null) {
                    return Result.failure(IllegalStateException("BIOMETRIC_ACTIVITY_REQUIRED"))
                }
                decryptAuthBoundVault(activity, blob)
            }
            VaultKeyKind.DEVICE, null -> {
                if (meta.biometricEnabled && isBiometricAvailable()) {
                    if (activity == null) {
                        return Result.failure(IllegalStateException("BIOMETRIC_ACTIVITY_REQUIRED"))
                    }
                    if (!promptBiometricUnlock(activity, null)) {
                        return Result.failure(
                            SecurityException("PERMISSION_DENIED: Biometric or screen lock cancelled.")
                        )
                    }
                }
                crypto.decryptDeviceKey(blob)
            }
        }

        return when (result) {
            is CryptoUnlockResult.Success -> {
                zeroizeInMemory()
                unlockedBytes = result.plaintext
                encryptedWithAuthBoundKey = keyKind == VaultKeyKind.AUTH_BOUND
                scheduleAutoLock()
                bumpRevision()
                Result.success(publish(meta.copy(needsReimport = false)))
            }
            CryptoUnlockResult.KeyInvalidated -> {
                markNeedsReimport(meta)
                Result.failure(IllegalStateException("NEEDS_REIMPORT"))
            }
            CryptoUnlockResult.Cancelled -> {
                Result.failure(
                    SecurityException("PERMISSION_DENIED: Biometric or screen lock cancelled.")
                )
            }
            is CryptoUnlockResult.Failed -> {
                Result.failure(SecurityException("COOKIE_VAULT_DECRYPT_FAILED: ${result.reason}"))
            }
        }
    }

    /**
     * A validity-window key can refuse to decrypt until the device authenticated once. Try a
     * CryptoObject-bound prompt first, then a prompt-then-decrypt retry before giving up.
     */
    private suspend fun decryptAuthBoundVault(
        activity: FragmentActivity,
        blob: ByteArray,
    ): CryptoUnlockResult {
        val cipher = crypto.prepareAuthBoundDecryptCipher(blob)
        if (cipher != null) {
            if (!promptBiometricUnlock(activity, cipher)) {
                return CryptoUnlockResult.Cancelled
            }
            val bound = crypto.decryptWithCipher(cipher, blob)
            if (bound !is CryptoUnlockResult.Failed) return bound
        }
        if (!promptBiometricUnlock(activity, null)) {
            return CryptoUnlockResult.Cancelled
        }
        val retryCipher = crypto.prepareAuthBoundDecryptCipher(blob)
            ?: return CryptoUnlockResult.KeyInvalidated
        return crypto.decryptWithCipher(retryCipher, blob)
    }

    suspend fun lock(): VaultStatusSnapshot {
        autoLockJob?.cancel()
        autoLockJob = null
        zeroizeInMemory()
        val meta = withContext(Dispatchers.IO) { metadataStore.read() }
        // A session-only jar cannot be recovered after a lock.
        val next = if (meta.configured && !meta.rememberOnDevice) {
            meta.copy(needsReimport = true)
        } else {
            meta
        }
        if (next != meta) {
            withContext(Dispatchers.IO) { metadataStore.save(next) }
        }
        bumpRevision()
        return publish(next)
    }

    suspend fun setOptions(
        rememberOnDevice: Boolean?,
        biometricEnabled: Boolean?,
    ): VaultStatusSnapshot {
        val current = withContext(Dispatchers.IO) { metadataStore.read() }
        val nextRemember = rememberOnDevice ?: current.rememberOnDevice
        val nextBiometric = biometricEnabled ?: current.biometricEnabled

        withContext(Dispatchers.IO) {
            runCatching {
                if (!nextRemember && vaultFile.exists()) {
                    vaultFile.delete()
                    encryptedWithAuthBoundKey = false
                } else if (nextRemember && !current.rememberOnDevice && unlockedBytes != null) {
                    val cipher = crypto.encrypt(unlockedBytes!!)
                    vaultFile.parentFile?.mkdirs()
                    vaultFile.writeBytes(cipher)
                    encryptedWithAuthBoundKey = false
                }
            }
        }

        val updated = current.copy(
            rememberOnDevice = nextRemember,
            biometricEnabled = nextBiometric && isBiometricAvailable(),
        )
        withContext(Dispatchers.IO) { metadataStore.save(updated) }
        bumpRevision()
        return publish(updated)
    }

    suspend fun deleteVault(): VaultStatusSnapshot {
        autoLockJob?.cancel()
        autoLockJob = null
        zeroizeInMemory()
        encryptedWithAuthBoundKey = false
        withContext(Dispatchers.IO) {
            if (vaultFile.exists()) vaultFile.delete()
            crypto.deleteKeys()
            metadataStore.clearKeepingPreferences()
        }
        val cleared = withContext(Dispatchers.IO) { metadataStore.read() }
        bumpRevision()
        return publish(cleared)
    }

    /**
     * Returns the unlocked, filtered Netscape jar for the extractor only.
     * It never unlocks the vault and never prompts the user.
     */
    suspend fun releaseForEngine(): Result<String> {
        val meta = withContext(Dispatchers.IO) { metadataStore.read() }
        if (!meta.configured) {
            return Result.failure(IllegalStateException("NOT_CONFIGURED"))
        }
        val bytes = unlockedBytes
            ?: return Result.failure(
                IllegalStateException(
                    if (meta.needsReimport) "NEEDS_REIMPORT" else "CREDENTIAL_LOCKED"
                )
            )
        val jar = String(bytes, StandardCharsets.UTF_8)
        if (jar.length > MAX_RELEASED_JAR_CHARS) {
            // Never truncate a jar and report success.
            return Result.failure(IllegalArgumentException("INVALID_PAYLOAD: Credential jar exceeds the bridge limit."))
        }
        return Result.success(jar)
    }

    /**
     * Device credential is unsupported before API 28, and BIOMETRIC_STRONG combined with
     * DEVICE_CREDENTIAL is unsupported on API 28-29. A CryptoObject needs API 30 with it.
     */
    private fun deviceCredentialSupported(withCrypto: Boolean): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false
        return !withCrypto || Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
    }

    private fun authenticatorSet(includeDeviceCredential: Boolean): Int =
        if (includeDeviceCredential) {
            BiometricManager.Authenticators.BIOMETRIC_STRONG or
                BiometricManager.Authenticators.DEVICE_CREDENTIAL
        } else {
            BiometricManager.Authenticators.BIOMETRIC_STRONG
        }

    private suspend fun promptBiometricUnlock(activity: FragmentActivity, cryptoObject: Cipher?): Boolean =
        suspendCancellableCoroutine<Boolean> { continuation ->
            var answered = false

            fun finish(authenticated: Boolean) {
                if (answered) return
                answered = true
                if (continuation.isActive) continuation.resume(authenticated)
            }

            val executor = ContextCompat.getMainExecutor(activity)
            val prompt = BiometricPrompt(
                activity,
                executor,
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        finish(true)
                    }

                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                        finish(false)
                    }
                }
            )
            val includeDeviceCredential = deviceCredentialSupported(withCrypto = cryptoObject != null)
            val infoBuilder = BiometricPrompt.PromptInfo.Builder()
                .setTitle("Mở khóa kho Credential cục bộ")
                .setSubtitle("Xác nhận vân tay hoặc khóa màn hình để mở khóa tạm thời trong RAM")
                .setAllowedAuthenticators(authenticatorSet(includeDeviceCredential))
            if (!includeDeviceCredential) {
                // PromptInfo.build() requires a negative button without device credential.
                infoBuilder.setNegativeButtonText("Hủy")
            }
            try {
                if (cryptoObject != null) {
                    prompt.authenticate(
                        infoBuilder.build(),
                        BiometricPrompt.CryptoObject(cryptoObject),
                    )
                } else {
                    prompt.authenticate(infoBuilder.build())
                }
            } catch (_: Exception) {
                // An unsupported combination must fail closed, never hang the caller.
                finish(false)
            }
        }

    private suspend fun markNeedsReimport(meta: VaultMetadata) {
        zeroizeInMemory()
        val invalidated = meta.copy(needsReimport = true)
        withContext(Dispatchers.IO) { metadataStore.save(invalidated) }
        bumpRevision()
        publish(invalidated)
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

    private fun bumpRevision() {
        revision += 1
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
            revision = revision,
            biometricKeyBound = encryptedWithAuthBoundKey,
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
        /** Leaves room for the JSON envelope inside the 4 MiB inbound bridge limit. */
        private const val MAX_RELEASED_JAR_CHARS = 4 * 1024 * 1024 - 64 * 1024
    }
}
