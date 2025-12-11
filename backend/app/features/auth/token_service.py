"""CLI Token Service for managing JWT tokens with refresh capability"""

import json
import secrets
from datetime import datetime, timedelta
from typing import Any, Dict, Optional
from uuid import uuid4

import jwt
from pydantic import BaseModel

from backend.app.core.config import settings
from backend.app.db.redis import redis_client


class TokenPair(BaseModel):
    """JWT token pair for CLI authentication"""

    access_token: str
    refresh_token: str
    token_type: str = "Bearer"
    expires_in: int = 3600  # seconds


class TokenClaims(BaseModel):
    """JWT token claims"""

    sub: str  # user_id
    org_id: int  # organization_id
    aud: str  # audience
    scope: list[str]  # permissions
    exp: int  # expiration timestamp
    iat: int  # issued at timestamp
    jti: Optional[str] = None  # JWT ID for tracking


class TokenService:
    """Manages CLI-specific JWT tokens with refresh capability"""

    def __init__(self) -> None:
        self.redis = redis_client
        self.access_token_lifetime = timedelta(hours=1)
        self.refresh_token_lifetime = timedelta(days=30)

    async def mint_cli_tokens(self, user_id: str, organization_id: int) -> TokenPair:
        """Generate new access and refresh tokens for CLI authentication"""

        # Generate unique token IDs
        access_jti = str(uuid4())
        refresh_jti = str(uuid4())
        token_family = str(uuid4())

        # Access token (1 hour)
        access_claims = {
            "sub": user_id,
            "org_id": organization_id,
            "aud": "keystone-cli",
            "scope": ["tests:read", "tests:write", "runs:read", "runs:write"],
            "exp": int((datetime.utcnow() + self.access_token_lifetime).timestamp()),
            "iat": int(datetime.utcnow().timestamp()),
            "jti": access_jti,
        }

        access_token = jwt.encode(access_claims, settings.JWT_SECRET, algorithm="HS256")

        # Refresh token (30 days)
        refresh_claims = {
            "sub": user_id,
            "org_id": organization_id,
            "token_family": token_family,
            "exp": int((datetime.utcnow() + self.refresh_token_lifetime).timestamp()),
            "iat": int(datetime.utcnow().timestamp()),
            "jti": refresh_jti,
        }

        refresh_token = jwt.encode(
            refresh_claims, settings.JWT_SECRET, algorithm="HS256"
        )

        # Store refresh token metadata in Redis
        refresh_metadata = {
            "user_id": user_id,
            "org_id": organization_id,
            "token_family": token_family,
            "created_at": datetime.utcnow().isoformat(),
            "access_jti": access_jti,
        }

        self.redis.setex(
            f"refresh:{refresh_jti}",
            int(self.refresh_token_lifetime.total_seconds()),
            json.dumps(refresh_metadata),
        )

        # Track active CLI sessions
        self.redis.sadd(f"cli_sessions:{user_id}", refresh_jti)

        return TokenPair(
            access_token=access_token,
            refresh_token=refresh_token,
            expires_in=int(self.access_token_lifetime.total_seconds()),
        )

    async def refresh_access_token(self, refresh_token: str) -> TokenPair:
        """Refresh access token using refresh token with rotation"""

        try:
            # Decode refresh token
            payload = jwt.decode(
                refresh_token, settings.JWT_SECRET, algorithms=["HS256"]
            )

            refresh_jti = payload.get("jti")
            if not refresh_jti:
                raise ValueError("Invalid refresh token: missing jti")

            # Get refresh token metadata
            metadata_json = self.redis.get(f"refresh:{refresh_jti}")
            if not metadata_json:
                raise ValueError("Invalid or expired refresh token")

            metadata = json.loads(metadata_json)

            # Implement refresh token rotation
            new_tokens = await self.mint_cli_tokens(
                user_id=metadata["user_id"], organization_id=metadata["org_id"]
            )

            # Invalidate old refresh token
            self.redis.delete(f"refresh:{refresh_jti}")
            self.redis.srem(f"cli_sessions:{metadata['user_id']}", refresh_jti)

            # Blacklist old access token if it still has time left
            if metadata.get("access_jti"):
                self.redis.setex(
                    f"blacklist:{metadata['access_jti']}",
                    int(self.access_token_lifetime.total_seconds()),
                    "revoked",
                )

            return new_tokens

        except jwt.ExpiredSignatureError as e:
            raise ValueError("Refresh token has expired") from e
        except jwt.InvalidTokenError as e:
            raise ValueError(f"Invalid refresh token: {str(e)}") from e

    async def revoke_tokens(
        self, access_token: Optional[str] = None, refresh_token: Optional[str] = None
    ) -> None:
        """Revoke CLI tokens"""

        if access_token:
            try:
                payload = jwt.decode(
                    access_token,
                    settings.JWT_SECRET,
                    algorithms=["HS256"],
                    options={"verify_exp": False},  # Allow revoking expired tokens
                )

                jti = payload.get("jti")
                if jti:
                    # Add to blacklist for remaining lifetime
                    ttl = max(
                        0, payload.get("exp", 0) - int(datetime.utcnow().timestamp())
                    )
                    if ttl > 0:
                        self.redis.setex(f"blacklist:{jti}", ttl, "revoked")
            except Exception:
                pass  # Ignore invalid tokens

        if refresh_token:
            try:
                payload = jwt.decode(
                    refresh_token,
                    settings.JWT_SECRET,
                    algorithms=["HS256"],
                    options={"verify_exp": False},
                )

                jti = payload.get("jti")
                user_id = payload.get("sub")

                if jti:
                    # Delete refresh token
                    self.redis.delete(f"refresh:{jti}")

                    # Remove from active sessions
                    if user_id:
                        self.redis.srem(f"cli_sessions:{user_id}", jti)
            except Exception:
                pass

    async def revoke_all_user_tokens(self, user_id: str) -> None:
        """Revoke all CLI tokens for a user"""

        # Get all active sessions
        session_jtis = self.redis.smembers(f"cli_sessions:{user_id}")

        # Revoke each refresh token
        for jti in session_jtis:
            self.redis.delete(f"refresh:{jti}")

        # Clear session set
        self.redis.delete(f"cli_sessions:{user_id}")

    async def validate_token(self, token: str) -> TokenClaims:
        """Validate and decode a JWT token"""

        try:
            # Decode token with some leeway for clock skew
            payload = jwt.decode(
                token,
                settings.JWT_SECRET,
                algorithms=["HS256"],
                audience="keystone-cli",
                options={"verify_iat": True},
                leeway=30000,  # 30 seconds leeway for clock differences
            )

            # Check if token is blacklisted
            jti = payload.get("jti")
            if jti and self.redis.get(f"blacklist:{jti}"):
                raise ValueError("Token has been revoked")

            return TokenClaims(**payload)

        except jwt.ExpiredSignatureError as e:
            raise ValueError("Token has expired") from e
        except jwt.InvalidAudienceError as e:
            raise ValueError("Invalid token audience") from e
        except jwt.InvalidTokenError as e:
            raise ValueError(f"Invalid token: {str(e)}") from e

    async def generate_device_code(self, client_id: str) -> Dict[str, Any]:
        """Generate device code for device flow authentication"""

        device_code = secrets.token_urlsafe(32)
        user_code = "".join(
            secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(8)
        )

        # Format user code for display (XXXX-XXXX)
        formatted_user_code = f"{user_code[:4]}-{user_code[4:]}"

        device_data = {
            "client_id": client_id,
            "created_at": datetime.utcnow().isoformat(),
            "status": "pending",
        }

        # Store device code data (5 minute expiry)
        self.redis.setex(f"device:{device_code}", 300, json.dumps(device_data))

        # Store user code mapping
        self.redis.setex(f"user_code:{user_code}", 300, device_code)

        return {
            "device_code": device_code,
            "user_code": formatted_user_code,
            "verification_uri": f"{settings.FRONTEND_URL}/device",
            "verification_uri_complete": f"{settings.FRONTEND_URL}/device?code={formatted_user_code}",
            "expires_in": 300,
            "interval": 5,
        }

    async def verify_device_code(
        self, user_code: str, user_id: str, organization_id: int
    ) -> bool:
        """Verify device code and mark as authorized"""

        # Remove formatting
        clean_code = user_code.replace("-", "").upper()

        # Get device code
        device_code = self.redis.get(f"user_code:{clean_code}")
        if not device_code:
            return False

        # Get device data
        device_data_json = self.redis.get(f"device:{device_code}")
        if not device_data_json:
            return False

        device_data = json.loads(device_data_json)
        device_data["status"] = "authorized"
        device_data["user_id"] = user_id
        device_data["org_id"] = organization_id

        # Update device data
        ttl = self.redis.ttl(f"device:{device_code}")
        self.redis.setex(
            f"device:{device_code}",
            max(ttl, 60),  # At least 1 minute for polling
            json.dumps(device_data),
        )

        return True

    async def poll_device_code(self, device_code: str) -> Optional[TokenPair]:
        """Poll device code status and return tokens if authorized"""

        device_data_json = self.redis.get(f"device:{device_code}")
        if not device_data_json:
            raise ValueError("Device code expired or invalid")

        device_data = json.loads(device_data_json)

        if device_data["status"] == "pending":
            return None  # Still waiting

        if device_data["status"] == "authorized":
            # Generate tokens
            tokens = await self.mint_cli_tokens(
                user_id=device_data["user_id"], organization_id=device_data["org_id"]
            )

            # Clean up device code
            self.redis.delete(f"device:{device_code}")

            return tokens

        raise ValueError("Device code in invalid state")
