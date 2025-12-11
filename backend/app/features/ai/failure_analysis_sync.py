"""Synchronous AI-powered failure analysis for test results - for use in Celery tasks."""

import json
from typing import Any, Dict, List, Optional

from anthropic import Anthropic

from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger

logger = get_logger(__name__)


def get_sync_anthropic_client() -> Optional[Anthropic]:
    """Get a synchronous Anthropic client for use in Celery tasks."""
    if not settings.CLAUDE_API_KEY:
        logger.warning(
            "CLAUDE_API_KEY not found in environment variables", category=LogCategory.AI
        )
        return None

    try:
        return Anthropic(
            api_key=settings.CLAUDE_API_KEY,
            timeout=30.0,
            max_retries=2,
            default_headers={
                "anthropic-beta": "messages-2023-12-15",
                "user-agent": "keystone-platform/1.0",
            },
        )
    except Exception as e:
        logger.error(
            "Failed to initialize synchronous Anthropic client",
            category=LogCategory.AI,
            exc_info=e,
        )
        return None


def analyze_test_failure_sync(
    error_message: str,
    step_type: Optional[str] = None,
    selector: Optional[str] = None,
    target_description: Optional[str] = None,
    html: Optional[str] = None,
    screenshot: Optional[str] = None,
    url: Optional[str] = None,
    previous_steps: Optional[List[Dict[str, Any]]] = None,
    error_details: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Synchronous version of analyze_test_failure for use in Celery tasks.

    Analyze a test failure using AI to provide insights and suggestions.

    Args:
        error_message: The error message from the test runner
        step_type: The type of step that failed (CLICK, TYPE, etc.)
        selector: The selector that was used (if applicable)
        target_description: Natural language description of the target
        html: HTML context around the element (if available)
        screenshot: Base64 encoded screenshot at time of failure
        url: The URL where the failure occurred
        previous_steps: List of previous steps for context
        error_details: Additional error details from the runner

    Returns:
        Dict containing:
        - root_cause: Brief explanation of why the test failed
        - is_flaky: Boolean indicating if this seems like a flaky test
        - suggested_fixes: List of actionable suggestions
        - selector_improvements: Suggested selector improvements (if applicable)
        - confidence: Confidence level in the analysis (low/medium/high)
    """
    client = get_sync_anthropic_client()

    if not client:
        logger.error(
            "Failed to get synchronous Anthropic client for failure analysis",
            category=LogCategory.AI,
        )
        return {
            "root_cause": "AI analysis unavailable - API key not configured",
            "is_flaky": False,
            "suggested_fixes": ["Configure CLAUDE_API_KEY environment variable"],
            "selector_improvements": None,
            "confidence": "low",
        }

    # Build the system prompt
    system_prompt = """You are an expert test automation engineer analyzing test failures.
Your goal is to provide concise, actionable insights about why tests failed.

Analyze the failure and provide:
1. A brief root cause explanation (1-2 sentences max)
2. Whether this appears to be a flaky test or a legitimate failure
3. 2-3 specific, actionable suggestions to fix the issue
4. If relevant, improved selector suggestions
5. Your confidence level in the analysis

Focus on practical solutions. Be direct and avoid speculation.
Format your response as JSON with these fields:
{
    "root_cause": "Brief explanation",
    "is_flaky": true/false,
    "suggested_fixes": ["Fix 1", "Fix 2"],
    "selector_improvements": "Better selector if applicable, or null",
    "confidence": "low|medium|high"
}"""

    # Build the user message with all available context
    user_content: List[Dict[str, Any]] = []

    # Add text context
    context_parts = [
        f"Test failed with error: {error_message}",
        f"Step type: {step_type or 'Unknown'}",
    ]

    if url:
        context_parts.append(f"URL: {url}")

    if selector:
        context_parts.append(f"Selector used: {selector}")
    elif target_description:
        context_parts.append(f"Target description: {target_description}")

    if error_details:
        error_code = error_details.get("code", "unknown")
        context_parts.append(f"Error code: {error_code}")
        if "details" in error_details:
            context_parts.append(f"Additional details: {error_details['details']}")

    if previous_steps and len(previous_steps) > 0:
        recent_steps = previous_steps[-3:]  # Last 3 steps for context
        steps_summary = ", ".join(
            [
                f"{s.get('type', 'Unknown')} on {s.get('target', 'unknown')}"
                for s in recent_steps
            ]
        )
        context_parts.append(f"Recent steps: {steps_summary}")

    user_content.append({"type": "text", "text": "\n".join(context_parts)})

    # Add HTML context if available
    if html:
        user_content.append(
            {
                "type": "text",
                "text": f"\n\nHTML context (trimmed):\n{html[:2000]}",  # Limit HTML size
            }
        )

    # Add screenshot if available
    if screenshot:
        user_content.append(
            {
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": "image/png",
                    "data": screenshot,
                },
            }
        )

    try:
        # Call Claude for analysis - using synchronous client
        response = client.messages.create(
            model="claude-3-5-sonnet-20241022",
            max_tokens=500,
            temperature=0,
            system=system_prompt,
            messages=[{"role": "user", "content": user_content}],  # type: ignore
        )

        # Parse the response
        content_block = response.content[0]
        result_text = (
            content_block.text if hasattr(content_block, "text") else str(content_block)
        )

        # Try to extract JSON from the response
        try:
            # Look for JSON in the response
            start_idx = result_text.find("{")
            end_idx = result_text.rfind("}") + 1
            if start_idx >= 0 and end_idx > start_idx:
                json_str = result_text[start_idx:end_idx]
                result: Dict[str, Any] = json.loads(json_str)

                # Validate expected fields
                expected_fields = [
                    "root_cause",
                    "is_flaky",
                    "suggested_fixes",
                    "selector_improvements",
                    "confidence",
                ]
                for field in expected_fields:
                    if field not in result:
                        if field == "selector_improvements":
                            result[field] = None
                        elif field == "is_flaky":
                            result[field] = False
                        elif field == "suggested_fixes":
                            result[field] = []
                        elif field == "confidence":
                            result[field] = "medium"
                        else:
                            result[field] = "Unknown"

                return result
            else:
                # No JSON found, return structured response
                return {
                    "root_cause": result_text[:200],  # First 200 chars as root cause
                    "is_flaky": False,
                    "suggested_fixes": [
                        "Review the error message and logs for more details"
                    ],
                    "selector_improvements": None,
                    "confidence": "low",
                }
        except json.JSONDecodeError:
            logger.warning(
                "Failed to parse JSON from AI response, using fallback",
                category=LogCategory.AI,
            )
            return {
                "root_cause": "Failed to parse AI analysis",
                "is_flaky": False,
                "suggested_fixes": [result_text[:200]]
                if result_text
                else ["Check logs"],
                "selector_improvements": None,
                "confidence": "low",
            }

    except Exception as e:
        logger.error(
            "AI failure analysis failed", category=LogCategory.AI, error=str(e)
        )
        return {
            "root_cause": f"AI analysis failed: {str(e)}",
            "is_flaky": False,
            "suggested_fixes": ["Check error logs", "Verify AI API key is valid"],
            "selector_improvements": None,
            "confidence": "low",
        }
