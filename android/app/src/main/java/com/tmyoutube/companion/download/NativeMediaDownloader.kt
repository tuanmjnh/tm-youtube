package com.tmyoutube.companion.download

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.annotation.RequiresApi
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL

/** A download failure the web layer can translate into a user-facing message. */
class NativeDownloadException(
    val code: String,
    val httpStatus: Int = 0,
    message: String,
) : Exception(message)

/**
 * Fetches one public media file with the app's own network stack and saves it to
 * the device Downloads folder. The WebView cannot read cross-origin media bytes,
 * so the shell performs the transfer instead.
 *
 * Only https hosts are accepted, and YouTube hosts are refused: their media needs
 * the extractor path, not a plain byte copy.
 */
class NativeMediaDownloader(private val context: Context) {

    data class Probe(
        val status: Int,
        val contentType: String?,
        val contentLength: Long?,
        val acceptRanges: Boolean,
    )

    data class SavedFile(val path: String, val sizeBytes: Long)

    private val blockedHosts = listOf(
        "youtube.com",
        "youtu.be",
        "googlevideo.com",
        "youtube-nocookie.com",
    )

    fun probe(rawUrl: String): Probe {
        val connection = openConnection(rawUrl, "HEAD")
        try {
            val status = connection.responseCode
            if (status !in 200..399) {
                throw NativeDownloadException("HTTP_ERROR", status, "HTTP $status")
            }
            return Probe(
                status = status,
                contentType = connection.contentType?.substringBefore(';')?.trim(),
                contentLength = connection.contentLengthLong.takeIf { it > 0 },
                acceptRanges = connection.getHeaderField("Accept-Ranges")?.contains("bytes", true) == true,
            )
        } catch (err: NativeDownloadException) {
            throw err
        } catch (err: Exception) {
            throw NativeDownloadException("NETWORK", 0, err.message ?: "Network error")
        } finally {
            connection.disconnect()
        }
    }

    fun download(
        rawUrl: String,
        requestedName: String,
        onProgress: (received: Long, total: Long?) -> Unit,
    ): SavedFile {
        val connection = openConnection(rawUrl, "GET")
        try {
            val status = connection.responseCode
            if (status !in 200..299) {
                throw NativeDownloadException("HTTP_ERROR", status, "HTTP $status")
            }
            val total = connection.contentLengthLong.takeIf { it > 0 }
            val displayName = sanitizeFileName(requestedName)
            val mime = connection.contentType?.substringBefore(';')?.trim()?.takeIf { it.isNotEmpty() }

            connection.inputStream.use { input ->
                return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    writeToMediaStore(input, displayName, mime, total, onProgress)
                } else {
                    writeToAppDownloads(input, displayName, total, onProgress)
                }
            }
        } catch (err: NativeDownloadException) {
            throw err
        } catch (err: Exception) {
            throw NativeDownloadException("NETWORK", 0, err.message ?: "Download failed")
        } finally {
            connection.disconnect()
        }
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun writeToMediaStore(
        input: InputStream,
        displayName: String,
        mime: String?,
        total: Long?,
        onProgress: (Long, Long?) -> Unit,
    ): SavedFile {
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, displayName)
            if (mime != null) put(MediaStore.Downloads.MIME_TYPE, mime)
            put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: throw NativeDownloadException("STORAGE", 0, "Cannot create a file in Downloads")
        try {
            var written = 0L
            resolver.openOutputStream(uri)?.use { output ->
                written = copyStream(input, output, total, onProgress)
            } ?: throw NativeDownloadException("STORAGE", 0, "Cannot open the target file")
            val done = ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }
            resolver.update(uri, done, null, null)
            return SavedFile("${Environment.DIRECTORY_DOWNLOADS}/$displayName", written)
        } catch (err: Exception) {
            resolver.delete(uri, null, null)
            throw err
        }
    }

    /** API 26-28 fallback: the app's own Downloads folder needs no storage permission. */
    private fun writeToAppDownloads(
        input: InputStream,
        displayName: String,
        total: Long?,
        onProgress: (Long, Long?) -> Unit,
    ): SavedFile {
        val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
            ?: throw NativeDownloadException("STORAGE", 0, "Downloads folder is unavailable")
        if (!dir.exists() && !dir.mkdirs()) {
            throw NativeDownloadException("STORAGE", 0, "Cannot create the Downloads folder")
        }
        val target = java.io.File(dir, displayName)
        var written = 0L
        target.outputStream().use { output ->
            written = copyStream(input, output, total, onProgress)
        }
        return SavedFile(target.absolutePath, written)
    }

    private fun copyStream(
        input: InputStream,
        output: OutputStream,
        total: Long?,
        onProgress: (Long, Long?) -> Unit,
    ): Long {
        val buffer = ByteArray(64 * 1024)
        var written = 0L
        var lastReport = 0L
        while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            output.write(buffer, 0, read)
            written += read
            val now = System.currentTimeMillis()
            if (now - lastReport >= 250) {
                lastReport = now
                onProgress(written, total)
            }
        }
        output.flush()
        onProgress(written, total)
        return written
    }

    private fun openConnection(rawUrl: String, method: String): HttpURLConnection {
        val parsed = runCatching { URL(rawUrl.trim()) }.getOrElse {
            throw NativeDownloadException("INVALID_URL", 0, "Invalid URL")
        }
        if (!parsed.protocol.equals("https", ignoreCase = true)) {
            throw NativeDownloadException("NEEDS_HTTPS", 0, "Only https URLs are supported")
        }
        val host = parsed.host.lowercase()
        if (blockedHosts.any { host == it || host.endsWith(".$it") }) {
            throw NativeDownloadException(
                "POLICY_BLOCKED",
                0,
                "YouTube links need the extractor path, not a direct byte copy",
            )
        }
        val connection = parsed.openConnection() as? HttpURLConnection
            ?: throw NativeDownloadException("INVALID_URL", 0, "Unsupported URL")
        connection.requestMethod = method
        connection.instanceFollowRedirects = true
        connection.connectTimeout = 15_000
        connection.readTimeout = 30_000
        connection.setRequestProperty("User-Agent", "TMYoutubeCompanion/1.0 (Android)")
        return connection
    }

    private fun sanitizeFileName(raw: String): String {
        val base = raw.substringAfterLast('/').trim().ifEmpty { "media-${System.currentTimeMillis()}" }
        val cleaned = base
            .replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_")
            .trim('.', ' ')
            .take(120)
        return cleaned.ifEmpty { "media-${System.currentTimeMillis()}" }
    }
}
