#!/usr/bin/env python3
"""Sealth health ingest API.

POST /health/v1 with Authorization: Bearer <token> (or X-Gadget-Token) and a
JSON body containing "samples": a newline-separated string (or list) of records:

    metric|start_iso|end_iso|value

Examples:
    sleep|2026-12-24T23:04:00-06:00|2026-12-24T23:44:00-06:00|Core
    steps|2026-12-25T00:00:00-06:00|2026-12-25T00:05:00-06:00|123

Raw request bodies are kept as JSON under <data>/raw/; parsed, deduplicated
samples go into <data>/health.db (SQLite). Data directory comes from
SEALTH_DATA_DIR (default /data, else ~/.sealth). Token comes from SEALTH_TOKEN
or <data>/token (generated on first start).
"""
import argparse
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import subprocess
import sys
import threading
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from zoneinfo import ZoneInfo

DATA_DIR = Path(os.environ.get("SEALTH_DATA_DIR", "/data" if Path("/data").is_dir() else Path.home() / ".sealth"))
TOKEN_FILE = Path(os.environ.get("SEALTH_TOKEN_FILE", str(DATA_DIR / "token")))
HEALTH_DIR = DATA_DIR
RAW_DIR = HEALTH_DIR / "raw"
DB_PATH = HEALTH_DIR / "health.db"
LOG_PATH = Path(os.environ.get("SEALTH_LOG_PATH", str(DATA_DIR / "health-ingest.log")))
TZ = ZoneInfo(os.environ.get("SEALTH_TZ", "UTC"))
MAX_BODY = 12 * 1024 * 1024
_lock = threading.Lock()

METRIC_ALIASES = {
    "sleep": "sleep",
    "sleep_analysis": "sleep",
    "sleepanalysis": "sleep",
    "steps": "steps",
    "step_count": "steps",
    "stepcount": "steps",
    "resting_heart_rate": "resting_heart_rate",
    "restingheartrate": "resting_heart_rate",
    "resting_hr": "resting_heart_rate",
    "heart_rate_variability": "hrv",
    "heartratevariability": "hrv",
    "hrv": "hrv",
    "active_energy": "active_energy",
    "activeenergyburned": "active_energy",
    "active_energy_burned": "active_energy",
    "calories": "active_energy",
    "heart_rate": "heart_rate",
    "heart_rate_bpm": "heart_rate",
    "heartrate": "heart_rate",
    "hr": "heart_rate",
    "blood_ox": "spo2",
    "bloodox": "spo2",
    "blood_oxygen": "spo2",
    "blood_oxygen_saturation": "spo2",
    "oxygen_saturation": "spo2",
    "spo2": "spo2",
    "distance": "distance",
    "walking_running_distance": "distance",
    "floors": "floors",
    "floors_climbed": "floors",
    "elevation_gain": "elevation_gain",
    "weight": "weight",
    "body_mass": "weight",
    "bodymass": "weight",
    "sleep_wrist_temperature": "sleep_wrist_temperature",
    "sleepwristtemperature": "sleep_wrist_temperature",
    "wrist_temperature": "sleep_wrist_temperature",
    "wristtemperature": "sleep_wrist_temperature",
}


def log(msg: str) -> None:
    try:
        LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
        with LOG_PATH.open("a") as f:
            f.write(f"{datetime.now(TZ).isoformat(timespec='seconds')} {msg}\n")
    except OSError:
        pass


def norm_metric(raw: str) -> str:
    key = re.sub(r"[^a-z0-9]+", "_", raw.strip().lower()).strip("_")
    return METRIC_ALIASES.get(key, key)


def parse_ts(raw: str) -> float:
    s = raw.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    # Accept "2026-12-25 06:00:00 -0600" too.
    m = re.match(r"^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})\s+([+-]\d{4})$", s)
    if m:
        s = f"{m.group(1)}T{m.group(2)}{m.group(3)[:3]}:{m.group(3)[3:]}"
    dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=TZ)
    return dt.timestamp()


