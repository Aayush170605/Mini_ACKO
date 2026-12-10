"""
routers/documents.py: the endpoints of the documents service.

Concepts shown:
- File upload with multipart/form-data: `UploadFile` gives us a file-like object to stream
  from, instead of the whole file in memory.
- Status codes for uploads: 201 Created, 413 Payload Too Large, 415 Unsupported Media Type,
  404 (no such claim, says core), 503 Service Unavailable (core is down).
- Background tasks: the AI check takes a few seconds, so the upload answers 201 straight away
  with ai_status=PENDING and the check runs after the response is sent. The UI asks again
  until the status changes ("polling").
- 202 Accepted (recheck): "we have accepted the work, it will finish later".
- Keeping disk and database in step: if saving the row fails, the file is deleted again.
- Nested resources: /claims/{id}/documents lists the documents OF a claim.
- Reads don't call core, so files stay visible even when core is down.
"""

import sqlite3
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, UploadFile, status
from fastapi.responses import FileResponse

from documents_service import ai_check, core_client, storage
from documents_service.database import get_connection, get_db, log_event
from documents_service.schemas import DocumentOut

router = APIRouter(tags=["Documents"])

# Plain words for the audit log.
AI_STATUS_WORDS = {"PASSED": "passed the AI check", "REJECTED": "was rejected by the AI check",
                   "NEEDS_HUMAN": "needs a person to check it"}


# --- helpers ------------------------------------------------------------------------------

def get_document_or_404(db: sqlite3.Connection, document_id: int) -> sqlite3.Row:
    row = db.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Document {document_id} not found")
    return row


def claim_from_core_or_error(claim_id: int) -> dict:
    """Ask core about the claim. 404 if it doesn't exist, 503 if core can't be reached."""
    try:
        claim = core_client.get_claim_context(claim_id)
    except core_client.CoreUnavailable:
        raise HTTPException(
            status_code=503,
            detail="We can't reach the main Mini ACKO service right now, so files can't be added. Please try again soon.",
        )
    if claim is None:
        raise HTTPException(status_code=404, detail=f"Claim {claim_id} not found")
    return claim


def document_out(db: sqlite3.Connection, row: sqlite3.Row) -> dict:
    """A document row plus computed fields (never stored, worked out on every read)."""
    document = dict(row)
    document.pop("stored_name")  # internal detail: where it sits on OUR disk
    document["file_url"] = f"/documents/{row['id']}/file"
    others = db.execute(
        "SELECT DISTINCT claim_id FROM documents WHERE sha256 = ? AND claim_id != ? ORDER BY claim_id",
        (row["sha256"], row["claim_id"]),
    ).fetchall()
    document["same_file_in_claims"] = [r["claim_id"] for r in others]
    return document


def run_ai_check(document_id: int, claim: dict) -> None:
    """
    Background task. It runs AFTER the response was sent, when the request's DB connection
    is already closed, so it opens (and closes) its own.
    """
    conn = get_connection()
    try:
        row = conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
        if row is None:
            return
        path = storage.file_path(row["claim_id"], row["stored_name"])
        verdict = ai_check.check_document(path, row["file_type"], claim)
        with conn:
            conn.execute(
                """
                UPDATE documents
                SET ai_status = ?, ai_document_type = ?, ai_reason = ?, ai_model = ?,
                    ai_checked_at = datetime('now')
                WHERE id = ?
                """,
                (verdict["ai_status"], verdict["ai_document_type"], verdict["ai_reason"],
                 verdict["ai_model"], document_id),
            )
            log_event(
                conn, f"DOCUMENT_AI_{verdict['ai_status']}",
                f"{row['original_name']} for claim #{row['claim_id']} {AI_STATUS_WORDS[verdict['ai_status']]}",
                claim_id=row["claim_id"], document_id=document_id,
            )
    finally:
        conn.close()


# --- endpoints ----------------------------------------------------------------------------

