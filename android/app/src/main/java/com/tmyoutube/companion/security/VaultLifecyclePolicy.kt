package com.tmyoutube.companion.security

import com.tmyoutube.companion.data.VaultMetadata

/**
 * Result of a credential release request from the WebView extractor.
 * Only [Ready] may hand the jar to the extraction engine.
 */
sealed class VaultReleaseDecision {
    data object NotConfigured : VaultReleaseDecision()
    data object NeedsReimport : VaultReleaseDecision()
    data object Locked : VaultReleaseDecision()
    data object Ready : VaultReleaseDecision()
}

/**
 * Pure credential-vault lifecycle rules.
 *
 * The vault file exists only in `noBackupFilesDir` and the key lives in AndroidKeyStore,
 * so a lock, a delete, a process restart or a key invalidation must all end in a state
 * that cannot serve credentials. Extraction never unlocks the vault: it only reads a jar
 * that the user already unlocked in Settings.
 */
object VaultLifecyclePolicy {
    /** A locked vault drops its RAM jar after this much idle time. */
    const val AUTO_LOCK_IDLE_MS = 15 * 60 * 1000L

    /** Extraction must never open a biometric or screen-lock prompt. */
    const val PROMPTS_ON_EXTRACTION = false

    /**
     * Reconciles the stored metadata with what is really available after a process start.
     * A session-only jar (never written to disk) and a missing vault file both need a re-import.
     */
    fun reconcile(
        meta: VaultMetadata,
        vaultFileExists: Boolean,
        hasUnlockedBytes: Boolean,
    ): VaultMetadata {
        if (!meta.configured) return meta
        val rememberedFileMissing = meta.rememberOnDevice && !vaultFileExists
        val sessionJarGone = !meta.rememberOnDevice && !hasUnlockedBytes
        return if (rememberedFileMissing || sessionJarGone) {
            meta.copy(needsReimport = true)
        } else {
            meta
        }
    }

    /** Locking always drops the RAM jar. A session-only jar cannot come back. */
    fun afterLock(meta: VaultMetadata): VaultMetadata =
        if (meta.configured && !meta.rememberOnDevice) {
            meta.copy(needsReimport = true)
        } else {
            meta
        }

    /** Deleting clears every credential field and keeps only the user's preferences. */
    fun afterDelete(meta: VaultMetadata): VaultMetadata = VaultMetadata(
        configured = false,
        rememberOnDevice = meta.rememberOnDevice,
        biometricEnabled = meta.biometricEnabled,
        importedRowCount = 0,
        relevantDomainCount = 0,
        lastImportedAt = null,
        providerScope = meta.providerScope,
        needsReimport = false,
    )

    fun status(meta: VaultMetadata, isUnlocked: Boolean): String = when {
        !meta.configured -> "not-configured"
        meta.needsReimport -> "needs-reimport"
        isUnlocked -> "ready"
        else -> "locked"
    }

    fun releaseDecision(meta: VaultMetadata, hasUnlockedBytes: Boolean): VaultReleaseDecision = when {
        !meta.configured -> VaultReleaseDecision.NotConfigured
        meta.needsReimport -> VaultReleaseDecision.NeedsReimport
        !hasUnlockedBytes -> VaultReleaseDecision.Locked
        else -> VaultReleaseDecision.Ready
    }
}
