package com.tmyoutube.companion.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.first

private val Context.vaultMetaDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "tm_vault_meta"
)

data class VaultMetadata(
    val configured: Boolean = false,
    val rememberOnDevice: Boolean = true,
    val biometricEnabled: Boolean = false,
    val importedRowCount: Int = 0,
    val relevantDomainCount: Int = 0,
    val lastImportedAt: Long? = null,
    val providerScope: List<String> = listOf("youtube.com"),
    val needsReimport: Boolean = false,
)

class CredentialMetadataStore(private val context: Context) {
    private val appContext = context.applicationContext

    suspend fun read(): VaultMetadata {
        val prefs = appContext.vaultMetaDataStore.data.first()
        val scopeRaw = prefs[KEY_PROVIDER_SCOPE].orEmpty()
        val scope = scopeRaw.split(',').map { it.trim() }.filter { it.isNotEmpty() }
            .ifEmpty { listOf("youtube.com") }

        return VaultMetadata(
            configured = prefs[KEY_CONFIGURED] ?: false,
            rememberOnDevice = prefs[KEY_REMEMBER] ?: true,
            biometricEnabled = prefs[KEY_BIOMETRIC] ?: false,
            importedRowCount = prefs[KEY_ROW_COUNT] ?: 0,
            relevantDomainCount = prefs[KEY_DOMAIN_COUNT] ?: 0,
            lastImportedAt = prefs[KEY_LAST_IMPORTED_AT]?.takeIf { it > 0L },
            providerScope = scope,
            needsReimport = prefs[KEY_NEEDS_REIMPORT] ?: false,
        )
    }

    suspend fun save(meta: VaultMetadata) {
        appContext.vaultMetaDataStore.edit { prefs ->
            prefs[KEY_CONFIGURED] = meta.configured
            prefs[KEY_REMEMBER] = meta.rememberOnDevice
            prefs[KEY_BIOMETRIC] = meta.biometricEnabled
            prefs[KEY_ROW_COUNT] = meta.importedRowCount
            prefs[KEY_DOMAIN_COUNT] = meta.relevantDomainCount
            prefs[KEY_LAST_IMPORTED_AT] = meta.lastImportedAt ?: 0L
            prefs[KEY_PROVIDER_SCOPE] = meta.providerScope.joinToString(",")
            prefs[KEY_NEEDS_REIMPORT] = meta.needsReimport
        }
    }

    suspend fun clearKeepingPreferences() {
        val current = read()
        save(
            VaultMetadata(
                configured = false,
                rememberOnDevice = current.rememberOnDevice,
                biometricEnabled = current.biometricEnabled,
                importedRowCount = 0,
                relevantDomainCount = 0,
                lastImportedAt = null,
                providerScope = current.providerScope,
                needsReimport = false,
            )
        )
    }

    companion object {
        private val KEY_CONFIGURED = booleanPreferencesKey("configured")
        private val KEY_REMEMBER = booleanPreferencesKey("remember_on_device")
        private val KEY_BIOMETRIC = booleanPreferencesKey("biometric_enabled")
        private val KEY_ROW_COUNT = intPreferencesKey("imported_row_count")
        private val KEY_DOMAIN_COUNT = intPreferencesKey("relevant_domain_count")
        private val KEY_LAST_IMPORTED_AT = longPreferencesKey("last_imported_at")
        private val KEY_PROVIDER_SCOPE = stringPreferencesKey("provider_scope")
        private val KEY_NEEDS_REIMPORT = booleanPreferencesKey("needs_reimport")
    }
}
