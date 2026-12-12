package com.tmyoutube.companion.web

import android.content.Context
import android.content.res.AssetManager
import android.net.Uri
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream
import java.net.URLConnection
import java.util.Locale

/**
 * Serves the bundled frontend from `android/app/src/main/assets/www` on the
 * reserved WebViewAssetLoader origin.
 *
 * Static export writes one folder per route (`/downloads/index.html`), and the
 * WebView asks for `/downloads/` or `/downloads`. [resolveAssetPath] maps both
 * forms to the real asset file. A missing file never falls through to the
 * network: it returns the bundled 404 page so a broken bundle is visible.
 */
object BundledWebAssets {
    const val ASSET_ROOT = "www"
    private const val FALLBACK_PAGE = "$ASSET_ROOT/404.html"

    fun createAssetLoader(context: Context): WebViewAssetLoader {
        val assets = context.applicationContext.assets
        return WebViewAssetLoader.Builder()
            .addPathHandler("/", AssetsPathHandler(assets))
            .build()
    }

    /** Pure path mapping, kept separate so unit tests do not need a WebView. */
    fun resolveAssetPath(path: String?): String {
        val raw = path?.trim().orEmpty()
        val withoutOrigin = if (raw.startsWith("http", ignoreCase = true)) {
            runCatching { Uri.parse(raw).path }.getOrNull().orEmpty()
        } else {
            raw
        }
        val clean = withoutOrigin.removePrefix("/")
        if (clean.isEmpty()) return "$ASSET_ROOT/index.html"
        val lastSegment = clean.substringAfterLast('/')
        if (lastSegment.isEmpty()) return "$ASSET_ROOT/$clean" + "index.html"
        if (!lastSegment.contains('.')) return "$ASSET_ROOT/$clean/index.html"
        return "$ASSET_ROOT/$clean"
    }

    fun mimeTypeFor(assetPath: String): String {
        val lower = assetPath.lowercase(Locale.US)
        return when {
            lower.endsWith(".html") || lower.endsWith(".htm") -> "text/html"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "text/javascript"
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".json") || lower.endsWith(".webmanifest") -> "application/json"
            lower.endsWith(".wasm") -> "application/wasm"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".woff2") -> "font/woff2"
            lower.endsWith(".woff") -> "font/woff"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".ico") -> "image/x-icon"
            lower.endsWith(".txt") -> "text/plain"
            else -> URLConnection.guessContentTypeFromName(assetPath) ?: "application/octet-stream"
        }
    }

    internal class AssetsPathHandler(private val assets: AssetManager) :
        WebViewAssetLoader.PathHandler {

        override fun handle(path: String): WebResourceResponse {
            val target = resolveAssetPath(path)
            return runCatching {
                // Streams the asset instead of buffering it, so large vendor files stay cheap.
                WebResourceResponse(
                    mimeTypeFor(target),
                    null,
                    200,
                    "OK",
                    HEADERS,
                    assets.open(target),
                )
            }.getOrElse { fallbackResponse(assets) }
        }
    }

    private fun response(mimeType: String, status: Int, reason: String, bytes: ByteArray): WebResourceResponse {
        return WebResourceResponse(mimeType, "utf-8", status, reason, HEADERS, ByteArrayInputStream(bytes))
    }

    private val HEADERS = mapOf(
        "Access-Control-Allow-Origin" to OriginPolicy.LOCAL_ASSET_ORIGIN,
        // APK assets are versioned by the install, so a short cache is enough.
        "Cache-Control" to "max-age=0, must-revalidate",
        "X-Content-Type-Options" to "nosniff",
    )

    /** Reads the bundled 404 page, or an inline message when the bundle lacks it. */
    fun fallbackResponse(assets: AssetManager): WebResourceResponse {
        val bytes = runCatching { assets.open(FALLBACK_PAGE).use { it.readBytes() } }
            .getOrElse { "Bundled page not found.".toByteArray() }
        val mime = if (bytes.isEmpty()) "text/plain" else "text/html"
        return response(mime, 404, "Not Found", bytes)
    }
}
