# Mini ACKO: container image.
#
# Concepts shown:
# - Base image: a small official Python image ("slim" = Debian without extras).
# - Layer caching: requirements are installed BEFORE the code is copied, so changing
#   a .py file does not reinstall every package on the next build.
# - Persistence: the SQLite file lives in /data, which you mount as a volume. A container's
#   own filesystem is thrown away when the container is removed; a volume is not.
# - Least privilege: the app runs as a normal user, not root.

FROM python:3.14-slim

# PYTHONDONTWRITEBYTECODE: no __pycache__ files inside the image.
# PYTHONUNBUFFERED: logs appear immediately in `docker logs`.
# ACKO_DB_PATH: database.py reads this, so the DB file goes into the /data volume.
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ACKO_DB_PATH=/data/acko_mini.db

WORKDIR /app

# 1. Dependencies first (cached layer).
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# 2. Then the code. .dockerignore keeps .venv, databases and caches out.
COPY app/ app/
COPY frontend/ frontend/

# 3. A non-root user that owns the data folder.
RUN useradd --create-home --uid 1000 acko \
    && mkdir /data \
    && chown acko:acko /data
USER acko

EXPOSE 8000

# Docker marks the container "healthy" when /health answers.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')" || exit 1

# --host 0.0.0.0: listen on every interface, otherwise the server is unreachable
# from outside the container. No --reload: that is for development only.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
