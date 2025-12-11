"""
Encryption utilities for sensitive data.
Uses Fernet symmetric encryption from the cryptography library.
"""
import base64
import json
from typing import Any, Dict, Optional

from cryptography.fernet import Fernet

from backend.app.core.category_logger import get_logger
from backend.app.core.config import settings

logger = get_logger(__name__)


class CryptoService:
    """Service for encrypting and decrypting sensitive data."""

    def __init__(self, encryption_key: Optional[str] = None) -> None:
        """
        Initialize the crypto service with an encryption key.

        Args:
            encryption_key: Base64-encoded Fernet key. If not provided,
                          uses JWT_SECRET from settings as a fallback.
        """
        if encryption_key:
            self._fernet = Fernet(encryption_key.encode())
        else:
            # Use JWT_SECRET as a fallback for now
            # In production, this should be a separate ENCRYPTION_KEY
            key = base64.urlsafe_b64encode(
                settings.JWT_SECRET[:32].ljust(32, "0").encode()
            )
            self._fernet = Fernet(key)

    def encrypt_dict(self, data: Dict[str, Any]) -> str:
        """
        Encrypt a dictionary to a string.

        Args:
            data: Dictionary to encrypt

        Returns:
            Base64-encoded encrypted string
        """
        try:
            json_str = json.dumps(data, sort_keys=True)
            encrypted_bytes = self._fernet.encrypt(json_str.encode())
            return encrypted_bytes.decode()
        except Exception as e:
            logger.warning(f"Failed to encrypt data: {str(e)}")
            raise ValueError("Encryption failed") from e

    def decrypt_dict(self, encrypted_data: str) -> Dict[str, Any]:
        """
        Decrypt a string back to a dictionary.

        Args:
            encrypted_data: Base64-encoded encrypted string

        Returns:
            Decrypted dictionary
        """
        try:
            decrypted_bytes = self._fernet.decrypt(encrypted_data.encode())
            json_str = decrypted_bytes.decode()
            result: Dict[str, Any] = json.loads(json_str)
            return result
        except Exception as e:
            logger.warning(f"Failed to decrypt data: {str(e)}")
            raise ValueError("Decryption failed") from e

    def encrypt_string(self, data: str) -> str:
        """
        Encrypt a string.

        Args:
            data: String to encrypt

        Returns:
            Base64-encoded encrypted string
        """
        try:
            encrypted_bytes = self._fernet.encrypt(data.encode())
            return encrypted_bytes.decode()
        except Exception as e:
            logger.warning(f"Failed to encrypt string: {str(e)}")
            raise ValueError("Encryption failed") from e

    def decrypt_string(self, encrypted_data: str) -> str:
        """
        Decrypt a string.

        Args:
            encrypted_data: Base64-encoded encrypted string

        Returns:
            Decrypted string
        """
        try:
            decrypted_bytes = self._fernet.decrypt(encrypted_data.encode())
            return decrypted_bytes.decode()
        except Exception as e:
            logger.warning(f"Failed to decrypt string: {str(e)}")
            raise ValueError("Decryption failed") from e


# Global instance using default key
crypto_service = CryptoService()


def generate_encryption_key() -> str:
    """
    Generate a new Fernet encryption key.

    Returns:
        Base64-encoded encryption key
    """
    return Fernet.generate_key().decode()
