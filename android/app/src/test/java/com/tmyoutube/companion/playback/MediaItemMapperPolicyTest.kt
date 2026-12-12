package com.tmyoutube.companion.playback

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MediaItemMapperPolicyTest {

    private fun item(
        uri: String = "https://cdn.example.com/episodes/42.mp3",
        category: String = "podcast",
        artworkUrl: String? = null,
        allowedNative: Boolean = true,
        allowedBackground: Boolean = true,
    ): JSONObject {
        val json = JSONObject()
            .put("id", "trk_pod_1")
            .put("title", "Episode 42")
            .put("uri", uri)
            .put("sourceCategory", category)
            .put("allowedNativePlayback", allowedNative)
            .put("allowedBackgroundPlayback", allowedBackground)
        if (artworkUrl != null) json.put("artworkUrl", artworkUrl)
        return json
    }

    @Test
    fun acceptsPermittedPodcastOverHttps() {
        val result = MediaItemMapper.validateJsonItem(item())
        assertTrue(result.isSuccess)
        assertEquals("podcast", result.getOrThrow().sourceCategory)
    }

    @Test
    fun rejectsYouTubeCategoryEvenWhenAuthorized() {
        val result = MediaItemMapper.validateJsonItem(item(category = "youtube-official"))
        assertTrue(result.isFailure)
        assertTrue(result.exceptionOrNull() is SecurityException)
    }

    @Test
    fun rejectsYouTubeHostUnderAPermittedCategory() {
        val result = MediaItemMapper.validateJsonItem(
            item(uri = "https://www.youtube.com/watch?v=abc123")
        )
        assertTrue(result.isFailure)
    }

    @Test
    fun rejectsPrivateAndLoopbackHosts() {
        assertTrue(MediaItemMapper.validateJsonItem(item(uri = "https://localhost/a.mp3")).isFailure)
        assertTrue(MediaItemMapper.validateJsonItem(item(uri = "https://192.168.0.9/a.mp3")).isFailure)
        assertTrue(MediaItemMapper.validateJsonItem(item(uri = "https://169.254.0.1/a.mp3")).isFailure)
    }

    @Test
    fun rejectsNonHttpsAndUnsupportedSchemes() {
        assertTrue(MediaItemMapper.validateJsonItem(item(uri = "http://cdn.example.com/a.mp3")).isFailure)
        assertTrue(MediaItemMapper.validateJsonItem(item(uri = "content://media/a.mp3")).isFailure)
    }

    @Test
    fun requiresNativeAndBackgroundAuthorization() {
        assertTrue(
            MediaItemMapper.validateJsonItem(item(allowedNative = false)).isFailure
        )
        assertTrue(
            MediaItemMapper.validateJsonItem(item(allowedBackground = false)).isFailure
        )
    }

    @Test
    fun dropsDisallowedArtworkInsteadOfFailingTheItem() {
        val result = MediaItemMapper.validateJsonItem(
            item(artworkUrl = "https://127.0.0.1/cover.jpg")
        )
        assertTrue(result.isSuccess)
        assertNull(result.getOrThrow().artworkUrl)
    }

    @Test
    fun keepsAllowedArtwork() {
        val result = MediaItemMapper.validateJsonItem(
            item(artworkUrl = "https://images.example.com/cover.jpg")
        )
        assertEquals("https://images.example.com/cover.jpg", result.getOrThrow().artworkUrl)
    }
}
