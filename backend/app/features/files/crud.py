import hashlib
from typing import Dict, List, Optional
from uuid import UUID

from sqlalchemy import and_
from sqlalchemy.orm import Session, joinedload

from backend.app.features.tests.models import Step, TestCase

from .models import FileLibrary, FileReference
from .schemas import FileLibraryCreate, FileLibraryUpdate, FileReferenceInfo


def get_org_files(db: Session, org_id: int) -> List[FileLibrary]:
    return (
        db.query(FileLibrary)
        .filter(FileLibrary.organization_id == org_id)
        .options(joinedload(FileLibrary.references))
        .order_by(FileLibrary.created_at.desc())
        .all()
    )


def get_enriched_file_references(db: Session, file_id: UUID) -> List[FileReferenceInfo]:
    """Get enriched reference information for a file with test names and step descriptions."""
    # Get raw references for this file
    references = db.query(FileReference).filter(FileReference.file_id == file_id).all()

    enriched_references = []
    for ref in references:
        # Get test name
        test_case = db.query(TestCase).filter(TestCase.id == ref.test_id).first()
        test_name = test_case.name if test_case else f"Test {ref.test_id}"

        # For step description, try to find matching step
        # Note: The step_id in FileReference appears to be UUID, but Step.id is Integer
        # This suggests they might not be directly related, so we'll provide a placeholder
        step_description = f"Step {ref.step_id}"

        # Try to find step by checking if step_id can be converted to int
        try:
            # If step_id is somehow an integer stored as UUID, try to find it
            step_int_id = int(str(ref.step_id).replace("-", ""))
            step = db.query(Step).filter(Step.id == step_int_id).first()
            if step and step.payload and isinstance(step.payload, dict):
                step_description = step.payload.get("description", step_description)
        except (ValueError, TypeError):
            # If conversion fails, keep the placeholder
            pass

        enriched_ref = FileReferenceInfo(
            test_id=ref.test_id,
            test_name=test_name,
            step_id=ref.step_id,
            step_description=step_description,
        )
        enriched_references.append(enriched_ref)

    return enriched_references


def get_file_by_id(db: Session, file_id: UUID, org_id: int) -> Optional[FileLibrary]:
    return (
        db.query(FileLibrary)
        .filter(and_(FileLibrary.id == file_id, FileLibrary.organization_id == org_id))
        .options(joinedload(FileLibrary.references))
        .first()
    )


def create_file(
    db: Session,
    file: FileLibraryCreate,
    org_id: int,
    user_id: int,
    file_name: str,
    s3_key: str,
    content_type: str,
    size: int,
) -> FileLibrary:
    # Calculate checksum placeholder (would be done during actual upload)
    checksum = hashlib.sha256(f"{s3_key}{size}".encode()).hexdigest()

    db_file = FileLibrary(
        organization_id=org_id,
        file_name=file_name,
        display_name=file.display_name,
        s3_key=s3_key,
        content_type=content_type,
        size_bytes=size,
        checksum=checksum,
        uploaded_by=user_id,
    )
    db.add(db_file)
    db.commit()
    db.refresh(db_file)
    return db_file


def update_file(
    db: Session, file_id: UUID, file_update: FileLibraryUpdate
) -> Optional[FileLibrary]:
    db_file = db.query(FileLibrary).filter(FileLibrary.id == file_id).first()
    if db_file:
        update_data = file_update.dict(exclude_unset=True)
        for field, value in update_data.items():
            setattr(db_file, field, value)
        db.commit()
        db.refresh(db_file)
    return db_file


def delete_file(db: Session, file_id: UUID) -> bool:
    # Check for references
    ref_count = db.query(FileReference).filter(FileReference.file_id == file_id).count()
    if ref_count > 0:
        return False

    db_file = db.query(FileLibrary).filter(FileLibrary.id == file_id).first()
    if db_file:
        db.delete(db_file)
        db.commit()
        return True
    return False


def add_file_reference(db: Session, file_id: UUID, test_id: int, step_id: UUID) -> None:
    # Remove any existing reference for this step
    db.query(FileReference).filter(
        and_(FileReference.test_id == test_id, FileReference.step_id == step_id)
    ).delete()

    db_ref = FileReference(file_id=file_id, test_id=test_id, step_id=step_id)
    db.add(db_ref)
    db.commit()


def bulk_update_references(db: Session, old_file_id: UUID, new_file_id: UUID) -> int:
    refs = db.query(FileReference).filter(FileReference.file_id == old_file_id).all()
    for ref in refs:
        # Use setattr to properly handle Column assignment
        ref.file_id = new_file_id  # type: ignore[assignment]
    db.commit()
    return len(refs)


def get_file_reference_count(db: Session, file_id: UUID) -> int:
    return db.query(FileReference).filter(FileReference.file_id == file_id).count()


def bulk_delete_files(
    db: Session, file_ids: List[UUID], org_id: int
) -> tuple[int, List[Dict[str, str]], List[str]]:
    """
    Bulk delete files. Returns (deleted_count, failed_files, s3_keys_to_delete).
    failed_files is a list of {file_id, reason} for files that couldn't be deleted.
    s3_keys_to_delete is a list of S3 keys that should be deleted.
    """
    deleted_count = 0
    failed_files: List[Dict[str, str]] = []
    s3_keys_to_delete: List[str] = []

    for file_id in file_ids:
        try:
            # Check if file exists and belongs to org
            db_file = get_file_by_id(db, file_id, org_id)
            if not db_file:
                failed_files.append(
                    {"file_id": str(file_id), "reason": "File not found"}
                )
                continue

            # Check for references
            ref_count = get_file_reference_count(db, file_id)
            if ref_count > 0:
                failed_files.append(
                    {
                        "file_id": str(file_id),
                        "reason": f"File is referenced in {ref_count} test(s)",
                    }
                )
                continue

            # Store S3 key before deletion
            s3_key: str = str(db_file.s3_key)

            # Delete the file from database
            if delete_file(db, file_id):
                deleted_count += 1
                s3_keys_to_delete.append(s3_key)
            else:
                failed_files.append(
                    {"file_id": str(file_id), "reason": "Failed to delete file"}
                )

        except Exception as e:
            failed_files.append({"file_id": str(file_id), "reason": f"Error: {str(e)}"})

    return deleted_count, failed_files, s3_keys_to_delete
