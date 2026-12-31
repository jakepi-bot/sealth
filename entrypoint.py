#!/usr/bin/env python3
"""Sealth container entrypoint: run the ingest API and the web PWA together.

Usage:
  python entrypoint.py serve   start both servers (default)
  python entrypoint.py token   print the ingest bearer token (creates it if missing)
"""
from __future__ import annotations

import argparse
import os
import secrets
import signal
import subprocess
import sys
import time
from pathlib import Path


def data_dir() -> Path:
    return Path(os.environ.get(
        "SEALTH_DATA_DIR",
        "/data" if Path("/data").is_dir() else str(Path.home() / ".sealth")))


def token_file() -> Path:
    return Path(os.environ.get("SEALTH_TOKEN_FILE", str(data_dir() / "token")))


def ensure_token() -> str:
    env = os.environ.get("SEALTH_TOKEN", "").strip()
    if env:
        return env
    path = token_file()
    try:
        tok = path.read_text().strip()
    except OSError:
        tok = ""
    if tok:
        return tok
    path.parent.mkdir(parents=True, exist_ok=True)
    tok = secrets.token_urlsafe(24)
    fd = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(tok + "\n")
    return tok


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("command", nargs="?", default="serve", choices=["serve", "token"])
    args = ap.parse_args()
    if args.command == "token":
        print(ensure_token())
        return 0

    ensure_token()
    data_dir().mkdir(parents=True, exist_ok=True)
    here = Path(__file__).resolve().parent
    env = os.environ.copy()
    env.setdefault("SEALTH_DATA_DIR", str(data_dir()))
    ingest_port = env.get("SEALTH_INGEST_PORT", "8768")
    web_port = env.get("SEALTH_WEB_PORT", "8080")

    procs = [
        subprocess.Popen(
            [sys.executable, str(here / "server" / "ingest.py"),
             "--host", "0.0.0.0", "--port", ingest_port], env=env),
        subprocess.Popen(
            [sys.executable, str(here / "web" / "app.py"),
             "--bind", "0.0.0.0", "--port", web_port], env=env),
    ]

    stop = False

    def handle(signum, _frame):
        nonlocal stop
        stop = True

    signal.signal(signal.SIGTERM, handle)
    signal.signal(signal.SIGINT, handle)
    try:
        while not stop:
            for p in procs:
                rc = p.poll()
                if rc is not None:
                    sys.stderr.write(f"sealth: child exited rc={rc}\n")
                    return rc or 1
            time.sleep(0.5)
    finally:
        for p in procs:
            try:
                p.terminate()
            except OSError:
                pass
        for p in procs:
            try:
                p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                p.kill()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
