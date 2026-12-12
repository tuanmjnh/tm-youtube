package com.tmyoutube.companion.web

import com.tmyoutube.companion.BuildConfig
import java.net.URI
import java.util.Locale

enum class NavigationDecision {
    ALLOW_IN_WEBVIEW,
    OPEN_EXTERNAL_BROWSER,
    BLOCK,
}

/**
 * Trust rules for the WebView and the native bridge.
 *
 * In bundled mode the only trusted origin is the WebViewAssetLoader origin, so a
 * release build can never hand the native bridge to a remote site. Remote mode is
 * for debug builds only and trusts the explicitly configured HTTPS origins.
 */
class OriginPolicy(
    primaryOriginRaw: String = BuildConfig.WEB_APP_ORIGIN,
    allowedOriginsCsv: String = BuildConfig.ALLOWED_ORIGINS_CSV,
    bundledLocal: Boolean = false,
) {
    val isBundledLocal: Boolean = bundledLocal
    val primaryOrigin: String
    val allowedOrigins: Set<String>

    init {
        if (bundledLocal) {
            primaryOrigin = LOCAL_ASSET_ORIGIN
            allowedOrigins = setOf(LOCAL_ASSET_ORIGIN)
        } else {
            val normalizedPrimary = normalizeHttpsOrigin(primaryOriginRaw)
                ?: throw IllegalArgumentException("WEB_APP_ORIGIN must be an explicit HTTPS origin.")
            val parsedSet = allowedOriginsCsv
                .split(',')
                .mapNotNull { normalizeHttpsOrigin(it) }
                .toMutableSet()
            parsedSet.add(normalizedPrimary)
            primaryOrigin = normalizedPrimary
            allowedOrigins = parsedSet.toSet()
        }
    }

    fun isTrustedOrigin(rawOriginOrUrl: String?): Boolean {
        val origin = normalizeHttpsOrigin(rawOriginOrUrl) ?: return false
        return allowedOrigins.contains(origin)
    }

    fun decideNavigation(rawUrl: String?): NavigationDecision {
        if (rawUrl.isNullOrBlank()) return NavigationDecision.BLOCK
        val trimmed = rawUrl.trim()
        val uri = runCatching { URI(trimmed) }.getOrNull() ?: return NavigationDecision.BLOCK
        val scheme = uri.scheme?.lowercase(Locale.US) ?: return NavigationDecision.BLOCK

        if (scheme == "javascript" || scheme == "file" || scheme == "content" || scheme == "data") {
            return NavigationDecision.BLOCK
        }
        if (scheme == "http") {
            return NavigationDecision.BLOCK
        }
        if (scheme != "https") {
            return NavigationDecision.BLOCK
        }

        val origin = normalizeHttpsOrigin(trimmed) ?: return NavigationDecision.BLOCK
        if (allowedOrigins.contains(origin)) {
            return NavigationDecision.ALLOW_IN_WEBVIEW
        }
        return NavigationDecision.OPEN_EXTERNAL_BROWSER
    }

    companion object {
        /** Reserved AndroidX WebViewAssetLoader origin. */
        const val LOCAL_ASSET_ORIGIN = "https://appassets.androidplatform.net"

        fun normalizeHttpsOrigin(rawUrl: String?): String? {
            if (rawUrl.isNullOrBlank()) return null
            val uri = runCatching { URI(rawUrl.trim()) }.getOrNull() ?: return null
            val scheme = uri.scheme?.lowercase(Locale.US) ?: return null
            if (scheme != "https") return null
            val host = uri.host?.lowercase(Locale.US)?.takeIf { it.isNotBlank() } ?: return null
            val port = uri.port
            return if (port == -1 || port == 443) {
                "https://$host"
            } else {
                "https://$host:$port"
            }
        }
    }
}
