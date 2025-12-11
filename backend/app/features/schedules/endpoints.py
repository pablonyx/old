from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.db.session import get_db
from backend.app.dependencies import get_current_org, get_current_user
from backend.app.features.organizations.schemas import OrganizationRead
from backend.app.features.users.schemas import SessionResponse

from .schemas import ScheduleCreate, ScheduleRead, ScheduleUpdate
from .service import (
    create_schedule,
    delete_schedule,
    list_schedules,
    update_schedule,
)

router = APIRouter(prefix="/schedules", tags=["Schedules"])


@router.get("", response_model=List[ScheduleRead])
def get_schedules(
    db: Session = Depends(get_db),
    user: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> List[ScheduleRead]:
    return list_schedules(db, int(org.id))


@router.post("", response_model=ScheduleRead, status_code=status.HTTP_201_CREATED)
def create_new_schedule(
    schedule: ScheduleCreate,
    db: Session = Depends(get_db),
    user: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> ScheduleRead:
    if schedule.suite_id is None:
        raise HTTPException(status_code=400, detail="suite_id required")
    return create_schedule(db, schedule)


@router.patch("/{schedule_id}", response_model=ScheduleRead)
def update_existing_schedule(
    schedule_id: int,
    data: ScheduleUpdate,
    db: Session = Depends(get_db),
    user: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> ScheduleRead:
    sched = update_schedule(db, schedule_id, data)
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")
    return sched


@router.delete("/{schedule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_existing_schedule(
    schedule_id: int,
    db: Session = Depends(get_db),
    user: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> None:
    if not delete_schedule(db, schedule_id):
        raise HTTPException(status_code=404, detail="Schedule not found")
    return None
