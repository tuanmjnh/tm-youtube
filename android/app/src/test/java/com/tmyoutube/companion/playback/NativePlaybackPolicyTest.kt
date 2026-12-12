package com.tmyoutube.companion.playback

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NativePlaybackPolicyTest {

    @Test
    fun acceptsPublicHttpsHosts() {
        assertTrue(NativePlaybackPolicy.isAllowedHttpsUrl("https://cdn.example.com/episodes/42.mp3"))
        assertTrue(NativePlaybackPolicy.isAllowedHttpsUrl("https://media.example.org:8443/live.m3u8"))
        assertTrue(NativePlaybackPolicy.isAllowedHttpsUrl("https://8.8.8.8/audio.mp3"))
    }

    @Test
    fun rejectsUnsupportedSchemesAndBlankHosts() {
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("http://cdn.example.com/a.mp3"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("file:///sdcard/a.mp3"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("rtsp://cdn.example.com/a"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl(""))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https:///no-host"))
    }

    @Test
    fun rejectsLoopbackPrivateAndLinkLocalAddresses() {
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://localhost/a.mp3"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://127.0.0.1/a.mp3"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://10.0.0.5/a.mp3"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://172.16.4.4/a.mp3"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://192.168.1.20/a.mp3"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://169.254.1.1/a.mp3"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://[::1]/a.mp3"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://[fd00::1]/a.mp3"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://[fe80::1]/a.mp3"))
    }

    @Test
    fun rejectsIntranetAndLocalHostNames() {
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://media/a.mp3"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://printer.local/a.mp3"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://nas.internal/a.mp3"))
    }

    @Test
    fun rejectsYouTubeHostsEvenWhenMislabeled() {
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://www.youtube.com/watch?v=abc"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://youtu.be/abc"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://rr1---sn.googlevideo.com/videoplayback"))
        assertFalse(NativePlaybackPolicy.isAllowedHttpsUrl("https://i.ytimg.com/vi/abc/hq.jpg"))
    }

    @Test
    fun allowsOnlyTheThreePermittedCategories() {
        assertTrue(NativePlaybackPolicy.isAllowedCategory("podcast"))
        assertTrue(NativePlaybackPolicy.isAllowedCategory("licensed-stream"))
        assertTrue(NativePlaybackPolicy.isAllowedCategory("publisher-provided"))
        assertFalse(NativePlaybackPolicy.isAllowedCategory("youtube-official"))
        assertFalse(NativePlaybackPolicy.isAllowedCategory("local"))
        assertFalse(NativePlaybackPolicy.isAllowedCategory(""))
    }
}
