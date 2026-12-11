package com.tmyoutube.companion.security

import java.util.Locale

data class ParsedCookieJar(
    val importedRowCount: Int,
    val relevantDomainCount: Int,
    val matchedDomains: List<String>,
    val filteredNetscapeText: String,
)

object NetscapeCookieParser {
    const val MAX_COOKIE_FILE_BYTES = 2 * 1024 * 1024 // 2 MB

    private val DEFAULT_ALLOWED_SUFFIXES = setOf(
        "youtube.com",
        "googlevideo.com",
        "google.com",
        "ytimg.com",
        "youtu.be",
    )

    fun parseAndFilter(
        rawText: String,
        providerScope: List<String> = emptyList(),
        nowEpochSeconds: Long = System.currentTimeMillis() / 1000L,
    ): Result<ParsedCookieJar> {
        val allowedSuffixes = buildAllowedSuffixes(providerScope)
        val lines = rawText.lineSequence().toList()
        if (lines.isEmpty()) {
            return Result.failure(IllegalArgumentException("COOKIE_FILE_INVALID: Empty file."))
        }

        val acceptedLines = mutableListOf("# Netscape HTTP Cookie File")
        val domains = linkedSetOf<String>()
        var validSyntaxRows = 0

        for (rawLine in lines) {
            val trimmed = rawLine.trimEnd('\r')
            if (trimmed.isBlank()) continue

            val isHttpOnlyComment = trimmed.startsWith("#HttpOnly_", ignoreCase = true)
            if (trimmed.startsWith("#") && !isHttpOnlyComment) {
                continue
            }

            val effectiveLine = if (isHttpOnlyComment) {
                trimmed.removePrefix("#HttpOnly_").removePrefix("#httponly_")
            } else {
                trimmed
            }

            val cols = effectiveLine.split('\t')
            if (cols.size < 7) {
                continue
            }

            val domainRaw = cols[0].trim().lowercase(Locale.US)
            val includeSubdomains = cols[1].trim().uppercase(Locale.US)
            val path = cols[2].trim()
            val secure = cols[3].trim().uppercase(Locale.US)
            val expiresRaw = cols[4].trim()
            val name = cols[5].trim()

            if (
                domainRaw.isEmpty() ||
                path.isEmpty() ||
                name.isEmpty() ||
                (includeSubdomains != "TRUE" && includeSubdomains != "FALSE") ||
                (secure != "TRUE" && secure != "FALSE")
            ) {
                continue
            }

            val expiresEpoch = expiresRaw.toLongOrNull() ?: continue
            validSyntaxRows += 1

            // Skip expired persistent cookies (session cookies use 0).
            if (expiresEpoch > 0L && expiresEpoch < nowEpochSeconds) {
                continue
            }

            val normalizedDomain = domainRaw.trimStart('.')
            if (matchesAllowedDomain(normalizedDomain, allowedSuffixes)) {
                domains.add(normalizedDomain)
                acceptedLines.add(trimmed)
            }
        }

        if (validSyntaxRows == 0) {
            return Result.failure(IllegalArgumentException("COOKIE_FILE_INVALID: Not a Netscape cookies.txt file."))
        }
        if (domains.isEmpty() || acceptedLines.size <= 1) {
            return Result.failure(IllegalArgumentException("COOKIE_FILE_NO_SUPPORTED_DOMAINS: No eligible domain cookies found."))
        }

        return Result.success(
            ParsedCookieJar(
                importedRowCount = acceptedLines.size - 1,
                relevantDomainCount = domains.size,
                matchedDomains = domains.toList(),
                filteredNetscapeText = acceptedLines.joinToString("\n") + "\n",
            )
        )
    }

    private fun buildAllowedSuffixes(scope: List<String>): Set<String> {
        val cleaned = scope
            .map { it.trim().lowercase(Locale.US).trimStart('.') }
            .filter { it.isNotEmpty() && !it.contains("/") && it.contains(".") }
            .toSet()
        return if (cleaned.isEmpty()) DEFAULT_ALLOWED_SUFFIXES else DEFAULT_ALLOWED_SUFFIXES + cleaned
    }

    private fun matchesAllowedDomain(domain: String, suffixes: Set<String>): Boolean {
        return suffixes.any { suffix ->
            domain == suffix || domain.endsWith(".$suffix")
        }
    }
}
