"""Service for managing AI test generation recordings."""

from typing import Any, Optional

import boto3
import structlog
from botocore.exceptions import ClientError
from fastapi import HTTPException

from backend.app.core import settings

logger = structlog.get_logger(__name__)


class AIRecordingService:
    """Service for managing AI test generation recordings."""

    def __init__(self) -> None:
        """Initialize S3 client for recording management."""
        self.s3_client = boto3.client(
            "s3",
            region_name=settings.AWS_REGION or "us-east-1",
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
            aws_session_token=settings.AWS_SESSION_TOKEN
            if hasattr(settings, "AWS_SESSION_TOKEN")
            else None,
        )
        self.bucket_name = settings.S3_BUCKET or "keystone-runs-dev"

    async def get_recording_url(self, job_id: str) -> Optional[str]:
        """Generate a presigned URL for the recording."""
        key = f"ai-recordings/{job_id}/rrweb.ndjson.gz"

        try:
            url = self.s3_client.generate_presigned_url(
                "get_object",
                Params={"Bucket": self.bucket_name, "Key": key},
                ExpiresIn=3600,  # 1 hour
            )
            logger.info("Generated presigned URL for recording", job_id=job_id)
            return url  # type: ignore[no-any-return]
        except ClientError as e:
            logger.error(
                "Failed to generate presigned URL", job_id=job_id, error=str(e)
            )
            return None

    async def stream_recording(self, job_id: str) -> Any:
        """Stream recording data for playback."""
        key = f"ai-recordings/{job_id}/rrweb.ndjson.gz"

        try:
            response = self.s3_client.get_object(Bucket=self.bucket_name, Key=key)

            # Stream the gzipped content
            for chunk in response["Body"].iter_chunks(
                chunk_size=1024 * 1024
            ):  # 1MB chunks
                yield chunk

        except ClientError as e:
            logger.error("Failed to stream recording", job_id=job_id, error=str(e))
            if e.response["Error"]["Code"] == "NoSuchKey":
                raise HTTPException(
                    status_code=404, detail="Recording not found"
                ) from e
            else:
                raise HTTPException(
                    status_code=500, detail="Failed to retrieve recording"
                ) from e

    def check_recording_exists(self, job_id: str) -> bool:
        """Check if a recording exists for a given job ID."""
        key = f"ai-recordings/{job_id}/rrweb.ndjson.gz"

        try:
            self.s3_client.head_object(Bucket=self.bucket_name, Key=key)
            return True
        except ClientError:
            return False


# Dependency injection helper
def get_recording_service() -> AIRecordingService:
    """Get an instance of the recording service."""
    return AIRecordingService()
