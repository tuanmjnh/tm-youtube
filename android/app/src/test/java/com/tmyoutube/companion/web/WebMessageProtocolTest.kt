package com.tmyoutube.companion.web

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class WebMessageProtocolTest {

    @Test
    fun `parses valid version 1 request and redacts sensitive fields for logging`() {
        val raw = JSONObject()
            .put("protocolVersion", 1)
            .put("requestId", "req-1")
            .put("type", "GET_PLATFORM_CAPABILITIES")
            .put("payload", JSONObject().put("token", "secret-val").put("provider", "youtube"))
            .toString()

        val parsed = WebMessageProtocol.parseRequest(raw)
        assertTrue(parsed.isSuccess)
        assertEquals("req-1", parsed.getOrThrow().requestId)

        val redacted = WebMessageProtocol.redactJsonForLog(parsed.getOrThrow().payload)
        assertEquals("[REDACTED]", redacted.getString("token"))
        assertEquals("youtube", redacted.getString("provider"))
    }

    @Test
    fun `rejects unsupported protocol version and empty requestId`() {
        val badVersion = """{"protocolVersion":2,"requestId":"r1","type":"PING","payload":{}}"""
        assertTrue(WebMessageProtocol.parseRequest(badVersion).isFailure)

        val emptyId = """{"protocolVersion":1,"requestId":"","type":"PING","payload":{}}"""
        assertTrue(WebMessageProtocol.parseRequest(emptyId).isFailure)
    }
}
