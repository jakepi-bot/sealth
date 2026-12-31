#!/usr/bin/env python3
"""sealth web: personal health PWA backend (stdlib only).

Reads the shared read-only health.db (written by the ingest API) and a local
app.db for goals, check-ins and manual entries.

Sleep rule: a sleep day is the WAKE date. Raw stage/actigraphy rows are grouped
into sessions across midnight (gap <= 3h), and each session is filed under the
local date on which the person woke up. A session that starts on Dec 26 and
ends Dec 27 belongs to Dec 27.
"""
import argparse
import json
import mimetypes
import os
import re
import sqlite3
import sys
import threading
import time
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from zoneinfo import ZoneInfo

APP_DIR = Path(__file__).resolve().parent
STATIC_DIR = APP_DIR / "static"
DATA_DIR = Path(os.environ.get("SEALTH_DATA_DIR", os.environ.get("HEALTH_APP_DATA", APP_DIR / "data")))
HEALTH_DB = Path(os.environ.get("HEALTH_DB", DATA_DIR / "health.db"))
APP_DB = Path(os.environ.get("HEALTH_APP_DB", DATA_DIR / "app.db"))
LAST_SYNC = DATA_DIR / "last-sync"
TZ = ZoneInfo(os.environ.get("SEALTH_TZ", "UTC"))
VERSION = "1.1.1"

CATALOG = {
    "steps": {"label": "Steps", "unit": "steps", "color": "#ff9500", "agg": "sum", "decimals": 0, "section": "activity"},
    "distance": {"label": "Distance", "unit": "km", "color": "#30d158", "agg": "sum", "decimals": 2, "section": "activity", "scale": 0.001},
    "active_energy": {"label": "Active energy", "unit": "kcal", "color": "#ff375f", "agg": "sum", "decimals": 0, "section": "activity"},
    "floors": {"label": "Floors climbed", "unit": "floors", "color": "#bf5af2", "agg": "sum", "decimals": 0, "section": "activity"},
    "elevation_gain": {"label": "Elevation gain", "unit": "m", "color": "#5e5ce6", "agg": "sum", "decimals": 0, "section": "activity"},
    "heart_rate": {"label": "Heart rate", "unit": "bpm", "color": "#ff375f", "agg": "avg", "decimals": 0, "section": "heart"},
    "resting_heart_rate": {"label": "Resting heart rate", "unit": "bpm", "color": "#ff6961", "agg": "avg", "decimals": 0, "section": "heart"},
    "spo2": {"label": "Blood oxygen", "unit": "%", "color": "#64d2ff", "agg": "avg", "decimals": 1, "section": "vitals"},
    "weight": {"label": "Weight", "unit": "lb", "color": "#ffd60a", "agg": "avg", "decimals": 1, "section": "vitals"},
    "sleep_wrist_temperature": {"label": "Wrist temperature", "unit": "°F", "color": "#ff9f0a", "agg": "avg", "decimals": 1, "section": "vitals"},
}

ALIASES = {
    "heart_rate_bpm": "heart_rate", "heartrate": "heart_rate", "heart_rate_avg": "heart_rate", "hr": "heart_rate",
    "blood_oxygen": "spo2", "oxygen_saturation": "spo2", "blood_oxygen_saturation": "spo2", "bloodox": "spo2",
    "calories": "active_energy", "activeenergy": "active_energy", "active_energy_burned": "active_energy",
    "walking_running_distance": "distance",
    "wrist_temperature": "sleep_wrist_temperature", "sleepwristtemperature": "sleep_wrist_temperature",
    "restingheartrate": "resting_heart_rate", "resting_hr": "resting_heart_rate",
    "step_count": "steps", "stepcount": "steps", "body_mass": "weight", "bodymass": "weight",
}
SOURCE_LABEL = {"": "Apple Health", "iphone": "iPhone", "sealth": "Sealth", "watch": "ESP32-S3 Watch OS"}

