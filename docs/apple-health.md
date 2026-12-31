# Apple Health ingest (optional)

Sealth's ingest API accepts Apple Health samples from an iOS **Shortcut**, so an
iPhone can feed the same dashboard the Wear OS app uses.

## Endpoint

```
POST http://<your-server>:8768/health/v1
Authorization: Bearer <token>        # or X-Health-Token: <token>
Content-Type: application/json
```

Body:

```json
{
  "source": "iphone",
  "samples": "steps|2026-12-25T00:00:00-06:00|2026-12-25T00:05:00-06:00|123\nsleep|2026-12-24T23:04:00-06:00|2026-12-24T23:44:00-06:00|Core"
}
```

Each line is `metric|start_iso|end_iso|value` (ISO-8601; offsets or `Z`).
`source` is optional (`iphone` labels the source in the dashboard; omit it and
the samples are labelled Apple Health).

## Metric names

| Metric | Value | Notes |
|---|---|---|
| `steps` | count | aliases: `step_count`, `stepcount` |
| `distance` | metres | `walking_running_distance` |
| `active_energy` | kcal | `active_energy_burned`, `calories` |
| `heart_rate` | bpm | `heart_rate_bpm`, `hr` |
| `resting_heart_rate` | bpm | `resting_hr` |
| `hrv` | ms | `heart_rate_variability` |
| `spo2` | % | `blood_oxygen`, `oxygen_saturation` |
| `weight` | lb | `body_mass` |
| `sleep_wrist_temperature` | °F | `wrist_temperature` |
| `sleep` | sleep stage | `sleep_analysis`, `sleepanalysis` |
| `floors` | count | `floors_climbed` |
| `elevation_gain` | metres | |

`sleep` values are the stage names the dashboard understands: `Core`, `Deep`,
`REM`, `Awake`, `InBed` (normalised case-insensitively).

## Example Shortcut

1. **Find Health Samples** — one action per metric (e.g. Steps for *Today*),
   limit a reasonable number.
2. **Repeat** through the samples and build a text line each time:
   `steps|<Start Date ISO 8601>|<End Date ISO 8601>|<Value>`.
3. Combine lines into a single text field, wrap it in a dictionary with the key
   `samples` (and `source` = `iphone`).
4. **Get Contents of URL** — POST to `http://<your-server>:8768/health/v1`,
   headers `Authorization: Bearer <token>` and `Content-Type: application/json`,
   request body **JSON** = the dictionary.
5. Schedule it (e.g. an automation) or add the shortcut to a home-screen widget.

On the server, check that it landed:

```bash
curl -H "Authorization: Bearer $TOKEN" http://<your-server>:8768/health/v1
# {"ok": true, "samples": 42, "last_received_at": "..."}
```

## Sample payload with Python

```python
import json, urllib.request

payload = {
    "source": "iphone",
    "samples": "\n".join([
        "steps|2026-12-25T00:00:00-06:00|2026-12-25T00:05:00-06:00|123",
        "sleep|2026-12-24T23:04:00-06:00|2026-12-24T23:44:00-06:00|Core",
    ]),
}
req = urllib.request.Request(
    "http://<your-server>:8768/health/v1",
    data=json.dumps(payload).encode(),
    headers={"Authorization": "Bearer <token>", "Content-Type": "application/json"},
)
print(urllib.request.urlopen(req).read().decode())
```

## Notes

- Duplicate samples (same metric/start/end/value/source) are ignored on ingest;
  the response `duplicates` count tells you how many were skipped.
- Raw request bodies are archived under `<data>/raw/YYYY-MM-DD/` for debugging.
- The same server and token serve the Wear OS app and the dashboard PWA.
