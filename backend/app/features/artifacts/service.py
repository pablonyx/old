"""Artifact service module."""

import base64
import io
from datetime import datetime
from typing import Dict, Optional, Union

from sqlalchemy.orm import Session

from backend.app.core import settings
from backend.app.core.category_logger import get_logger

logger = get_logger(__name__)
from backend.app.features.artifacts.models import Artifact
from backend.app.features.runs.models import Run
from backend.app.utils.artifact_storage import get_s3_client, get_signed_url


def get_artifact_with_url(
    db: Session, artifact_id: int, expiry: int = 3600
) -> Optional[Dict[str, Union[Artifact, str]]]:
    """
    Get an artifact by ID and generate a signed URL for it.

    Args:
        db: Database session
        artifact_id: The ID of the artifact
        expiry: URL expiration time in seconds (default: 1 hour)

    Returns:
        Dictionary with artifact details and URL, or None if not found/accessible
    """
    # Get the artifact from the database
    artifact = db.query(Artifact).filter(Artifact.id == artifact_id).first()

    if not artifact:
        return None

    # Get the URL
    url = get_signed_url(artifact.s3_key, expires_in=expiry)

    if not url:
        return None

    return {"artifact": artifact, "url": url}


def create_artifact(
    db: Session,
    run_id: str,
    artifact_type: str,
    content: Union[bytes, str],
    filename: Optional[str] = None,
    content_type: Optional[str] = None,
) -> Optional[Artifact]:
    """
    Create a new artifact for a run.

    Args:
        db: Database session
        run_id: The run ID this artifact belongs to
        artifact_type: Type of artifact ('screenshot', 'trace', 'log', 'video')
        content: The content of the artifact as bytes or base64 string
        filename: Optional custom filename (will be generated if not provided)
        content_type: Optional content type (mime type)

    Returns:
        Created Artifact object or None if failed
    """
    try:
        # Generate filename if not provided
        if not filename:
            timestamp = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
            filename = f"{run_id}_{artifact_type}_{timestamp}"

            # Add appropriate extension
            if artifact_type == "screenshot":
                filename += ".jpg"
            elif artifact_type == "trace":
                filename += ".zip"
            elif artifact_type == "log":
                filename += ".txt"
            elif artifact_type == "video":
                filename += ".mp4"

        # Generate S3 key
        s3_key = f"runs/{run_id}/{artifact_type}/{filename}"

        # Convert content to bytes if it's a base64 string
        if isinstance(content, str) and content.startswith("data:image"):
            # Extract the base64 part from data URL
            content = base64.b64decode(content.split(",")[1])
        elif isinstance(content, str):
            content = content.encode("utf-8")

        # Default content types based on artifact type
        if not content_type:
            if artifact_type == "screenshot":
                content_type = "image/jpeg"
            elif artifact_type == "trace":
                content_type = "application/zip"
            elif artifact_type == "log":
                content_type = "text/plain"
            elif artifact_type == "video":
                content_type = "video/mp4"

        # Upload to S3
        s3_client = get_s3_client()
        s3_client.upload_fileobj(
            io.BytesIO(content),
            settings.S3_BUCKET,
            s3_key,
            ExtraArgs={"ContentType": content_type, "ACL": "private"},
        )

        # Create artifact record in database
        artifact = Artifact(
            run_id=run_id,
            type=artifact_type,
            s3_key=s3_key,
            created_at=datetime.utcnow(),
        )
        db.add(artifact)
        db.commit()
        db.refresh(artifact)
        return artifact

    except Exception as e:
        logger.error("Error creating artifact", error=str(e))
        db.rollback()
        return None


def verify_artifact_access(db: Session, artifact_id: int, organization_id: int) -> bool:
    """
    Verify that the artifact belongs to the given organization.

    Args:
        db: Database session
        artifact_id: The ID of the artifact
        organization_id: The organization ID to check against

    Returns:
        True if the artifact belongs to the organization, False otherwise
    """
    # Query the artifact and join to the run to check organization ownership
    result = (
        db.query(Artifact, Run)
        .join(Run, Artifact.run_id == Run.id)
        .filter(Artifact.id == artifact_id, Run.organization_id == organization_id)
        .first()
    )

    return result is not None
