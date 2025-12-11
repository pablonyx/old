from datetime import datetime
from typing import List, Optional

from croniter import croniter
from sqlalchemy.orm import Session

from backend.app.features.suites.models import Schedule, Suite


def _next_run_at(schedule: Schedule) -> Optional[datetime]:
    """Compute next run time for a schedule."""
    try:
        now = datetime.utcnow()
        itr = croniter(schedule.cron, now)
        next_time_float = itr.get_next(float)
        next_time = datetime.fromtimestamp(next_time_float)
        return next_time
    except Exception:
        return None


def list_schedules(db: Session, org_id: int) -> List[Schedule]:
    schedules: List[Schedule] = (
        db.query(Schedule)
        .join(Suite, Schedule.suite_id == Suite.id)
        .filter(Suite.organization_id == org_id, Schedule.active.is_(True))
        .all()
    )
    for sch in schedules:
        sch.next_run_at = _next_run_at(sch)
    return schedules


def create_schedule(
    db: Session, suite_id: int, cron: str, timezone: str = "UTC", active: bool = True
) -> Schedule:
    schedule = Schedule(suite_id=suite_id, cron=cron, timezone=timezone, active=active)
    db.add(schedule)
    db.commit()
    db.refresh(schedule)
    return schedule


def update_schedule(
    db: Session,
    schedule_id: int,
    cron: Optional[str],
    timezone: Optional[str],
    active: Optional[bool],
) -> Optional[Schedule]:
    schedule = db.query(Schedule).filter(Schedule.id == schedule_id).first()
    if not schedule:
        return None
    if cron is not None:
        schedule.cron = cron
    if timezone is not None:
        schedule.timezone = timezone
    if active is not None:
        schedule.active = active
    db.add(schedule)
    db.commit()
    db.refresh(schedule)
    return schedule


def delete_schedule(db: Session, schedule_id: int) -> bool:
    schedule = db.query(Schedule).filter(Schedule.id == schedule_id).first()
    if not schedule:
        return False
    db.delete(schedule)
    db.commit()
    return True
