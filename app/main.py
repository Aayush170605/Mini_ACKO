"""
main.py: the entry point. Run with:  uvicorn app.main:app --reload

Concepts shown:
- Application lifecycle: `lifespan` runs code once at startup (create tables) before any
  request is served.
- Routers: each resource (customers, policies, claims) lives in its own file and is plugged in
  here. This keeps main.py tiny as the app grows.
- Auto-generated API docs: FastAPI builds an OpenAPI spec from your code. Open /docs.
- Serving a frontend: the same server hands out the HTML/CSS/JS in frontend/. Because the
  page and the API share one origin (host + port), the browser needs no CORS setup.
- Service discovery (the simple version): GET /config tells the page where the documents
  service lives. Core only hands out the URL; it never calls that service itself.
"""

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.database import DB_PATH, init_db
from app.routers import claims, customers, dashboard, policies

FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"


@asynccontextmanager
async def lifespan(app: FastAPI):
    # --- startup ---
    init_db()
    print(f"SQLite database ready at: {DB_PATH}")
    yield
    # --- shutdown --- (nothing to clean up: each request closes its own connection)


app = FastAPI(
    title="Mini ACKO API",
    description="A tiny insurance backend for learning: buy, renew and claim.",
    version="1.3.1",
    lifespan=lifespan,
)

app.include_router(customers.router)
app.include_router(policies.router)
app.include_router(claims.router)
app.include_router(dashboard.router)


@app.get("/health", tags=["Health"])
def health_check():
    """A health check: load balancers and monitoring hit an endpoint like this to see if
    the service is alive."""
    return {"status": "ok", "service": "mini-acko"}


# The documents service's address AS THE BROWSER SEES IT (in Docker Compose the services
# reach each other by name, but your browser still uses localhost ports).
DOCUMENTS_SERVICE_URL = os.environ.get("DOCUMENTS_SERVICE_URL", "http://127.0.0.1:8001").rstrip("/")


@app.get("/config", tags=["Health"])
def frontend_config():
    """Settings the web page needs: where to upload claim files."""
    return {"documents_service_url": DOCUMENTS_SERVICE_URL}


# --- Frontend ---------------------------------------------------------------------------
# /static/... serves the CSS and JS files as they are on disk.
app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")


# include_in_schema=False keeps this out of /docs: it is a web page, not part of the API.
@app.get("/", include_in_schema=False)
def frontend():
    return FileResponse(FRONTEND_DIR / "index.html")
