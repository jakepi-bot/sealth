package dev.sealth

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.health.services.client.HealthServices
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.PassiveListenerConfig
import java.io.File
import java.util.concurrent.Executor

data class HealthSnapshot(
    val state: String,
    val error: String,
    val lastDataMs: Long,
    val lastUploadMs: Long,
    val lastUploadOkMs: Long,
    val lastUploadResult: String,
    val totalUploaded: Long,
    val queueLines: Int,
    val types: String,
    val uploading: Boolean
)

/**
 * Pulls built-in Health Services data into the configured Sealth ingest endpoint.
 *
 * No custom sensor collectors: steps/distance/calories/floors/elevation/heart
 * rate come from the same Health Services stream the watch's own health
 * features use. SpO2 and sleep stages are not exposed by Health Services on some
 * watches; if the platform reports an asleep transition it is recorded as a
 * session (built-in state, not our own actigraphy).
 */
object HealthService {
    const val TAG = "Sealth"
    private const val QUEUE = "health-queue.log"
    private const val PREFS = "sealth"

    private const val KEY_STATE = "state"
    private const val KEY_ERROR = "error"
    private const val KEY_LAST_DATA = "last_data_ms"
    private const val KEY_LAST_UPLOAD = "last_upload_ms"
    private const val KEY_LAST_UPLOAD_OK = "last_upload_ok_ms"
    private const val KEY_LAST_RESULT = "last_upload_result"
    private const val KEY_TOTAL_UPLOADED = "total_uploaded"
    private const val KEY_TYPES = "types"
    private const val KEY_UPLOADING = "uploading"

    private const val DEFAULT_TYPES =
        "Steps,Distance,Calories,Floors,Elevation Gain,HeartRate"
    private val TYPE_ORDER = listOf(
        "Steps", "Distance", "Calories", "Floors", "Elevation Gain", "HeartRate"
    )

    @Volatile private var started = false
    @Volatile private var uploading = false
    private var ctx: Context? = null
    private var asleepAt: Long? = null
    private var batteryReceiver: BroadcastReceiver? = null
    private val lock = Any()

    private fun prefs(c: Context) =
        c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Snapshot for MainActivity: persisted status plus current queue length. */
    fun snapshot(context: Context): HealthSnapshot {
        val c = context.applicationContext
        val p = prefs(c)
        val q = File(c.filesDir, QUEUE)
        val qLines = runCatching {
            if (!q.exists()) 0 else q.readLines().count { it.isNotBlank() }
        }.getOrDefault(0)
        return HealthSnapshot(
            state = p.getString(KEY_STATE, "not started") ?: "not started",
            error = p.getString(KEY_ERROR, "") ?: "",
            lastDataMs = p.getLong(KEY_LAST_DATA, 0L),
            lastUploadMs = p.getLong(KEY_LAST_UPLOAD, 0L),
            lastUploadOkMs = p.getLong(KEY_LAST_UPLOAD_OK, 0L),
            lastUploadResult = p.getString(KEY_LAST_RESULT, "") ?: "",
            totalUploaded = p.getLong(KEY_TOTAL_UPLOADED, 0L),
            queueLines = qLines,
            types = p.getString(KEY_TYPES, DEFAULT_TYPES) ?: DEFAULT_TYPES,
            uploading = uploading
        )
    }