STAGE_MAP = {
    "core": "Core", "asleepcore": "Core", "deep": "Deep", "asleepdeep": "Deep",
    "rem": "REM", "asleeprem": "REM", "asleep": "Asleep", "asleepunspecified": "Asleep",
    "sleep": "Asleep", "sleeping": "Asleep",
    "awake": "Awake", "wake": "Awake", "waking": "Awake",
    "inbed": "InBed", "in_bed": "InBed",
}
AWAKE_STAGES = {"Awake", "InBed"}
SLEEP_GOAL_DEFAULT = 420
DEFAULT_SETTINGS = {
    "name": "User",
    "sleepGoalMin": SLEEP_GOAL_DEFAULT,
    "stepsGoal": 8000,
    "activeGoal": 500,
    "weightGoalLb": "",
    "units": "imperial",
}

MANUAL_METRICS = {
    "weight": {"label": "Weight", "unit": "lb", "min": 40, "max": 700, "decimals": 1},
    "bp_systolic": {"label": "Systolic", "unit": "mmHg", "min": 50, "max": 260, "decimals": 0},
    "bp_diastolic": {"label": "Diastolic", "unit": "mmHg", "min": 30, "max": 180, "decimals": 0},
    "glucose": {"label": "Glucose", "unit": "mg/dL", "min": 20, "max": 700, "decimals": 0},
    "temperature": {"label": "Temperature", "unit": "°F", "min": 85, "max": 110, "decimals": 1},
}
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def canon(metric):
    m = (metric or "").strip().lower().replace("-", "_")
    return ALIASES.get(m, m)


def local_date(ts):
    return datetime.fromtimestamp(ts, TZ).date().isoformat()


def now_local():
    return datetime.now(TZ)


