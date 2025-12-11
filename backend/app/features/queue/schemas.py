from datetime import datetime
from enum import Enum
from typing import Any, Dict, Optional

from pydantic import BaseModel


class RunStatus(str, Enum):
    queued = "queued"
    running = "running"
    completed = "completed"
    failed = "failed"
    aborted = "aborted"
    system_exception = "system_exception"


class QueueRequest(BaseModel):
    yaml_content: str
    metadata: Optional[Dict[str, Any]] = None


class QueueResponse(BaseModel):
    job_id: str
    status: RunStatus
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class RunDetail(BaseModel):
    id: str
    status: RunStatus
    created_at: datetime
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    results: Optional[Dict[str, Any]] = None

    class Config:
        from_attributes = True
