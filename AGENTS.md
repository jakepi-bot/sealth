# AGENTS.md — sealth

Self-hosted health tracking: a Wear OS app uploads passive health data to a
Python ingest API (SQLite) served alongside a dashboard PWA from one Docker
container.

**Repo class: Public.** Python 3 stdlib only for server/web; Android app in
`wearos/` (Kotlin, Gradle 8.7, compileSdk 34, JDK 21).

## Commands

```bash
# Server + web tests (stdlib unittest, offline, ~1 s)
python3 -m unittest discover -s tests

# Docker stack (build/run on a Docker host; JSON config check needs no daemon)
docker compose config
docker compose up -d --build
docker compose run --rm sealth token       # print/create the ingest token

# Wear OS app (run on a host with Android SDK platform 34 + build-tools 34.0.0)
cd wearos && ./gradlew testDebugUnitTest assembleDebug
```

## Project structure

- `server/ingest.py` — ingest API (`POST /health/v1`, Bearer or `X-Health-Token`)
- `web/` — dashboard PWA backend (`app.py`) + static frontend (`static/`)
- `entrypoint.py` — container entrypoint; runs ingest + web, auto-creates token
- `Dockerfile`, `docker-compose.yml`, `.dockerignore` — single-container deploy
- `wearos/` — Wear OS app (`dev.sealth`): passive-health monitor → local queue → upload
- `tests/test_sealth.py` — end-to-end tests (spawns `entrypoint.py serve` on free ports)
- `docs/apple-health.md` — Apple Shortcuts ingest recipe and metric names

## Testing

- `python3 -m unittest discover -s tests` — 7 tests: 401 without token, ingest +
  dedupe, alias + `X-Health-Token`, `/health` counts, `/api/health` + PWA index,
  bad payload 400, token command creates a `0600` token and persists it.
- Wear app unit tests: pure JVM (JUnit only), no device needed.
- Docker: `docker compose config` for syntax; a real build/run must happen on a
  Docker host (compose maps `${SEALTH_WEB_PORT:-8080}`, `${SEALTH_INGEST_PORT:-8768}`).

## Conventions

- **Python stdlib only** — no third-party deps in server/web/tests.
- Data dir: `SEALTH_DATA_DIR` (default `/data` in the container, else
  `~/.sealth`): `health.db`, `app.db`, `raw/`, `token`. Timezone: `SEALTH_TZ`
  (IANA name, default `UTC`).
- Sample wire format: `metric|start_iso|end_iso|value` lines; metric aliases and
  sleep stages documented in `docs/apple-health.md`; keep ingest contract and
  aliases backwards compatible.
- Frontend is plain HTML/CSS/JS in `web/static/`; no build step, no external CDNs.
- Android: package `dev.sealth`, setup screen for server URL/token/device id;
  never bake a default endpoint or token.
- Releases: tag `vX.Y.Z`; GitHub release attaches `wearos/dist/sealth-wearos-*.apk`
  (`dist/SHA256SUMS` is generated with the APK).

## Git workflow

- `main` is the source of truth. Run `git status --short` and
  `git log @{u}..HEAD` before finishing; never leave unpushed commits.
- No force-pushes on `main`. Release commits use `jakepi-bot <jakepi-bot@users.noreply.github.com>`.

## Boundaries

- ✅ Always: run tests before committing; keep server/web stdlib-only; preserve
  ingest tokens, DB schema compatibility and existing data.
- ⚠️ Ask first: changing `/health/v1` payload/fields, metric aliases, DB schema,
  token header semantics, compose port mappings, Android permissions.
- 🚫 Never: commit tokens, `health.db`/`app.db`, real hostnames/IPs, personal
  health data, Wi-Fi credentials, or endpoints baked into the app.

## Gotchas

- The container entrypoint starts both processes and exits if either child dies;
  token is auto-generated on first serve into `<data>/token` (0600).
- `server/ingest.py` accepts `Authorization: Bearer <token>` or `X-Health-Token`;
  missing token returns 401.
- `web/app.py` defaults to loopback bind; the entrypoint passes `0.0.0.0`.
- Android unit tests need `ANDROID_HOME`/`local.properties` pointing at SDK 34.
