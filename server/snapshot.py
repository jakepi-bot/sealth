#!/usr/bin/env python3
"""Print a consistent SQLite snapshot of the health DB to stdout."""
import os
import sqlite3
import sys
import tempfile

src = os.path.expanduser("~/.hermes/health/health.db")
fd, tmp = tempfile.mkstemp(prefix="health-snap-", suffix=".db")
os.close(fd)
try:
    s = sqlite3.connect(f"file:{src}?mode=ro", uri=True)
    d = sqlite3.connect(tmp)
    s.backup(d)
    d.close()
    s.close()
    with open(tmp, "rb") as f:
        out = sys.stdout.buffer
        while True:
            chunk = f.read(1 << 20)
            if not chunk:
                break
            out.write(chunk)
finally:
    try:
        os.unlink(tmp)
    except OSError:
        pass
