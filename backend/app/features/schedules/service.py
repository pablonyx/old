from typing import List, Optional

from sqlalchemy.orm import Session

from .crud import (
    create_schedule as crud_create,
)
from .crud import (
    delete_schedule as crud_delete,
)
from .crud import (
    list_schedules as crud_list,
)
from .crud import (
    update_schedule as crud_update,
)
from .schemas import ScheduleCreate, ScheduleRead, ScheduleUpdate


def list_schedules(db: Session, org_id: int) -> List[ScheduleRead]:
    schedules = crud_list(db, org_id)
    return [ScheduleRead.from_orm(s) for s in schedules]


def create_schedule(db: Session, data: ScheduleCreate) -> ScheduleRead:
    schedule = crud_create(db, data.suite_id, data.cron, data.timezone, data.active)
    schedule_read: ScheduleRead = ScheduleRead.from_orm(schedule)
    return schedule_read


def update_schedule(
    db: Session, schedule_id: int, data: ScheduleUpdate
) -> Optional[ScheduleRead]:
    schedule = crud_update(db, schedule_id, data.cron, data.timezone, data.active)
    return ScheduleRead.from_orm(schedule) if schedule else None


def delete_schedule(db: Session, schedule_id: int) -> bool:
    return crud_delete(db, schedule_id)
