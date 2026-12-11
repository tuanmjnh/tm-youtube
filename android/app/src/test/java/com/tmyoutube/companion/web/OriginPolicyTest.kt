package com.tmyoutube.companion.web

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OriginPolicyTest {

    @Test
    fun `allows configured https origin and opens third-party https externally`() {
        val policy = OriginPolicy(
            primaryOriginRaw = "https://tm-youtube.vercel.app",
            allowedOriginsCsv = "https://tm-youtube.vercel.app,https://preview.tm-youtube.vercel.app",
        )

        assertTrue(policy.isTrustedOrigin("https://tm-youtube.vercel.app/downloads"))
        assertTrue(policy.isTrustedOrigin("https://preview.tm-youtube.vercel.app"))
        assertFalse(policy.isTrustedOrigin("https://youtube.com"))
        assertFalse(policy.isTrustedOrigin("http://tm-youtube.vercel.app"))

        assertEquals(
            NavigationDecision.ALLOW_IN_WEBVIEW,
            policy.decideNavigation("https://tm-youtube.vercel.app/settings/providers"),
        )
        assertEquals(
            NavigationDecision.OPEN_EXTERNAL_BROWSER,
            policy.decideNavigation("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
        )
        assertEquals(
            NavigationDecision.BLOCK,
            policy.decideNavigation("javascript:alert(1)"),
        )
        assertEquals(
            NavigationDecision.BLOCK,
            policy.decideNavigation("file:///etc/passwd"),
        )
        assertEquals(
            NavigationDecision.BLOCK,
            policy.decideNavigation("http://insecure.example.com"),
        )
    }
}
