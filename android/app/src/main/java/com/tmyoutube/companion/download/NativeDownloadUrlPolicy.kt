package com.tmyoutube.companion.download

import java.net.InetAddress
import java.net.URL

/**
 * Pure URL and address safety checks for native media downloads.
 * Applied to the initial URL AND every redirect hop.
 */
object NativeDownloadUrlPolicy {

    const val MAX_REDIRECTS = 5

    private val BLOCKED_HOSTS = listOf(
        "youtube.com",
        "youtu.be",
        "googlevideo.com",
        "youtube-nocookie.com",
    )

    private val URL_REGEX = Regex("""https?://[^\s"'<>]+""", RegexOption.IGNORE_CASE)

    fun validateRemoteUrl(rawUrl: String): URL {
        val parsed = runCatching { URL(rawUrl.trim()) }.getOrElse {
            throw NativeDownloadException("INVALID_URL", 0, "Invalid URL")
        }
        if (!parsed.protocol.equals("https", ignoreCase = true)) {
            throw NativeDownloadException("NEEDS_HTTPS", 0, "Only https URLs are supported")
        }
        val host = normalizeHost(parsed.host)
        if (host.isEmpty()) {
            throw NativeDownloadException("INVALID_URL", 0, "Missing host")
        }
        if (isBlockedHostName(host)) {
            throw NativeDownloadException(
                "POLICY_BLOCKED",
                0,
                "This host is not permitted for direct native download",
            )
        }
        if (isLiteralDisallowedIp(host)) {
            throw NativeDownloadException(
                "POLICY_BLOCKED",
                0,
                "Private or local IP addresses are not permitted",
            )
        }
        return parsed
    }

    fun normalizeHost(rawHost: String): String {
        return rawHost.trim().lowercase().removePrefix("[").removeSuffix("]").trimEnd('.')
    }

    fun isBlockedHostName(rawHost: String): Boolean {
        val host = normalizeHost(rawHost)
        if (host == "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
            return true
        }
        return BLOCKED_HOSTS.any { host == it || host.endsWith(".$it") }
    }

    fun isLiteralDisallowedIp(rawHost: String): Boolean {
        val host = normalizeHost(rawHost).removePrefix("::ffff:")
        val ipv4Parts = host.split(".")
        if (ipv4Parts.size == 4 && ipv4Parts.all { it.toIntOrNull() in 0..255 }) {
            val a = ipv4Parts[0].toInt()
            val b = ipv4Parts[1].toInt()
            if (a == 0 || a == 10 || a == 127) return true
            if (a == 100 && b in 64..127) return true // CGNAT
            if (a == 169 && b == 254) return true // Link-local / cloud metadata
            if (a == 172 && b in 16..31) return true
            if (a == 192 && b == 168) return true
            if (a >= 224) return true // Multicast / reserved
            return false
        }
        if (host.contains(":")) {
            if (host == "::1" || host == "::") return true
            if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80") || host.startsWith("ff")) {
                return true
            }
        }
        return false
    }

    fun isDisallowedAddress(address: InetAddress): Boolean {
        if (
            address.isAnyLocalAddress ||
            address.isLoopbackAddress ||
            address.isLinkLocalAddress ||
            address.isSiteLocalAddress ||
            address.isMulticastAddress
        ) {
            return true
        }
        val bytes = address.address
        if (bytes.size == 4) {
            val a = bytes[0].toInt() and 0xFF
            val b = bytes[1].toInt() and 0xFF
            if (a == 0 || a == 10 || a == 127) return true
            if (a == 100 && b in 64..127) return true
            if (a == 169 && b == 254) return true
            if (a == 172 && b in 16..31) return true
            if (a == 192 && b == 168) return true
            if (a >= 224) return true
        } else if (bytes.size == 16) {
            val first = bytes[0].toInt() and 0xFF
            // Unique Local Address (fc00::/7)
            if ((first and 0xFE) == 0xFC) return true
            // Check IPv4-mapped IPv6 (::ffff:a.b.c.d)
            val isMapped = (0..9).all { bytes[it].toInt() == 0 } &&
                (bytes[10].toInt() and 0xFF) == 0xFF &&
                (bytes[11].toInt() and 0xFF) == 0xFF
            if (isMapped) {
                val a = bytes[12].toInt() and 0xFF
                val b = bytes[13].toInt() and 0xFF
                if (a == 0 || a == 10 || a == 127) return true
                if (a == 100 && b in 64..127) return true
                if (a == 169 && b == 254) return true
                if (a == 172 && b in 16..31) return true
                if (a == 192 && b == 168) return true
                if (a >= 224) return true
            }
        }
        return false
    }

    /** Strips query parameters and fragments from URLs embedded in error messages. */
    fun redactErrorMessage(raw: String): String {
        return URL_REGEX.replace(raw) { match ->
            val value = match.value
            val queryIdx = value.indexOf('?')
            val hashIdx = value.indexOf('#')
            val cutIdx = listOf(queryIdx, hashIdx).filter { it >= 0 }.minOrNull()
            if (cutIdx == null) value else "${value.substring(0, cutIdx)}?[redacted]"
        }
    }

    fun sanitizeFileName(raw: String, fallback: String = "media-${System.currentTimeMillis()}"): String {
        val base = raw.substringAfterLast('/').substringAfterLast('\\').trim().ifEmpty { fallback }
        val cleaned = base
            .replace("..", "_")
            .replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_")
            .trim('.', ' ')
            .take(120)
        return cleaned.ifEmpty { fallback }
    }
}
