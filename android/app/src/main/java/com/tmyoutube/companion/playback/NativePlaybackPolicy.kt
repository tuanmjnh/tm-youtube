package com.tmyoutube.companion.playback

import java.net.URI
import java.util.Locale

/**
 * Native media source policy. JavaScript booleans are a UX gate only; these checks are
 * authoritative and independent of anything the WebView claims.
 *
 * YouTube hosts are always rejected so YouTube Watch stays in the official IFrame player
 * (`YOUTUBE_OFFICIAL_PLAYER_ONLY`). This policy grants no permission to bypass YouTube
 * bot checks, access controls or terms.
 */
object NativePlaybackPolicy {
    val ALLOWED_CATEGORIES: Set<String> = setOf("podcast", "licensed-stream", "publisher-provided")

    private val BLOCKED_HOST_SUFFIXES = listOf(
        "youtube.com",
        "youtu.be",
        "youtube-nocookie.com",
        "googlevideo.com",
        "ytimg.com",
        "ggpht.com",
    )

    private val BLOCKED_HOST_NAMES = setOf(
        "localhost",
        "localhost.localdomain",
        "ip6-localhost",
        "ip6-loopback",
    )

    private val BLOCKED_HOST_SUFFIXES_LOCAL = listOf(".local", ".internal", ".localhost", ".home.arpa")

    fun isAllowedCategory(category: String): Boolean = category in ALLOWED_CATEGORIES

    /** Returns the parsed URI when it is a permitted HTTPS remote media URL. */
    fun validateHttpsUrl(rawUrl: String): Result<URI> {
        if (rawUrl.isBlank()) {
            return Result.failure(SecurityException("PERMISSION_DENIED: Empty media URL."))
        }
        val uri = runCatching { URI(rawUrl.trim()) }.getOrNull()
            ?: return Result.failure(SecurityException("PERMISSION_DENIED: Malformed media URL."))
        val scheme = uri.scheme?.lowercase(Locale.US)
        if (scheme != "https") {
            return Result.failure(SecurityException("PERMISSION_DENIED: Only HTTPS media URLs are permitted."))
        }
        val host = uri.host?.lowercase(Locale.US)?.trim()
        if (host.isNullOrBlank()) {
            return Result.failure(SecurityException("PERMISSION_DENIED: Media URL has no host."))
        }
        if (uri.port == 0) {
            return Result.failure(SecurityException("PERMISSION_DENIED: Media URL has an invalid port."))
        }
        if (!isAllowedHost(host)) {
            return Result.failure(SecurityException("PERMISSION_DENIED: Host '$host' is not permitted for native playback."))
        }
        return Result.success(uri)
    }

    fun isAllowedHttpsUrl(rawUrl: String): Boolean = validateHttpsUrl(rawUrl).isSuccess

    fun isAllowedHost(rawHost: String): Boolean {
        val host = rawHost.trim().trim('[', ']').lowercase(Locale.US)
        if (host.isEmpty()) return false
        if (host in BLOCKED_HOST_NAMES) return false
        if (BLOCKED_HOST_SUFFIXES_LOCAL.any { host.endsWith(it) }) return false
        if (BLOCKED_HOST_SUFFIXES.any { host == it || host.endsWith(".$it") }) return false

        if (host.contains(':')) {
            return isPublicIpv6(host)
        }
        if (host.all { it.isDigit() || it == '.' }) {
            return isPublicIpv4(host)
        }
        // Single-label hosts are intranet names, not public media hosts.
        return host.contains('.')
    }

    private fun isPublicIpv4(host: String): Boolean {
        val parts = host.split('.')
        if (parts.size != 4) return false
        val octets = parts.map { it.toIntOrNull() ?: return false }
        if (octets.any { it !in 0..255 }) return false
        val a = octets[0]
        val b = octets[1]
        return when {
            a == 0 -> false
            a == 10 -> false
            a == 127 -> false
            a == 169 && b == 254 -> false
            a == 172 && b in 16..31 -> false
            a == 192 && b == 168 -> false
            a == 100 && b in 64..127 -> false
            a == 192 && b == 0 && octets[2] == 0 -> false
            a == 198 && (b == 18 || b == 19) -> false
            a >= 224 -> false
            else -> true
        }
    }

    private fun isPublicIpv6(host: String): Boolean {
        if (host == "::" || host == "::1") return false
        if (host.startsWith("fe80")) return false
        if (host.startsWith("fc") || host.startsWith("fd")) return false
        if (host.startsWith("ff")) return false
        // IPv4-mapped loopback/private addresses.
        if (host.startsWith("::ffff:")) {
            return isPublicIpv4(host.removePrefix("::ffff:"))
        }
        return true
    }
}
