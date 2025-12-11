from datetime import datetime
from typing import Optional

from pydantic import BaseModel

from ..suites.schemas import (
    ScheduleCreate as BaseScheduleCreate,
)
from ..suites.schemas import (
    ScheduleRead as BaseScheduleRead,
)


class ScheduleCreate(BaseScheduleCreate):
    suite_id: int


class ScheduleRead(BaseScheduleRead):
    next_run_at: Optional[datetime] = None


class ScheduleUpdate(BaseModel):
    cron: Optional[str] = None
    timezone: Optional[str] = None
    active: Optional[bool] = None
