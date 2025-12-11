"""AI-powered step healing functionality."""

import json
import re
import time
import uuid
from typing import Any, Optional

import structlog

from backend.app.clients import get_anthropic_client
from backend.app.features.ai.types import HealingResult

logger = structlog.get_logger(__name__)


async def heal_step(
    *,
    html: str,
    screenshot_b64: Optional[str],
    step_type: str,
    original_selector: str,
    error_context: str,
) -> HealingResult:
    """
    Ask the LLM for a better selector/parameters for a failing step.
    Returns {selector: ..., confidence: 0-1, reason: "..."}.
    Raises HealNotPossible if model cannot help.
    """
    trace_id = str(uuid.uuid4())
    start_time = time.time()

    logger.info(
        "Starting AI healing attempt",
        trace_id=trace_id,
        step_type=step_type,
        error=error_context[:200] if error_context else None,
    )

    # Get AI client
    anthropic_client = get_anthropic_client()
    if not anthropic_client:
        raise Exception("Anthropic client not configured for healing")

    # Create healing prompt
    system_prompt = """You are an expert test automation engineer specializing in healing broken selectors.
When a UI element cannot be found, you analyze the page structure and suggest a better selector.

Your task is to:
1. Analyze why the original selector failed
2. Find the intended element in the current HTML
3. Generate a robust selector that will work

Return a JSON response with:
{
    "selector": "new CSS selector or null if element not found",
    "confidence": 0.0-1.0,
    "reason": "explanation of the fix"
}

Guidelines:
- Prefer ID attributes when available
- Use data-testid attributes if present
- Fall back to semantic selectors (button text, aria-label)
- Avoid overly specific selectors (no nth-child unless necessary)
- Return null selector if the element truly doesn't exist
"""

    user_prompt = f"""The following {step_type} step failed with error: {error_context}

Original selector: {original_selector}

Current page HTML:
```html
{html}  # Truncate to avoid token limits
```

Find the correct element and provide a working selector."""

    try:
        # Make the API call
        messages: list[dict[str, Any]] = [{"role": "user", "content": user_prompt}]

        # Add screenshot if provided
        if screenshot_b64:
            messages[0]["content"] = [
                {"type": "text", "text": user_prompt},
                {
                    "type": "image",
                    "source": {
                        "type": "base64",
                        "media_type": "image/png",
                        "data": screenshot_b64,
                    },
                },
            ]

        response = await anthropic_client.messages.create(
            model="claude-sonnet-4-20250514",
            max_tokens=500,
            temperature=0.2,
            system=system_prompt,
            messages=messages,
        )

        # Parse response
        response_text = response.content[0].text
        logger.debug("Healing response received", response_text=response_text)

        # Extract JSON from response
        json_match = re.search(r"\{[^}]+\}", response_text, re.DOTALL)
        if not json_match:
            raise Exception("No JSON found in response")

        result = json.loads(json_match.group())

        # Validate response
        if "selector" not in result or "confidence" not in result:
            raise Exception("Invalid response format")

        # Check confidence threshold
        if result["confidence"] < 0.6:
            raise Exception(f"Low confidence healing: {result['confidence']}")

        execution_time = int((time.time() - start_time) * 1000)

        logger.info(
            "AI healing completed",
            trace_id=trace_id,
            confidence=result["confidence"],
            execution_time_ms=execution_time,
        )

        return {
            "selector": result["selector"],
            "confidence": result["confidence"],
            "reason": result.get("reason", "Selector updated"),
            "trace_id": trace_id,
            "execution_time_ms": execution_time,
        }

    except Exception as e:
        logger.error("AI healing failed", trace_id=trace_id, error=str(e))
        raise Exception(f"Healing not possible: {str(e)}") from e
