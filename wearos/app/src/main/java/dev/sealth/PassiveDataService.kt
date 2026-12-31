package dev.sealth

import android.os.SystemClock
import android.util.Log
import androidx.health.services.client.PassiveListenerService
import androidx.health.services.client.data.DataPointContainer
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.DeltaDataType
import androidx.health.services.client.data.IntervalDataPoint
import androidx.health.services.client.data.UserActivityInfo
import androidx.health.services.client.data.UserActivityState
import java.time.Instant
import java.util.Locale
import kotlin.math.roundToLong

/**
 * Health Services passive listener — the platform's own sensor stream, so
 * nothing here powers a sensor or builds a custom collector.
 *
 * Reads the delta types this watch advertises: steps, distance, calories,
 * floors, elevation gain, plus ambient heart rate. Contiguous delta points are
 * coalesced into <=5 minute windows (one row per activity, not per step).
 */
class PassiveDataService : PassiveListenerService() {
    private companion object {
        const val BPM_MIN = 20.0
        const val BPM_MAX = 250.0
        const val MERGE_MAX_MS = 300_000L
        const val MERGE_GAP_MS = 2_000L
    }

    override fun onNewDataPointsReceived(dataPoints: DataPointContainer) {
        val boot = Instant.ofEpochMilli(System.currentTimeMillis() - SystemClock.elapsedRealtime())
        val samples = ArrayList<HealthSample>()

        val deltas = listOf(
            intervalSamples(dataPoints, DataType.STEPS, "steps", boot),
            intervalSamples(dataPoints, DataType.DISTANCE, "distance", boot),
            intervalSamples(dataPoints, DataType.CALORIES, "active_energy", boot),
            intervalSamples(dataPoints, DataType.FLOORS, "floors", boot),
            intervalSamples(dataPoints, DataType.ELEVATION_GAIN, "elevation_gain", boot)
        ).flatten()
        samples.addAll(deltas)

        val hr = dataPoints.getData(DataType.HEART_RATE_BPM)
            .map { it.getTimeInstant(boot).toEpochMilli() to it.value.toDouble() }
            .filter { it.second in BPM_MIN..BPM_MAX }
            .sortedBy { it.first }
        for ((t, bpm) in hr) {
            samples.add(HealthSample("heart_rate", t, t, Math.round(bpm).toString()))
        }

        if (samples.isNotEmpty()) {
            if (hr.isNotEmpty()) {
                Log.d(TAG, "passive deltas=${deltas.size} hr=${hr.size} span=" +
                    "${Instant.ofEpochMilli(hr.first().first)}..${Instant.ofEpochMilli(hr.last().first)}")
            } else {
                Log.d(TAG, "passive deltas=${deltas.size} " +
                    deltas.groupBy { it.metric }.mapValues { it.value.size })
            }
            HealthService.emit(samples)
        }
    }

    /** Coalesce contiguous interval points of one delta type into <=5 min windows. */
    private fun <T : Number> intervalSamples(
        points: DataPointContainer,
        type: DeltaDataType<T, IntervalDataPoint<T>>,
        metric: String,
        boot: Instant
    ): List<HealthSample> {
        val rows = points.getData(type)
            .filter { it.value.toDouble() > 0.0 }
            .map { Triple(it.getStartInstant(boot).toEpochMilli(), it.getEndInstant(boot).toEpochMilli(), it.value.toDouble()) }
            .sortedBy { it.first }
        if (rows.isEmpty()) return emptyList()
        val out = ArrayList<HealthSample>()
        var curStart = rows[0].first
        var curEnd = rows[0].second
        var curVal = rows[0].third
        for (r in rows.drop(1)) {
            val span = maxOf(curEnd, r.second) - curStart
            if (r.first <= curEnd + MERGE_GAP_MS && span <= MERGE_MAX_MS) {
                curEnd = maxOf(curEnd, r.second)
                curVal += r.third
            } else {
                out.add(HealthSample(metric, curStart, curEnd, number(curVal)))
                curStart = r.first; curEnd = r.second; curVal = r.third
            }
        }
        out.add(HealthSample(metric, curStart, curEnd, number(curVal)))
        return out
    }

    private fun number(v: Double): String {
        val r = (v * 10.0).roundToLong() / 10.0
        return if (r == Math.floor(r)) r.toLong().toString() else String.format(Locale.US, "%.1f", r)
    }

    override fun onUserActivityInfoReceived(info: UserActivityInfo) {
        val at = info.stateChangeTime.toEpochMilli()
        Log.d(TAG, "activity ${info.userActivityState} at ${info.stateChangeTime}")
        HealthService.onActivityState(info.userActivityState == UserActivityState.USER_ACTIVITY_ASLEEP, at)
    }

    override fun onPermissionLost() {
        HealthService.onPermissionLost()
    }

    private val TAG get() = HealthService.TAG
}