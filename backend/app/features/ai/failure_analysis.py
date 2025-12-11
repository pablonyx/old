"""AI-powered failure analysis for test results."""

from typing import Any, Dict, List, Optional, Union

from backend.app.clients import get_anthropic_client
from backend.app.core.category_logger import LogCategory, get_logger

logger = get_logger(__name__)


async def analyze_test_failure(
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
    client = get_anthropic_client()

    if not client:
        logger.error(
            "Failed to get Anthropic client for failure analysis",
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
        # Call Claude for analysis
        response = await client.messages.create(
            model="claude-3-5-sonnet-20241022",
            max_tokens=500,
            temperature=0,
            system=system_prompt,
            messages=[{"role": "user", "content": user_content}],
        )

        # Parse the response
        import json

        result_text = response.content[0].text

        # Try to extract JSON from the response
        try:
            # Look for JSON in the response
            start_idx = result_text.find("{")
            end_idx = result_text.rfind("}") + 1
            if start_idx >= 0 and end_idx > start_idx:
                json_str = result_text[start_idx:end_idx]
                result: Dict[str, Any] = json.loads(json_str)
            else:
                # Fallback if no JSON found
                result = {
                    "root_cause": result_text[:200],
                    "is_flaky": False,
                    "suggested_fixes": [
                        "Review the error message and update the test accordingly"
                    ],
                    "selector_improvements": None,
                    "confidence": "low",
                }
        except json.JSONDecodeError:
            logger.warning(
                "Failed to parse AI response as JSON, using fallback",
                category=LogCategory.AI,
            )
            result = {
                "root_cause": "Failed to analyze: " + result_text[:100],
                "is_flaky": False,
                "suggested_fixes": ["Review the error message manually"],
                "selector_improvements": None,
                "confidence": "low",
            }

        return result

    except Exception as e:
        logger.error(
            "Error during AI failure analysis", category=LogCategory.AI, error=str(e)
        )
        # Return a sensible fallback
        return {
            "root_cause": f"Analysis failed: {str(e)}",
            "is_flaky": False,
            "suggested_fixes": ["Review the error message and logs for more details"],
            "selector_improvements": None,
            "confidence": "low",
        }


async def format_analysis_for_notification(
    analysis: Dict[str, Any], format_type: str = "email"
) -> Union[str, List[Dict[str, Any]]]:
    """
    Format the AI analysis for inclusion in notifications.

    Args:
        analysis: The analysis result from analyze_test_failure
        format_type: Either "email" (HTML) or "slack" (markdown)

    Returns:
        Formatted string for email or list of blocks for Slack
    """
    root_cause = analysis.get("root_cause", "Unknown")
    is_flaky = analysis.get("is_flaky", False)
    suggested_fixes = analysis.get("suggested_fixes", [])
    selector_improvements = analysis.get("selector_improvements")
    confidence = analysis.get("confidence", "low")

    if format_type == "email":
        # HTML format for email
        html_parts = [
            "<div style='background-color: #f8f9fa; padding: 15px; border-radius: 8px; margin-top: 20px;'>",
            "<h3 style='color: #333; margin-top: 0;'>🤖 AI Analysis</h3>",
            f"<p style='margin: 10px 0;'><strong>Root Cause:</strong> {root_cause}</p>",
            f"<p style='margin: 10px 0;'><strong>Test Stability:</strong> {'⚠️ Likely flaky test' if is_flaky else '✅ Appears to be a legitimate failure'}</p>",
        ]

        if suggested_fixes:
            html_parts.append(
                "<p style='margin: 10px 0;'><strong>Suggested Fixes:</strong></p>"
            )
            html_parts.append("<ul style='margin: 5px 0; padding-left: 20px;'>")
            for fix in suggested_fixes:
                html_parts.append(f"<li style='margin: 5px 0;'>{fix}</li>")
            html_parts.append("</ul>")

        if selector_improvements:
            html_parts.append(
                f"<p style='margin: 10px 0;'><strong>Better Selector:</strong> <code style='background-color: #e9ecef; padding: 2px 5px; border-radius: 3px;'>{selector_improvements}</code></p>"
            )

        html_parts.append(
            f"<p style='margin: 10px 0; font-size: 0.9em; color: #666;'><em>Confidence: {confidence}</em></p>"
        )
        html_parts.append("</div>")

        return "".join(html_parts)

    elif format_type == "slack":
        # Slack block format
        blocks: List[Dict[str, Any]] = []

        # Header block
        blocks.append(
            {
                "type": "header",
                "text": {"type": "plain_text", "text": "🤖 AI Analysis", "emoji": True},
            }
        )

        # Main analysis section
        fields = [
            {"type": "mrkdwn", "text": f"*Root Cause:*\n{root_cause}"},
            {
                "type": "mrkdwn",
                "text": f"*Test Stability:*\n{'⚠️ Likely flaky' if is_flaky else '✅ Legitimate failure'}",
            },
        ]

        blocks.append({"type": "section", "fields": fields})

        # Suggested fixes
        if suggested_fixes:
            fixes_text = "*Suggested Fixes:*\n" + "\n".join(
                [f"• {fix}" for fix in suggested_fixes]
            )
            blocks.append(
                {"type": "section", "text": {"type": "mrkdwn", "text": fixes_text}}
            )

        # Selector improvements
        if selector_improvements:
            blocks.append(
                {
                    "type": "section",
                    "text": {
                        "type": "mrkdwn",
                        "text": f"*Better Selector:*\n`{selector_improvements}`",
                    },
                }
            )

        # Confidence footer
        blocks.append(
            {
                "type": "context",
                "elements": [
                    {"type": "mrkdwn", "text": f"_Analysis confidence: {confidence}_"}
                ],
            }
        )

        return blocks

    else:
        # Plain text fallback
        lines = [
            "AI ANALYSIS",
            f"Root Cause: {root_cause}",
            f"Test Stability: {'Likely flaky test' if is_flaky else 'Legitimate failure'}",
        ]

        if suggested_fixes:
            lines.append("Suggested Fixes:")
            for fix in suggested_fixes:
                lines.append(f"  - {fix}")

        if selector_improvements:
            lines.append(f"Better Selector: {selector_improvements}")

        lines.append(f"(Confidence: {confidence})")

        return "\n".join(lines)
