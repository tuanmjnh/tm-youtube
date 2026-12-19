package com.tmyoutube.companion.download

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.InetAddress

class NativeDownloadUrlPolicyTest {

    @Test
    fun allowsPublicHttpsUrls() {
        val url = NativeDownloadUrlPolicy.validateRemoteUrl("https://cdn.example.org/media/track.mp3?token=abc")
        assertEquals("https", url.protocol)
        assertEquals("cdn.example.org", url.host)
    }

    @Test(expected = NativeDownloadException::class)
    fun rejectsPlainHttp() {
        NativeDownloadUrlPolicy.validateRemoteUrl("http://cdn.example.org/track.mp3")
    }

    @Test(expected = NativeDownloadException::class)
    fun rejectsYouTubeHosts() {
        NativeDownloadUrlPolicy.validateRemoteUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    }

    @Test(expected = NativeDownloadException::class)
    fun rejectsLocalhostAndTrailingDot() {
        NativeDownloadUrlPolicy.validateRemoteUrl("https://localhost./secret.mp4")
    }

    @Test(expected = NativeDownloadException::class)
    fun rejectsIpv6LoopbackBrackets() {
        NativeDownloadUrlPolicy.validateRemoteUrl("https://[::1]/secret.mp4")
    }

    @Test(expected = NativeDownloadException::class)
    fun rejectsMetadataAndPrivateIps() {
        NativeDownloadUrlPolicy.validateRemoteUrl("https://169.254.169.254/latest/meta-data/")
    }

    @Test
    fun detectsDisallowedIpLiteralsAndAddresses() {
        assertTrue(NativeDownloadUrlPolicy.isLiteralDisallowedIp("10.0.0.5"))
        assertTrue(NativeDownloadUrlPolicy.isLiteralDisallowedIp("100.64.0.1"))
        assertTrue(NativeDownloadUrlPolicy.isLiteralDisallowedIp("172.16.0.1"))
        assertTrue(NativeDownloadUrlPolicy.isLiteralDisallowedIp("192.168.1.1"))
        assertTrue(NativeDownloadUrlPolicy.isLiteralDisallowedIp("127.0.0.1"))
        assertTrue(NativeDownloadUrlPolicy.isLiteralDisallowedIp("[::1]"))
        assertTrue(NativeDownloadUrlPolicy.isLiteralDisallowedIp("fe80::1"))
        assertTrue(NativeDownloadUrlPolicy.isLiteralDisallowedIp("fd00::1"))
        assertFalse(NativeDownloadUrlPolicy.isLiteralDisallowedIp("93.184.216.34"))

        assertTrue(NativeDownloadUrlPolicy.isDisallowedAddress(InetAddress.getByName("127.0.0.1")))
        assertTrue(NativeDownloadUrlPolicy.isDisallowedAddress(InetAddress.getByName("100.64.10.2")))
        assertTrue(NativeDownloadUrlPolicy.isDisallowedAddress(InetAddress.getByName("169.254.169.254")))
        assertFalse(NativeDownloadUrlPolicy.isDisallowedAddress(InetAddress.getByName("93.184.216.34")))
    }

    @Test
    fun redactsQueryAndFragmentSecretsInErrors() {
        val raw = "Failed connecting to https://cdn.example.org/file.mp4?token=secret123&sig=xyz#frag now"
        val redacted = NativeDownloadUrlPolicy.redactErrorMessage(raw)
        assertFalse(redacted.contains("secret123"))
        assertFalse(redacted.contains("sig=xyz"))
        assertTrue(redacted.contains("https://cdn.example.org/file.mp4?[redacted]"))
    }

    @Test
    fun sanitizesFileNamesSafely() {
        assertEquals("clip.mp4", NativeDownloadUrlPolicy.sanitizeFileName("../../evil/clip.mp4"))
        assertEquals("a_b_c.mp3", NativeDownloadUrlPolicy.sanitizeFileName("a:b*c.mp3"))
    }
}
