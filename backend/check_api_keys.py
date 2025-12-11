from sqlalchemy.orm import sessionmaker

from backend.app.core.db import engine
from backend.app.features.apikeys.models import ApiKey
from backend.app.features.organizations.models import Organization
from backend.app.features.suites.models import Suite

SessionLocal = sessionmaker(bind=engine)
db = SessionLocal()

print("=== Existing API Keys ===")
keys = db.query(ApiKey).limit(5).all()
for key in keys:
    org = db.query(Organization).filter_by(id=key.organization_id).first()
    print(f'Key: {key.key_id}, Name: {key.name}, Org: {org.name if org else "Unknown"}')

print("\n=== Existing Suites ===")
suites = db.query(Suite).limit(5).all()
for suite in suites:
    org = db.query(Organization).filter_by(id=suite.organization_id).first()
    print(
        f'Suite ID: {suite.id}, Name: {suite.name}, Org: {org.name if org else "Unknown"}, Tests: {len(suite.test_cases)}'
    )

db.close()
