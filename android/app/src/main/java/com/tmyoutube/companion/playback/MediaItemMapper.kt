package com.tmyoutube.companion.playback

import android.net.Uri
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import org.json.JSONObject
import java.util.Locale

data class ValidatedPlayableItem(
    val id: String,
    val title: String,
    val artist: String?,
    val artworkUrl: String?,
    val uri: String,
    val mimeType: String?,
    val durationSeconds: Double?,
    val sourceCategory: String,
)

object MediaItemMapper {
    private val ALLOWED_CATEGORIES = setOf("podcast", "licensed-stream", "publisher-provided")

    fun validateJsonItem(raw: JSONObject): Result<ValidatedPlayableItem> {
        val id = raw.optString("id", "").trim()
        val title = raw.optString("title", "").trim()
        val uri = raw.optString("uri", "").trim()
        val sourceCategory = raw.optString("sourceCategory", "").trim()
        val allowedNative = raw.optBoolean("allowedNativePlayback", false)
        val allowedBg = raw.optBoolean("allowedBackgroundPlayback", false)

        if (id.isEmpty() || title.isEmpty()) {
            return Result.failure(IllegalArgumentException("INVALID_PAYLOAD: Missing media id or title."))
        }
        if (sourceCategory == "youtube-official" || sourceCategory == "local" || sourceCategory !in ALLOWED_CATEGORIES) {
            return Result.failure(SecurityException("PERMISSION_DENIED: Source category '$sourceCategory' is blocked from native Media3 playback."))
        }
        if (!allowedNative || !allowedBg) {
            return Result.failure(SecurityException("PERMISSION_DENIED: Playback item lacks native background authorization."))
        }
        if (!isHttpsUri(uri)) {
            return Result.failure(SecurityException("PERMISSION_DENIED: Only HTTPS remote media streams are permitted on Media3."))
        }

        val rawArtwork = raw.optString("artworkUrl", "").trim().takeIf { isHttpsUri(it) }
        val artist = raw.optString("artist", "").trim().takeIf { it.isNotEmpty() }
        val mimeType = raw.optString("mimeType", "").trim().takeIf { it.isNotEmpty() }
        val duration = if (raw.has("durationSeconds") && !raw.isNull("durationSeconds")) {
            raw.optDouble("durationSeconds", 0.0).takeIf { it > 0.0 && it.isFinite() }
        } else {
            null
        }

        return Result.success(
            ValidatedPlayableItem(
                id = id,
                title = title,
                artist = artist,
                artworkUrl = rawArtwork,
                uri = uri,
                mimeType = mimeType,
                durationSeconds = duration,
                sourceCategory = sourceCategory,
            )
        )
    }

    fun toMediaItem(item: ValidatedPlayableItem): MediaItem {
        val metadataBuilder = MediaMetadata.Builder()
            .setTitle(item.title)
        if (!item.artist.isNullOrBlank()) {
            metadataBuilder.setArtist(item.artist)
        }
        if (!item.artworkUrl.isNullOrBlank()) {
            metadataBuilder.setArtworkUri(Uri.parse(item.artworkUrl))
        }

        val builder = MediaItem.Builder()
            .setMediaId(item.id)
            .setUri(Uri.parse(item.uri))
            .setMediaMetadata(metadataBuilder.build())

        val lowerUri = item.uri.lowercase(Locale.US)
        if (lowerUri.contains(".m3u8")) {
            builder.setMimeType(MimeTypes.APPLICATION_M3U8)
        } else if (!item.mimeType.isNullOrBlank()) {
            builder.setMimeType(item.mimeType)
        }

        return builder.build()
    }

    fun isHttpsUri(rawUrl: String): Boolean {
        if (rawUrl.isBlank()) return false
        val uri = runCatching { java.net.URI(rawUrl.trim()) }.getOrNull() ?: return false
        return uri.scheme?.lowercase(Locale.US) == "https" && !uri.host.isNullOrBlank()
    }
}
