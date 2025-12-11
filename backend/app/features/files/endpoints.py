from typing import Any, Dict, List
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from backend.app.core.category_logger import get_logger
from backend.app.core.db import get_db

logger = get_logger(__name__)
from backend.app.dependencies import get_current_user
from backend.app.features.users.schemas import SessionResponse

from .crud import (
    bulk_delete_files,
    bulk_update_references,
    create_file,
    delete_file,
    get_enriched_file_references,
    get_file_by_id,
    get_file_reference_count,
    get_org_files,
    update_file,
)
from .schemas import (
    BulkDeleteRequest,
    BulkDeleteResponse,
    BulkUpdateRequest,
    FileLibraryCreate,
    FileLibraryOut,
    FileLibraryUpdate,
    FileUploadResponse,
)
from .service import (
    create_presigned_download_url,
    create_presigned_upload_url,
    delete_s3_file,
    generate_s3_key,
    validate_file_upload,
)

router = APIRouter(prefix="/files", tags=["File Library"])


@router.get("", response_model=List[FileLibraryOut])
def list_files(
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> List[FileLibraryOut]:
    """List all files in the organization's library"""

    org = current_user.current_org
    files = get_org_files(db, org.id)

    # Transform to response model with enriched references
    result = []
    for file in files:
        # Get enriched reference information
        enriched_references = get_enriched_file_references(db, UUID(str(file.id)))

        # Create response model
        file_out = FileLibraryOut(
            id=file.id,
            display_name=file.display_name,
            file_name=file.file_name,
            s3_key=file.s3_key,
            content_type=file.content_type,
            size_bytes=file.size_bytes,
            checksum=file.checksum,
            uploaded_by=file.uploaded_by,
            created_at=file.created_at,
            updated_at=file.updated_at,
            reference_count=get_file_reference_count(db, UUID(str(file.id))),
            references=enriched_references,
        )
        result.append(file_out)

    return result


@router.post("/upload-request", response_model=FileUploadResponse)
def request_file_upload(
    file_name: str = Query(...),
    content_type: str = Query(...),
    size: int = Query(...),
    display_name: str = Query(None),
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> FileUploadResponse:
    """Request a presigned URL for file upload"""
    # Validate
    valid, error = validate_file_upload(file_name, content_type, size)
    if not valid:
        raise HTTPException(status_code=400, detail=error)

    # Generate S3 key
    s3_key = generate_s3_key(current_user.current_org.id, file_name)

    # Create presigned URL
    upload_url = create_presigned_upload_url(s3_key, content_type, size)

    # Create DB record
    file_create = FileLibraryCreate(display_name=display_name or file_name)
    db_file = create_file(
        db,
        file_create,
        current_user.current_org.id,
        current_user.user.id,
        file_name,
        s3_key,
        content_type,
        size,
    )

    # Convert to Pydantic model and add reference count
    db_file.reference_count = 0  # New file has no references
    file_out = FileLibraryOut.from_orm(db_file)

    return FileUploadResponse(file=file_out, upload_url=upload_url)


@router.get("/{file_id}", response_model=FileLibraryOut)
def get_file(
    file_id: UUID,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> FileLibraryOut:
    """Get file details"""
    db_file = get_file_by_id(db, file_id, current_user.current_org.id)
    if not db_file:
        raise HTTPException(status_code=404, detail="File not found")

    # Get enriched reference information
    enriched_references = get_enriched_file_references(db, file_id)

    # Create response model
    file_out = FileLibraryOut(
        id=db_file.id,
        display_name=db_file.display_name,
        file_name=db_file.file_name,
        s3_key=db_file.s3_key,
        content_type=db_file.content_type,
        size_bytes=db_file.size_bytes,
        checksum=db_file.checksum,
        uploaded_by=db_file.uploaded_by,
        created_at=db_file.created_at,
        updated_at=db_file.updated_at,
        reference_count=get_file_reference_count(db, file_id),
        references=enriched_references,
    )

    return file_out


@router.get("/{file_id}/download-url")
def get_download_url(
    file_id: UUID,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, str]:
    """Get presigned download URL"""
    db_file = get_file_by_id(db, file_id, current_user.current_org.id)
    if not db_file:
        raise HTTPException(status_code=404, detail="File not found")

    download_url = create_presigned_download_url(str(db_file.s3_key))

    return {
        "download_url": download_url,
        "file_name": str(db_file.file_name),
        "content_type": str(db_file.content_type),
    }


@router.patch("/{file_id}", response_model=FileLibraryOut)
def update_file_metadata(
    file_id: UUID,
    file_update: FileLibraryUpdate,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> FileLibraryOut:
    """Update file metadata"""
    # Verify ownership
    db_file = get_file_by_id(db, file_id, current_user.current_org.id)
    if not db_file:
        raise HTTPException(status_code=404, detail="File not found")

    updated = update_file(db, file_id, file_update)
    if not updated:
        raise HTTPException(status_code=404, detail="File not found")

    # Get enriched reference information
    enriched_references = get_enriched_file_references(db, file_id)

    # Create response model
    file_out = FileLibraryOut(
        id=updated.id,
        display_name=updated.display_name,
        file_name=updated.file_name,
        s3_key=updated.s3_key,
        content_type=updated.content_type,
        size_bytes=updated.size_bytes,
        checksum=updated.checksum,
        uploaded_by=updated.uploaded_by,
        created_at=updated.created_at,
        updated_at=updated.updated_at,
        reference_count=get_file_reference_count(db, file_id),
        references=enriched_references,
    )

    return file_out


@router.delete("/{file_id}")
def delete_file_endpoint(
    file_id: UUID,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, str]:
    """Delete a file"""
    # Verify ownership
    db_file = get_file_by_id(db, file_id, current_user.current_org.id)
    if not db_file:
        raise HTTPException(status_code=404, detail="File not found")

    # Check references
    ref_count = get_file_reference_count(db, file_id)
    if ref_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete file. It is referenced in {ref_count} test(s)",
        )

    # Delete from S3
    delete_s3_file(str(db_file.s3_key))

    # Delete from DB
    success = delete_file(db, file_id)
    if not success:
        raise HTTPException(status_code=400, detail="Failed to delete file")

    return {"message": "File deleted successfully"}


@router.post("/bulk-delete", response_model=BulkDeleteResponse)
def bulk_delete_files_endpoint(
    request: BulkDeleteRequest,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> BulkDeleteResponse:
    """Delete multiple files at once"""
    if not request.file_ids:
        raise HTTPException(status_code=400, detail="No file IDs provided")

    # Perform bulk delete
    deleted_count, failed_files, s3_keys_to_delete = bulk_delete_files(
        db, request.file_ids, current_user.current_org.id
    )

    # Delete successful files from S3
    for s3_key in s3_keys_to_delete:
        try:
            delete_s3_file(s3_key)
        except Exception as e:
            # Log the error but don't fail the entire operation
            # The file is already deleted from the database
            logger.warning("Failed to delete S3 file", s3_key=s3_key, error=str(e))

    failed_count = len(failed_files)
    len(request.file_ids)

    if deleted_count == 0:
        message = "No files were deleted"
    elif failed_count == 0:
        message = f"Successfully deleted {deleted_count} file{'s' if deleted_count > 1 else ''}"
    else:
        message = f"Deleted {deleted_count} file{'s' if deleted_count > 1 else ''}, {failed_count} failed"

    return BulkDeleteResponse(
        deleted_count=deleted_count,
        failed_count=failed_count,
        failed_files=failed_files,
        message=message,
    )


@router.post("/bulk-update", response_model=Dict[str, Any])
def bulk_update_file_references(
    request: BulkUpdateRequest,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """Replace all references to one file with another"""
    # Verify both files exist and belong to org
    old_file = get_file_by_id(db, request.old_file_id, current_user.current_org.id)
    new_file = get_file_by_id(db, request.new_file_id, current_user.current_org.id)

    if not old_file or not new_file:
        raise HTTPException(status_code=404, detail="File not found")

    updated_count = bulk_update_references(db, request.old_file_id, request.new_file_id)

    return {
        "message": f"Updated {updated_count} references",
        "updated_count": updated_count,
    }
