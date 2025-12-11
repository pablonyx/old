import gzip
import json
import uuid
from typing import Any, Dict, List, Optional

import boto3
import structlog
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from backend.app.core.config import settings
from backend.app.features.swarm.models import (
    BugEvidence,
    BugEvidenceTypeEnum,
    BugReport,
    BugSeverityEnum,
    SwarmJob,
    SwarmJobStatusEnum,
)
from backend.app.features.swarm.schemas import (
    SwarmJobCreate,
    SwarmJobUpdate,
)
from backend.app.utils.artifact_storage import get_s3_url

logger = structlog.get_logger(__name__)


class SwarmService:
    """Service for managing swarm exploration jobs."""

    def __init__(self) -> None:
        # Use default credential provider chain (IAM role, env vars, etc.)
        self.s3_client = boto3.client(
            "s3",
            region_name=settings.AWS_REGION,
        )

    def create_swarm_job(
        self,
        db: Session,
        organization_id: int,
        data: SwarmJobCreate,
    ) -> SwarmJob:
        """Create a new swarm job."""
        swarm_job = SwarmJob(
            organization_id=organization_id,
            base_url=data.base_url,
            agent_count=data.agent_count,
            status=SwarmJobStatusEnum.pending,
            # page_catalog=[],
            # agent_statuses={},
            # configuration={
            #     "max_pages": 100,
            #     "max_depth": 100,
            #     "custom_agent_specs": [],
            # },
        )

        db.add(swarm_job)
        db.commit()
        db.refresh(swarm_job)
        logger.info(
            "Created swarm job",
            job_id=str(swarm_job.id),
            organization_id=organization_id,
        )
        return swarm_job

    def get_swarm_job(
        self,
        db: Session,
        job_id: uuid.UUID,
        organization_id: Optional[int] = None,
    ) -> Optional[SwarmJob]:
        """Get a swarm job by ID."""
        query = select(SwarmJob).where(SwarmJob.id == job_id)

        if organization_id is not None:
            query = query.where(SwarmJob.organization_id == organization_id)

        query = query.options(
            selectinload(SwarmJob.bug_reports).selectinload(BugReport.bug_evidence)
        )

        result = db.execute(query)
        return result.scalar_one_or_none()

    def update_swarm_job(
        self,
        db: Session,
        job_id: uuid.UUID,
        data: SwarmJobUpdate,
    ) -> Optional[SwarmJob]:
        """Update a swarm job."""
        result = db.execute(select(SwarmJob).where(SwarmJob.id == job_id))
        swarm_job = result.scalar_one_or_none()

        if not swarm_job:
            return None

        # Update fields
        for field, value in data.dict(exclude_unset=True).items():
            setattr(swarm_job, field, value)

        db.commit()
        db.refresh(swarm_job)
        return swarm_job

    def create_bug_report(
        self,
        db: Session,
        swarm_job_id: uuid.UUID,
        data: Dict[str, Any],
    ) -> BugReport:
        """Create a bug report with evidence."""
        # Create the bug report
        bug_report = BugReport(
            swarm_job_id=swarm_job_id,
            agent_name=data.get("agentName", "unknown"),
            url=data["url"],
            description=data["description"],
            severity=BugSeverityEnum[data["severity"]],
            reproduction_steps=data["reproductionSteps"],
        )
        db.add(bug_report)
        db.flush()  # Get the ID without committing

        # Add evidence
        evidence_items = []

        # Screenshot evidence
        if data.get("evidence", {}).get("screenshot"):
            screenshot_url = data["evidence"]["screenshot"]
            # If it's a data URL, upload to S3
            if screenshot_url.startswith("data:"):
                screenshot_url = self._upload_screenshot_from_data_url(
                    screenshot_url,
                    str(bug_report.id),
                )

            evidence_items.append(
                BugEvidence(
                    bug_report_id=bug_report.id,
                    type=BugEvidenceTypeEnum.screenshot,
                    url=screenshot_url,
                )
            )

        # rrweb evidence
        if data.get("evidence", {}).get("rrweb"):
            evidence_items.append(
                BugEvidence(
                    bug_report_id=bug_report.id,
                    type=BugEvidenceTypeEnum.rrweb,
                    url=data["evidence"]["rrweb"],
                )
            )

        # Console logs evidence
        if data.get("evidence", {}).get("console"):
            console_logs = data["evidence"]["console"]
            if console_logs:
                # Upload console logs to S3
                console_url = self._upload_console_logs(
                    console_logs,
                    str(bug_report.id),
                )
                evidence_items.append(
                    BugEvidence(
                        bug_report_id=bug_report.id,
                        type=BugEvidenceTypeEnum.console,
                        url=console_url,
                        meta={"log_count": len(console_logs)},
                    )
                )

        # Add all evidence items
        for evidence in evidence_items:
            db.add(evidence)

        db.commit()
        db.refresh(bug_report)

        logger.info(
            "Created bug report",
            bug_report_id=str(bug_report.id),
            swarm_job_id=str(swarm_job_id),
            severity=data["severity"],
            evidence_count=len(evidence_items),
        )

        return bug_report

    def _upload_screenshot_from_data_url(
        self,
        data_url: str,
        bug_report_id: str,
    ) -> str:
        """Upload a screenshot from a data URL to S3."""
        # Extract base64 data
        import base64

        header, encoded = data_url.split(",", 1)
        data = base64.b64decode(encoded)

        # Upload to S3
        key = f"swarm-bugs/{bug_report_id}/screenshot.png"
        self.s3_client.put_object(
            Bucket=settings.ARTIFACTS_BUCKET,
            Key=key,
            Body=data,
            ContentType="image/png",
        )

        # Return the S3 URL
        return str(get_s3_url(settings.ARTIFACTS_BUCKET, key))

    def _upload_console_logs(
        self,
        console_logs: List[Dict[str, Any]],
        bug_report_id: str,
    ) -> str:
        """Upload console logs to S3."""
        # Convert to NDJSON and gzip
        ndjson_content = "\n".join(json.dumps(log) for log in console_logs)
        compressed = gzip.compress(ndjson_content.encode("utf-8"))

        # Upload to S3
        key = f"swarm-bugs/{bug_report_id}/console.ndjson.gz"
        self.s3_client.put_object(
            Bucket=settings.ARTIFACTS_BUCKET,
            Key=key,
            Body=compressed,
            ContentType="application/x-gzip",
        )

        # Return the S3 URL
        return str(get_s3_url(settings.ARTIFACTS_BUCKET, key))

    def deduplicate_bugs(
        self,
        db: Session,
        swarm_job_id: uuid.UUID,
    ) -> int:
        """Deduplicate bugs based on similarity."""
        # Get all bug reports for the job
        result = db.execute(
            select(BugReport)
            .where(BugReport.swarm_job_id == swarm_job_id)
            .order_by(BugReport.severity.desc(), BugReport.first_seen_at)
        )
        bug_reports = result.scalars().all()

        # Simple deduplication based on URL and description similarity
        # This is a placeholder - in production, you'd want more sophisticated
        # deduplication using embeddings or fuzzy matching
        unique_bugs = {}
        duplicates_removed = 0

        for bug in bug_reports:
            key = f"{bug.url}:{bug.description[:50]}"
            if key not in unique_bugs:
                unique_bugs[key] = bug
            else:
                # Mark as duplicate (in a real implementation, you'd store this relationship)
                duplicates_removed += 1
                logger.info(
                    "Found duplicate bug",
                    original_id=str(unique_bugs[key].id),
                    duplicate_id=str(bug.id),
                )

        return duplicates_removed


# Singleton instance
swarm_service = SwarmService()
