# Mini ACKO documents service: container image.
# Build from the PROJECT ROOT (docker compose does this for you):
#   docker build -f documents_service/Dockerfile -t mini-acko-documents .
#
# Concepts shown (same as the core Dockerfile, plus):
# - One image per service: this image contains ONLY documents_service/, not core's code.
#   Each service can be built, shipped and scaled on its own.
# - Secrets are NOT in the image: GROQ_API_KEY is passed in when the container starts
#   (docker compose reads it from .env). .dockerignore keeps .env out of the build.
# - Data lives in the /data volume: documents.db and every uploaded file.

FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DOCS_DB_PATH=/data/documents.db \
    DOCS_UPLOAD_DIR=/data/uploads \
    CORE_API_URL=http://core:8000

WORKDIR /app

# 1. Dependencies first (cached layer).
COPY documents_service/requirements.txt documents_service/requirements.txt
RUN pip install --no-cache-dir -r documents_service/requirements.txt

# 2. Then the code.
COPY documents_service/ documents_service/

# 3. A non-root user that owns the data folder.
RUN useradd --create-home --uid 1000 acko \
    && mkdir /data \
    && chown acko:acko /data
USER acko

EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8001/health')" || exit 1

CMD ["uvicorn", "documents_service.main:app", "--host", "0.0.0.0", "--port", "8001"]
