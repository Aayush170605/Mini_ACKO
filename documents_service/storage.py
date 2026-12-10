"""
storage.py: putting uploaded files on disk safely. No HTTP and no SQL in here.

Concepts shown:
- Magic bytes: a file's TYPE is decided by its first bytes, not by its name or the
  Content-Type the client sends. Both of those are typed by the client and easy to fake
  ("virus.exe" renamed to "bill.jpg" still starts with "MZ", not with a JPEG header).
- Allow-list, not block-list: we name the few types we accept; everything else is refused.
- Streaming in chunks: a 25 MB file is read 1 MB at a time, so memory use stays small, and
  the size limit is checked on the bytes we actually received (a client can lie about size).
- Path traversal: we never build a path from the uploaded name ("../../app/main.py" would
  escape the uploads folder). Files are stored under a random UUID we choose.
- Hashing: sha256 of the content is a fingerprint. Same file, same hash, so we can warn a
  reviewer when one photo is used for two different claims (a classic fraud signal).
- Atomic save: write to "<name>.part" first, rename when complete. A crash mid-upload never
  leaves a half file under the real name.
"""

import hashlib
import shutil
import uuid
from pathlib import Path
from typing import BinaryIO

from documents_service.config import MAX_UPLOAD_BYTES, MAX_UPLOAD_MB, UPLOAD_DIR

CHUNK_SIZE = 1024 * 1024  # 1 MB

# The allow-list. media_type is what we send back when the file is downloaded.
# SVG and HTML are deliberately missing: they can contain JavaScript (XSS).
FILE_TYPES = {
    "jpg": {"media_type": "image/jpeg", "label": "JPG photo"},
    "png": {"media_type": "image/png", "label": "PNG image"},
    "webp": {"media_type": "image/webp", "label": "WebP image"},
    "pdf": {"media_type": "application/pdf", "label": "PDF"},
}

# For <input type="file" accept="...">: only a hint for the file picker, never trusted.
ACCEPT_HINT = ".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"

TOO_BIG_MESSAGE = f"This file is bigger than {MAX_UPLOAD_MB} MB. Please send a smaller photo or PDF."
WRONG_TYPE_MESSAGE = "This type of file is not accepted. Please send a photo (JPG, PNG or WebP) or a PDF."


class FileTooBig(Exception):
    pass


class UnsupportedFileType(Exception):
    pass


def detect_file_type(head: bytes) -> str | None:
    """Look at the first bytes ("magic bytes") and name the type, or None if not allowed."""
    if head.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    if head.startswith(b"%PDF-"):
        return "pdf"
    return None


def claim_folder(claim_id: int) -> Path:
    return UPLOAD_DIR / "claims" / str(claim_id)


def file_path(claim_id: int, stored_name: str) -> Path:
    # Both parts come from OUR database (an int and a uuid we generated), never from the user.
    return claim_folder(claim_id) / stored_name


def save_upload(source: BinaryIO, claim_id: int) -> dict:
    """
    Stream an uploaded file to disk. Returns its stored name, type, size and sha256.
    Raises UnsupportedFileType or FileTooBig; in both cases nothing is left on disk.
    """
    head = source.read(CHUNK_SIZE)
    file_type = detect_file_type(head)
    if file_type is None:
        raise UnsupportedFileType()

    folder = claim_folder(claim_id)
    folder.mkdir(parents=True, exist_ok=True)
    stored_name = f"{uuid.uuid4().hex}.{file_type}"
    final_path = folder / stored_name
    temp_path = folder / f"{stored_name}.part"

    sha256 = hashlib.sha256()
    size = 0
    try:
        with open(temp_path, "wb") as out:
            chunk = head
            while chunk:
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise FileTooBig()
                sha256.update(chunk)
                out.write(chunk)
                chunk = source.read(CHUNK_SIZE)
        temp_path.rename(final_path)
    except BaseException:
        temp_path.unlink(missing_ok=True)
        raise

    return {"stored_name": stored_name, "file_type": file_type, "size_bytes": size, "sha256": sha256.hexdigest()}


def delete_file(claim_id: int, stored_name: str) -> None:
    file_path(claim_id, stored_name).unlink(missing_ok=True)


def display_name(uploaded_name: str | None) -> str:
    """The name we SHOW. Some browsers send a full path ("C:\\Users\\me\\bill.pdf"), so keep
    only the last part. It is still only ever displayed (and escaped), never used as a path."""
    name = (uploaded_name or "").replace("\\", "/").split("/")[-1].strip()
    return name[:200] or "file"


def human_size(size_bytes: int) -> str:
    """1536000 -> '1.5 MB', for audit-log messages."""
    if size_bytes >= 1024 * 1024:
        return f"{size_bytes / (1024 * 1024):.1f} MB"
    return f"{max(1, round(size_bytes / 1024))} KB"


def ensure_upload_dir() -> None:
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def disk_free_mb() -> int:
    """Free space where uploads go; shown in /health so you notice before the disk is full."""
    return shutil.disk_usage(UPLOAD_DIR).free // (1024 * 1024)
