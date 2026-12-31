package dev.sealth

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Pure URL normalisation / parsing — no Android imports, runs on JVM. */
class EndpointTest {

    @Test fun `normalises host-only to http port 8768`() {
        assertEquals("http://example.com:8768", Endpoint.normalizeBase("example.com"))
    }

    @Test fun `normalises explicit port`() {
        assertEquals("http://example.com:9090", Endpoint.normalizeBase("example.com:9090"))
    }

    @Test fun `keeps https scheme`() {
        assertEquals("https://example.com:443", Endpoint.normalizeBase("https://example.com"))
    }

    @Test fun `strips path and trailing slash`() {
        assertEquals("http://example.com:8768", Endpoint.normalizeBase("http://example.com:8768/"))
        assertEquals("http://example.com:8768", Endpoint.normalizeBase("http://example.com:8768/health/v1"))
    }

    @Test fun `rejects empty and whitespace`() {
        assertNull(Endpoint.normalizeBase(""))
        assertNull(Endpoint.normalizeBase("  "))
        assertNull(Endpoint.normalizeBase("host:8768 extra"))
    }

    @Test fun `rejects non http schemes and missing host`() {
        assertNull(Endpoint.normalizeBase("ftp://example.com:8768"))
        assertNull(Endpoint.normalizeBase("http://"))
        assertNull(Endpoint.normalizeBase("http://example.com:0"))
    }

    @Test fun `uploadUrl appends path`() {
        assertEquals("http://example.com:8768/health/v1", Endpoint.uploadUrl("http://example.com:8768"))
    }

    @Test fun `parseSamplesCount`() {
        assertEquals(42L, Endpoint.parseSamplesCount("{\"ok\":true,\"service\":\"x\",\"samples\":42,\"last_received_at\":\"t\"}"))
        assertEquals(0L, Endpoint.parseSamplesCount("{\"ok\":true,\"samples\":0}"))
        assertNull(Endpoint.parseSamplesCount("{}"))
        assertNull(Endpoint.parseSamplesCount("unexpected"))
    }

    @Test fun `statusUrl equals uploadUrl`() {
        assertEquals(Endpoint.uploadUrl("http://x:8768"), Endpoint.statusUrl("http://x:8768"))
    }
}
