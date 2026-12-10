"""
main.py: the documents service. Run with:
    uvicorn documents_service.main:app --reload --port 8001 --env-file .env

Concepts shown:
- A microservice: its own process, port, database, files and audit log. It reaches the core
  service only over HTTP (core_client.py), never by importing core's code.
- CORS (Cross-Origin Resource Sharing): the UI page comes from core (port 8000). A browser
  only lets that page call THIS service (port 8001, a different "origin") if we answer with
  the right Access-Control-Allow-Origin header. CORSMiddleware does that for the origins
  in ALLOWED_ORIGINS, and for nobody else.
- Middleware: code that wraps every request. The size check below rejects an oversized
  upload by its Content-Length header BEFORE the body is read (a real server would also
  set a limit in its proxy, e.g. nginx's client_max_body_size).
- Middleware order: the middleware added LAST runs FIRST. CORS is added last, so even our
  early 413 answer carries CORS headers and the browser can read it.
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from documents_service import storage
from documents_service.config import (
    ALLOWED_ORIGINS, CORE_API_URL, DB_PATH, GROQ_API_KEY, GROQ_MODEL,
    MAX_UPLOAD_BYTES, MAX_UPLOAD_MB, UPLOAD_DIR,
)
from documents_service.database import init_db
from documents_service.routers import documents
from documents_service.schemas import UploadRules

# The multipart envelope (boundaries, headers) adds a little on top of the file itself.
MULTIPART_ALLOWANCE = 64 * 1024


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    storage.ensure_upload_dir()
    print(f"Documents DB ready at: {DB_PATH}")
    print(f"Uploads folder: {UPLOAD_DIR}")
    print(f"Core service expected at: {CORE_API_URL}")
    print(f"AI check: {'on, model ' + GROQ_MODEL if GROQ_API_KEY else 'OFF (no GROQ_API_KEY): every file goes to a person'}")
    yield


app = FastAPI(
    title="Mini ACKO Documents Service",
    description="Claim file uploads (photos and PDFs) with an AI first check and a human final say.",
    version="1.0.0",
    lifespan=lifespan,
)


@app.middleware("http")
async def reject_oversized_uploads(request: Request, call_next):
    length = request.headers.get("content-length", "")
    if request.method == "POST" and length.isdigit() and int(length) > MAX_UPLOAD_BYTES + MULTIPART_ALLOWANCE:
        return JSONResponse(status_code=413, content={"detail": storage.TOO_BIG_MESSAGE})
    return await call_next(request)


app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

app.include_router(documents.router)


@app.get("/health", tags=["Health"])
def health_check():
    return {
        "status": "ok",
        "service": "mini-acko-documents",
        "ai_check": "on" if GROQ_API_KEY else "off",
        "model": GROQ_MODEL,
        "disk_free_mb": storage.disk_free_mb(),
    }


@app.get("/upload-rules", response_model=UploadRules, tags=["Health"])
def upload_rules():
    """The limits, for the UI to show and check before uploading. The server still checks."""
    return {
        "max_upload_mb": MAX_UPLOAD_MB,
        "allowed_types": list(storage.FILE_TYPES),
        "accept": storage.ACCEPT_HINT,
    }