@router.post("/claims/{claim_id}/documents", response_model=DocumentOut, status_code=status.HTTP_201_CREATED)
def upload_document(
    claim_id: int,
    file: UploadFile,
    background_tasks: BackgroundTasks,
    db: sqlite3.Connection = Depends(get_db),
):
    """Upload one photo or PDF for a claim. The AI check starts in the background."""
    claim = claim_from_core_or_error(claim_id)

    try:
        saved = storage.save_upload(file.file, claim_id)
    except storage.UnsupportedFileType:
        raise HTTPException(status_code=415, detail=storage.WRONG_TYPE_MESSAGE)
    except storage.FileTooBig:
        raise HTTPException(status_code=413, detail=storage.TOO_BIG_MESSAGE)

    name = storage.display_name(file.filename)
    try:
        with db:
            cursor = db.execute(
                """
                INSERT INTO documents (claim_id, original_name, stored_name, file_type, size_bytes, sha256)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (claim_id, name, saved["stored_name"], saved["file_type"], saved["size_bytes"], saved["sha256"]),
            )
            log_event(
                db, "DOCUMENT_UPLOADED",
                f"{name} ({storage.FILE_TYPES[saved['file_type']]['label']}, {storage.human_size(saved['size_bytes'])}) "
                f"was added to claim #{claim_id}",
                claim_id=claim_id, document_id=cursor.lastrowid,
            )
    except Exception:
        # The row was not saved (the transaction rolled back), so remove the file too.
        storage.delete_file(claim_id, saved["stored_name"])
        raise

    background_tasks.add_task(run_ai_check, cursor.lastrowid, claim)
    return document_out(db, get_document_or_404(db, cursor.lastrowid))


@router.get("/claims/{claim_id}/documents", response_model=list[DocumentOut])
def list_claim_documents(claim_id: int, db: sqlite3.Connection = Depends(get_db)):
    """All documents of one claim, oldest first."""
    rows = db.execute("SELECT * FROM documents WHERE claim_id = ? ORDER BY id", (claim_id,)).fetchall()
    return [document_out(db, r) for r in rows]


@router.get("/documents", response_model=list[DocumentOut])
def list_documents(
    ai_status: Optional[str] = None,
    limit: int = 500,
    db: sqlite3.Connection = Depends(get_db),
):
    """All documents, newest first (the Claims page loads these in one request)."""
    sql = "SELECT * FROM documents"
    params: list = []
    if ai_status is not None:
        sql += " WHERE ai_status = ?"
        params.append(ai_status.upper())
    sql += " ORDER BY id DESC LIMIT ?"
    params.append(limit)
    return [document_out(db, r) for r in db.execute(sql, params).fetchall()]


@router.get("/documents/{document_id}", response_model=DocumentOut)
def get_document(document_id: int, db: sqlite3.Connection = Depends(get_db)):
    return document_out(db, get_document_or_404(db, document_id))


@router.get("/documents/{document_id}/file")
def download_document(document_id: int, db: sqlite3.Connection = Depends(get_db)):
    """
    The file itself. The Content-Type is the one WE detected from its bytes, and
    `nosniff` tells the browser not to guess a different one (e.g. treat it as HTML).
    """
    row = get_document_or_404(db, document_id)
    path = storage.file_path(row["claim_id"], row["stored_name"])
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"The file for document {document_id} is missing on disk")
    return FileResponse(
        path,
        media_type=storage.FILE_TYPES[row["file_type"]]["media_type"],
        filename=row["original_name"],
        content_disposition_type="inline",  # show it in the browser tab instead of downloading
        headers={"X-Content-Type-Options": "nosniff"},
    )


@router.post("/documents/{document_id}/recheck", response_model=DocumentOut, status_code=status.HTTP_202_ACCEPTED)
def recheck_document(
    document_id: int,
    background_tasks: BackgroundTasks,
    db: sqlite3.Connection = Depends(get_db),
):
    """Run the AI check again (after a rate limit, an outage, or a server restart)."""
    row = get_document_or_404(db, document_id)
    claim = claim_from_core_or_error(row["claim_id"])
    with db:
        db.execute(
            """
            UPDATE documents
            SET ai_status = 'PENDING', ai_document_type = NULL, ai_reason = NULL,
                ai_model = NULL, ai_checked_at = NULL
            WHERE id = ?
            """,
            (document_id,),
        )
        log_event(db, "DOCUMENT_RECHECK", f"{row['original_name']} for claim #{row['claim_id']} is being checked again",
                  claim_id=row["claim_id"], document_id=document_id)
    background_tasks.add_task(run_ai_check, document_id, claim)
    return document_out(db, get_document_or_404(db, document_id))
