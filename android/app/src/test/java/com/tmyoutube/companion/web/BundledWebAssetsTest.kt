package com.tmyoutube.companion.web

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BundledWebAssetsTest {

    @Test
    fun `maps static export folders to index html`() {
        assertEquals("www/index.html", BundledWebAssets.resolveAssetPath("/"))
        assertEquals("www/index.html", BundledWebAssets.resolveAssetPath(""))
        assertEquals("www/downloads/index.html", BundledWebAssets.resolveAssetPath("/downloads/"))
        assertEquals("www/downloads/index.html", BundledWebAssets.resolveAssetPath("/downloads"))
        assertEquals("www/settings/providers/index.html", BundledWebAssets.resolveAssetPath("/settings/providers/"))
    }

    @Test
    fun `keeps file requests untouched`() {
        assertEquals("www/_next/static/chunks/app.js", BundledWebAssets.resolveAssetPath("/_next/static/chunks/app.js"))
        assertEquals("www/icons/pwa-192x192.png", BundledWebAssets.resolveAssetPath("/icons/pwa-192x192.png"))
    }

    @Test
    fun `returns mime types the webview needs`() {
        assertEquals("text/html", BundledWebAssets.mimeTypeFor("www/index.html"))
        assertEquals("text/javascript", BundledWebAssets.mimeTypeFor("www/_next/static/app.js"))
        assertEquals("application/wasm", BundledWebAssets.mimeTypeFor("www/vendor/engine.wasm"))
        assertEquals("application/json", BundledWebAssets.mimeTypeFor("www/manifest.webmanifest"))
        assertEquals("font/woff2", BundledWebAssets.mimeTypeFor("www/fonts/dm-sans.woff2"))
    }
}

class OriginPolicyBundledModeTest {

    @Test
    fun `bundled mode trusts only the asset loader origin`() {
        val policy = OriginPolicy(
            primaryOriginRaw = "https://tm-youtube.vercel.app",
            allowedOriginsCsv = "https://tm-youtube.vercel.app",
            bundledLocal = true,
        )

        assertEquals(OriginPolicy.LOCAL_ASSET_ORIGIN, policy.primaryOrigin)
        assertTrue(policy.isTrustedOrigin("https://appassets.androidplatform.net/downloads/"))
        assertEquals(false, policy.isTrustedOrigin("https://tm-youtube.vercel.app"))
        assertEquals(
            NavigationDecision.ALLOW_IN_WEBVIEW,
            policy.decideNavigation("https://appassets.androidplatform.net/settings/"),
        )
        assertEquals(
            NavigationDecision.OPEN_EXTERNAL_BROWSER,
            policy.decideNavigation("https://tm-youtube.vercel.app/downloads"),
        )
        assertEquals(NavigationDecision.BLOCK, policy.decideNavigation("file:///android_asset/www/index.html"))
    }
}
