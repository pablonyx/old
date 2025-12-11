"""Flow synthesis using LLM to analyze scout event logs."""

import asyncio
import gzip
import json
import re
from typing import Any, Dict, List

import boto3
import structlog
from anthropic import Anthropic

from backend.app.core.config import settings
from backend.app.features.user_qa_synth.schemas import FlowStep, UserFlowCreate
from backend.app.utils.artifact_storage import get_s3_url

logger = structlog.get_logger(__name__)


async def upload_to_s3(content: bytes, key: str, content_type: str) -> str:
    """Upload content to S3 and return the URL."""
    try:
        s3_client = boto3.client(
            "s3",
            region_name=settings.AWS_REGION,
        )

        s3_client.put_object(
            Bucket=settings.S3_BUCKET,
            Key=key,
            Body=content,
            ContentType=content_type,
        )

        # Return the S3 URL
        return str(get_s3_url(settings.S3_BUCKET, key))
    except Exception as e:
        logger.error(f"Failed to upload to S3: {e}")
        raise


FLOW_SYNTHESIS_PROMPT = """You are analyzing a chronological log of user interface events from a website exploration.
Your task is to identify distinct user flows (common tasks or journeys) from these events.

For each flow you identify:
1. Give it a clear, descriptive title (e.g., "User Registration", "Product Search and Purchase")
2. Provide a brief description of what the flow accomplishes
3. Extract the critical steps needed to complete the flow (maximum 8 steps per flow)
4. Assign a confidence score (0.0-1.0) based on how clearly the flow pattern appears in the data

Focus on:
- Common user tasks and goals
- Repeated patterns of interaction
- Logical sequences of actions that accomplish something meaningful
- Both simple flows (login, search) and complex flows (checkout, form submission)

Return your analysis as a JSON array of flows, each with this structure:
{
  "title": "Flow Title",
  "description": "What this flow accomplishes",
  "steps": [
    {
      "action": "navigate|click|type|select|submit",
      "selector": "CSS selector hint or null",
      "value": "value for type/select actions or null",
      "hint": "Human-readable description of this step"
    }
  ],
  "confidence_score": 0.85
}

Event Log:
"""


