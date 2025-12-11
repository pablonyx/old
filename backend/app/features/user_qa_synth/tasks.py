"""Celery tasks for flow synthesis."""

import asyncio
import gzip
import json
import re
from typing import Any, Dict, List, Optional
from uuid import UUID

import structlog
from celery import shared_task
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.core import settings
from backend.app.db.session import SessionLocal
from backend.app.features.user_qa_scout.models import ScoutRun, ScoutRunStatus
from backend.app.features.user_qa_synth.models import UserFlow

logger = structlog.get_logger(__name__)


def download_scout_events(log_url: str) -> List[Dict[str, Any]]:
    """Download and decompress scout event log from S3."""
    from backend.app.utils.artifact_storage import get_s3_client

    try:
        # Extract bucket and key from S3 URL
        # URL format: https://bucket.s3-region.amazonaws.com/key
        # or https://bucket.s3.amazonaws.com/key
        import re

        # Match both regional and standard S3 URL formats
        match = re.match(
            r"https://([^.]+)\.s3(?:-[^.]+)?\.amazonaws\.com/(.+)", log_url
        )
        if not match:
            raise ValueError(f"Invalid S3 URL format: {log_url}")

        bucket_name = match.group(1)
        s3_key = match.group(2)

        logger.info(f"Downloading from S3: bucket={bucket_name}, key={s3_key}")

        # Download using boto3
        s3_client = get_s3_client()
        response = s3_client.get_object(Bucket=bucket_name, Key=s3_key)
        compressed_data = response["Body"].read()

        # Decompress
        decompressed = gzip.decompress(compressed_data)

        # Parse NDJSON
        events = []
        for line in decompressed.decode("utf-8").strip().split("\n"):
            if line:
                events.append(json.loads(line))

        logger.info(f"Downloaded {len(events)} events from scout log")
        return events

    except Exception as e:
        logger.error(f"Failed to download scout events: {e}")
        raise


def convert_scout_events_to_context(events: List[Dict[str, Any]]) -> str:
    """Convert scout events to context for TestGeneratorAgent."""
    context_parts = []

    # Build a narrative of the exploration
    context_parts.append(
        "The following is exploration data from a web application. Please analyze it and identify distinct user flows."
    )
    context_parts.append("")

    # Group events by page
    pages = {}
    interactions = []

    for event in events:
        event_type = event.get("type", "unknown")
        url = event.get("url", "")
        data = event.get("data", {})

        if event_type == "page_discovered":
            title = data.get("title", "Untitled")
            pages[url] = {
                "title": title,
                "url": url,
            }

        elif event_type in ["click", "type", "submit", "navigation"]:
            interactions.append({"type": event_type, "url": url, "data": data})

    # Describe pages discovered
    context_parts.append(f"Pages Discovered ({len(pages)}):")
    for url, info in pages.items():
        context_parts.append(f"- URL: {url}")
        context_parts.append(f"  Title: {info['title']}")

    context_parts.append("")

    # Describe interaction patterns
    if interactions:
        context_parts.append(
            f"Interaction Patterns Observed ({len(interactions)} events):"
        )

        # Group interactions by sequence
        for interaction in interactions[:50]:  # Limit to prevent context overflow
            event_type = interaction["type"]
            url = interaction["url"]
            data = interaction["data"]

            if event_type == "click":
                selector = data.get("selector", "unknown")
                context_parts.append(f"- Clicked {selector} on {url}")
            elif event_type == "navigation":
                context_parts.append(f"- Navigated to {url}")

    context_parts.append("")
    context_parts.append(
        "Based on this exploration data, identify and list the main user flows. "
        "For each flow provide: name, url_path (starting URL), and description."
    )

    return "\n".join(context_parts)


