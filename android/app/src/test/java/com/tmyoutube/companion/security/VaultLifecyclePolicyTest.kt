package com.tmyoutube.companion.security

import com.tmyoutube.companion.data.VaultMetadata
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VaultLifecyclePolicyTest {

    private val configured = VaultMetadata(
        configured = true,
        rememberOnDevice = true,
        importedRowCount = 42,
        relevantDomainCount = 3,
        lastImportedAt = 1_700_000_000_000L,
    )

    @Test
    fun `unconfigured vault stays unconfigured`() {
        val meta = VaultMetadata()
        assertEquals(meta, VaultLifecyclePolicy.reconcile(meta, vaultFileExists = false, hasUnlockedBytes = false))
        assertEquals("not-configured", VaultLifecyclePolicy.status(meta, isUnlocked = false))
    }

    @Test
    fun `remembered vault with a valid file needs no reimport`() {
        val next = VaultLifecyclePolicy.reconcile(configured, vaultFileExists = true, hasUnlockedBytes = false)
        assertFalse(next.needsReimport)
        assertEquals("locked", VaultLifecyclePolicy.status(next, isUnlocked = false))
    }

    @Test
    fun `missing vault file forces a reimport`() {
        val next = VaultLifecyclePolicy.reconcile(configured, vaultFileExists = false, hasUnlockedBytes = false)
        assertTrue(next.needsReimport)
        assertEquals("needs-reimport", VaultLifecyclePolicy.status(next, isUnlocked = false))
    }

    @Test
    fun `session only vault needs a reimport after a process restart`() {
        val sessionOnly = configured.copy(rememberOnDevice = false)
        val restarted = VaultLifecyclePolicy.reconcile(sessionOnly, vaultFileExists = false, hasUnlockedBytes = false)
        assertTrue(restarted.needsReimport)

        val stillUnlocked = VaultLifecyclePolicy.reconcile(sessionOnly, vaultFileExists = false, hasUnlockedBytes = true)
        assertFalse(stillUnlocked.needsReimport)
    }

    @Test
    fun `lock drops the remembered vault to locked and the session vault to reimport`() {
        val remembered = VaultLifecyclePolicy.afterLock(configured)
        assertFalse(remembered.needsReimport)
        assertTrue(remembered.configured)
        assertEquals("locked", VaultLifecyclePolicy.status(remembered, isUnlocked = false))

        val sessionOnly = configured.copy(rememberOnDevice = false)
        val lockedSession = VaultLifecyclePolicy.afterLock(sessionOnly)
        assertTrue(lockedSession.needsReimport)
        assertEquals("needs-reimport", VaultLifecyclePolicy.status(lockedSession, isUnlocked = false))
    }

    @Test
    fun `delete clears credentials but keeps the user preferences`() {
        val deleted = VaultLifecyclePolicy.afterDelete(configured.copy(biometricEnabled = true))
        assertFalse(deleted.configured)
        assertEquals(0, deleted.importedRowCount)
        assertEquals(0, deleted.relevantDomainCount)
        assertNull(deleted.lastImportedAt)
        assertFalse(deleted.needsReimport)
        assertTrue(deleted.rememberOnDevice)
        assertTrue(deleted.biometricEnabled)
        assertEquals(listOf("youtube.com"), deleted.providerScope)
        assertEquals("not-configured", VaultLifecyclePolicy.status(deleted, isUnlocked = false))
    }

    @Test
    fun `release decision follows the vault state`() {
        assertEquals(
            VaultReleaseDecision.NotConfigured,
            VaultLifecyclePolicy.releaseDecision(VaultMetadata(), hasUnlockedBytes = false),
        )
        assertEquals(
            VaultReleaseDecision.NeedsReimport,
            VaultLifecyclePolicy.releaseDecision(configured.copy(needsReimport = true), hasUnlockedBytes = true),
        )
        assertEquals(
            VaultReleaseDecision.Locked,
            VaultLifecyclePolicy.releaseDecision(configured, hasUnlockedBytes = false),
        )
        assertEquals(
            VaultReleaseDecision.Ready,
            VaultLifecyclePolicy.releaseDecision(configured, hasUnlockedBytes = true),
        )
    }

    @Test
    fun `extraction never prompts and auto lock stays at fifteen minutes`() {
        assertFalse(VaultLifecyclePolicy.PROMPTS_ON_EXTRACTION)
        assertEquals(15 * 60 * 1000L, VaultLifecyclePolicy.AUTO_LOCK_IDLE_MS)
    }
}
