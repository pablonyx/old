"""CLI Authentication Schemas"""

from typing import Optional

from pydantic import BaseModel, Field, validator


class CLIAuthStartRequest(BaseModel):
    """Request to start CLI PKCE authentication flow"""

    state: str = Field(..., description="Random state parameter for CSRF protection")
    code_challenge: str = Field(
        ..., description="PKCE code challenge (base64url encoded SHA256 hash)"
    )
    code_challenge_method: str = Field(
        default="S256", description="PKCE challenge method"
    )
    redirect_uri: str = Field(..., description="Local callback URL")

    @validator("code_challenge")
    def validate_challenge_length(cls, v: str) -> str:
        if len(v) < 43:  # Base64url encoded SHA256 should be at least 43 chars
            raise ValueError("Invalid code_challenge length")
        return v

    @validator("code_challenge_method")
    def validate_challenge_method(cls, v: str) -> str:
        if v != "S256":
            raise ValueError("Only S256 challenge method is supported")
        return v


class CLIAuthStartResponse(BaseModel):
    """Response with browser authentication URL"""

    auth_url: str = Field(..., description="URL to open in browser for authentication")


class CLIAuthCallbackRequest(BaseModel):
    """Request to exchange authorization code for tokens"""

    code: str = Field(..., description="Authorization code from browser")
    code_verifier: str = Field(..., description="PKCE code verifier")
    state: str = Field(..., description="State parameter for verification")


class CLIAuthCallbackResponse(BaseModel):
    """Response with CLI authentication tokens"""

    access_token: str
    refresh_token: str
    token_type: str = "Bearer"
    expires_in: int = Field(
        default=3600, description="Access token lifetime in seconds"
    )
    callback_url: Optional[str] = Field(None, description="URL to redirect CLI to")


class RefreshTokenRequest(BaseModel):
    """Request to refresh access token"""

    refresh_token: str = Field(..., description="Valid refresh token")
    grant_type: str = Field(default="refresh_token", description="OAuth grant type")

    @validator("grant_type")
    def validate_grant_type(cls, v: str) -> str:
        if v != "refresh_token":
            raise ValueError("Invalid grant type")
        return v


class TokenRefreshResponse(BaseModel):
    """Response with refreshed tokens"""

    access_token: str
    refresh_token: str
    token_type: str = "Bearer"
    expires_in: int = Field(
        default=3600, description="Access token lifetime in seconds"
    )


class RevokeTokenRequest(BaseModel):
    """Request to revoke tokens"""

    token: str = Field(..., description="Token to revoke (access or refresh)")
    token_type_hint: Optional[str] = Field(None, description="Hint about token type")


class DeviceCodeRequest(BaseModel):
    """Request device code for device flow"""

    client_id: str = Field(default="keystone-cli", description="Client identifier")
    scope: Optional[str] = Field(None, description="Requested scopes")


class DeviceCodeResponse(BaseModel):
    """Response with device code details"""

    device_code: str = Field(..., description="Device verification code")
    user_code: str = Field(..., description="User code to enter on device")
    verification_uri: str = Field(..., description="URL for user to visit")
    verification_uri_complete: Optional[str] = Field(
        None, description="URL with user code pre-filled"
    )
    expires_in: int = Field(default=300, description="Lifetime in seconds")
    interval: int = Field(default=5, description="Polling interval in seconds")


class DeviceTokenRequest(BaseModel):
    """Request tokens using device code"""

    grant_type: str = Field(
        ..., description="Must be 'urn:ietf:params:oauth:grant-type:device_code'"
    )
    device_code: str = Field(..., description="Device code from initial request")
    client_id: str = Field(default="keystone-cli", description="Client identifier")

    @validator("grant_type")
    def validate_grant_type(cls, v: str) -> str:
        if v != "urn:ietf:params:oauth:grant-type:device_code":
            raise ValueError("Invalid grant type for device flow")
        return v


class DeviceTokenResponse(BaseModel):
    """Response with tokens from device flow"""

    access_token: str
    refresh_token: str
    token_type: str = "Bearer"
    expires_in: int = Field(
        default=3600, description="Access token lifetime in seconds"
    )


class DeviceTokenError(BaseModel):
    """Error response for device token polling"""

    error: str = Field(..., description="Error code")
    error_description: Optional[str] = Field(
        None, description="Human-readable error description"
    )


class CLITokenInfo(BaseModel):
    """CLI token information for management UI"""

    id: str = Field(..., description="Token identifier (jti)")
    created_at: str = Field(..., description="ISO format creation timestamp")
    last_used: Optional[str] = Field(None, description="ISO format last used timestamp")
    expires_at: str = Field(..., description="ISO format expiration timestamp")
    device_info: Optional[str] = Field(None, description="Device/OS information")
    ip_address: Optional[str] = Field(None, description="IP address of last use")


class CLISessionInfo(BaseModel):
    """CLI session information"""

    user_id: str
    email: str
    organization_id: int
    organization_name: str
    expires_at: str
    scopes: list[str]
