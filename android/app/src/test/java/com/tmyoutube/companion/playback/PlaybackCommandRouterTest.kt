package com.tmyoutube.companion.playback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaybackCommandRouterTest {

    @Test
    fun `rejects stale generation playback commands after newer generation arrives`() {
        val router = PlaybackCommandRouter()
        assertTrue(router.acceptCommand(1L, advancesGeneration = true))
        assertTrue(router.acceptCommand(3L, advancesGeneration = true))
        assertEquals(3L, router.currentGeneration())

        assertFalse(router.acceptCommand(2L, advancesGeneration = true))
        assertFalse(router.acceptCommand(2L, advancesGeneration = false))
        assertTrue(router.acceptCommand(3L, advancesGeneration = false))
        assertTrue(router.acceptCommand(0L, advancesGeneration = false))
    }
}