def parse_samples(payload):
    if isinstance(payload, dict):
        if "samples" not in payload:
            raise ValueError(f"missing 'samples' field; top-level keys={list(payload)[:8]}")
        raw = payload.get("samples")
    else:
        raw = payload
    records = []

    def line_texts(value):
        if isinstance(value, str):
            return value.splitlines()
        if isinstance(value, list):
            out = []
            for item in value:
                if isinstance(item, dict):
                    out.append(item)
                elif isinstance(item, str):
                    out.extend(item.splitlines())
                elif isinstance(item, list):
                    out.extend(line_texts(item))
                else:
                    out.extend(line_texts(str(item)))
            return out
        if isinstance(value, dict):
            if any(k in value for k in ("metric", "type", "start", "start_date")):
                return [value]
            out = []
            for v in value.values():
                out.extend(line_texts(v))
            return out
        raise ValueError(f"samples must be a newline string or a list; got {type(value).__name__}")

    lines = line_texts(raw) if raw is not None else []
    for item in lines:
        if isinstance(item, dict):
            metric = str(item.get("metric") or item.get("type") or "")
            start = str(item.get("start") or item.get("start_date") or "")
            end = str(item.get("end") or item.get("end_date") or start)
            value = str(item.get("value") if item.get("value") is not None else "")
        else:
            text = str(item).strip()
            if not text:
                continue
            parts = [x.strip() for x in text.split("|")]
            if len(parts) < 4:
                continue
            metric, start, end, value = parts[0], parts[1], parts[2], "|".join(parts[3:])
        if not metric or not start:
            continue
        try:
            start_ts = parse_ts(start)
            end_ts = parse_ts(end) if end else start_ts
        except (TypeError, ValueError):
            continue
        if end_ts < start_ts:
            start_ts, end_ts = end_ts, start_ts
        metric = norm_metric(metric)
        value = value.strip()
        value_num = None
        try:
            value_num = float(value)
        except (TypeError, ValueError):
            pass
        end_date = datetime.fromtimestamp(end_ts, TZ).date().isoformat()
        records.append({
            "metric": metric,
            "start_ts": start_ts,
            "end_ts": end_ts,
            "value": value,
            "value_num": value_num,
            "end_date": end_date,
        })
    return records