class FlowSynthesizer:
    """Synthesizes user flows from scout event logs using LLM."""

    def __init__(self) -> None:
        self.client = Anthropic(api_key=settings.ANTHROPIC_API_KEY)

    async def synthesize_flows(
        self,
        event_log_url: str,
        max_flows: int = 20,
        min_confidence: float = 0.7,
    ) -> List[UserFlowCreate]:
        """Download event log and synthesize user flows."""
        try:
            # Download and decompress event log
            events = await self._download_event_log(event_log_url)

            # Prepare events for LLM analysis
            event_summary = self._prepare_event_summary(events)

            # Call LLM to synthesize flows
            flows_data = await self._call_llm(event_summary, max_flows)

            # Filter by confidence and convert to schemas
            flows = []
            for flow_data in flows_data:
                if flow_data.get("confidence_score", 0) >= min_confidence:
                    try:
                        # Convert steps
                        steps = [
                            FlowStep(
                                action=step["action"],
                                selector=step.get("selector"),
                                value=step.get("value"),
                                hint=step["hint"],
                            )
                            for step in flow_data["steps"]
                        ]

                        flow = UserFlowCreate(
                            title=flow_data["title"],
                            description=flow_data["description"],
                            steps=steps,
                            confidence_score=flow_data["confidence_score"],
                        )
                        flows.append(flow)
                    except Exception as e:
                        logger.warning(f"Failed to parse flow: {e}")

            logger.info(f"Synthesized {len(flows)} flows from event log")
            return flows[:max_flows]

        except Exception as e:
            logger.error(f"Failed to synthesize flows: {e}")
            raise

    async def _download_event_log(self, url: str) -> List[Dict[str, Any]]:
        """Download and decompress event log from S3."""
        import xml.etree.ElementTree as ET

        import aiohttp

        # Create session with explicit redirect handling
        timeout = aiohttp.ClientTimeout(total=30)
        connector = aiohttp.TCPConnector(limit=10)

        compressed_data = None
        async with aiohttp.ClientSession(
            timeout=timeout, connector=connector
        ) as session:
            # Try downloading with the original URL first
            for attempt in range(2):  # Allow one retry with corrected endpoint
                try:
                    async with session.get(url, allow_redirects=False) as response:
                        # Log response details for debugging
                        logger.info(
                            f"S3 download response: status={response.status}, url={response.url}"
                        )

                        if response.status == 200:
                            # Success! Read compressed data
                            compressed_data = await response.read()
                            break
                        elif response.status == 301 and attempt == 0:
                            # Handle S3 PermanentRedirect error
                            error_body = await response.text()
                            try:
                                # Parse XML error response to get correct endpoint
                                root = ET.fromstring(error_body)
                                endpoint_elem = root.find("Endpoint")
                                if endpoint_elem is not None and endpoint_elem.text:
                                    # Extract the correct endpoint and rebuild URL
                                    correct_endpoint = endpoint_elem.text
                                    # Replace the hostname in the URL with the correct endpoint
                                    from urllib.parse import urlparse, urlunparse

                                    parsed = urlparse(url)
                                    new_netloc = correct_endpoint
                                    url = urlunparse(
                                        (
                                            parsed.scheme,
                                            new_netloc,
                                            parsed.path,
                                            parsed.params,
                                            parsed.query,
                                            parsed.fragment,
                                        )
                                    )
                                    logger.info(
                                        f"Retrying with correct S3 endpoint: {url}"
                                    )
                                    continue  # Retry with corrected URL
                            except Exception as e:
                                logger.warning(
                                    f"Failed to parse S3 redirect error: {e}"
                                )

                        # If we get here, it's an error we can't handle
                        error_body = ""
                        try:
                            if response.status != 200:
                                error_body = await response.text()
                        except Exception:
                            pass
                        raise Exception(
                            f"Failed to download event log: HTTP {response.status} from {url}. Error: {error_body}"
                        )
                except aiohttp.ClientError as e:
                    logger.error(f"HTTP client error downloading from S3: {e}")
                    raise Exception(f"HTTP client error: {e}") from e

            if compressed_data is None:
                raise Exception("Failed to download event log after retries")

        # Decompress
        decompressed = gzip.decompress(compressed_data)

        # Parse NDJSON
        events = []
        for line in decompressed.decode("utf-8").strip().split("\n"):
            if line:
                events.append(json.loads(line))

        return events

    def _prepare_event_summary(self, events: List[Dict[str, Any]]) -> str:
        """Prepare a concise summary of events for LLM analysis."""
        summary_lines = []

        for event in events:
            event_type = event.get("type", "unknown")
            url = event.get("url", "")
            data = event.get("data", {})

            if event_type == "page_discovered":
                title = data.get("title", "Untitled")
                forms = len(data.get("forms", []))
                interactive = data.get("interactive", {})

                summary_lines.append(
                    f'PAGE: {url} - "{title}" '
                    f"(forms: {forms}, buttons: {interactive.get('button_count', 0)}, "
                    f"inputs: {interactive.get('text_input_count', 0)})"
                )

                # Include form details if present
                for i, form in enumerate(data.get("forms", [])[:3]):
                    inputs = ", ".join(
                        f"{inp.get('name', inp.get('id', 'unnamed'))}[{inp.get('type', 'text')}]"
                        for inp in form.get("inputs", [])[:5]
                    )
                    summary_lines.append(f"  FORM {i+1}: {inputs}")

            elif event_type == "interaction_triggered":
                action = data.get("action", "unknown")
                triggered = data.get("triggered", {})
                summary_lines.append(
                    f"INTERACTION: {action} on {url} "
                    f"(tooltips: {triggered.get('tooltips', 0)}, menus: {triggered.get('menus', 0)})"
                )

        # Limit to reasonable size for LLM
        return "\n".join(summary_lines[:500])

    async def _call_llm(
        self, event_summary: str, max_flows: int
    ) -> List[Dict[str, Any]]:
        """Call Anthropic Claude to synthesize flows with retry."""
        prompt = FLOW_SYNTHESIS_PROMPT + event_summary
        max_retries = 3

        for attempt in range(max_retries):
            try:
                response = self.client.messages.create(
                    model="claude-sonnet-4-20250514",
                    max_tokens=4000,
                    temperature=0.3,
                    messages=[
                        {
                            "role": "user",
                            "content": prompt,
                        }
                    ],
                )

                # Extract JSON from response
                content = ""
                if hasattr(response.content[0], "text"):
                    content = response.content[0].text
                else:
                    # Handle other content types if needed
                    content = str(response.content[0])

                # Log raw response for debugging (we don't have scout_run_id in context)
                debug_url = await self._save_llm_response_for_debug(content, attempt)
                logger.info(f"LLM response saved for debugging: {debug_url}")

                # Find JSON array in response
                json_match = re.search(r"\[[\s\S]*\]", content)
                if not json_match:
                    logger.warning(
                        f"No JSON found in LLM response (attempt {attempt + 1})"
                    )
                    if attempt < max_retries - 1:
                        await asyncio.sleep(2**attempt)  # Exponential backoff
                        continue
                    return []

                try:
                    flows_data = json.loads(json_match.group())
                    # Sort by confidence score and limit
                    flows_data.sort(
                        key=lambda f: f.get("confidence_score", 0), reverse=True
                    )
                    return list(flows_data[:max_flows])
                except json.JSONDecodeError as e:
                    logger.error(
                        f"Failed to parse LLM response JSON (attempt {attempt + 1}): {e}"
                    )

                    # Try to repair JSON
                    try:
                        # Simple repairs: fix common issues
                        repaired = json_match.group()
                        repaired = repaired.replace("'", '"')  # Single to double quotes
                        repaired = re.sub(
                            r",\s*}", "}", repaired
                        )  # Remove trailing commas
                        repaired = re.sub(
                            r",\s*]", "]", repaired
                        )  # Remove trailing commas

                        flows_data = json.loads(repaired)
                        logger.info("Successfully repaired and parsed JSON")
                        flows_data.sort(
                            key=lambda f: f.get("confidence_score", 0), reverse=True
                        )
                        return list(flows_data[:max_flows])
                    except Exception:
                        if attempt < max_retries - 1:
                            await asyncio.sleep(2**attempt)
                            continue
                        return []

            except Exception as e:
                logger.error(f"LLM call failed (attempt {attempt + 1}): {e}")
                if attempt < max_retries - 1:
                    await asyncio.sleep(2**attempt)
                    continue
                raise

        return []

    async def _save_llm_response_for_debug(
        self, content: str, attempt: int, scout_run_id: str = "unknown"
    ) -> str:
        """Save LLM response to S3 for debugging."""
        try:
            key = f"debug/llm-responses/flow-synthesis/{scout_run_id}/attempt-{attempt}.txt"
            url = await upload_to_s3(content.encode("utf-8"), key, "text/plain")
            return url
        except Exception as e:
            logger.warning(f"Failed to save LLM response for debugging: {e}")
            return "failed-to-save"
