package com.tmyoutube.companion.security

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NetscapeCookieParserTest {

    @Test
    fun `keeps valid YouTube domains while dropping expired and unrelated entries`() {
        val now = 1_800_000_000L
        val future = now + 3600L
        val past = now - 3600L

        val raw = """
            # Netscape HTTP Cookie File
            .youtube.com	TRUE	/	TRUE	$future	SAPISID	abc123
            #HttpOnly_.google.com	TRUE	/	TRUE	$future	SID	xyz999
            .youtube.com	TRUE	/	TRUE	$past	EXPIRED	old
            .unrelated-site.org	TRUE	/	FALSE	$future	TRACK	nope
        """.trimIndent()

        val parsed = NetscapeCookieParser.parseAndFilter(raw, listOf("youtube.com"), now)
        assertTrue(parsed.isSuccess)
        val jar = parsed.getOrThrow()
        assertEquals(2, jar.importedRowCount)
        assertEquals(2, jar.relevantDomainCount)
        assertTrue(jar.filteredNetscapeText.contains("SAPISID"))
        assertTrue(jar.filteredNetscapeText.contains("#HttpOnly_.google.com"))
        assertFalse(jar.filteredNetscapeText.contains("EXPIRED"))
        assertFalse(jar.filteredNetscapeText.contains("unrelated-site.org"))
    }
}
