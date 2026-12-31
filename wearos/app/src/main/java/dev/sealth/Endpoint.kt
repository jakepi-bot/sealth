package dev.sealth

import java.net.URI

/** Pure URL handling for the Sealth ingest endpoint (no Android imports, JVM-testable). */
object Endpoint {
    const val PATH = "/health/v1"
    const val DEFAULT_HTTP_PORT = 8768
    const val DEFAULT_HTTPS_PORT = 443

    /**
     * Accept `host`, `host:port` or a full URL and return `scheme://host:port`
     * with no path and no trailing slash. `http` is assumed when no scheme is
     * given, and the port defaults to 8768 for http and 443 for https.
     * Returns null for anything that is not a usable http(s) endpoint.
     */
    fun normalizeBase(raw: String): String? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty() || trimmed.any { it.isWhitespace() }) return null
        val withScheme = if (trimmed.contains("://")) trimmed else "http://$trimmed"
        val uri = runCatching { URI(withScheme) }.getOrNull() ?: return null
        val scheme = (uri.scheme ?: "").lowercase()
        if (scheme != "http" && scheme != "https") return null
        val host = uri.host?.takeIf { it.isNotBlank() } ?: return null
        var port = uri.port
        if (port == -1) port = if (scheme == "https") DEFAULT_HTTPS_PORT else DEFAULT_HTTP_PORT
        if (port !in 1..65535) return null
        return "$scheme://$host:$port"
    }

    /** `POST`/`GET` URL for a normalised base. */
    fun uploadUrl(base: String): String = base.trimEnd('/') + PATH

    /** `GET` URL used by the setup Test button (same path as upload). */
    fun statusUrl(base: String): String = uploadUrl(base)

    /** Pull `"samples": N` out of the status JSON without needing a JSON parser. */
    fun parseSamplesCount(body: String): Long? =
        Regex("\"samples\"\\s*:\\s*(\\d+)").find(body)?.groupValues?.getOrNull(1)?.toLongOrNull()
}
