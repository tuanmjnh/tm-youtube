package com.tmyoutube.companion.security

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
}

class AndroidKeystoreCrypto {
    private val keyAlias = "${BuildConfig.APPLICATION_ID}.local_credential_vault_v1"
    private val aadBytes = "${BuildConfig.APPLICATION_ID}:vault-v1".toByteArray(StandardCharsets.UTF_8)

    fun encrypt(plaintext: ByteArray): ByteArray {
        val key = getOrCreateKey()
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key)
        cipher.updateAAD(aadBytes)
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plaintext)

        val buffer = ByteBuffer.allocate(4 + iv.size + ciphertext.size)
        buffer.putInt(iv.size)
        buffer.put(iv)
        buffer.put(ciphertext)
        return buffer.array()
    }

    fun decrypt(blob: ByteArray): CryptoUnlockResult {
        return try {
            val key = loadExistingKey()
                ?: return CryptoUnlockResult.KeyInvalidated
            val buffer = ByteBuffer.wrap(blob)
            if (blob.size < 20) {
                return CryptoUnlockResult.Failed("Corrupt vault ciphertext header.")
            }
            val ivLength = buffer.int
            if (ivLength !in 12..16 || blob.size <= 4 + ivLength) {
                return CryptoUnlockResult.Failed("Invalid GCM IV length.")
            }
            val iv = ByteArray(ivLength)
            buffer.get(iv)
            val ciphertext = ByteArray(buffer.remaining())
            buffer.get(ciphertext)

            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, iv))
            cipher.updateAAD(aadBytes)
            val plaintext = cipher.doFinal(ciphertext)
            CryptoUnlockResult.Success(plaintext)
        } catch (_: KeyPermanentlyInvalidatedException) {
            CryptoUnlockResult.KeyInvalidated
        } catch (err: Exception) {
            CryptoUnlockResult.Failed(err.message ?: "Unable to decrypt local credential vault.")
        }
    }

    fun deleteKey() {
        runCatching {
            val ks = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
            if (ks.containsAlias(keyAlias)) {
                ks.deleteEntry(keyAlias)
            }
        }
    }

    private fun loadExistingKey(): SecretKey? {
        val ks = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
        val entry = ks.getEntry(keyAlias, null) as? KeyStore.SecretKeyEntry
        return entry?.secretKey
    }

    private fun getOrCreateKey(): SecretKey {
        loadExistingKey()?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        val spec = KeyGenParameterSpec.Builder(
            keyAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    companion object {
        private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_TAG_BITS = 128
    }
}
