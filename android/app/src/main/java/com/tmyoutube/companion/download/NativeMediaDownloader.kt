package com.tmyoutube.companion.download

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.provider.MediaStore
import androidx.annotation.RequiresApi
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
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
 * Only https hosts are accepted, redirects are followed manually with full host/IP
 * validation on every hop, and YouTube hosts are refused.
 */
class NativeMediaDownloader(private val context: Context) {

    data class Probe(
        val status: Int,
        val contentType: String?,
        val contentLength: Long?,
        val acceptRanges: Boolean,
    )

    data class SavedFile(val path: String, val sizeBytes: Long)

    fun probe(rawUrl: String): Probe {
        try {
            val headConn = openValidatedConnection(rawUrl, "HEAD")
            try {
                val status = headConn.responseCode
                if (status in 200..299 || status == 206) {
                    return Probe(
                        status = status,
                        contentType = headConn.contentType?.substringBefore(';')?.trim(),
                        contentLength = headConn.contentLengthLong.takeIf { it > 0 },
                        acceptRanges = headConn.getHeaderField("Accept-Ranges")?.contains("bytes", true) == true,
                    )
                }
                if (status == 405 || status == 501) {
                    headConn.disconnect()
                    val rangeConn = openValidatedConnection(rawUrl, "GET", mapOf("Range" to "bytes=0-1"))
                    try {
                        val rangeStatus = rangeConn.responseCode
                        if (rangeStatus == 206) {
                            val contentRange = rangeConn.getHeaderField("Content-Range")
                            val totalFromRange = contentRange
                                ?.substringAfter('/', "")
                                ?.trim()
                                ?.toLongOrNull()
                                ?.takeIf { it > 0 }
                            return Probe(
                                status = rangeStatus,
                                contentType = rangeConn.contentType?.substringBefore(';')?.trim(),
                                contentLength = totalFromRange ?: rangeConn.contentLengthLong.takeIf { it > 0 },
                                acceptRanges = true,
                            )
                        }
                        if (rangeStatus in 200..299) {
                            // Server ignored Range and returned 200; disconnect without reading the body.
                            return Probe(
                                status = rangeStatus,
                                contentType = rangeConn.contentType?.substringBefore(';')?.trim(),
                                contentLength = rangeConn.contentLengthLong.takeIf { it > 0 },
                                acceptRanges = false,
                            )
                        }
                        throw NativeDownloadException("HTTP_ERROR", rangeStatus, "HTTP $rangeStatus")
                    } finally {
                        rangeConn.disconnect()
                    }
                }
                throw NativeDownloadException("HTTP_ERROR", status, "HTTP $status")
            } finally {
                headConn.disconnect()
            }
        } catch (err: NativeDownloadException) {
            throw err
        } catch (err: Exception) {
            val message = NativeDownloadUrlPolicy.redactErrorMessage(err.message ?: "Network error")
            throw NativeDownloadException("NETWORK", 0, message)
        }
    }

    fun download(
        rawUrl: String,
        requestedName: String,
        onProgress: (received: Long, total: Long?) -> Unit,
    ): SavedFile {
        val connection = openValidatedConnection(rawUrl, "GET")
        try {
            val status = connection.responseCode
            if (status !in 200..299) {
                throw NativeDownloadException("HTTP_ERROR", status, "HTTP $status")
            }
            val total = connection.contentLengthLong.takeIf { it > 0 }
            val displayName = NativeDownloadUrlPolicy.sanitizeFileName(requestedName)
            val mime = connection.contentType?.substringBefore(';')?.trim()?.takeIf { it.isNotEmpty() }

            if (total != null) {
                ensureSufficientDiskSpace(total)
            }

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
            val message = NativeDownloadUrlPolicy.redactErrorMessage(err.message ?: "Download failed")
            throw NativeDownloadException("NETWORK", 0, message)
        } finally {
            connection.disconnect()
        }
    }

    private fun ensureSufficientDiskSpace(requiredBytes: Long) {
        val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: context.filesDir
        val available = runCatching { StatFs(dir.absolutePath).availableBytes }.getOrNull() ?: return
        if (requiredBytes > available) {
            throw NativeDownloadException("STORAGE", 0, "Not enough free storage on device")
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
        val target = File(dir, displayName)
        try {
            var written = 0L
            target.outputStream().use { output ->
                written = copyStream(input, output, total, onProgress)
            }
            return SavedFile(target.absolutePath, written)
        } catch (err: Exception) {
            if (target.exists()) target.delete()
            throw err
        }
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

    private fun openValidatedConnection(
        initialUrl: String,
        method: String,
        extraHeaders: Map<String, String> = emptyMap(),
    ): HttpURLConnection {
        var currentUrl = initialUrl
        var currentMethod = method
        var redirects = 0

        while (true) {
            val parsed = NativeDownloadUrlPolicy.validateRemoteUrl(currentUrl)
            val resolved = InetAddress.getAllByName(NativeDownloadUrlPolicy.normalizeHost(parsed.host))
            if (resolved.isEmpty() || resolved.any { NativeDownloadUrlPolicy.isDisallowedAddress(it) }) {
                throw NativeDownloadException(
                    "POLICY_BLOCKED",
                    0,
                    "Resolved destination IP is not permitted",
                )
            }

            val connection = parsed.openConnection() as? HttpURLConnection
                ?: throw NativeDownloadException("INVALID_URL", 0, "Unsupported URL")
            connection.requestMethod = currentMethod
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            connection.setRequestProperty("User-Agent", "TMYoutubeCompanion/1.0 (Android)")
            for ((name, value) in extraHeaders) {
                if (
                    !name.equals("Cookie", ignoreCase = true) &&
                    !name.equals("Authorization", ignoreCase = true)
                ) {
                    connection.setRequestProperty(name, value)
                }
            }

            val status = connection.responseCode
            if (status in listOf(301, 302, 303, 307, 308)) {
                val location = connection.getHeaderField("Location")?.trim()
                connection.disconnect()
                if (location.isNullOrEmpty()) {
                    throw NativeDownloadException("HTTP_ERROR", status, "Redirect missing Location header")
                }
                if (redirects >= NativeDownloadUrlPolicy.MAX_REDIRECTS) {
                    throw NativeDownloadException("TOO_MANY_REDIRECTS", status, "Too many redirects")
                }
                currentUrl = URL(parsed, location).toString()
                if (status == 303 && currentMethod != "HEAD") {
                    currentMethod = "GET"
                }
                redirects += 1
                continue
            }

            return connection
        }
    }
}
