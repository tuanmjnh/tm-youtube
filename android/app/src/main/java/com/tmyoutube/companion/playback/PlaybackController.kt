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

/**
 * Media3 is the single source of truth for native playback: status, active item, position,
 * duration, volume, queue, queue index, repeat and shuffle all come from the live
 * MediaController. The WebView store mirrors these snapshots.
 */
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
    private var lastErrorMessage: String? = null
    private var lastErrorCode: String? = null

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
                    Player.EVENT_REPEAT_MODE_CHANGED,
                    Player.EVENT_SHUFFLE_MODE_ENABLED_CHANGED,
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

    private val controllerListener = object : MediaController.Listener {
        override fun onDisconnected(controller: MediaController) {
            // Drop the dead controller so the next command reconnects instead of hanging.
            if (this@PlaybackController.controller === controller) {
                controller.removeListener(playerListener)
                this@PlaybackController.controller = null
            }
            controllerFuture?.let { MediaController.releaseFuture(it) }
            controllerFuture = null
            syncProgressTicker(false)
            emitSnapshot()
        }
    }

    suspend fun ensureConnected(): MediaController {
        controller?.let { return it }
        val existingFuture = controllerFuture
        if (existingFuture != null) {
            return try {
                existingFuture.await().also { attachController(it) }
            } catch (err: Exception) {
                // Never cache a failed future forever.
                controllerFuture = null
                throw err
            }
        }
        val token = SessionToken(appContext, ComponentName(appContext, PlaybackService::class.java))
        val future = MediaController.Builder(appContext, token)
            .setListener(controllerListener)
            .buildAsync()
        controllerFuture = future
        return try {
            future.await().also { attachController(it) }
        } catch (err: Exception) {
            controllerFuture = null
            throw err
        }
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

        val idx = indexOfMediaId(mc, item.id)
        val safeStartSec = startAtSeconds.takeIf { it.isFinite() } ?: 0.0
        val startMs = (safeStartSec.coerceAtLeast(0.0) * 1000.0).toLong()
        if (idx >= 0) {
            mc.seekTo(idx, startMs)
        } else {
            mc.setMediaItem(MediaItemMapper.toMediaItem(item), startMs)
        }
        mc.prepare()
        mc.play()
        return currentSnapshotJson().also(onStateChanged)
    }

    suspend fun setQueue(
        items: List<ValidatedPlayableItem>,
        startIndex: Int,
        startItemId: String?,
        generation: Long,
    ): JSONObject {
        if (!router.acceptCommand(generation, advancesGeneration = false)) {
            return currentSnapshotJson()
        }
        if (items.isEmpty()) {
            throw SecurityException("PERMISSION_DENIED: No queue item passed native validation.")
        }
        val mc = ensureConnected()
        val mediaItems = items.map(MediaItemMapper::toMediaItem)
        val byId = startItemId?.let { id -> items.indexOfFirst { it.id == id } } ?: -1
        val clampedStart = when {
            byId >= 0 -> byId
            else -> startIndex.coerceIn(0, mediaItems.size - 1)
        }
        val wasPlaying = mc.isPlaying
        mc.setMediaItems(mediaItems, clampedStart, 0L)
        mc.prepare()
        if (wasPlaying) {
            mc.play()
        }
        return currentSnapshotJson().also(onStateChanged)
    }

    suspend fun setPlaybackOptions(
        repeatMode: String?,
        shuffle: Boolean?,
    ): JSONObject {
        val mc = ensureConnected()
        if (repeatMode != null) {
            mc.repeatMode = when (repeatMode) {
                "one" -> Player.REPEAT_MODE_ONE
                "all" -> Player.REPEAT_MODE_ALL
                "off" -> Player.REPEAT_MODE_OFF
                else -> throw IllegalArgumentException("INVALID_PAYLOAD: Unknown repeat mode '$repeatMode'.")
            }
        }
        if (shuffle != null) {
            mc.shuffleModeEnabled = shuffle
        }
        return currentSnapshotJson().also(onStateChanged)
    }

    suspend fun skip(direction: String, generation: Long): JSONObject {
        if (!router.acceptCommand(generation, advancesGeneration = false)) {
            return currentSnapshotJson()
        }
        val mc = ensureConnected()
        when (direction) {
            "next" -> {
                if (mc.hasNextMediaItem()) mc.seekToNextMediaItem()
            }
            "previous" -> {
                // Consistent rule: restart the current track after 3 s, else move back.
                if (mc.currentPosition > PREVIOUS_RESTART_THRESHOLD_MS) {
                    mc.seekTo(0L)
                } else if (mc.hasPreviousMediaItem()) {
                    mc.seekToPreviousMediaItem()
                } else {
                    mc.seekTo(0L)
                }
            }
            else -> throw IllegalArgumentException("INVALID_PAYLOAD: Unknown skip direction '$direction'.")
        }
        return currentSnapshotJson().also(onStateChanged)
    }

    suspend fun pause(generation: Long): JSONObject {
        if (!router.acceptCommand(generation, advancesGeneration = false)) {
            return currentSnapshotJson()
        }
        // Reconnect first: the service may still play after the activity was recreated.
        ensureConnected().pause()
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
        val mc = ensureConnected()
        syncProgressTicker(false)
        mc.stop()
        mc.clearMediaItems()
        return currentSnapshotJson().also(onStateChanged)
    }

    suspend fun seekTo(seconds: Double, generation: Long): JSONObject {
        if (!router.acceptCommand(generation, advancesGeneration = false)) {
            return currentSnapshotJson()
        }
        val safeSec = seconds.takeIf { it.isFinite() } ?: 0.0
        val posMs = (safeSec.coerceAtLeast(0.0) * 1000.0).toLong()
        ensureConnected().seekTo(posMs)
        return currentSnapshotJson().also(onStateChanged)
    }

    suspend fun setVolume(volume: Float, muted: Boolean): JSONObject {
        val mc = ensureConnected()
        val safeVolume = volume.coerceIn(0f, 1f)
        mc.volume = if (muted) 0f else safeVolume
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

        // Queue comes from the controller timeline, so it survives activity recreation.
        val queueArray = JSONArray()
        if (mc != null) {
            for (i in 0 until mc.mediaItemCount) {
                queueArray.put(mc.getMediaItemAt(i).mediaId)
            }
        }

        val repeatMode = when (mc?.repeatMode) {
            Player.REPEAT_MODE_ONE -> "one"
            Player.REPEAT_MODE_ALL -> "all"
            else -> "off"
        }
        val volume = mc?.volume ?: 0.9f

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
            .put("volume", volume.toDouble())
            .put("muted", volume == 0f)
            .put("repeatMode", repeatMode)
            .put("shuffle", mc?.shuffleModeEnabled ?: false)
            .apply {
                if (lastErrorCode != null) put("errorCode", lastErrorCode)
                if (lastErrorMessage != null) put("errorMessage", lastErrorMessage)
            }
    }

    private fun indexOfMediaId(mc: MediaController, mediaId: String): Int {
        for (i in 0 until mc.mediaItemCount) {
            if (mc.getMediaItemAt(i).mediaId == mediaId) return i
        }
        return -1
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

    companion object {
        private const val PREVIOUS_RESTART_THRESHOLD_MS = 3_000L
    }
}