@shared_task(name="user_qa_synth.synthesize_flows")
def synthesize_flows(scout_run_id: str) -> Dict[str, Any]:
    """Synthesize flows from scout run using TestGeneratorAgent in SYNTH mode."""
    logger.info(f"Starting flow synthesis for scout run {scout_run_id}")

    db: Session = SessionLocal()

    try:
        # Get scout run
        result = db.execute(select(ScoutRun).where(ScoutRun.id == UUID(scout_run_id)))
        scout_run = result.scalar_one_or_none()

        if not scout_run:
            raise ValueError(f"Scout run {scout_run_id} not found")

        if scout_run.status != ScoutRunStatus.COMPLETED:
            raise ValueError(
                f"Scout run must be completed, current status: {scout_run.status}"
            )

        if not scout_run.log_url:
            raise ValueError("Scout run has no event log URL")

        # Check if flows already exist
        existing_flows = (
            db.execute(
                select(UserFlow).where(UserFlow.scout_run_id == UUID(scout_run_id))
            )
            .scalars()
            .all()
        )

        if existing_flows:
            logger.info(
                f"Found {len(existing_flows)} existing flows, skipping synthesis"
            )
            return {
                "status": "skipped",
                "message": f"Flows already exist for scout run {scout_run_id}",
                "flow_count": len(existing_flows),
            }

        # Download scout events
        logger.info("Downloading scout event log")
        events = download_scout_events(scout_run.log_url)

        # Check if we have any meaningful events
        if not events or len(events) == 0:
            logger.warning("No events found in scout log, using metadata instead")
            # Try to use metadata from scout run
            if scout_run.run_metadata and scout_run.run_metadata.get(
                "generated_user_flows"
            ):
                # Create flows from metadata
                flows_created = 0
                for flow_data in scout_run.run_metadata["generated_user_flows"]:
                    flow = UserFlow(
                        scout_run_id=UUID(scout_run_id),
                        suite_id=scout_run.suite_id,  # Copy suite_id from scout run
                        title=flow_data.get(
                            "description",
                            f"Flow {flow_data.get('id', flows_created + 1)}",
                        ),
                        url_path=scout_run.entry_url,  # Use entry URL as fallback
                        description=flow_data.get("description", ""),
                        steps_json=[],
                        step_count=0,
                        confidence_score=0.7,  # Lower confidence for metadata-based flows
                    )
                    db.add(flow)
                    flows_created += 1

                if flows_created > 0:
                    db.commit()
                    scout_run.run_metadata["flow_generation_status"] = "completed"
                    scout_run.run_metadata["flows_generated"] = flows_created
                    db.commit()

                    return {
                        "status": "success",
                        "message": f"Created {flows_created} flows from metadata",
                        "flow_count": flows_created,
                    }

            return {
                "status": "error",
                "message": "No events found in scout log and no metadata flows",
                "flow_count": 0,
            }

        # Convert events to context
        context = convert_scout_events_to_context(events)

        # Run async flow synthesis
        loop = asyncio.get_event_loop()

        try:
            flows_created = loop.run_until_complete(
                synthesize_flows_async(
                    scout_run_id,
                    scout_run.entry_url,
                    context,
                    db,
                )
            )
        finally:
            pass  # Don't close the shared event loop

        # Update scout run metadata
        scout_run.run_metadata = scout_run.run_metadata or {}
        scout_run.run_metadata["flow_generation_status"] = "completed"
        scout_run.run_metadata["flows_generated"] = flows_created
        db.commit()

        return {
            "status": "success",
            "message": f"Synthesized {flows_created} flows",
            "flow_count": flows_created,
        }

    except Exception as e:
        logger.error(f"Failed to synthesize flows: {e}")

        # Update scout run metadata to mark failure
        try:
            if scout_run:
                scout_run.run_metadata = scout_run.run_metadata or {}
                scout_run.run_metadata["flow_generation_status"] = "failed"
                scout_run.run_metadata["flow_generation_error"] = str(e)
                db.commit()
        except Exception as update_error:
            logger.error(f"Failed to update scout run metadata: {update_error}")

        return {"status": "error", "message": str(e), "flow_count": 0}
    finally:
        db.close()


