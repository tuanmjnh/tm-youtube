package com.tmyoutube.companion.web

import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import androidx.fragment.app.FragmentActivity
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.tmyoutube.companion.BuildConfig
import com.tmyoutube.companion.download.NativeDownloadException
import com.tmyoutube.companion.download.NativeMediaDownloader
import com.tmyoutube.companion.playback.MediaItemMapper
import com.tmyoutube.companion.playback.PlaybackController
import com.tmyoutube.companion.playback.ValidatedPlayableItem
import com.tmyoutube.companion.security.LocalCookieVault
import com.tmyoutube.companion.security.VaultStatusSnapshot
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

class WebNativeMessageBridge(
    private val originPolicy: OriginPolicy,
    private val playbackController: PlaybackController,
    private val localCookieVault: LocalCookieVault,
    private val nativeMediaDownloader: NativeMediaDownloader,
    private val activityProvider: () -> FragmentActivity?,
    private val onRequestSafImport: (providerScope: List<String>, onResult: (Result<VaultStatusSnapshot>) -> Unit) -> Unit,
    private val onRequestOpenNativeSettings: () -> Unit,
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var activeReplyProxy: JavaScriptReplyProxy? = null

    fun attachTo(webView: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            return
        }
        WebViewCompat.addWebMessageListener(
            webView,
            WebMessageProtocol.JS_OBJECT_NAME,
            originPolicy.allowedOrigins,
        ) { _, message, sourceOrigin, isMainFrame, replyProxy ->
            handleIncomingWebMessage(message, sourceOrigin, isMainFrame, replyProxy)
        }
    }

    private fun handleIncomingWebMessage(
        message: WebMessageCompat,
        sourceOrigin: Uri,
        isMainFrame: Boolean,
        replyProxy: JavaScriptReplyProxy,
    ) {
        val originStr = sourceOrigin.toString()
        if (!isMainFrame || !originPolicy.isTrustedOrigin(originStr)) {
            return
        }
        activeReplyProxy = replyProxy

        val rawData = message.data ?: return
        val parsed = WebMessageProtocol.parseRequest(rawData).getOrElse { err ->
            val fallbackId = runCatching { JSONObject(rawData).optString("requestId", "") }.getOrDefault("")
            if (fallbackId.isNotEmpty()) {
                postReply(
                    replyProxy,
                    WebMessageProtocol.buildErrorResponse(
                        fallbackId,
                        WebMessageProtocol.ErrorCode.INVALID_PAYLOAD,
                        err.message ?: "Invalid request envelope",
                    )
                )
            }
            return
        }

        scope.launch {
            routeRequest(parsed, replyProxy)
        }
    }

    private suspend fun routeRequest(
        request: WebMessageProtocol.IncomingRequest,
        replyProxy: JavaScriptReplyProxy,
    ) {
        val payload = request.payload
        try {
            when (request.type) {
                "GET_PLATFORM_CAPABILITIES" -> {
                    val caps = JSONObject()
                        .put("platform", "android-native")
                        .put("nativePlayback", true)
                        .put("nativeCredentialVault", true)
                        // States the mechanism, not that credentials are loaded right now.
                        .put("nativeCredentialUse", "one-shot-js-memory")
                        .put("mediaSession", true)
                        .put("backgroundAudio", true)
                        .put("protocolVersion", WebMessageProtocol.PROTOCOL_VERSION)
                        .put("appVersion", BuildConfig.VERSION_NAME)
                        .put("packageName", BuildConfig.APPLICATION_ID)
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, caps))
                }

                "PLAY_AUTHORIZED_MEDIA" -> {
                    val rawItem = payload.optJSONObject("item")
                        ?: throw IllegalArgumentException("INVALID_PAYLOAD: Missing item.")
                    val validated = MediaItemMapper.validateJsonItem(rawItem).getOrThrow()
                    val startAt = payload.optDouble("startAtSeconds", 0.0)
                    val generation = payload.optLong("generation", 1L)
                    val snap = playbackController.playItem(validated, startAt, generation)
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap))
                }

                "SET_NATIVE_QUEUE" -> {
                    val itemsArray = payload.optJSONArray("items") ?: JSONArray()
                    val validatedList = mutableListOf<ValidatedPlayableItem>()
                    for (i in 0 until itemsArray.length()) {
                        val obj = itemsArray.optJSONObject(i) ?: continue
                        MediaItemMapper.validateJsonItem(obj).getOrNull()?.let { validatedList.add(it) }
                    }
                    val startIndex = payload.optInt("startIndex", 0)
                    val startItemId = payload.optString("startItemId", "").trim().takeIf { it.isNotEmpty() }
                    if (startItemId != null && validatedList.none { it.id == startItemId }) {
                        throw SecurityException("PERMISSION_DENIED: The start item failed native validation.")
                    }
                    val generation = payload.optLong("generation", 1L)
                    val snap = playbackController.setQueue(validatedList, startIndex, startItemId, generation)
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap))
                }

                "SET_NATIVE_PLAYBACK_OPTIONS" -> {
                    val repeatMode = payload.optString("repeatMode", "").trim().takeIf { it.isNotEmpty() }
                    val shuffle = if (payload.has("shuffle")) payload.optBoolean("shuffle") else null
                    val snap = playbackController.setPlaybackOptions(repeatMode, shuffle)
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap))
                }

                "SKIP_NATIVE_PLAYBACK" -> {
                    val direction = payload.optString("direction", "").trim()
                    val generation = payload.optLong("generation", 0L)
                    val snap = playbackController.skip(direction, generation)
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap))
                }

                "PAUSE_NATIVE_PLAYBACK" -> {
                    val generation = payload.optLong("generation", 0L)
                    val snap = playbackController.pause(generation)
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap))
                }

                "RESUME_NATIVE_PLAYBACK" -> {
                    val generation = payload.optLong("generation", 0L)
                    val snap = playbackController.resume(generation)
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap))
                }

                "STOP_NATIVE_PLAYBACK" -> {
                    val generation = payload.optLong("generation", 0L)
                    val snap = playbackController.stop(generation)
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap))
                }

                "SEEK_NATIVE_PLAYBACK" -> {
                    val seconds = payload.optDouble("seconds", 0.0)
                    val generation = payload.optLong("generation", 0L)
                    val snap = playbackController.seekTo(seconds, generation)
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap))
                }

                "SET_NATIVE_VOLUME" -> {
                    val volume = payload.optDouble("volume", 0.9).toFloat()
                    val muted = payload.optBoolean("muted", false)
                    val snap = playbackController.setVolume(volume, muted)
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap))
                }

                "GET_NATIVE_PLAYBACK_STATE" -> {
                    playbackController.ensureConnected()
                    val snap = playbackController.currentSnapshotJson()
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap))
                }

                "RELEASE_LOCAL_CREDENTIAL_FOR_ENGINE" -> {
                    val released = localCookieVault.releaseForEngine()
                    released.fold(
                        onSuccess = { jar ->
                            val payloadOut = JSONObject()
                                .put("jar", jar)
                                .put("revision", localCookieVault.status.value.revision)
                            postReply(
                                replyProxy,
                                WebMessageProtocol.buildSuccessResponse(request.requestId, payloadOut)
                            )
                        },
                        onFailure = { err ->
                            val message = err.message ?: "CREDENTIAL_LOCKED"
                            val code = when {
                                message.startsWith("NOT_CONFIGURED") -> WebMessageProtocol.ErrorCode.NOT_CONFIGURED
                                message.startsWith("NEEDS_REIMPORT") -> WebMessageProtocol.ErrorCode.NEEDS_REIMPORT
                                message.startsWith("INVALID_PAYLOAD") -> WebMessageProtocol.ErrorCode.INVALID_PAYLOAD
                                else -> WebMessageProtocol.ErrorCode.CREDENTIAL_LOCKED
                            }
                            postReply(
                                replyProxy,
                                WebMessageProtocol.buildErrorResponse(request.requestId, code, message)
                            )
                        }
                    )
                }

                "GET_LOCAL_CREDENTIAL_STATUS" -> {
                    val status = localCookieVault.initialize()
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, status.toJson()))
                }

                "IMPORT_LOCAL_CREDENTIAL" -> {
                    val scopeArr = payload.optJSONArray("providerScope")
                    val scopes = buildList {
                        if (scopeArr != null) {
                            for (i in 0 until scopeArr.length()) {
                                scopeArr.optString(i, "").trim().takeIf { it.isNotEmpty() }?.let(::add)
                            }
                        }
                    }.ifEmpty { listOf("youtube.com") }

                    onRequestSafImport(scopes) { result ->
                        result.fold(
                            onSuccess = { snap ->
                                postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap.toJson()))
                            },
                            onFailure = { err ->
                                postReply(
                                    replyProxy,
                                    WebMessageProtocol.buildErrorResponse(
                                        request.requestId,
                                        WebMessageProtocol.ErrorCode.INVALID_PAYLOAD,
                                        err.message ?: "Credential import canceled or failed.",
                                    )
                                )
                            }
                        )
                    }
                }

                "UNLOCK_LOCAL_CREDENTIAL" -> {
                    val result = localCookieVault.unlock(activityProvider())
                    result.fold(
                        onSuccess = { snap ->
                            postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap.toJson()))
                        },
                        onFailure = { err ->
                            val message = err.message ?: ""
                            val code = when {
                                message.startsWith("NEEDS_REIMPORT") -> WebMessageProtocol.ErrorCode.NEEDS_REIMPORT
                                message.startsWith("NOT_CONFIGURED") -> WebMessageProtocol.ErrorCode.NOT_CONFIGURED
                                err is SecurityException -> WebMessageProtocol.ErrorCode.PERMISSION_DENIED
                                else -> WebMessageProtocol.ErrorCode.NOT_READY
                            }
                            postReply(
                                replyProxy,
                                WebMessageProtocol.buildErrorResponse(
                                    request.requestId,
                                    code,
                                    err.message ?: "Unable to unlock local credential vault.",
                                )
                            )
                        }
                    )
                }

                "LOCK_LOCAL_CREDENTIAL" -> {
                    val snap = localCookieVault.lock()
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap.toJson()))
                }

                "SET_LOCAL_CREDENTIAL_OPTIONS" -> {
                    val remember = if (payload.has("rememberOnDevice")) payload.optBoolean("rememberOnDevice") else null
                    val biometric = if (payload.has("biometricEnabled")) payload.optBoolean("biometricEnabled") else null
                    val snap = localCookieVault.setOptions(remember, biometric)
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap.toJson()))
                }

                "DELETE_LOCAL_CREDENTIAL" -> {
                    val snap = localCookieVault.deleteVault()
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, snap.toJson()))
                }

                "OPEN_NATIVE_SETTINGS" -> {
                    onRequestOpenNativeSettings()
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId))
                }

                "PROBE_MEDIA_URL" -> {
                    val url = payload.optString("url", "").trim()
                    if (url.isEmpty()) throw IllegalArgumentException("INVALID_PAYLOAD: Missing url.")
                    // Network work never runs on the main thread.
                    val probe = withContext(Dispatchers.IO) { nativeMediaDownloader.probe(url) }
                    val out = JSONObject()
                        .put("status", probe.status)
                        .put("contentType", probe.contentType ?: JSONObject.NULL)
                        .put("contentLength", probe.contentLength ?: JSONObject.NULL)
                        .put("acceptRanges", probe.acceptRanges)
                    postReply(replyProxy, WebMessageProtocol.buildSuccessResponse(request.requestId, out))
                }

                "DOWNLOAD_MEDIA_URL" -> {
                    val url = payload.optString("url", "").trim()
                    val fileName = payload.optString("fileName", "").trim()
                    val jobId = payload.optString("jobId", "").trim()
                    if (url.isEmpty() || jobId.isEmpty()) {
                        throw IllegalArgumentException("INVALID_PAYLOAD: Missing url or jobId.")
                    }
                    // The reply confirms the start; progress arrives as bridge events.
                    postReply(
                        replyProxy,
                        WebMessageProtocol.buildSuccessResponse(
                            request.requestId,
                            JSONObject().put("accepted", true)
                        )
                    )
                    scope.launch(Dispatchers.IO) {
                        try {
                            val saved = nativeMediaDownloader.download(url, fileName) { received, total ->
                                emitDownloadEvent(
                                    JSONObject()
                                        .put("jobId", jobId)
                                        .put("status", "downloading")
                                        .put("bytesDownloaded", received)
                                        .put("totalBytes", total ?: JSONObject.NULL)
                                )
                            }
                            emitDownloadEvent(
                                JSONObject()
                                    .put("jobId", jobId)
                                    .put("status", "completed")
                                    .put("bytesDownloaded", saved.sizeBytes)
                                    .put("savedPath", saved.path)
                            )
                        } catch (err: NativeDownloadException) {
                            emitDownloadEvent(
                                JSONObject()
                                    .put("jobId", jobId)
                                    .put("status", "failed")
                                    .put("errorCode", err.code)
                                    .put("httpStatus", err.httpStatus)
                                    .put(
                                        "errorMessage",
                                        com.tmyoutube.companion.download.NativeDownloadUrlPolicy.redactErrorMessage(
                                            err.message ?: ""
                                        ),
                                    )
                            )
                        } catch (err: Exception) {
                            emitDownloadEvent(
                                JSONObject()
                                    .put("jobId", jobId)
                                    .put("status", "failed")
                                    .put("errorCode", "NETWORK")
                                    .put(
                                        "errorMessage",
                                        com.tmyoutube.companion.download.NativeDownloadUrlPolicy.redactErrorMessage(
                                            err.message ?: ""
                                        ),
                                    )
                            )
                        }
                    }
                }

                else -> {
                    postReply(
                        replyProxy,
                        WebMessageProtocol.buildErrorResponse(
                            request.requestId,
                            WebMessageProtocol.ErrorCode.UNSUPPORTED,
                            "Unsupported request type: ${request.type}",
                        )
                    )
                }
            }
        } catch (err: SecurityException) {
            postReply(
                replyProxy,
                WebMessageProtocol.buildErrorResponse(
                    request.requestId,
                    WebMessageProtocol.ErrorCode.PERMISSION_DENIED,
                    err.message ?: "Permission denied.",
                )
            )
        } catch (err: Exception) {
            postReply(
                replyProxy,
                WebMessageProtocol.buildErrorResponse(
                    request.requestId,
                    WebMessageProtocol.ErrorCode.INVALID_PAYLOAD,
                    err.message ?: "Invalid native bridge request.",
                )
            )
        }
    }

    fun emitPlaybackState(snapshot: JSONObject) {
        val proxy = activeReplyProxy ?: return
        postReply(proxy, WebMessageProtocol.buildEventEnvelope("NATIVE_PLAYBACK_STATE", snapshot))
    }

    fun emitDownloadEvent(payload: JSONObject) {
        val proxy = activeReplyProxy ?: return
        postReply(proxy, WebMessageProtocol.buildEventEnvelope("NATIVE_DOWNLOAD_PROGRESS", payload))
    }

    fun emitVaultStatus(snapshot: VaultStatusSnapshot) {
        val proxy = activeReplyProxy ?: return
        postReply(proxy, WebMessageProtocol.buildEventEnvelope("NATIVE_VAULT_STATUS_CHANGED", snapshot.toJson()))
    }

    private fun postReply(proxy: JavaScriptReplyProxy, serializedJson: String) {
        mainHandler.post {
            runCatching {
                if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                    proxy.postMessage(serializedJson)
                }
            }
        }
    }

    fun release() {
        activeReplyProxy = null
        scope.cancel()
    }
}