def init_db():
    HEALTH_DIR.mkdir(parents=True, exist_ok=True)
    os.chmod(HEALTH_DIR, 0o700)
    conn = sqlite3.connect(DB_PATH)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS samples (
            metric TEXT NOT NULL,
            start_ts REAL NOT NULL,
            end_ts REAL NOT NULL,
            value TEXT NOT NULL,
            value_num REAL,
            end_date TEXT NOT NULL,
            source TEXT,
            received_at TEXT NOT NULL,
            PRIMARY KEY (metric, start_ts, end_ts, value)
        )
    """)
    conn.execute("CREATE INDEX IF NOT EXISTS idx_samples_end_date ON samples(end_date)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_samples_metric_date ON samples(metric, end_date)")
    conn.commit()
    conn.close()


def read_token() -> str:
    env = os.environ.get("SEALTH_TOKEN", "").strip()
    if env:
        return env
    try:
        return TOKEN_FILE.read_text().strip()
    except OSError:
        return ""


def ensure_token() -> str:
    """Return the bearer token, generating and persisting one on first run."""
    tok = read_token()
    if tok:
        return tok
    tok = secrets.token_urlsafe(24)
    TOKEN_FILE.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(str(TOKEN_FILE), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(tok + "\n")
    return tok


def save_raw(body: bytes, received_at: datetime, digest: str) -> None:
    day_dir = RAW_DIR / received_at.strftime("%Y-%m-%d")
    day_dir.mkdir(parents=True, exist_ok=True)
    os.chmod(RAW_DIR, 0o700)
    os.chmod(day_dir, 0o700)
    path = day_dir / f"{received_at.strftime('%H%M%S')}-{digest[:8]}.json"
    fd = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(body)




def store_records(records, source: str):
    now = datetime.now(TZ).isoformat(timespec="seconds")
    inserted = 0
    with _lock:
        conn = sqlite3.connect(DB_PATH)
        try:
            for r in records:
                cur = conn.execute(
                    "INSERT OR IGNORE INTO samples(metric,start_ts,end_ts,value,value_num,end_date,source,received_at) "
                    "VALUES(?,?,?,?,?,?,?,?)",
                    (r["metric"], r["start_ts"], r["end_ts"], r["value"],
                     r["value_num"], r["end_date"], source, now))
                inserted += cur.rowcount
            conn.commit()
        finally:
            conn.close()
    return inserted


class Handler(BaseHTTPRequestHandler):
    server_version = "HermesHealth/1.0"

    def _send(self, status: int, obj: dict):
        data = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _supplied_token(self):
        auth = ""
        alt = ""
        for k, v in self.headers.items():
            key = k.strip().lower()
            if key == "authorization":
                auth = (v or "").strip()
            elif key == "x-health-token":
                alt = (v or "").strip()
        if auth.lower().startswith("bearer"):
            return auth[6:].strip(), "bearer"
        if auth:
            return auth, "raw"
        if alt:
            return alt, "x-header"
        return "", "none"

    def _authorized(self) -> bool:
        token = read_token()
        supplied, _ = self._supplied_token()
        return bool(token and supplied) and hmac.compare_digest(supplied, token)

    def do_GET(self):
        if self.path.split("?", 1)[0] not in ("/health", "/health/v1"):
            self._send(404, {"ok": False, "error": "not found"})
            return
        if not self._authorized():
            self._send(401, {"ok": False, "error": "unauthorized"})
            return
        try:
            conn = sqlite3.connect(DB_PATH)
            total = conn.execute("SELECT COUNT(*) FROM samples").fetchone()[0]
            last = conn.execute("SELECT MAX(received_at) FROM samples").fetchone()[0]
            conn.close()
            self._send(200, {"ok": True, "service": "hermes-health-ingest",
                             "samples": total, "last_received_at": last})
        except Exception as e:
            self._send(500, {"ok": False, "error": str(e)})

    def do_POST(self):
        if self.path.split("?", 1)[0] != "/health/v1":
            self._send(404, {"ok": False, "error": "not found"})
            return
        if not self._authorized():
            supplied, scheme = self._supplied_token()
            expected = read_token()
            prefix = 0
            for a, b in zip(supplied, expected):
                if a != b:
                    break
                prefix += 1
            log(f"POST unauthorized from {self.client_address[0]} path={self.path} "
                f"ua={self.headers.get('User-Agent', '')[:80]!r} scheme={scheme} "
                f"supplied_len={len(supplied)} expected_len={len(expected)} "
                f"prefix_match={prefix} header_names={[k for k, _ in self.headers.items()]!r}")
            self._send(401, {"ok": False, "error": "unauthorized"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY:
            self._send(400, {"ok": False, "error": "invalid body size"})
            return
        body = self.rfile.read(length)
        digest = hashlib.sha256(body).hexdigest()
        received_at = datetime.now(TZ)
        save_raw(body, received_at, digest)
        try:
            payload = json.loads(body.decode("utf-8"))
            records = parse_samples(payload)
        except Exception as e:
            preview = body[:500].decode("utf-8", "replace")
            log(f"POST bad payload from {self.client_address[0]}: {e}; preview={preview!r}")
            self._send(400, {"ok": False, "error": f"bad payload: {e}"})
            return
        source = ""
        if isinstance(payload, dict):
            source = str(payload.get("source") or "")[:80]
        inserted = store_records(records, source)
        log(f"POST from {self.client_address[0]} parsed={len(records)} inserted={inserted} sha={digest[:12]}")
        self._send(200, {"ok": True, "parsed": len(records), "inserted": inserted,
                         "duplicates": len(records) - inserted})

    def log_message(self, fmt, *args):
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=8768)
    args = ap.parse_args()
    os.umask(0o077)
    init_db()
    ensure_token()
    srv = ThreadingHTTPServer((args.host, args.port), Handler)
    log(f"listening on {args.host}:{args.port}")
    srv.serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
