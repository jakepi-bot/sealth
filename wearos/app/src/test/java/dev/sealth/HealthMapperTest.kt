package dev.sealth

import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HealthMapperTest {
    private val tz = ZoneId.of("America/New_York")

    @Test fun mergesContiguousStepsUpToFiveMinutes() {
        val base = 1_798_000_000_000L
        // 1000 steps, one point every 400 ms -> 400 s span, should split into >=2 windows
        val pts = (0 until 1000).map {
            StepPoint(base + it * 400L, base + it * 400L + 400L, 1)
        }
        val merged = HealthMapper.mergeSteps(pts)
        assertEquals(1000L, merged.sumOf { it.count })
        assertTrue(merged.isNotEmpty())
        assertTrue("each window <= 5 min", merged.all { it.endMs - it.startMs <= HealthMapper.MAX_STEP_MERGE_MS })
        assertTrue("must split a long walk", merged.size >= 2)
    }

    @Test fun separateWalksStaySeparate() {
        val base = 1_798_000_000_000L
        val pts = listOf(
            StepPoint(base, base + 600, 1),
            StepPoint(base + 60_000, base + 60_600, 1)
        )
        assertEquals(2, HealthMapper.mergeSteps(pts).size)
    }

    @Test fun sleepBoundsAndWornGate() {
        val base = 1_798_000_000_000L
        assertNull("off-wrist stillness is not sleep", HealthMapper.normalizeSleep(base, base + 3600_000, worn = false))
        assertNull("under 15 min dropped", HealthMapper.normalizeSleep(base, base + 600_000, worn = true))
        assertNull("over 16 h dropped", HealthMapper.normalizeSleep(base, base + 17 * 3600_000L, worn = true))
        val ok = HealthMapper.normalizeSleep(base, base + 7 * 3600_000L, worn = true)
        assertEquals("Asleep", ok!!.label)
    }

    @Test fun emitsServerSampleLines() {
        val start = 1_798_351_200_000L // 2026-12-27T06:00:00Z = 01:00 EST
        val s = HealthSample("steps", start, start + 300_000, "312")
        val line = HealthMapper.line(s, tz)
        assertEquals("steps|2026-12-27T01:00:00-05:00|2026-12-27T01:05:00-05:00|312", line)
    }
}