"""
schemas.py: the documents service's API contract.

Uploads arrive as multipart/form-data (a file), not JSON, so there is no "Create" model:
FastAPI's UploadFile describes the request instead. These models describe the responses.
"""

from typing import Optional

from pydantic import BaseModel


class DocumentOut(BaseModel):
    id: int
    claim_id: int
    original_name: str
    file_type: str                   # jpg / png / webp / pdf (detected from the bytes)
    size_bytes: int
    sha256: str
    ai_status: str                   # PENDING, PASSED, REJECTED or NEEDS_HUMAN
    ai_document_type: Optional[str]
    ai_reason: Optional[str]
    ai_model: Optional[str]
    ai_checked_at: Optional[str]
    created_at: str
    file_url: str                    # computed: where to download it, relative to this service
    same_file_in_claims: list[int]   # computed: OTHER claims that used exactly the same file


class UploadRules(BaseModel):
    """The upload limits, so the UI never hard-codes them (one source of truth)."""
    max_upload_mb: int
    allowed_types: list[str]
    accept: str                      # ready for <input type="file" accept="...">
