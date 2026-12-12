package com.tmyoutube.companion.security

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import com.tmyoutube.companion.BuildConfig
import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

sealed class CryptoUnlockResult {
    data class Success(val plaintext: ByteArray) : CryptoUnlockResult()
    data object KeyInvalidated : CryptoUnlockResult()
    data class Failed(val reason: String) : CryptoUnlockResult()

    /** The user dismissed the system prompt, so the vault must stay locked. */
    data object Cancelled : CryptoUnlockResult()
}

/** Which Keystore key protects a vault blob. */
enum class VaultKeyKind {
    /** Key without authentication binding. Prompt-then-decrypt only. */
    DEVICE,

    /** Key created with `setUserAuthenticationRequired(true)`. */
    AUTH_BOUND,
}

/**
 * AES-256-GCM vault crypto backed by AndroidKeyStore.
 *
 * Blob format: `[version byte][int ivLength][iv][ciphertext]`.
 * Legacy blobs start with `int ivLength` (high byte 0), which is read as version 0.
 */
class AndroidKeystoreCrypto {
    private val plainAlias = "${BuildConfig.APPLICATION_ID}.local_credential_vault_v1"
    private val authAlias = "${BuildConfig.APPLICATION_ID}.local_credential_vault_v2_auth"
    private val aadBytes = "${BuildConfig.APPLICATION_ID}:vault-v1".toByteArray(StandardCharsets.UTF_8)

    /** Versioned blob using the non-authenticated key. */
    fun encrypt(plaintext: ByteArray): ByteArray {
        val key = getOrCreateKey(plainAlias, authBound = false)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key)
        cipher.updateAAD(aadBytes)
        return pack(BLOB_VERSION_DEVICE, cipher.iv, cipher.doFinal(plaintext))
    }

    /**
     * Cipher for an authentication-bound encryption.
     * Returns null when the device cannot create or use such a key; callers fall back.
     */
    fun prepareAuthBoundEncryptCipher(): Cipher? {
        return try {
            val key = getOrCreateKey(authAlias, authBound = true)
            Cipher.getInstance(TRANSFORMATION).apply {
                init(Cipher.ENCRYPT_MODE, key)
                updateAAD(aadBytes)
            }
        } catch (_: Exception) {
            null
        }
    }

    fun finishAuthBoundEncrypt(cipher: Cipher, plaintext: ByteArray): ByteArray =
        pack(BLOB_VERSION_AUTH, cipher.iv, cipher.doFinal(plaintext))

    /**
     * Cipher for decrypting the given blob, to be passed to BiometricPrompt as a CryptoObject.
     * Returns null when no authentication-bound key exists or the key needs a fresh auth.
     */
    fun prepareAuthBoundDecryptCipher(blob: ByteArray): Cipher? {
        return try {
            val key = loadExistingKey(authAlias) ?: return null
            val parts = unpack(blob) ?: return null
            Cipher.getInstance(TRANSFORMATION).apply {
                init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, parts.iv))
                updateAAD(aadBytes)
            }
        } catch (_: Exception) {
            null
        }
    }

    fun decryptWithCipher(cipher: Cipher, blob: ByteArray): CryptoUnlockResult {
        return try {
            val parts = unpack(blob)
                ?: return CryptoUnlockResult.Failed("Corrupt vault ciphertext header.")
            CryptoUnlockResult.Success(cipher.doFinal(parts.ciphertext))
        } catch (_: KeyPermanentlyInvalidatedException) {
            CryptoUnlockResult.KeyInvalidated
        } catch (err: Exception) {
            CryptoUnlockResult.Failed(err.message ?: "Unable to decrypt local credential vault.")
        }
    }

    fun keyKindOf(blob: ByteArray): VaultKeyKind? {
        val version = blob.firstOrNull()?.toInt()?.and(0xFF) ?: return null
        return when (version) {
            BLOB_VERSION_AUTH -> VaultKeyKind.AUTH_BOUND
            BLOB_VERSION_DEVICE, BLOB_VERSION_LEGACY -> VaultKeyKind.DEVICE
            else -> null
        }
    }

    /** Authenticated decrypt for a DEVICE-key blob; no CryptoObject binding is possible. */
    fun decryptDeviceKey(blob: ByteArray): CryptoUnlockResult {
        return try {
            val key = loadExistingKey(plainAlias)
                ?: return CryptoUnlockResult.KeyInvalidated
            val parts = unpack(blob)
                ?: return CryptoUnlockResult.Failed("Corrupt vault ciphertext header.")
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, parts.iv))
            cipher.updateAAD(aadBytes)
            CryptoUnlockResult.Success(cipher.doFinal(parts.ciphertext))
        } catch (_: KeyPermanentlyInvalidatedException) {
            CryptoUnlockResult.KeyInvalidated
        } catch (err: Exception) {
            CryptoUnlockResult.Failed(err.message ?: "Unable to decrypt local credential vault.")
        }
    }

    fun deleteKeys() {
        runCatching {
            val ks = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
            listOf(plainAlias, authAlias).forEach { alias ->
                if (ks.containsAlias(alias)) ks.deleteEntry(alias)
            }
        }
    }

    private data class BlobParts(val iv: ByteArray, val ciphertext: ByteArray)

    private fun pack(version: Int, iv: ByteArray, ciphertext: ByteArray): ByteArray {
        val buffer = ByteBuffer.allocate(1 + 4 + iv.size + ciphertext.size)
        buffer.put(version.toByte())
        buffer.putInt(iv.size)
        buffer.put(iv)
        buffer.put(ciphertext)
        return buffer.array()
    }

    private fun unpack(blob: ByteArray): BlobParts? {
        if (blob.size < 1 + 4 + 12) return null
        val first = blob[0].toInt().and(0xFF)
        val versioned = first == BLOB_VERSION_DEVICE || first == BLOB_VERSION_AUTH
        val buffer = ByteBuffer.wrap(blob)
        if (versioned) buffer.get()
        val ivLength = buffer.int
        if (ivLength !in 12..16) return null
        if (blob.size <= buffer.position() + ivLength) return null
        val iv = ByteArray(ivLength)
        buffer.get(iv)
        val ciphertext = ByteArray(buffer.remaining())
        buffer.get(ciphertext)
        return BlobParts(iv, ciphertext)
    }

    private fun loadExistingKey(alias: String): SecretKey? {
        val ks = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
        val entry = ks.getEntry(alias, null) as? KeyStore.SecretKeyEntry
        return entry?.secretKey
    }

    private fun getOrCreateKey(alias: String, authBound: Boolean): SecretKey {
        loadExistingKey(alias)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        val builder = KeyGenParameterSpec.Builder(
            alias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)

        if (authBound) {
            builder.setUserAuthenticationRequired(true)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                builder.setUserAuthenticationParameters(
                    AUTH_VALIDITY_SECONDS,
                    KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL,
                )
            } else {
                @Suppress("DEPRECATION")
                builder.setUserAuthenticationValidityDurationSeconds(AUTH_VALIDITY_SECONDS)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                builder.setInvalidatedByBiometricEnrollment(true)
            }
        }

        generator.init(builder.build())
        return generator.generateKey()
    }

    companion object {
        private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_TAG_BITS = 128
        private const val AUTH_VALIDITY_SECONDS = 60
        private const val BLOB_VERSION_LEGACY = 0
        private const val BLOB_VERSION_DEVICE = 1
        private const val BLOB_VERSION_AUTH = 2
    }
}