async def synthesize_flows_async(
    scout_run_id: str, base_url: str, context: str, db: Session
) -> int:
    """Async function to analyze scout data and synthesize flows."""
    logger.info("Starting flow synthesis from scout data")

    try:
        # Use Claude directly to analyze the exploration data
        from anthropic import AsyncAnthropic

        client = AsyncAnthropic(
            api_key=settings.ANTHROPIC_API_KEY or settings.CLAUDE_API_KEY
        )

        # Create a prompt for Claude to analyze the data
        system_prompt = """You are an expert at analyzing web exploration data and identifying user flows.

Analyze the provided exploration data and identify distinct user flows that represent complete user journeys.

Each flow should have:
- name: Clear, descriptive title (e.g., "User Registration", "Product Purchase")
- url_path: The starting URL for the flow (e.g., "/signup", "/products")
- description: Brief explanation of what the flow accomplishes

Focus on meaningful, end-to-end workflows that users would actually perform.
Group related actions into coherent flows."""

        # Call Claude to analyze the context
        response = await client.messages.create(
            model="claude-sonnet-4-20250514",
            system=system_prompt,
            messages=[
                {
                    "role": "user",
                    "content": f"""Analyze this exploration data and identify user flows. Return your response as a JSON array of flow objects.

{context}

Return ONLY a JSON array in this format:
[
  {{
    "name": "Flow Name",
    "url_path": "/starting/path",
    "description": "What this flow accomplishes"
  }}
]""",
                }
            ],
            max_tokens=2000,
            temperature=0.3,
        )

        # Extract flows from Claude's response
        flows_created = 0

        # Parse the response
        response_text = ""
        if response.content and len(response.content) > 0:
            first_block = response.content[0]
            # Check if the block has a text attribute (TextBlock)
            if hasattr(first_block, "text"):
                response_text = first_block.text

        # Try to extract JSON from the response
        import re

        json_match = re.search(r"\[.*\]", response_text, re.DOTALL)

        if json_match:
            try:
                flows_data = json.loads(json_match.group())

                logger.info(f"Claude identified {len(flows_data)} flows")

                # Get scout run to retrieve suite_id
                scout_run = db.execute(
                    select(ScoutRun).where(ScoutRun.id == UUID(scout_run_id))
                ).scalar_one()

                for flow_data in flows_data:
                    # Create UserFlow record
                    flow = UserFlow(
                        scout_run_id=UUID(scout_run_id),
                        suite_id=scout_run.suite_id,  # Copy suite_id from scout run
                        title=flow_data.get("name", "Unnamed Flow"),
                        url_path=flow_data.get("url_path", "/"),
                        description=flow_data.get("description", ""),
                        steps_json=[],  # No steps yet - will be generated during swarm execution
                        step_count=0,
                        confidence_score=0.8,  # Good confidence from AI synthesis
                    )
                    db.add(flow)
                    flows_created += 1

                    logger.info(f"Created flow: {flow.title} - {flow.url_path}")

                db.commit()
                logger.info(f"Successfully created {flows_created} flows")

            except json.JSONDecodeError as e:
                logger.error(f"Failed to parse flows from Claude response: {e}")
                logger.error(f"Response was: {response_text}")
                # Fallback: try to create basic flows from the context
                # Get scout run to retrieve suite_id
                scout_run = db.execute(
                    select(ScoutRun).where(ScoutRun.id == UUID(scout_run_id))
                ).scalar_one()
                flows_created = await create_basic_flows_from_context(
                    scout_run_id, scout_run.suite_id, context, db
                )
        else:
            logger.warning("No JSON array found in Claude response")
            # Fallback: try to create basic flows from the context
            # Get scout run to retrieve suite_id
            scout_run = db.execute(
                select(ScoutRun).where(ScoutRun.id == UUID(scout_run_id))
            ).scalar_one()
            flows_created = await create_basic_flows_from_context(
                scout_run_id, scout_run.suite_id, context, db
            )

        return flows_created

    except Exception as e:
        logger.error(f"Failed during flow synthesis: {e}")
        raise


async def create_basic_flows_from_context(
    scout_run_id: str, suite_id: Optional[int], context: str, db: Session
) -> int:
    """Create basic flows by parsing the context directly."""
    flows_created = 0

    # Look for page discoveries in the context
    pages_pattern = r"- URL: (.*?)\n.*?Title: (.*?)(?:\n|$)"
    pages = re.findall(pages_pattern, context, re.MULTILINE)

    # Group pages by common patterns
    auth_pages = []
    form_pages = []
    other_pages = []

    for url, title in pages:
        url_lower = url.lower()
        title_lower = title.lower()

        if any(
            auth in url_lower or auth in title_lower
            for auth in ["login", "signin", "signup", "register", "auth"]
        ):
            auth_pages.append((url, title))
        elif any(
            form in url_lower or form in title_lower
            for form in ["form", "submit", "contact", "create", "edit"]
        ):
            form_pages.append((url, title))
        else:
            other_pages.append((url, title))

    # Create flows based on page groupings
    if auth_pages:
        flow = UserFlow(
            scout_run_id=UUID(scout_run_id),
            suite_id=suite_id,  # Set suite_id
            title="Authentication Flow",
            url_path=auth_pages[0][0],  # Use first auth page as starting point
            description=f"User authentication including {', '.join([title for _, title in auth_pages])}",
            steps_json=[],
            step_count=0,
            confidence_score=0.6,
        )
        db.add(flow)
        flows_created += 1

    if form_pages:
        # Create individual flows for each form page
        for url, title in form_pages[:3]:  # Limit to 3 form flows
            flow = UserFlow(
                scout_run_id=UUID(scout_run_id),
                suite_id=suite_id,  # Set suite_id
                title=title or "Form Submission Flow",
                url_path=url,
                description=f"Complete and submit the {title or 'form'}",
                steps_json=[],
                step_count=0,
                confidence_score=0.5,
            )
            db.add(flow)
            flows_created += 1

    # If no specific flows found, create a generic exploration flow
    if flows_created == 0 and pages:
        flow = UserFlow(
            scout_run_id=UUID(scout_run_id),
            suite_id=suite_id,  # Set suite_id
            title="Site Navigation Flow",
            url_path=pages[0][0] if pages else "/",
            description="Navigate through the main pages of the application",
            steps_json=[],
            step_count=0,
            confidence_score=0.4,
        )
        db.add(flow)
        flows_created += 1

    if flows_created > 0:
        db.commit()
        logger.info(f"Created {flows_created} basic flows from context parsing")

    return flows_created
