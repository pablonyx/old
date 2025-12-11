"""Artifacts schemas."""

from pydantic import BaseModel


class ArtifactUrlResponse(BaseModel):
    """Response model for getting a signed artifact URL."""

    url: str


class ArtifactBase(BaseModel):
    """Base class for artifact schemas."""

    type: str
    s3_key: str


class ArtifactCreate(ArtifactBase):
    """Schema for creating a new artifact."""

    run_id: str


class ArtifactOut(ArtifactBase):
    """Schema for returning artifact information."""

    id: int
    run_id: str
    created_at: str

    class Config:
        from_attributes = True
