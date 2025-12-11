"""
Tiny bootstrap that seeds Org → Test → Version, then schedules a run.
Run it with the env-vars above.  Watch the Celery worker tab light up.
"""
from datetime import datetime

from backend.app.core.db import Base, SessionLocal, engine
from backend.app.core.schemas import StepType
from backend.app.features.organizations.models import Organization
from backend.app.features.runs.models import RunTrigger
from backend.app.features.runs.schemas import RunRequestPayload
from backend.app.features.runs.service import schedule_run
from backend.app.features.tests.models import Step, TestCase, TestVersion

Base.metadata.create_all(bind=engine)
db = SessionLocal()

org = Organization(name="Smoke Org")
db.add(org)
db.commit()
test = TestCase(
    slug="smoke", name="Smoke", organization_id=org.id, base_url="https://example.com"
)
db.add(test)
db.commit()
ver = TestVersion(
    test_id=test.id,
    organization_id=org.id,
    branch="main",
    version_int=1,
    yaml_blob="steps: []",
    created_at=datetime.utcnow(),
)
db.add(ver)
db.commit()

# Add a simple click step
db.add(
    Step(
        version_id=ver.id,
        order=0,
        type=StepType.CLICK,
        payload={
            "description": "Click Login",
            "playwright": {"locator": "#login-btn"},
            "pressEnter": False,
        },
    )
)
db.commit()

run = schedule_run(
    db, org.id, RunRequestPayload(trigger=RunTrigger.manual), test_version_id=ver.id
)

print("🟢 queued run:", run.id)
db.close()
