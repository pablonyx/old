from datetime import datetime
from typing import Any, Dict, List, Optional
from uuid import UUID

from pydantic import BaseModel, Field


class FileLibraryBase(BaseModel):
    display_name: str = Field(..., max_length=255)


class FileLibraryCreate(FileLibraryBase):
    pass


class FileLibraryUpdate(BaseModel):
    display_name: Optional[str] = Field(None, max_length=255)


class FileReferenceInfo(BaseModel):
    test_id: int
    test_name: str
    step_id: UUID
    step_description: str


class FileLibraryOut(FileLibraryBase):
    id: UUID
    file_name: str
    s3_key: str
    content_type: Optional[str]
    size_bytes: int
    checksum: Optional[str]
    uploaded_by: Optional[int]
    created_at: datetime
    updated_at: datetime
    reference_count: int = 0
    references: List[FileReferenceInfo] = []

    class Config:
        from_attributes = True
        from_attributes = True


class FileUploadResponse(BaseModel):
    file: FileLibraryOut
    upload_url: str  # Presigned S3 URL for upload


class BulkUpdateRequest(BaseModel):
    old_file_id: UUID
    new_file_id: UUID


class BulkDeleteRequest(BaseModel):
    file_ids: List[UUID]


class BulkDeleteResponse(BaseModel):
    deleted_count: int
    failed_count: int
    failed_files: List[
        Dict[str, Any]
    ] = []  # List of {file_id, reason} for failed deletions
    message: str