def atomic_write_bytes(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


# ---------------------------------------------------------------------------
# app.db (writes: settings, check-ins, manual entries)
# ---------------------------------------------------------------------------

def app_conn():
    APP_DB.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(APP_DB, timeout=5)
    con.row_factory = sqlite3.Row
    return con


def init_app_db():
    con = app_conn()
    try:
        con.execute("""CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY, value TEXT NOT NULL)""")
        con.execute("""CREATE TABLE IF NOT EXISTS checkins (
            date TEXT PRIMARY KEY, mood INTEGER, energy INTEGER, stress INTEGER,
            water_oz REAL, caffeine_mg REAL, notes TEXT, updated_at TEXT NOT NULL)""")
        con.execute("""CREATE TABLE IF NOT EXISTS manual (
            id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, ts REAL NOT NULL,
            metric TEXT NOT NULL, value REAL NOT NULL, note TEXT, created_at TEXT NOT NULL)""")
        for k, v in DEFAULT_SETTINGS.items():
            con.execute("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)", (k, str(v)))
        con.commit()
    finally:
        con.close()


def read_app_state():
    out = {"settings": dict(DEFAULT_SETTINGS), "checkins": {}, "manual": []}
    if not APP_DB.exists():
        return out
    con = app_conn()
    try:
        for row in con.execute("SELECT key, value FROM settings"):
            out["settings"][row["key"]] = row["value"]
        for row in con.execute("SELECT * FROM checkins ORDER BY date"):
            out["checkins"][row["date"]] = {k: row[k] for k in row.keys() if k != "date"}
        for row in con.execute("SELECT * FROM manual ORDER BY ts DESC, id DESC LIMIT 500"):
            out["manual"].append({k: row[k] for k in row.keys()})
    except sqlite3.Error:
        pass
    finally:
        con.close()
    s = out["settings"]
    for key in ("sleepGoalMin", "stepsGoal", "activeGoal"):
        try:
            s[key] = int(float(s.get(key, DEFAULT_SETTINGS[key])))
        except (TypeError, ValueError):
            s[key] = DEFAULT_SETTINGS[key]
    return out


# ---------------------------------------------------------------------------
# Health DB -> payload
# ---------------------------------------------------------------------------

def read_health_rows():
    if not HEALTH_DB.exists():
        return []
    last_err = None
    for _ in range(3):
        try:
            con = sqlite3.connect(f"file:{HEALTH_DB}?mode=ro", uri=True, timeout=5)
            try:
                rows = con.execute(
                    "SELECT metric, start_ts, end_ts, value, value_num, source, received_at "
                    "FROM samples ORDER BY start_ts, end_ts").fetchall()
            finally:
                con.close()
            return rows
        except sqlite3.Error as e:  # sync may be swapping the file
            last_err = e
            time.sleep(0.15)
    if last_err:
        raise last_err
    return []


def build_sleep(kind_rows):
    """Group raw sleep rows into sessions and file each by WAKE date."""
    best = {}
    for kind in ("watch_sleep", "sleep"):
        rows = sorted(kind_rows.get(kind, []), key=lambda r: (r[0], r[1]))
        sessions = []
        for s, e, val, src in rows:
            if sessions and s - sessions[-1]["last_end"] <= 3 * 3600:
                sessions[-1]["rows"].append((s, e, val))
                sessions[-1]["last_end"] = max(sessions[-1]["last_end"], e)
            else:
                sessions.append({"last_end": e, "rows": [(s, e, val)]})
        for sess in sessions:
            rs = sess["rows"]
            starts = [r[0] for r in rs]
            ends = [r[1] for r in rs]
            blocks = []
            stages = {}
            asleep = awake = 0.0
            for s, e, val in sorted(rs):
                dur = max(0.0, (e - s))
                raw_label = str(val or "").strip()
                norm = raw_label.lower().replace(" ", "").replace("_", "")
                stage = STAGE_MAP.get(norm)
                if not stage:
                    stage = raw_label.title() if raw_label else "Asleep"
                # Unknown labels with words like "awake" still count as awake.
                if "awake" in norm or "inbed" in norm:
                    stage = "Awake" if "awake" in norm else "InBed"
                if stage in AWAKE_STAGES:
                    awake += dur
                else:
                    asleep += dur
                stages[stage] = stages.get(stage, 0.0) + dur
                blocks.append([s, e, stage])
            if asleep <= 0:
                continue
            bedtime, wake = min(starts), max(ends)
            window = max(0.0, wake - bedtime)
            wake_date = local_date(wake)
            # A night whose last recorded block is before 02:00 local is an
            # incomplete sync (for example, rows through 00:27 before the rest
            # of the night arrives). Skip it; the next sync adds the full night.
            if datetime.fromtimestamp(wake, TZ).hour < 2:
                continue
            rec = {
                "asleepMin": round(asleep / 60.0, 1),
                "awakeMin": round(awake / 60.0, 1),
                "bed": bedtime, "wake": wake,
                "windowMin": round(window / 60.0, 1),
                "efficiency": round(asleep / window * 100) if window > 0 else None,
                "stages": {k: round(v / 60.0, 1) for k, v in stages.items()},
                "blocks": sorted(blocks),
                "kind": kind,
                "startDate": local_date(bedtime),
                "wakeDate": wake_date,
            }
            cur = best.get(wake_date)
            if cur is None:
                best[wake_date] = rec
            elif kind == "watch_sleep" and cur["kind"] != "watch_sleep":
                best[wake_date] = rec
            elif kind == cur["kind"] and rec["asleepMin"] > cur["asleepMin"]:
                best[wake_date] = rec
    return best


def sync_info():
    info = {"db_path": str(HEALTH_DB), "db_present": HEALTH_DB.exists()}
    if HEALTH_DB.exists():
        st = HEALTH_DB.stat()
        info["db_mtime"] = st.st_mtime
        info["db_mtime_iso"] = datetime.fromtimestamp(st.st_mtime, TZ).isoformat(timespec="seconds")
        info["db_bytes"] = st.st_size
    if LAST_SYNC.exists():
        try:
            ts = float(LAST_SYNC.read_text().strip())
            info["last_sync"] = ts
            info["last_sync_iso"] = datetime.fromtimestamp(ts, TZ).isoformat(timespec="seconds")
            info["sync_age_sec"] = max(0, int(time.time() - ts))
        except (ValueError, OSError):
            pass
    return info


SOURCE_PRIORITY = {"sealth": 5, "apple": 4, "iphone": 3, "watch": 2}


def src_key(source):
    return (source or "").strip().lower() or "apple"


def dedupe_day_samples(items, agg, day):
    """Aggregate one metric-day from all sources, counting each time slice once.

    Sum metrics cut the day at interval boundaries; overlapping slices take the
    source with the higher per-second contribution (then priority), so switching
    devices adds non-overlapping time without double-counting. Average metrics
    with two sources use a duration-weighted overlay, or 1-minute bins when the
    day has thousands of samples (e.g. 1-second heart-rate streams). A day with
    only one source keeps its original samples untouched.
    """
    d0 = datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=TZ)
    ds = d0.timestamp()
    de = (d0 + timedelta(days=1)).timestamp()
    norm = []
    for start, end, val, src in items:
        if val is None:
            continue
        start, end, val = float(start), float(end), float(val)
        s2, e2 = max(start, ds), min(end, de)
        if e2 < s2:
            continue
        if e2 == s2:
            e2 = min(de, s2 + 1.0)
        if e2 <= s2:
            continue
        norm.append((s2, e2, val, src, start, end))
    if not norm:
        return None, []

    srcs = {it[3] for it in norm}
    vals = [it[2] for it in norm]
    latest = max(norm, key=lambda it: (it[5], it[4]))
    if len(srcs) == 1:
        src = next(iter(srcs))
        value = sum(vals) if agg == "sum" else sum(vals) / len(vals)
        rec = {
            "v": round(value, 3),
            "by": {src: round(value, 3) if agg == "sum" else len(norm)},
            "n": len(norm),
            "min": round(min(vals), 3),
            "max": round(max(vals), 3),
            "latest": round(latest[2], 3),
        }
        return rec, [(it[0], it[1], it[2], it[3]) for it in norm]

    # Dense average streams (thousands of 1-second points): 1-minute bins per
    # source, priority picks the bin, then duration-weighted across bins.
    if agg == "avg" and len(norm) > 1000:
        bins = {}
        for s2, e2, val, src, _, _ in norm:
            if e2 - s2 <= 2.0:
                bi = int(s2 // 60)
                acc = bins.setdefault(bi, {}).setdefault(src, [0.0, 0.0])
                acc[0] += val
                acc[1] += 1.0
            else:
                b0 = int(s2 // 60)
                b1 = int((e2 - 1e-9) // 60)
                for bi in range(b0, min(b1, b0 + 180) + 1):
                    ls, le = max(s2, bi * 60), min(e2, (bi + 1) * 60)
                    if le <= ls:
                        continue
                    acc = bins.setdefault(bi, {}).setdefault(src, [0.0, 0.0])
                    acc[0] += val * (le - ls)
                    acc[1] += le - ls
        wsum = weight = 0.0
        by_count = {}
        for bi in sorted(bins):
            d = bins[bi]
            src = max(d, key=lambda k: (SOURCE_PRIORITY.get(k, 1), d[k][1]))
            avg_bin = d[src][0] / d[src][1]
            w = d[src][1]
            wsum += avg_bin * w
            weight += w
            by_count[src] = by_count.get(src, 0) + 1
        if not weight:
            return None, []
        rec = {
            "v": round(wsum / weight, 3),
            "by": by_count,
            "n": len(norm),
            "min": round(min(vals), 3),
            "max": round(max(vals), 3),
            "latest": round(latest[2], 3),
        }
        return rec, [(it[0], it[1], it[2], it[3]) for it in norm]

    cuts = {ds, de}
    for s2, e2, _, _, _, _ in norm:
        cuts.add(s2)
        cuts.add(e2)
    cuts = sorted(cuts)

    total = wsum = weight = 0.0
    by_contrib = {}
    by_count = {}
    chosen = []
    for a, b in zip(cuts, cuts[1:]):
        if b <= a:
            continue
        mid = (a + b) / 2.0
        active = [it for it in norm if it[0] <= mid < it[1]]
        if not active:
            continue
        if agg == "sum":
            best = max(
                active,
                key=lambda it: (it[2] / max(1e-9, it[1] - it[0]), SOURCE_PRIORITY.get(it[3], 1)),
            )
        else:
            best = max(
                active,
                key=lambda it: (SOURCE_PRIORITY.get(it[3], 1), it[2] / max(1e-9, it[1] - it[0])),
            )
        frac = (b - a) / max(1e-9, best[1] - best[0])
        if agg == "sum":
            seg_val = best[2] * frac
            total += seg_val
            by_contrib[best[3]] = by_contrib.get(best[3], 0.0) + seg_val
            raw_val = seg_val
        else:
            wsum += best[2] * (b - a)
            weight += (b - a)
            by_count[best[3]] = by_count.get(best[3], 0) + 1
            raw_val = best[2]
        if chosen and chosen[-1][1] == a and chosen[-1][3] == best[3] and (
            agg == "sum" or abs(chosen[-1][2] - raw_val) < 1e-9
        ):
            prev = chosen[-1]
            merged = prev[2] + seg_val if agg == "sum" else prev[2]
            chosen[-1] = (prev[0], b, merged, best[3])
        else:
            chosen.append((a, b, raw_val, best[3]))

    if not chosen:
        return None, []
    value = total if agg == "sum" else ((wsum / weight) if weight else 0.0)
    rec = {
        "v": round(value, 3),
        "by": {k: round(v, 3) for k, v in (by_contrib if agg == "sum" else by_count).items()},
        "n": len(norm),
        "min": round(min(vals), 3),
        "max": round(max(vals), 3),
        "latest": round(latest[2], 3),
    }
    return rec, chosen


def build_payload():
    rows = read_health_rows()
    now = now_local()
    daily = {}
    raw = {}
    series = {}
    watch_steps = {}
    sleep_rows = {"sleep": [], "watch_sleep": []}
    sources = {}
    first_ts = last_ts = None

    for metric, start_ts, end_ts, value, value_num, source, received_at in rows:
        start_ts, end_ts = float(start_ts), float(end_ts)
        source = source or ""
        first_ts = start_ts if first_ts is None else min(first_ts, start_ts)
        last_ts = end_ts if last_ts is None else max(last_ts, end_ts)
        sm = sources.setdefault(source, {"samples": 0, "last_received": "", "last_sample_ts": 0.0, "metrics": set()})
        sm["samples"] += 1
        if (received_at or "") > sm["last_received"]:
            sm["last_received"] = received_at or ""
        if end_ts > sm["last_sample_ts"]:
            sm["last_sample_ts"] = end_ts
        m = canon(metric)
        sm["metrics"].add(m)
        day = local_date(end_ts)

        if m in ("sleep", "watch_sleep"):
            sleep_rows[m].append((start_ts, end_ts, str(value or ""), source))
            continue

        if m == "watch_steps":
            # Cumulative daily snapshot: keep only the newest upload for the day.
            if value_num is None:
                continue
            prev = watch_steps.get(day)
            if prev is None or (received_at or "") >= prev[3]:
                watch_steps[day] = (start_ts, end_ts, float(value_num), received_at or "")
            continue

        if m not in CATALOG or value_num is None:
            continue
        scaled = float(value_num) * float(CATALOG[m].get("scale", 1))
        series.setdefault(m, {}).setdefault(day, []).append(
            (start_ts, end_ts, scaled, src_key(source))
        )

    for day, (start_ts, end_ts, value_num, _received) in watch_steps.items():
        day_items = series.setdefault("steps", {}).setdefault(day, [])
        # A whole-day watch total overlaps every interval on that day; use it
        # only as a fallback when no interval-level step source exists.
        if any(it[3] != "watch" for it in day_items):
            continue
        day_items.append((start_ts, end_ts, value_num, "watch"))

    for m, by_day in series.items():
        if m not in CATALOG:
            continue
        agg = CATALOG[m].get("agg", "avg")
        dd = {}
        segs_all = []
        for day in sorted(by_day):
            rec, segs = dedupe_day_samples(by_day[day], agg, day)
            if rec is None:
                continue
            dd[day] = rec
            for a, b, v, src in segs:
                segs_all.append([a, b, v, src, day])
        if dd:
            daily[m] = dd
        if segs_all:
            segs_all.sort(key=lambda r: (r[0], r[1]))
            raw[m] = segs_all

    sleep_daily = build_sleep(sleep_rows)
    daily["sleep"] = sleep_daily

    raw_cut = (now - timedelta(days=90)).timestamp()
    raw_out = {}
    for m, pts in raw.items():
        kept = [p for p in pts if p[1] >= raw_cut]
        if len(kept) > 5000:
            stride = len(kept) / 5000.0
            kept = [kept[int(i * stride)] for i in range(5000)]
        raw_out[m] = kept

    app = read_app_state()
    out_sources = [{
        "source": src,
        "label": SOURCE_LABEL.get(src, src or "unknown"),
        "samples": info["samples"],
        "last_received": info["last_received"],
        "last_sample": datetime.fromtimestamp(info["last_sample_ts"], TZ).isoformat(timespec="seconds") if info["last_sample_ts"] else "",
        "metrics": sorted(info["metrics"]),
    } for src, info in sorted(sources.items())]

    return {
        "generated": now.isoformat(timespec="seconds"),
        "today": now.date().isoformat(),
        "tz": os.environ.get("SEALTH_TZ", "UTC"),
        "version": VERSION,
        "catalog": CATALOG,
        "manualMetrics": MANUAL_METRICS,
        "daily": daily,
        "raw": raw_out,
        "sources": out_sources,
        "sleepMeta": {
            "latestDate": max(sleep_daily) if sleep_daily else None,
            "nights": len(sleep_daily),
        },
        "settings": app["settings"],
        "checkins": app["checkins"],
        "manual": app["manual"],
        "sync": sync_info(),
        "first_date": local_date(first_ts) if first_ts else None,
        "last_date": local_date(last_ts) if last_ts else None,
        "sample_count": len(rows),
    }

def export_csv(payload):
    lines = ["date,metric,value,unit,source"]
    for m, dd in payload["daily"].items():
        if m == "sleep":
            for day, rec in sorted(dd.items()):
                lines.append(f"{day},sleep_asleep_min,{rec['asleepMin']},min,{rec['kind']}")
                lines.append(f"{day},sleep_bedtime,{datetime.fromtimestamp(rec['bed'], TZ).strftime('%H:%M')},time,{rec['kind']}")
                lines.append(f"{day},sleep_wake,{datetime.fromtimestamp(rec['wake'], TZ).strftime('%H:%M')},time,{rec['kind']}")
                lines.append(f"{day},sleep_efficiency,{rec['efficiency'] or ''},%,{rec['kind']}")
            continue
        cat = CATALOG.get(m, {})
        for day, cur in sorted(dd.items()):
            src = cur.get("source") or ",".join(f"{k}:{round(v,1)}" for k, v in cur.get("by", {}).items())
            lines.append(f"{day},{m},{round(cur['v'], 3)},{cat.get('unit', '')},{src}")
    return "\n".join(lines) + "\n"


# ---------------------------------------------------------------------------
# Writes
# ---------------------------------------------------------------------------

def parse_date(value):
    s = str(value or "").strip()
    if not DATE_RE.match(s):
        raise ValueError("date must be YYYY-MM-DD")
    datetime.strptime(s, "%Y-%m-%d")
    return s


def as_num(value, lo, hi, name, allow_none=False):
    if value is None or value == "":
        if allow_none:
            return None
        raise ValueError(f"{name} is required")
    try:
        v = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{name} must be a number")
    if v < lo or v > hi:
        raise ValueError(f"{name} must be between {lo} and {hi}")
    return v


def as_int(value, lo, hi, name, allow_none=False):
    if value is None or value == "":
        if allow_none:
            return None
        raise ValueError(f"{name} is required")
    try:
        v = int(value)
    except (TypeError, ValueError):
        raise ValueError(f"{name} must be an integer")
    if v < lo or v > hi:
        raise ValueError(f"{name} must be between {lo} and {hi}")
    return v


def save_settings(body):
    allowed = {
        "name": lambda v: str(v).strip()[:40] or "User",
        "sleepGoalMin": lambda v: as_int(v, 240, 720, "sleepGoalMin"),
        "stepsGoal": lambda v: as_int(v, 1000, 50000, "stepsGoal"),
        "activeGoal": lambda v: as_int(v, 100, 4000, "activeGoal"),
        "weightGoalLb": lambda v: "" if v in (None, "") else str(as_num(v, 40, 700, "weightGoalLb")),
        "units": lambda v: v if v in ("imperial", "metric") else (_ for _ in ()).throw(ValueError("units invalid")),
    }
    updates = {}
    for k, v in body.items():
        if k not in allowed:
            continue
        updates[k] = str(allowed[k](v))
    if not updates:
        raise ValueError("no valid settings fields")
    con = app_conn()
    try:
        for k, v in updates.items():
            con.execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (k, v))
        con.commit()
    finally:
        con.close()
    return updates


def save_checkin(body):
    date = parse_date(body.get("date"))
    mood = as_int(body.get("mood"), 1, 5, "mood", allow_none=True)
    energy = as_int(body.get("energy"), 1, 5, "energy", allow_none=True)
    stress = as_int(body.get("stress"), 1, 5, "stress", allow_none=True)
    water = as_num(body.get("water_oz"), 0, 400, "water_oz", allow_none=True)
    caffeine = as_num(body.get("caffeine_mg"), 0, 2000, "caffeine_mg", allow_none=True)
    notes = str(body.get("notes") or "").strip()[:1000] or None
    now = now_local().isoformat(timespec="seconds")
    con = app_conn()
    try:
        con.execute(
            "INSERT INTO checkins(date,mood,energy,stress,water_oz,caffeine_mg,notes,updated_at) "
            "VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(date) DO UPDATE SET "
            "mood=excluded.mood, energy=excluded.energy, stress=excluded.stress, "
            "water_oz=excluded.water_oz, caffeine_mg=excluded.caffeine_mg, notes=excluded.notes, "
            "updated_at=excluded.updated_at",
            (date, mood, energy, stress, water, caffeine, notes, now))
        con.commit()
    finally:
        con.close()
    return {"date": date}


def save_manual(body):
    date = parse_date(body.get("date"))
    metric = str(body.get("metric") or "")
    if metric not in MANUAL_METRICS:
        raise ValueError("unsupported metric")
    spec = MANUAL_METRICS[metric]
    value = as_num(body.get("value"), spec["min"], spec["max"], metric)
    note = str(body.get("note") or "").strip()[:200] or None
    ts = datetime.strptime(date, "%Y-%m-%d").replace(hour=12, tzinfo=TZ).timestamp()
    now = now_local().isoformat(timespec="seconds")
    con = app_conn()
    try:
        cur = con.execute(
            "INSERT INTO manual(date,ts,metric,value,note,created_at) VALUES(?,?,?,?,?,?)",
            (date, ts, metric, value, note, now))
        con.commit()
        new_id = cur.lastrowid
    finally:
        con.close()
    return {"id": new_id}


def delete_manual(body):
    mid = as_int(body.get("id"), 1, 10**9, "id")
    con = app_conn()
    try:
        con.execute("DELETE FROM manual WHERE id=?", (mid,))
        con.commit()
    finally:
        con.close()
    return {"deleted": mid}


# ---------------------------------------------------------------------------
# HTTP
# ---------------------------------------------------------------------------

class Handler(BaseHTTPRequestHandler):
    server_version = f"sealth/{VERSION}"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % args))

    def _headers(self, status, ctype, length, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
                         "script-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'")
        if extra:
            for k, v in extra.items():
                self.send_header(k, v)
        self.end_headers()

    def _send_json(self, obj, status=200):
        data = json.dumps(obj, separators=(",", ":"), allow_nan=False, default=str).encode()
        self._headers(status, "application/json; charset=utf-8", len(data), {"Cache-Control": "no-store"})
        self.wfile.write(data)

    def _send_error_json(self, status, msg):
        self._send_json({"error": msg}, status)

    def _send_bytes(self, data, ctype, status=200, extra=None):
        self._headers(status, ctype, len(data), extra or {})
        self.wfile.write(data)

    def _origin_ok(self):
        origin = self.headers.get("Origin")
        if not origin:
            return True
        try:
            oh = urlparse(origin).netloc
        except ValueError:
            return False
        host = self.headers.get("Host") or ""
        return bool(oh) and oh == host

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)
        try:
            if path == "/healthz":
                info = sync_info()
                rows = 0
                ok = HEALTH_DB.exists()
                try:
                    rows = len(read_health_rows())
                except sqlite3.Error as e:
                    ok = False
                    info["db_error"] = str(e)
                return self._send_json({
                    "ok": ok and rows > 0, "version": VERSION, "service": "sealth",
                    "samples": rows, **info,
                })
            if path == "/api/health":
                return self._send_json(build_payload())
            if path == "/api/export.json":
                data = json.dumps(build_payload(), separators=(",", ":"), default=str).encode()
                return self._send_bytes(data, "application/json", extra={
                    "Content-Disposition": 'attachment; filename="health-export.json"',
                    "Cache-Control": "no-store"})
            if path == "/api/export.csv":
                data = export_csv(build_payload()).encode()
                return self._send_bytes(data, "text/csv; charset=utf-8", extra={
                    "Content-Disposition": 'attachment; filename="health-export.csv"',
                    "Cache-Control": "no-store"})
            if path in ("/manifest.webmanifest", "/manifest.json"):
                return self._static_file("manifest.webmanifest")
            if path == "/sw.js":
                return self._static_file("sw.js", extra={"Cache-Control": "no-cache", "Service-Worker-Allowed": "/"})
            if path in ("/", "/index.html"):
                return self._static_file("index.html", extra={"Cache-Control": "no-cache"})
            if path.startswith("/api/"):
                return self._send_error_json(404, "not found")
            return self._static_file(path.lstrip("/"))
        except Exception as e:
            sys.stderr.write(f"GET {path} failed: {e!r}\n")
            return self._send_error_json(500, "server error")

    def _static_file(self, rel, extra=None):
        static_root = STATIC_DIR.resolve()
        try:
            target = (STATIC_DIR / rel).resolve()
            target.relative_to(static_root)
        except (ValueError, OSError):
            return self._send_error_json(404, "not found")
        if not target.is_file():
            return self._send_error_json(404, "not found")
        ctype = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        if target.suffix == ".webmanifest":
            ctype = "application/manifest+json"
        if target.suffix == ".js":
            ctype = "text/javascript; charset=utf-8"
        if target.suffix == ".css":
            ctype = "text/css; charset=utf-8"
        if target.suffix == ".html":
            ctype = "text/html; charset=utf-8"
        hdrs = {"Cache-Control": "no-cache"}
        if target.suffix in (".png", ".svg", ".ico"):
            hdrs = {"Cache-Control": "public, max-age=86400"}
        if extra:
            hdrs.update(extra)
        data = target.read_bytes()
        return self._send_bytes(data, ctype, extra=hdrs)

    def do_POST(self):
        if not self._origin_ok():
            return self._send_error_json(403, "cross-origin request refused")
        length = int(self.headers.get("Content-Length") or 0)
        if length > 64 * 1024:
            return self._send_error_json(413, "body too large")
        ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip()
        if ctype != "application/json":
            return self._send_error_json(415, "application/json required")
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
            if not isinstance(body, dict):
                raise ValueError("JSON object required")
        except (ValueError, json.JSONDecodeError) as e:
            return self._send_error_json(400, f"invalid JSON: {e}")
        path = urlparse(self.path).path
        try:
            if path == "/api/settings":
                return self._send_json({"ok": True, "settings": save_settings(body)})
            if path == "/api/checkin":
                return self._send_json({"ok": True, **save_checkin(body)})
            if path == "/api/manual":
                return self._send_json({"ok": True, **save_manual(body)})
            if path == "/api/manual/delete":
                return self._send_json({"ok": True, **delete_manual(body)})
            return self._send_error_json(404, "not found")
        except ValueError as e:
            return self._send_error_json(400, str(e))
        except Exception as e:
            sys.stderr.write(f"POST {path} failed: {e!r}\n")
            return self._send_error_json(500, "server error")


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8790)
    ap.add_argument("--bind", action="append", default=[])
    args = ap.parse_args()
    binds = args.bind or ["127.0.0.1"]
    init_app_db()
    servers = []
    for host in binds:
        srv = Server((host, args.port), Handler)
        servers.append(srv)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        print(f"sealth web listening on http://{host}:{args.port}", flush=True)
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        pass
    finally:
        for srv in servers:
            srv.shutdown()


if __name__ == "__main__":
    main()
