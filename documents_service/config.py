"""
config.py: every setting of the documents service, read from environment variables in ONE place.

Concepts shown:
- Configuration by environment: the same code runs on your laptop, in Docker and in the
  cloud. Only the environment changes (file paths, other services' URLs, secrets).
- Secrets come from the environment (filled from the .env file), never from the code.
  Nothing in this file contains a real key.
"""

import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent

# --- Our own data (no other service may touch these) --------------------------------------
DB_PATH = Path(os.environ.get("DOCS_DB_PATH", PROJECT_ROOT / "documents.db"))
UPLOAD_DIR = Path(os.environ.get("DOCS_UPLOAD_DIR", PROJECT_ROOT / "uploads"))

# --- Upload rules -------------------------------------------------------------------------
MAX_UPLOAD_MB = int(os.environ.get("MAX_UPLOAD_MB", "25"))
MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024

# --- Other services -----------------------------------------------------------------------
# How WE reach the core service. In Docker Compose this is http://core:8000 (the service
# name works as a host name inside the Compose network).
CORE_API_URL = os.environ.get("CORE_API_URL", "http://127.0.0.1:8000").rstrip("/")

# CORS: which web pages (origins) may call this service from a browser. The UI is served
# by core on port 8000, which is a different origin from us (port 8001).
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.environ.get("ALLOWED_ORIGINS", "http://127.0.0.1:8000,http://localhost:8000").split(",")
    if origin.strip()
]

# --- AI check (Groq) ----------------------------------------------------------------------
# Empty key = the AI check is switched off and every file goes to a person (NEEDS_HUMAN).
GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "")
GROQ_MODEL = os.environ.get("GROQ_MODEL", "qwen/qwen3.8-27b")
