"""
Artifact storage utilities for capturing screenshots, traces, and logs
and uploading them to S3.
"""
import base64
import io
from datetime import datetime
from typing import Any, Optional, Union

import boto3
from sqlalchemy.orm import Session

from backend.app.core import settings
from backend.app.features.artifacts.models import Artifact


def get_s3_url(bucket_name: str, key: str, region: Optional[str] = None) -> str:
    """
    Generate properly formatted S3 URL based on region.

    Args:
        bucket_name: S3 bucket name
        key: Object key/path in the bucket
        region: AWS region (defaults to settings.AWS_REGION)

    Returns:
        Properly formatted S3 URL
    """
    region = region or settings.AWS_REGION or "us-east-1"

    # For us-east-1, use the standard format
    if region == "us-east-1":
        return f"https://{bucket_name}.s3.amazonaws.com/{key}"
    else:
        # For other regions, use the regional endpoint with hyphen
        return f"https://{bucket_name}.s3-{region}.amazonaws.com/{key}"


# Initialize the S3 client
def get_s3_client() -> Any:
    """Get configured S3 client based on environment"""
    if settings.S3_ENDPOINT_URL:
        # For local development with MinIO or custom S3 endpoint
        return boto3.client(
            "s3",
            endpoint_url=settings.S3_ENDPOINT_URL,
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
            region_name=settings.AWS_REGION,
        )
    else:
        # For production with AWS S3
        return boto3.client(
            "s3",
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
            region_name=settings.AWS_REGION,
        )


def upload_artifact(
    run_id: str,
    artifact_type: str,
    content: Union[bytes, str],
    filename: Optional[str] = None,
    content_type: Optional[str] = None,
    db: Optional[Session] = None,
) -> Optional[Artifact]:
    """
    Upload an artifact to S3 and create a database record.

    Args:
        run_id: The run ID this artifact belongs to
        artifact_type: Type of artifact ('screenshot', 'trace', 'log', 'video')
        content: The content of the artifact as bytes or base64 string
        filename: Optional custom filename (will be generated if not provided)
        content_type: Optional content type (mime type)
        db: Optional database session - if provided, will create Artifact record

    Returns:
        The Artifact model if db is provided, otherwise None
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

        # Create artifact record in database if session is provided
        if db is not None:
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

        return None

    except Exception:
        return None


def get_signed_url(s3_key: str, expires_in: int = 3600) -> Optional[str]:
    """
    Generate a signed URL for accessing an artifact in S3.

    Args:
        s3_key: The S3 key of the artifact
        expires_in: URL expiration time in seconds

    Returns:
        Signed URL string or None if error
    """
    try:
        s3_client = get_s3_client()
        url = s3_client.generate_presigned_url(
            "get_object",
            Params={"Bucket": settings.S3_BUCKET, "Key": s3_key},
            ExpiresIn=expires_in,
        )
        return str(url)
    except Exception:
        return None