    fun start(context: Context) {
        val c = context.applicationContext
        ctx = c
        if (started) return
        started = true
        prefs(c).edit().putString(KEY_STATE, "starting").remove(KEY_ERROR).apply()
        Log.i(TAG, "starting passive listener")

        val main = Executor { r -> Handler(Looper.getMainLooper()).post(r) }
        runCatching {
            val config = PassiveListenerConfig.builder()
                .setDataTypes(
                    setOf<DataType<*, *>>(
                        DataType.STEPS,
                        DataType.DISTANCE,
                        DataType.CALORIES,
                        DataType.FLOORS,
                        DataType.ELEVATION_GAIN,
                        DataType.HEART_RATE_BPM
                    )
                )
                .setShouldUserActivityInfoBeRequested(true)
                .build()
            val client = HealthServices.getClient(c).passiveMonitoringClient
            val reg = client.setPassiveListenerServiceAsync(
                PassiveDataService::class.java, config
            )
            reg.addListener({
                runCatching {
                    reg.get()
                    prefs(c).edit()
                        .putString(KEY_STATE, "running")
                        .remove(KEY_ERROR)
                        .apply()
                    Log.i(TAG, "passive listener registered")
                }.onFailure { e ->
                    started = false
                    val msg = (e.cause?.message ?: e.message ?: e.javaClass.simpleName)
                        .take(180)
                    prefs(c).edit()
                        .putString(KEY_STATE, "error")
                        .putString(KEY_ERROR, msg)
                        .apply()
                    Log.w(TAG, "passive register failed: $msg", e)
                }
            }, main)

            // Record exactly what this watch offers; a silently absent type
            // otherwise reads the same as a feature that never fires.
            val caps = client.getCapabilitiesAsync()
            caps.addListener({
                runCatching {
                    val x = caps.get()
                    val all = x.supportedDataTypesPassiveMonitoring.map { it.name }
                    val supported = TYPE_ORDER.filter { it in all }
                        .ifEmpty { all.distinct() }
                    prefs(c).edit().putString(KEY_TYPES, supported.joinToString(",")).apply()
                    Log.i(TAG, "caps states=${x.supportedUserActivityStates} types=$supported")
                }.onFailure { Log.w(TAG, "caps", it) }
            }, main)
        }.onFailure { e ->
            started = false
            val msg = (e.message ?: e.javaClass.simpleName).take(180)
            prefs(c).edit()
                .putString(KEY_STATE, "error")
                .putString(KEY_ERROR, msg)
                .apply()
            Log.w(TAG, "passive register", e)
        }

        if (batteryReceiver == null) {
            val receiver = object : BroadcastReceiver() {
                override fun onReceive(context: Context, intent: Intent) {
                    if (intent.action == Intent.ACTION_BATTERY_CHANGED && PowerState.isCharging(context)) {
                        flushAsync(context)
                    }
                }
            }
            val filter = IntentFilter(Intent.ACTION_BATTERY_CHANGED)
            runCatching {
                if (Build.VERSION.SDK_INT >= 33) {
                    c.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
                } else {
                    c.registerReceiver(receiver, filter)
                }
                batteryReceiver = receiver
            }.onFailure { Log.w(TAG, "battery receiver", it) }
        }

        flushAsync(c)
    }

    /** Map built-in readings to ingest lines and queue them for upload. */
    fun emit(samples: List<HealthSample>) {
        if (samples.isEmpty()) return
        val c = ctx ?: return
        prefs(c).edit().putLong(KEY_LAST_DATA, System.currentTimeMillis()).apply()
        enqueueLines(HealthMapper.lines(samples))
    }

    fun enqueueLines(lines: List<String>) {
        val c = ctx ?: return
        if (lines.isEmpty()) return
        synchronized(lock) {
            runCatching { File(c.filesDir, QUEUE).appendText(lines.joinToString("\n") + "\n") }
                .onFailure { Log.w(TAG, "queue append", it) }
        }
        flushAsync(c)
    }

    /** Platform sleep transition (only where Health Services supports ASLEEP). */
    fun onActivityState(asleep: Boolean, atMs: Long) {
        Log.d(TAG, "activity asleep=$asleep at=$atMs")
        if (asleep) {
            if (asleepAt == null) asleepAt = atMs
        } else {
            val start = asleepAt
            asleepAt = null
            if (start != null) {
                val s = HealthMapper.normalizeSleep(start, atMs, worn = true) ?: run {
                    Log.d(TAG, "sleep dropped dur=${atMs - start}ms")
                    return
                }
                emit(HealthMapper.sleepSamples(listOf(s)))
                Log.i(TAG, "sleep session $start..$atMs")
            }
        }
    }

