"""S3 service for handling file uploads to AWS S3."""
import base64
import logging
import uuid
from typing import Optional, Tuple

import boto3

from backend.app.core.config import settings

logger = logging.getLogger(__name__)


class S3Service:
    """Service for handling S3 operations."""

    def __init__(self) -> None:
        """Initialize S3 client."""
        self.s3_client = boto3.client(
            "s3",
            region_name=settings.AWS_REGION or settings.S3_REGION,
        )
        self.bucket_name = settings.S3_PROFILE_PHOTOS_BUCKET

    def upload_profile_image(
        self, user_id: int, data_url: str
    ) -> Tuple[bool, Optional[str], Optional[str]]:
        """
        Upload a user profile image to S3.

        Args:
            user_id: User ID
            data_url: Base64 data URL of the image

        Returns:
            Tuple of (success, url, error_message)
        """
        try:
            # Extract content type and base64 data
            content_type = data_url.split(";")[0].split(":")[1]
            file_extension = content_type.split("/")[1]
            if file_extension == "jpeg":
                file_extension = "jpg"

            # Extract the base64 data
            base64_data = data_url.split(",")[1]
            image_data = base64.b64decode(base64_data)

            # Generate S3 key
            filename = f"users/{user_id}/profile.{file_extension}"

            # Upload to S3
            self.s3_client.put_object(
                Bucket=self.bucket_name,
                Key=filename,
                Body=image_data,
                ContentType=content_type,
                CacheControl="max-age=31536000",  # Cache for 1 year
            )

            # Generate the public URL
            url = f"https://{self.bucket_name}.s3.{settings.AWS_REGION or settings.S3_REGION}.amazonaws.com/{filename}"

            logger.info(f"Successfully uploaded profile image for user {user_id} to S3")
            return True, url, None

        except Exception as e:
            error_msg = f"Failed to upload profile image to S3: {str(e)}"
            logger.error(error_msg)
            return False, None, error_msg

    def upload_organization_logo(
        self, org_id: int, data_url: str
    ) -> Tuple[bool, Optional[str], Optional[str]]:
        """
        Upload an organization logo to S3.

        Args:
            org_id: Organization ID
            data_url: Base64 data URL of the image

        Returns:
            Tuple of (success, url, error_message)
        """
        try:
            # Extract content type and base64 data
            content_type = data_url.split(";")[0].split(":")[1]
            file_extension = content_type.split("/")[1]
            if file_extension == "jpeg":
                file_extension = "jpg"

            # Extract the base64 data
            base64_data = data_url.split(",")[1]
            image_data = base64.b64decode(base64_data)

            # Generate S3 key with UUID to allow multiple versions
            unique_id = str(uuid.uuid4())
            filename = f"organizations/{org_id}/logo_{unique_id}.{file_extension}"

            # Upload to S3
            self.s3_client.put_object(
                Bucket=self.bucket_name,
                Key=filename,
                Body=image_data,
                ContentType=content_type,
                CacheControl="max-age=31536000",  # Cache for 1 year
            )

            # Generate the public URL
            url = f"https://{self.bucket_name}.s3.{settings.AWS_REGION or settings.S3_REGION}.amazonaws.com/{filename}"

            logger.info(f"Successfully uploaded logo for organization {org_id} to S3")
            return True, url, None

        except Exception as e:
            error_msg = f"Failed to upload organization logo to S3: {str(e)}"
            logger.error(error_msg)
            return False, None, error_msg

    def delete_profile_image(self, user_id: int) -> bool:
        """
        Delete all profile images for a user from S3.

        Args:
            user_id: User ID

        Returns:
            Success boolean
        """
        try:
            # List all objects with the user's profile prefix
            prefix = f"users/{user_id}/"
            response = self.s3_client.list_objects_v2(
                Bucket=self.bucket_name, Prefix=prefix
            )

            # Delete all found objects
            if "Contents" in response:
                for obj in response["Contents"]:
                    self.s3_client.delete_object(
                        Bucket=self.bucket_name, Key=obj["Key"]
                    )

            logger.info(f"Successfully deleted profile images for user {user_id}")
            return True

        except Exception as e:
            logger.error(f"Failed to delete profile images: {str(e)}")
            return False


# Create a singleton instance
s3_service = S3Service()
