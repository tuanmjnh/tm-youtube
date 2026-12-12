package com.tmyoutube.companion.playback

import android.content.ComponentName
import android.content.Context
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

class PlaybackController(
    private val context: Context,
    private val onStateChanged: (JSONObject) -> Unit,
) {
    private val appContext = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val router = PlaybackCommandRouter()
    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var controller: MediaController? = null
    private var progressTicker: Job? = null
    private var lastMuted: Boolean = false
    private var lastVolume: Float = 0.9f
    private var lastErrorMessage: String? = null
    private var lastErrorCode: String? = null
    private val queueItems = mutableListOf<ValidatedPlayableItem>()

    private val playerListener = object : Player.Listener {
        override fun onEvents(player: Player, events: Player.Events) {
            if (
                events.containsAny(
                    Player.EVENT_PLAYBACK_STATE_CHANGED,
                    Player.EVENT_IS_PLAYING_CHANGED,
                    Player.EVENT_PLAY_WHEN_READY_CHANGED,
                    Player.EVENT_MEDIA_ITEM_TRANSITION,
                    Player.EVENT_TIMELINE_CHANGED,
                    Player.EVENT_VOLUME_CHANGED,
                )
            ) {
                if (player.playbackState != Player.STATE_IDLE) {
                    lastErrorCode = null
                    lastErrorMessage = null
                }
                emitSnapshot()
                syncProgressTicker(player.isPlaying)
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            lastErrorCode = error.errorCodeName
            lastErrorMessage = error.localizedMessage ?: "Media3 playback error"
            syncProgressTicker(false)
            emitSnapshot()
        }
    }

    suspend fun ensureConnected(): MediaController {
        controller?.let { return it }
        val existingFuture = controllerFuture
        if (existingFuture != null) {
            return existingFuture.await().also { attachController(it) }
        }
        val token = SessionToken(appContext, ComponentName(appContext, PlaybackService::class.java))
        val future = MediaController.Builder(appContext, token).buildAsync()
        controllerFuture = future
        return future.await().also { attachController(it) }
    }

    private fun attachController(mc: MediaController) {
        if (controller !== mc) {
            controller?.removeListener(playerListener)
            controller = mc
            mc.addListener(playerListener)
            syncProgressTicker(mc.isPlaying)
        }
    }

    private fun syncProgressTicker(playing: Boolean) {
        if (playing) {
            if (progressTicker?.isActive == true) return
            progressTicker = scope.launch {
                while (isActive) {
                    delay(1000L)
                    emitSnapshot()
                }
            }
        } else {
            progressTicker?.cancel()
            progressTicker = null
        }
    }

    suspend fun playItem(
        item: ValidatedPlayableItem,
        startAtSeconds: Double,
        generation: Long,
    ): JSONObject {
        if (!router.acceptCommand(generation, advancesGeneration = true)) {
            return currentSnapshotJson()
        }
        val mc = ensureConnected()
        lastErrorCode = null
        lastErrorMessage = null

        val idx = queueItems.indexOfFirst { it.id == item.id }
        val safeStartSec = startAtSeconds.takeIf { it.isFinite() } ?: 0.0
        val startMs = (safeStartSec.coerceAtLeast(0.0) * 1000.0).toLong()
        if (idx >= 0) {
            mc.seekTo(idx, startMs)
        } else {
            queueItems.clear()
            queueItems.add(item)
            mc.setMediaItem(MediaItemMapper.toMediaItem(item), startMs)
        }
        mc.prepare()
        mc.play()
        return currentSnapshotJson().also(onStateChanged)
    }

    suspend fun setQueue(
        items: List<ValidatedPlayableItem>,
        startIndex: Int,
        generation: Long,
    ): JSONObject {
        if (!router.acceptCommand(generation, advancesGeneration = false)) {
            return currentSnapshotJson()
        }
        val mc = ensureConnected()
        queueItems.clear()
        queueItems.addAll(items)
        val mediaItems = items.map(MediaItemMapper::toMediaItem)
        val clampedStart = startIndex.coerceIn(0, (mediaItems.size - 1).coerceAtLeast(0))
        val wasPlaying = mc.isPlaying
        mc.setMediaItems(mediaItems, clampedStart, 0L)
        mc.prepare()
        if (wasPlaying) {
            mc.play()
        }
        return currentSnapshotJson().also(onStateChanged)
    }

    suspend fun pause(generation: Long): JSONObject {
        if (!router.acceptCommand(generation, advancesGeneration = false)) {
            return currentSnapshotJson()
        }
        controller?.pause()
        return currentSnapshotJson().also(onStateChanged)
    }

    suspend fun resume(generation: Long): JSONObject {
        if (!router.acceptCommand(generation, advancesGeneration = false)) {
            return currentSnapshotJson()
        }
        val mc = ensureConnected()
        lastErrorCode = null
        lastErrorMessage = null
        mc.prepare()
        mc.play()
        return currentSnapshotJson().also(onStateChanged)
    }

    suspend fun stop(generation: Long): JSONObject {
        if (!router.acceptCommand(generation, advancesGeneration = true)) {
            return currentSnapshotJson()
        }
        syncProgressTicker(false)
        controller?.stop()
        controller?.clearMediaItems()
        queueItems.clear()
        return currentSnapshotJson().also(onStateChanged)
    }

    suspend fun seekTo(seconds: Double, generation: Long): JSONObject {
        if (!router.acceptCommand(generation, advancesGeneration = false)) {
            return currentSnapshotJson()
        }
        val safeSec = seconds.takeIf { it.isFinite() } ?: 0.0
        val posMs = (safeSec.coerceAtLeast(0.0) * 1000.0).toLong()
        controller?.seekTo(posMs)
        return currentSnapshotJson().also(onStateChanged)
    }

    suspend fun setVolume(volume: Float, muted: Boolean): JSONObject {
        val mc = ensureConnected()
        lastVolume = volume.coerceIn(0f, 1f)
        lastMuted = muted
        mc.volume = if (muted) 0f else lastVolume
        return currentSnapshotJson().also(onStateChanged)
    }

    fun hasActivePlayback(): Boolean {
        val mc = controller ?: return false
        return mc.mediaItemCount > 0 && mc.playbackState != Player.STATE_IDLE
    }

    fun activeTitleSummary(): String? {
        val mc = controller ?: return null
        return mc.currentMediaItem?.mediaMetadata?.title?.toString()
    }

    fun currentSnapshotJson(): JSONObject {
        val mc = controller
        val status = when {
            lastErrorMessage != null -> "error"
            mc == null -> "idle"
            mc.playbackState == Player.STATE_IDLE && mc.mediaItemCount == 0 -> "idle"
            mc.playbackState == Player.STATE_ENDED -> "ended"
            mc.playbackState == Player.STATE_BUFFERING && mc.playWhenReady -> "buffering"
            mc.isPlaying -> "playing"
            mc.mediaItemCount > 0 -> "paused"
            else -> "idle"
        }

        val currentItem = mc?.currentMediaItem
        val durationSec = mc?.duration?.takeIf { it > 0L && it != C.TIME_UNSET }?.div(1000.0) ?: 0.0
        val positionSec = mc?.currentPosition?.coerceAtLeast(0L)?.div(1000.0) ?: 0.0

        val queueArray = JSONArray()
        queueItems.forEach { queueArray.put(it.id) }

        return JSONObject()
            .put("generation", router.currentGeneration())
            .put("status", status)
            .put("activeItemId", currentItem?.mediaId ?: JSONObject.NULL)
            .put("activeTitle", currentItem?.mediaMetadata?.title?.toString() ?: "")
            .put("activeArtist", currentItem?.mediaMetadata?.artist?.toString() ?: "")
            .put("activeArtworkUrl", currentItem?.mediaMetadata?.artworkUri?.toString() ?: "")
            .put("queueIds", queueArray)
            .put("queueIndex", mc?.currentMediaItemIndex ?: -1)
            .put("positionSeconds", positionSec)
            .put("durationSeconds", durationSec)
            .put("volume", lastVolume.toDouble())
            .put("muted", lastMuted)
            .apply {
                if (lastErrorCode != null) put("errorCode", lastErrorCode)
                if (lastErrorMessage != null) put("errorMessage", lastErrorMessage)
            }
    }

    private fun emitSnapshot() {
        onStateChanged(currentSnapshotJson())
    }

    fun release() {
        syncProgressTicker(false)
        controller?.removeListener(playerListener)
        controllerFuture?.let { MediaController.releaseFuture(it) }
        controllerFuture = null
        controller = null
        scope.cancel()
    }
}