    fun onPermissionLost() {
        started = false
        val c = ctx ?: return
        prefs(c).edit()
            .putString(KEY_STATE, "error")
            .putString(KEY_ERROR, "permission lost")
            .apply()
        Log.w(TAG, "passive permission lost")
    }

    /** Upload queued lines; drop accepted or 4xx-rejected, keep retryable. */
    fun flushAsync(context: Context) {
        val c = context.applicationContext
        if (!PowerState.isCharging(c)) {
            Log.d(TAG, "health upload deferred: not charging")
            return
        }
        synchronized(lock) {
            if (uploading) return
            uploading = true
        }
        prefs(c).edit().putBoolean(KEY_UPLOADING, true).apply()
        Thread({
            try {
                val base = SealthConfig.baseUrl(c)
                val token = SealthConfig.token(c)
                if (base == null || token.isBlank()) {
                    prefs(c).edit().putString(KEY_LAST_RESULT, "setup required").apply()
                    Log.d(TAG, "health upload skipped: server not configured")
                    return@Thread
                }
                val lines = synchronized(lock) {
                    val f = File(c.filesDir, QUEUE)
                    if (!f.exists()) return@Thread
                    f.readLines().filter { it.isNotBlank() }
                }
                if (lines.isEmpty()) return@Thread

                val startedAt = System.currentTimeMillis()
                val r = HealthUploader(Endpoint.uploadUrl(base), token).post(lines)
                val p = prefs(c)
                when (r) {
                    is UploadResult.Accepted -> {
                        removeFirstLines(c, lines.size)
                        val total = p.getLong(KEY_TOTAL_UPLOADED, 0L) + lines.size
                        p.edit()
                            .putLong(KEY_LAST_UPLOAD, startedAt)
                            .putLong(KEY_LAST_UPLOAD_OK, System.currentTimeMillis())
                            .putString(KEY_LAST_RESULT, "HTTP ${r.code} · ${lines.size} lines")
                            .putLong(KEY_TOTAL_UPLOADED, total)
                            .remove(KEY_ERROR)
                            .apply()
                        Log.i(TAG, "uploaded ${lines.size} lines (HTTP ${r.code}); total=$total")
                    }
                    is UploadResult.Rejected -> {
                        removeFirstLines(c, lines.size)
                        p.edit()
                            .putLong(KEY_LAST_UPLOAD, startedAt)
                            .putString(KEY_LAST_RESULT, "HTTP ${r.code} rejected")
                            .putString(KEY_ERROR, r.body.take(180))
                            .apply()
                        Log.w(TAG, "rejected ${lines.size} lines: HTTP ${r.code}")
                    }
                    is UploadResult.Retryable -> {
                        p.edit()
                            .putLong(KEY_LAST_UPLOAD, startedAt)
                            .putString(KEY_LAST_RESULT, "retry: ${r.error.take(120)}")
                            .putString(KEY_ERROR, r.error.take(180))
                            .apply()
                        Log.w(TAG, "health upload retryable: ${r.error}")
                    }
                    is UploadResult.SkippedTooSmall -> {
                        // HealthUploader never returns this; keep the queue intact.
                    }
                }
            } catch (e: Exception) {
                prefs(c).edit()
                    .putLong(KEY_LAST_UPLOAD, System.currentTimeMillis())
                    .putString(KEY_LAST_RESULT, "error: ${(e.message ?: e.javaClass.simpleName).take(120)}")
                    .putString(KEY_ERROR, (e.message ?: e.javaClass.simpleName).take(180))
                    .apply()
                Log.w(TAG, "health upload error", e)
            } finally {
                uploading = false
                prefs(c).edit().putBoolean(KEY_UPLOADING, false).apply()
            }
        }, "sealth-upload").start()
    }

    private fun removeFirstLines(c: Context, count: Int) {
        synchronized(lock) {
            val f = File(c.filesDir, QUEUE)
            if (!f.exists()) return
            val rest = f.readLines().drop(count)
            if (rest.isEmpty()) f.delete() else f.writeText(rest.joinToString("\n") + "\n")
        }
    }
}