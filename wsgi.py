"""WSGI entrypoint for PythonAnywhere and production WSGI servers."""

from __future__ import annotations

import os
from dotenv import load_dotenv

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, ".env"))

import db  # noqa: E402
from app import app as application  # noqa: E402

# Ensure tables exist and default 9 accounts are seeded when running under WSGI
db.init_db()
