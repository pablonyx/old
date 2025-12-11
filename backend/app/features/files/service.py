import mimetypes
import re
from datetime import datetime
from typing import Optional, Tuple

import boto3
from botocore.exceptions import ClientError

from backend.app.core import settings

# No crud imports needed in service.py

MAX_FILE_SIZE = 50 * 1024 * 1024  # 50MB

s3_client = boto3.client(
    "s3",
    aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
    aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
    region_name=settings.AWS_REGION,
)


def generate_s3_key(org_id: int, file_name: str) -> str:
    """Generate S3 key for file storage"""
    timestamp = datetime.utcnow().strftime("%Y%m%d_%H%M%S")

    # Get file extension
    name_parts = file_name.rsplit(".", 1)
    base_name = name_parts[0]
    extension = f".{name_parts[1]}" if len(name_parts) > 1 else ""

    # Sanitize filename - remove all special characters except alphanumeric, dash, underscore
    safe_base = re.sub(r"[^a-zA-Z0-9\-_]", "_", base_name)

    # Remove multiple consecutive underscores
    safe_base = re.sub(r"_+", "_", safe_base)

    # Trim underscores from start and end
    safe_base = safe_base.strip("_")

    # Ensure filename isn't empty after sanitization
    if not safe_base:
        safe_base = "file"

    # Limit length to prevent overly long S3 keys
    if len(safe_base) > 100:
        safe_base = safe_base[:100]

    safe_name = f"{safe_base}{extension}"

    return f"test-files/{org_id}/{timestamp}_{safe_name}"


def create_presigned_upload_url(s3_key: str, content_type: str, size: int) -> str:
    """Create presigned URL for direct S3 upload"""
    if size > MAX_FILE_SIZE:
        raise ValueError(f"File size exceeds maximum of {MAX_FILE_SIZE} bytes")

    url: str = s3_client.generate_presigned_url(
        "put_object",
        Params={
            "Bucket": settings.S3_BUCKET,
            "Key": s3_key,
            "ContentType": content_type,
            "ContentLength": size,
        },
        ExpiresIn=3600,  # 1 hour
    )
    return url


def create_presigned_download_url(s3_key: str) -> str:
    """Create presigned URL for file download"""
    url: str = s3_client.generate_presigned_url(
        "get_object",
        Params={"Bucket": settings.S3_BUCKET, "Key": s3_key},
        ExpiresIn=3600,  # 1 hour
    )
    return url


def delete_s3_file(s3_key: str) -> bool:
    """Delete file from S3"""
    try:
        s3_client.delete_object(Bucket=settings.S3_BUCKET, Key=s3_key)
        return True
    except ClientError:
        return False


def validate_file_upload(
    file_name: str, content_type: str, size: int
) -> Tuple[bool, Optional[str]]:
    """Validate file upload parameters"""
    if size > MAX_FILE_SIZE:
        return False, f"File size {size} exceeds maximum of {MAX_FILE_SIZE} bytes"

    # Validate content type
    allowed_types = [
        "application/pdf",
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/gif",
        "image/webp",
        "text/csv",
        "text/plain",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/zip",
        "application/json",
        "application/xml",
        "text/xml",
    ]

    if content_type not in allowed_types:
        # Try to guess from filename
        guessed_type, _ = mimetypes.guess_type(file_name)
        if guessed_type not in allowed_types:
            return False, f"File type {content_type} not allowed"

    return True, None
