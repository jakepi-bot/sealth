# Sealth — self-hosted health tracking: Wear OS ingest + dashboard PWA

Sealth pairs a Wear OS app with a tiny self-hosted server. The watch app reads
passive health data from Wear Health Services and uploads it to your server;
the server stores it in SQLite and serves a dashboard PWA you can open from any
device on your network.

## Parts

| Path | What it is |
|---|---|
| `wearos/` | Wear OS app (`dev.sealth`): passive health monitoring → upload queue → POST to your server |
| `server/` | Python ingest API (`POST /health/v1`, Bearer token) — stdlib only |
| `web/` | Dashboard PWA backend + static frontend — stdlib only |
| `docker-compose.yml` | One container running ingest API + web app, shared SQLite volume |

## Quickstart (Docker)

```bash
git clone https://github.com/jakepi-bot/sealth.git
cd sealth
docker compose up -d

# get the ingest token (auto-generated on first run)
docker compose run --rm sealth token
```

- Ingest API listens on `:8768` (`POST /health/v1`, `Authorization: Bearer <token>`).
- Dashboard PWA is served on `:8080`.
- Data lives in `./data` (SQLite `health.db`, raw request archive, PWA settings db).

Configure the Wear OS app once (Settings screen inside the app): server URL
(`http://<this-host>:8768`), the token from above, then **Test** (runs
`GET /health/v1`).

## Install the Wear OS app

Build with Android Studio / Gradle (JDK 21, compileSdk 34), or grab the
signed APK from GitHub Releases:

```bash
adb install -r wearos/dist/sealth-wearos-0.1.0-debug.apk
```

Or build from source in `wearos/` with Android Studio / Gradle (`testDebugUnitTest assembleDebug`).

Required permissions (the app prompts for them):

- `ACTIVITY_RECOGNITION` — steps, distance, floors, elevation, active energy
- `BODY_SENSORS` / `BODY_SENSORS_BACKGROUND` — heart rate, SpO₂, wrist temperature

Uploads happen while charging by default, to save battery. A **Sync now** button
forces a flush.

## Apple Health ingest (optional)

The same API accepts Apple Health samples from an iOS Shortcut; see
`docs/apple-health.md` for the recipe and the metric table.

## API

```
POST /health/v1
Authorization: Bearer <token>
Content-Type: application/json

{ "source": "sealth", "samples": "metric|start_iso|end_iso|value\n..." }
```

Example lines:

```
steps|2026-12-25T00:00:00-06:00|2026-12-25T00:05:00-06:00|123
sleep|2026-12-24T23:04:00-06:00|2026-12-24T23:44:00-06:00|Core
heart_rate|2026-12-25T08:00:00-06:00|2026-12-25T08:01:00-06:00|62
```

`GET /health/v1` (same auth) returns sample count and last received timestamp —
the Wear app's **Test** button uses it.

## Configuration

| Env var | Default | Purpose |
|---|---|---|
| `SEALTH_TOKEN` | *(auto-generated in `data/` on first run)* | Ingest bearer token |
| `SEALTH_TZ` | `UTC` | IANA timezone for day boundaries and display (e.g. `America/New_York`) |
| `SEALTH_INGEST_PORT` | `8768` | Ingest API port |
| `SEALTH_WEB_PORT` | `8080` | Dashboard PWA port |

## Security & privacy

- Health data goes only to the server **you** run. No third parties, no
  telemetry, no cloud.
- Put the PWA behind your reverse proxy / VPN if you expose it beyond your LAN;
  the PWA itself has no login (add one at the proxy if you need it).
- **Not a medical device.** Ranges shown are informational, not medical advice.
- Not affiliated with Google, Mobvoi or Apple.

## License

MIT — see `LICENSE`.
