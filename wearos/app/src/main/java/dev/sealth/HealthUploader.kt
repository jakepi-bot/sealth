package dev.sealth

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/**
 * POST health sample lines to the Sealth ingest endpoint:
 *   POST {base}/health/v1  Authorization: Bearer <token>
 *   {"source":"sealth","samples":"metric|start_iso|end_iso|value\n..."}
 *   GET  {base}/health/v1  Authorization: Bearer <token>  -> {"ok":true,"samples":N}
 * Server dedupes on (metric,start_ts,end_ts,value); retries are safe.
 */
class HealthUploader(
    private val endpoint: String,
    private val token: String,
    private val source: String = "sealth"
) {
    fun post(lines: List<String>): UploadResult {
        if (lines.isEmpty()) return UploadResult.Accepted(200)
        val payload = JSONObject().apply {
            put("source", source)
            put("samples", lines.joinToString("\n"))
        }.toString().toByteArray(Charsets.UTF_8)

        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = 15_000
                readTimeout = 30_000
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Authorization", "Bearer $token")
                setFixedLengthStreamingMode(payload.size)
            }
            conn.outputStream.use { it.write(payload) }
            val code = conn.responseCode
            val text = (if (code in 200..299) conn.inputStream else conn.errorStream)
                ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            if (code in 200..299) {
                UploadResult.Accepted(code)
            } else if (code in 400..499 && code != 408 && code != 429) {
                UploadResult.Rejected(code, text.take(2000))
            } else {
                UploadResult.Retryable("HTTP $code: ${text.take(500)}")
            }
        } catch (e: IOException) {
            UploadResult.Retryable(e.message ?: e.javaClass.simpleName)
        } finally {
            conn?.disconnect()
        }
    }

    /** GET the ingest endpoint; reports ok/fail plus stored sample count. */
    fun check(): TestResult {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 10_000
                readTimeout = 15_000
                setRequestProperty("Authorization", "Bearer $token")
            }
            val code = conn.responseCode
            val text = (if (code in 200..299) conn.inputStream else conn.errorStream)
                ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            when (code) {
                in 200..299 -> {
                    val samples = Endpoint.parseSamplesCount(text)
                    TestResult(true, if (samples != null) "ok · $samples samples" else "ok · HTTP $code")
                }
                401, 403 -> TestResult(false, "fail · HTTP $code (check token)")
                else -> TestResult(false, "fail · HTTP $code")
            }
        } catch (e: IOException) {
            TestResult(false, "fail · ${e.message ?: e.javaClass.simpleName}")
        } finally {
            conn?.disconnect()
        }
    }

    /** Result of the setup Test button. */
    data class TestResult(val ok: Boolean, val message: String)
}