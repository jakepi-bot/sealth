package dev.sealth

import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Pure mapping from Health Services readings to the Sealth ingest sample format:
 *
 *   metric|start_iso|end_iso|value
 *
 * Steps: Health Services delivers one point per step (~400 ms apart) — merge
 * contiguous points into windows up to 5 minutes before emitting a sample.
 * Sleep: only sessions (asleep/wake) are available from Health Services unless
 * Health Connect reads on a given watch; values are strings (e.g. "Asleep").
 */
data class StepPoint(val startMs: Long, val endMs: Long, val count: Long)
data class SleepSession(val startMs: Long, val endMs: Long, val label: String = "Asleep")
data class HealthSample(val metric: String, val startMs: Long, val endMs: Long, val value: String)

object HealthMapper {
    const val MAX_STEP_MERGE_MS = 5 * 60 * 1000L
    const val MAX_STEP_GAP_MS = 2_000L
    const val MIN_SLEEP_MS = 15 * 60 * 1000L
    const val MAX_SLEEP_MS = 16 * 60 * 60 * 1000L

    /** Merge contiguous per-step points; keep separate walks separate past 5 min. */
    fun mergeSteps(
        points: List<StepPoint>,
        maxSpanMs: Long = MAX_STEP_MERGE_MS,
        maxGapMs: Long = MAX_STEP_GAP_MS
    ): List<StepPoint> {
        if (points.isEmpty()) return emptyList()
        val sorted = points.sortedBy { it.startMs }
        val out = ArrayList<StepPoint>()
        var cur = sorted[0]
        for (i in 1 until sorted.size) {
            val p = sorted[i]
            val gap = p.startMs - cur.endMs
            val newSpan = maxOf(cur.endMs, p.endMs) - cur.startMs
            if (gap <= maxGapMs && newSpan <= maxSpanMs) {
                cur = StepPoint(cur.startMs, maxOf(cur.endMs, p.endMs), cur.count + p.count)
            } else {
                out.add(cur)
                cur = p
            }
        }
        out.add(cur)
        return out
    }

    fun stepsSamples(points: List<StepPoint>): List<HealthSample> =
        mergeSteps(points).filter { it.count > 0 && it.endMs > it.startMs }
            .map { HealthSample("steps", it.startMs, it.endMs, it.count.toString()) }

    /** Worn-gated sleep: drop under 15 min (stillness) and over 16 h (missed wake). */
    fun normalizeSleep(startMs: Long, endMs: Long, worn: Boolean, label: String = "Asleep"): SleepSession? {
        if (!worn) return null
        val dur = endMs - startMs
        if (dur < MIN_SLEEP_MS || dur > MAX_SLEEP_MS) return null
        return SleepSession(startMs, endMs, label)
    }

    fun sleepSamples(sessions: List<SleepSession>): List<HealthSample> =
        sessions.map { HealthSample("sleep", it.startMs, it.endMs, it.label) }

    private val ISO: DateTimeFormatter = DateTimeFormatter.ISO_OFFSET_DATE_TIME

    fun line(sample: HealthSample, zone: ZoneId = ZoneId.systemDefault()): String {
        val s = OffsetDateTime.ofInstant(Instant.ofEpochMilli(sample.startMs), zone).format(ISO)
        val e = OffsetDateTime.ofInstant(Instant.ofEpochMilli(sample.endMs), zone).format(ISO)
        return "${sample.metric}|$s|$e|${sample.value}"
    }

    fun lines(samples: List<HealthSample>, zone: ZoneId = ZoneId.systemDefault()): List<String> =
        samples.map { line(it, zone) }
}