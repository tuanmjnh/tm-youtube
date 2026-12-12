package com.tmyoutube.companion.web

import org.json.JSONArray
import org.json.JSONObject

object WebMessageProtocol {
    const val PROTOCOL_VERSION: Int = 1
    const val JS_OBJECT_NAME: String = "tmYoutubeAndroidBridge"
    /** Web -> native requests stay small; a cookie jar is never sent this way. */
    const val MAX_MESSAGE_CHARS: Int = 256 * 1024

    /** Native -> web messages may carry one released jar, so the cap is larger. */
    const val MAX_INBOUND_CHARS: Int = 4 * 1024 * 1024

    private val REDACTED_KEYS = setOf(
        "cookie",
        "cookies",
        "cookiejar",
        "token",
        "accesstoken",
        "authorization",
        "secret",
        "password",
        "rawtext",
    )

    data class IncomingRequest(
        val protocolVersion: Int,
        val requestId: String,
        val type: String,
        val payload: JSONObject,
    )

    enum class ErrorCode {
        UNSUPPORTED,
        NOT_READY,
        INVALID_ORIGIN,
        INVALID_PAYLOAD,
        PERMISSION_DENIED,
        NOT_CONFIGURED,
        CREDENTIAL_LOCKED,
        NEEDS_REIMPORT,
        TIMEOUT,
    }

    fun parseRequest(rawJson: String): Result<IncomingRequest> {
        if (rawJson.isBlank() || rawJson.length > MAX_MESSAGE_CHARS) {
            return Result.failure(IllegalArgumentException("INVALID_PAYLOAD: Empty or oversized bridge message."))
        }
        val json = runCatching { JSONObject(rawJson) }.getOrElse {
            return Result.failure(IllegalArgumentException("INVALID_PAYLOAD: Malformed JSON."))
        }
        val version = json.optInt("protocolVersion", -1)
        if (version != PROTOCOL_VERSION) {
            return Result.failure(IllegalArgumentException("INVALID_PAYLOAD: Unsupported protocolVersion=$version."))
        }
        val requestId = json.optString("requestId", "").trim()
        val type = json.optString("type", "").trim()
        if (requestId.isEmpty() || type.isEmpty()) {
            return Result.failure(IllegalArgumentException("INVALID_PAYLOAD: Missing requestId or type."))
        }
        val payload = json.optJSONObject("payload") ?: JSONObject()
        return Result.success(IncomingRequest(version, requestId, type, payload))
    }

    fun buildSuccessResponse(requestId: String, payload: JSONObject = JSONObject()): String {
        return JSONObject()
            .put("protocolVersion", PROTOCOL_VERSION)
            .put("requestId", requestId)
            .put("ok", true)
            .put("payload", payload)
            .toString()
    }

    fun buildErrorResponse(
        requestId: String,
        code: ErrorCode,
        message: String,
    ): String {
        return JSONObject()
            .put("protocolVersion", PROTOCOL_VERSION)
            .put("requestId", requestId)
            .put("ok", false)
            .put("errorCode", code.name)
            .put("errorMessage", message)
            .toString()
    }

    fun buildEventEnvelope(eventName: String, payload: JSONObject): String {
        return JSONObject()
            .put("protocolVersion", PROTOCOL_VERSION)
            .put("event", eventName)
            .put("payload", payload)
            .toString()
    }

    fun redactJsonForLog(json: JSONObject): JSONObject {
        val copy = JSONObject()
        val keys = json.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            val normalized = key.lowercase().replace("_", "").replace("-", "")
            if (normalized in REDACTED_KEYS) {
                copy.put(key, "[REDACTED]")
            } else {
                val value = json.opt(key)
                when (value) {
                    is JSONObject -> copy.put(key, redactJsonForLog(value))
                    is JSONArray -> copy.put(key, "[ARRAY:${value.length()}]")
                    else -> copy.put(key, value)
                }
            }
        }
        return copy
    }
}
