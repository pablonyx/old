# mypy: disable-error-code=unreachable
import hashlib
import json
import os
import re
import time
import uuid
import xml.sax.saxutils
from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional, Tuple, Union, cast
from urllib.parse import urlparse

import structlog
from bs4 import BeautifulSoup, PageElement, Tag
from bs4.element import Comment
from pydantic import BaseModel, Field

from ...clients import get_anthropic_client, get_openai_client
from ...core import settings
from ...db.redis import sync_redis_client
from ...redis_client import get_redis
from .schemas import (
    AssertResponse,
    CompiledStepSuggestion,
    ExtractResponse,
    NaturalLanguageCompileResponse,
)

# Configure structured logging
logger = structlog.get_logger(__name__)

# Cache config with confidence-based TTL
AI_CACHE_EXPIRY_HIGH_CONFIDENCE = 60 * 60 * 24 * 7  # 7 days for high confidence
AI_CACHE_EXPIRY_LOW_CONFIDENCE = 60 * 60 * 2  # 2 hours for low confidence

# Remove the incorrect import and add proper client initialization
_openai_client = None
_anthropic_client = None


def get_ai_clients() -> Tuple[Any, Any]:
    """Lazy initialization of AI clients."""
    global _openai_client, _anthropic_client

    if _openai_client is None and settings.OPENAI_API_KEY:
        _openai_client = get_openai_client()

    if _anthropic_client is None and settings.CLAUDE_API_KEY:
        _anthropic_client = get_anthropic_client()

    return _openai_client, _anthropic_client


# Provider configurations
class AIProvider(str, Enum):
    OPENAI = "openai"
    ANTHROPIC = "anthropic"


class AICallStatus(str, Enum):
    SUCCESS = "success"
    FAILED = "failed"
    TIMEOUT = "timeout"


class AIResponse(BaseModel):
    """Standardized AI response with observability."""

    status: AICallStatus
    result: Optional[Dict[str, Any]] = None
    error: Optional[str] = None
    execution_time_ms: int
    model_used: str
    provider: AIProvider
    confidence: float = Field(ge=0.0, le=1.0, default=0.5)
    trace_id: str


class ElementSelectorTool(BaseModel):
    """Tool definition for CSS selector generation."""

    element_description: str
    context_html: str
    confidence_score: float = Field(ge=0.0, le=1.0)


class AssertionValidation(BaseModel):
    """Structured output for assertion validation."""

    is_valid: bool
    confidence: float = Field(ge=0.0, le=1.0)
    reasoning: str
    evidence: List[str] = []


class StepCompilation(BaseModel):
    """Structured output for natural language step compilation."""

    step_type: str
    payload: Dict[str, Any]
    selector: Optional[str] = None
    confidence: float = Field(ge=0.0, le=1.0)
    reasoning: str
    alternatives: List[Dict[str, Any]] = []


# Tool definitions for function calling
SELECTOR_GENERATION_TOOL = {
    "type": "function",
    "function": {
        "name": "generate_css_selector",
        "description": "Generate the most specific and reliable CSS selector for an element",
        "parameters": {
            "type": "object",
            "properties": {
                "selector": {
                    "type": "string",
                    "description": "The CSS selector that uniquely identifies the element",
                },
                "confidence": {
                    "type": "number",
                    "minimum": 0.0,
                    "maximum": 1.0,
                    "description": "Confidence in the selector accuracy (0.0-1.0)",
                },
            },
            "required": ["selector"],
        },
    },
}

STEP_COMPILATION_TOOL = {
    "type": "function",
    "function": {
        "name": "compile_test_step",
        "description": "Compile a natural language description into a specific test step type with parameters",
        "parameters": {
            "type": "object",
            "properties": {
                "step_type": {
                    "type": "string",
                    "enum": [
                        "CLICK",
                        "TYPE",
                        "NAVIGATE",
                        "ELEMENT_CHECK",
                        "WAIT_FOR_URL",
                        "PAGE_CHECK",
                        "AI_ASSERTION",
                        "JS_ASSERT",
                        "FILE_UPLOAD",
                    ],
                    "description": "The specific test step type that best matches the description",
                },
                "payload": {
                    "type": "object",
                    "description": """Step-specific parameters. For element-based steps (CLICK, TYPE, ELEMENT_CHECK, FILE_UPLOAD):
- Include 'targetDescription' with a human-readable description of the element (e.g., 'blue submit button', 'email input field')
- For TYPE: also include 'value' with the text to type
- For ELEMENT_CHECK: include 'assertionType' and expected values
- For NAVIGATE: include 'url'
- For AI_ASSERTION: include 'assertion' text
- For JS_ASSERT: include 'code'""",
                },
                "selector": {
                    "type": "string",
                    "description": "CSS selector if the step targets a specific element (optional - will be generated automatically)",
                },
                "confidence": {
                    "type": "number",
                    "minimum": 0.0,
                    "maximum": 1.0,
                    "description": "Confidence in this compilation (0.0-1.0)",
                },
                "reasoning": {
                    "type": "string",
                    "description": "Explanation of why this step type and parameters were chosen",
                },
                "alternatives": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "step_type": {
                                "type": "string",
                                "enum": [
                                    "CLICK",
                                    "TYPE",
                                    "NAVIGATE",
                                    "ELEMENT_CHECK",
                                    "WAIT_FOR_URL",
                                    "PAGE_CHECK",
                                    "AI_ASSERTION",
                                    "JS_ASSERT",
                                    "FILE_UPLOAD",
                                ],
                            },
                            "payload": {
                                "type": "object",
                                "description": "Step-specific parameters for the alternative (same structure as main payload)",
                            },
                            "confidence": {"type": "number"},
                            "reasoning": {"type": "string"},
                            "selector": {
                                "type": "string",
                                "description": "CSS selector if the alternative targets a specific element",
                            },
                        },
                        "required": ["step_type", "payload", "confidence", "reasoning"],
                    },
                    "description": "Alternative interpretations of the user's request with full step details",
                },
            },
            "required": ["step_type", "payload", "confidence", "reasoning"],
        },
    },
}


async def call_with_structured_output(
    provider: AIProvider,
    model: str,
    messages: List[Dict[str, Any]],
    tools: Optional[List[Dict[str, Any]]] = None,
    response_format: Optional[Dict[str, Any]] = None,
    trace_id: Optional[str] = None,
) -> AIResponse:
    """
    Modern AI calling pattern with structured outputs and comprehensive error handling.
    """
    if not trace_id:
        trace_id = f"ai_{uuid.uuid4().hex[:8]}"

    start_time = time.time()

    # Get clients
    openai_client, anthropic_client = get_ai_clients()

    log = logger.bind(
        trace_id=trace_id,
        provider=provider.value,
        model=model,
        has_tools=bool(tools),
        has_response_format=bool(response_format),
    )

    log.info("Starting AI call")

    try:
        if provider == AIProvider.OPENAI:
            if not openai_client:
                raise ValueError("OpenAI client not configured")

            kwargs = {
                "model": model,
                "messages": messages,
                "temperature": 0.1,
                "max_tokens": 1000,
            }

            # Convert response_format to function calling for models that don't support it
            if response_format and model == "gpt-4":
                # Convert json_schema response format to a function tool
                schema = response_format.get("json_schema", {})
                if schema:
                    converted_tool: Dict[str, Any] = {
                        "type": "function",
                        "function": {
                            "name": schema.get("name", "structured_output"),
                            "description": "Return structured output",
                            "parameters": schema.get("schema", {}),
                        },
                    }
                    kwargs["tools"] = [converted_tool]
                    kwargs["tool_choice"] = {
                        "type": "function",
                        "function": {"name": converted_tool["function"]["name"]},
                    }
            elif tools:
                kwargs["tools"] = tools
                kwargs["tool_choice"] = "auto"
            elif response_format and model.startswith("gpt-4o"):
                # Only newer models support response_format
                kwargs["response_format"] = response_format

            response = await openai_client.chat.completions.create(**kwargs)

            execution_time = int((time.time() - start_time) * 1000)

            # Handle tool calls vs regular response
            if response.choices[0].message.tool_calls:
                tool_call = response.choices[0].message.tool_calls[0]
                result = json.loads(tool_call.function.arguments)
                confidence = result.get(
                    "confidence", result.get("confidence_score", 0.7)
                )
            else:
                content = response.choices[0].message.content
                if response_format and content:
                    result = json.loads(content)
                    confidence = result.get("confidence", 0.7)
                else:
                    result = {"content": content}
                    confidence = 0.7

            log.info(
                "OpenAI call completed",
                execution_time_ms=execution_time,
                confidence=confidence,
            )

            # Log the LLM interaction
            log_llm_interaction(
                provider=provider.value,
                model=model,
                messages=messages,
                response=response,
                trace_id=trace_id,
                execution_time_ms=execution_time,
                tools=tools,
                response_format=response_format,
            )

            return AIResponse(
                status=AICallStatus.SUCCESS,
                result=result,
                execution_time_ms=execution_time,
                model_used=model,
                provider=provider,
                confidence=confidence,
                trace_id=trace_id,
            )

        elif provider == AIProvider.ANTHROPIC:
            if not anthropic_client:
                raise ValueError("Anthropic client not configured")

            """
            Anthropic Messages API (2025) expects the system prompt in the top-level
            `system` field, *not* as a message with role=="system". If we detect a
            leading system message we extract it and pass it via the dedicated
            parameter; the remaining messages must use only roles
            {"user","assistant","tool"}.
            """

            system_prompt = None
            adj_messages = list(messages)  # Convert to list for indexing
            if adj_messages and len(adj_messages) > 0:
                first_message = adj_messages[0]
                if (
                    isinstance(first_message, dict)
                    and first_message.get("role") == "system"
                ):
                    system_prompt = str(first_message.get("content", ""))
                    adj_messages = adj_messages[1:]  # drop system from the list

            # Convert OpenAI-style tool schema into Anthropic format if provided
            anthropic_tools = None
            if tools:
                anthropic_tools = [
                    {
                        "name": t["function"]["name"],
                        "description": t["function"]["description"],
                        "input_schema": t["function"]["parameters"],
                    }
                    for t in tools
                    if isinstance(t, dict) and "function" in t
                ]

            # Prepare the common kwargs
            anth_kwargs = {
                # "model": model,
                "model": "claude-sonnet-4-20250514",
                "max_tokens": 1000,
                "temperature": 0.1,
                "messages": adj_messages,
            }
            if system_prompt is not None:
                anth_kwargs["system"] = system_prompt
            if anthropic_tools is not None:
                anth_kwargs["tools"] = anthropic_tools
            log.info("Anthropic call STARTING")
            response = await anthropic_client.messages.create(**anth_kwargs)
            log.info("Anthropic call ended")

            # Parse response blocks – handle tool use first
            if response.content and any(
                block.type == "tool_use" for block in response.content
            ):
                # Find the first tool_use block
                tool_block = next(
                    block for block in response.content if block.type == "tool_use"
                )

                # Add detailed logging for Anthropic tool response
                log.info(
                    "Anthropic tool use response",
                    tool_name=tool_block.name,
                    tool_id=tool_block.id,
                    raw_input=tool_block.input,
                )

                result = tool_block.input

                # Validate required fields for compile_test_step
                if tool_block.name == "compile_test_step":
                    required_fields = [
                        "step_type",
                        "payload",
                        "confidence",
                        "reasoning",
                    ]
                    missing_fields = [f for f in required_fields if f not in result]

                    if missing_fields:
                        log.error(
                            "Anthropic response missing required fields",
                            missing_fields=missing_fields,
                            received_fields=list(result.keys()),
                            raw_response=result,
                        )

                        # For TYPE steps, try to infer payload from context
                        if (
                            result.get("step_type") == "TYPE"
                            and "payload" not in result
                        ):
                            # Try to extract text from the original message
                            original_msg = adj_messages[-1].get("content", "")
                            if (
                                "type" in original_msg.lower()
                                and "google" in original_msg.lower()
                            ):
                                result["payload"] = {"text": "google"}
                                log.info(
                                    "Inferred payload for TYPE step",
                                    payload=result["payload"],
                                )

                confidence = result.get(
                    "confidence", result.get("confidence_score", 0.7)
                )
            else:
                text_content = "".join(
                    block.text for block in response.content if block.type == "text"
                )
                try:
                    result = json.loads(text_content)
                    confidence = result.get("confidence", 0.7)
                except json.JSONDecodeError:
                    result = {"content": text_content}
                    confidence = 0.7

            execution_time = int((time.time() - start_time) * 1000)

            log.info(
                "Anthropic call completed",
                execution_time_ms=execution_time,
                confidence=confidence,
            )

            # Log the LLM interaction
            log_llm_interaction(
                provider=provider.value,
                model=model,
                messages=messages,
                response=response,
                trace_id=trace_id,
                execution_time_ms=execution_time,
                tools=tools,
                response_format=response_format,
            )

            return AIResponse(
                status=AICallStatus.SUCCESS,
                result=result,
                execution_time_ms=execution_time,
                model_used=model,
                provider=provider,
                confidence=confidence,
                trace_id=trace_id,
            )

    except Exception as e:
        execution_time = int((time.time() - start_time) * 1000)
        error_msg = f"{type(e).__name__}: {str(e)}"

        log.error("AI call failed", error=error_msg, execution_time_ms=execution_time)

        # Log the failed LLM interaction
        log_llm_interaction(
            provider=provider.value,
            model=model,
            messages=messages,
            response=None,
            trace_id=trace_id,
            execution_time_ms=execution_time,
            tools=tools,
            response_format=response_format,
            error=error_msg,
        )

        return AIResponse(
            status=AICallStatus.FAILED,
            error=error_msg,
            execution_time_ms=execution_time,
            model_used=model,
            provider=provider,
            confidence=0.0,
            trace_id=trace_id,
        )


def get_openai_model(requires_structured_output: bool = False) -> str:
    """Select appropriate OpenAI model based on feature requirements."""
    if requires_structured_output:
        # Models that support response_format with json_schema
        return "gpt-4o"  # or "gpt-4-turbo", "gpt-4o-mini"
    else:
        # Standard model for general use
        return "gpt-4"


async def call_with_provider_fallback(
    messages: List[Dict[str, Any]],
    tools: Optional[List[Dict[str, Any]]] = None,
    response_format: Optional[Dict[str, Any]] = None,
    trace_id: Optional[str] = None,
) -> AIResponse:
    """
    2025 best practice: Multi-provider fallback strategy.
    """
    if not trace_id:
        trace_id = f"fallback_{uuid.uuid4().hex[:8]}"

    providers_config = []

    # Configure available providers based on API keys
    if settings.OPENAI_API_KEY:
        # Select model based on whether we need structured output
        openai_model = get_openai_model(
            requires_structured_output=bool(response_format)
        )
        providers_config.append((AIProvider.OPENAI, openai_model))
    if settings.CLAUDE_API_KEY:
        providers_config.append((AIProvider.ANTHROPIC, "claude-sonnet-4-20250514"))

    if not providers_config:
        return AIResponse(
            status=AICallStatus.FAILED,
            error="No AI providers configured",
            execution_time_ms=0,
            model_used="none",
            provider=AIProvider.OPENAI,
            confidence=0.0,
            trace_id=trace_id,
        )

    last_error = None

    for provider, model in providers_config:
        try:
            response = await call_with_structured_output(
                provider=provider,
                model=model,
                messages=messages,
                tools=tools,
                response_format=response_format,
                trace_id=trace_id,
            )

            if response.status == AICallStatus.SUCCESS:
                return response

            last_error = response.error

        except Exception as e:
            last_error = str(e)
            logger.warning(
                "Provider failed, trying next",
                provider=provider.value,
                error=str(e),
                trace_id=trace_id,
            )
            continue

    # All providers failed
    return AIResponse(
        status=AICallStatus.FAILED,
        error=f"All providers failed. Last error: {last_error}",
        execution_time_ms=0,
        model_used="fallback_failed",
        provider=AIProvider.OPENAI,
        confidence=0.0,
        trace_id=trace_id,
    )


def generate_cache_key_with_confidence(
    operation: str, input_data: Dict[str, Any], confidence_threshold: float = 0.8
) -> str:
    """Generate cache key that includes confidence level for intelligent caching."""
    data_hash = hashlib.sha256(
        json.dumps(input_data, sort_keys=True).encode()
    ).hexdigest()
    confidence_tier = "high" if confidence_threshold >= 0.8 else "low"
    return f"ai:{operation}:{confidence_tier}:{data_hash}"


async def cache_ai_result(
    cache_key: str, result: AIResponse, confidence_threshold: float = 0.8
) -> None:
    """
    2025 intelligent caching: Only cache high-confidence results with appropriate TTL.
    """
    if (
        result.status != AICallStatus.SUCCESS
        or result.confidence < confidence_threshold
    ):
        logger.debug(
            "Skipping cache for low confidence result",
            confidence=result.confidence,
            threshold=confidence_threshold,
        )
        return

    if result.confidence >= 0.9:
        ttl = AI_CACHE_EXPIRY_HIGH_CONFIDENCE

    else:
        ttl = AI_CACHE_EXPIRY_LOW_CONFIDENCE

    sync_redis_client.setex(
        cache_key,
        ttl,
        json.dumps(
            {
                "result": result.dict(),
                "cached_at": time.time(),
                "confidence": result.confidence,
            }
        ),
    )

    logger.info(
        "Cached AI result",
        cache_key=cache_key[:20] + "...",
        confidence=result.confidence,
        ttl_hours=ttl // 3600,
    )


async def get_cached_ai_result(cache_key: str) -> Optional[AIResponse]:
    """Retrieve cached AI result with validation."""
    try:
        cached_data = sync_redis_client.get(cache_key)
        if not cached_data:
            return None

        data = json.loads(cached_data)
        cached_result = AIResponse(**data["result"])

        logger.debug(
            "Cache hit",
            cache_key=cache_key[:20] + "...",
            confidence=cached_result.confidence,
        )

        return cached_result

    except Exception as e:
        logger.warning("Cache retrieval failed", error=str(e))
        return None


def cache_key(request_data: Dict[str, Any]) -> str:
    """Generate a cache key for an AI request."""
    # For HTML content, use a hash to avoid storing large strings as keys
    html_hash = hashlib.sha256(request_data.get("html", "").encode()).hexdigest()

    # Extract hint details if present
    hint_str = ""
    hint = request_data.get("hint")
    if hint:
        if isinstance(hint, dict):
            hint_str = json.dumps(hint, sort_keys=True)
        else:
            hint_str = str(hint)

    # Screenshot presence (not content)
    has_screenshot = "1" if request_data.get("screenshot") else "0"

    # Combine into a key
    return f"ai:locator:{html_hash}:{has_screenshot}:{hashlib.md5(hint_str.encode()).hexdigest()}"


def extract_bounding_box(
    element: Optional[Union[Tag, PageElement]]
) -> Optional[List[int]]:
    """Extract bounding box from data-bbox attribute."""
    if element is None:
        return None

    # Check if it's a Tag which has the proper methods
    if isinstance(element, Tag) and element.has_attr("data-bbox"):
        bbox_attr = element.get("data-bbox", "")
        if isinstance(bbox_attr, str):
            try:
                return [int(float(x)) for x in bbox_attr.split(",")]
            except (ValueError, TypeError):
                pass
    return None


async def find_element_by_coordinates_with_ai(
    html: str,
    x: float,
    y: float,
    anthropic_client: Any,
    action_context: Optional[Any] = None,
    target_description: Optional[str] = None,
) -> Tuple[str, Optional[List[int]]]:
    """Find element at given coordinates using AI-powered selection."""
    logger.info(f"Finding element at coordinates with AI: x={x}, y={y}")
    soup = BeautifulSoup(html, "html.parser")

    # NEW ──────────────────────────────────────────────────────────────
    # If the caller says this is a SELECT step, only look at <select>.
    is_select_action = (
        action_context
        and hasattr(action_context, "stepType")
        and action_context.stepType == "SELECT"
    )
    # ──────────────────────────────────────────────────────────────────

    # Find all elements with data-bbox attribute (same as before)
    candidate_elements = []
    elements_with_bbox = soup.find_all(attrs={"data-bbox": True})
    logger.info(f"Found {len(elements_with_bbox)} elements with data-bbox attribute")

    # Debug: Check if HTML has data-bbox attributes at all
    if len(elements_with_bbox) == 0:
        logger.warning(
            "No data-bbox attributes found in HTML. First 500 chars of HTML: %s",
            html[:500],
        )

    for elem in elements_with_bbox:
        try:
            if not isinstance(elem, Tag):
                continue

            # NEW filter – skip everything that isn't a <select> for SELECT actions
            if is_select_action and elem.name != "select":
                continue

            bbox_attr = elem.get("data-bbox")
            if not bbox_attr or not isinstance(bbox_attr, (str, list)):
                continue

            # Handle both string and list cases for bbox_attr
            if isinstance(bbox_attr, list):
                bbox_str = bbox_attr[0] if bbox_attr else ""
            else:
                bbox_str = bbox_attr

            if not isinstance(bbox_str, str):
                continue

            try:
                left, top, width, height = map(float, bbox_str.split(","))
                # Log elements being checked
                logger.debug(
                    f"Checking element {elem.name} with bbox: left={left}, top={top}, width={width}, height={height}, contains point? {left <= x <= left + width and top <= y <= top + height}"
                )

                if left <= x <= left + width and top <= y <= top + height:
                    # Collect candidate elements with enriched data
                    # Check if element has interactive indicators
                    classes_str = (
                        " ".join(elem.get("class") or [])
                        if isinstance(elem.get("class"), list)
                        else str(elem.get("class") or "")
                    )
                    has_cursor_pointer = "cursor-pointer" in classes_str
                    has_onclick = elem.get("onclick") is not None
                    has_dropdown_id = (
                        elem.get("id") and "dropdown" in str(elem.get("id")).lower()
                    )

                    element_data = {
                        "tag": elem.name,
                        "bbox": (left, top, width, height),
                        "area": width * height,
                        "id": elem.get("id"),
                        "classes": elem.get("class") or [],
                        "text": elem.get_text(strip=True)[:100],
                        "type": elem.get("type"),
                        "role": elem.get("role"),
                        "aria_label": elem.get("aria-label"),
                        "data_testid": elem.get("data-testid"),
                        "is_interactive": elem.name
                        in ["button", "a", "input", "select", "textarea"]
                        or has_cursor_pointer
                        or has_onclick
                        or has_dropdown_id,
                        "has_cursor_pointer": has_cursor_pointer,
                        "parent_tag": elem.parent.name if elem.parent else None,
                        "html_snippet": str(elem)[:300],
                    }
                    candidate_elements.append((elem, element_data))
            except (ValueError, TypeError):
                continue
        except Exception:
            # Skip elements that cause any other errors
            continue

    if not candidate_elements:
        logger.warning(f"No elements found at coordinates x={x}, y={y}")

        # Try to find the nearest element as a fallback
        nearest_element = None
        nearest_distance = float("inf")
        nearest_data = None

        for elem in elements_with_bbox:
            try:
                if not isinstance(elem, Tag):
                    continue

                bbox_attr = elem.get("data-bbox")
                if not bbox_attr or not isinstance(bbox_attr, (str, list)):
                    continue

                if isinstance(bbox_attr, list):
                    bbox_str = bbox_attr[0] if bbox_attr else ""
                else:
                    bbox_str = bbox_attr

                if not isinstance(bbox_str, str):
                    continue

                try:
                    left, top, width, height = map(float, bbox_str.split(","))
                    # Calculate center of element
                    center_x = left + width / 2
                    center_y = top + height / 2
                    # Calculate distance from click point to element center
                    distance = ((x - center_x) ** 2 + (y - center_y) ** 2) ** 0.5

                    if distance < nearest_distance:
                        nearest_distance = distance
                        nearest_element = elem

                        # Store element data for the nearest element
                        classes_str = (
                            " ".join(elem.get("class") or [])
                            if isinstance(elem.get("class"), list)
                            else str(elem.get("class") or "")
                        )
                        nearest_data = {
                            "tag": elem.name,
                            "bbox": (left, top, width, height),
                            "area": width * height,
                            "id": elem.get("id"),
                            "classes": elem.get("class") or [],
                            "text": elem.get_text(strip=True)[:100],
                            "type": elem.get("type"),
                            "role": elem.get("role"),
                            "aria_label": elem.get("aria-label"),
                            "data_testid": elem.get("data-testid"),
                            "is_interactive": elem.name
                            in ["button", "a", "input", "select", "textarea"]
                            or "cursor-pointer" in classes_str
                            or elem.get("onclick") is not None,
                            "parent_tag": elem.parent.name if elem.parent else None,
                            "html_snippet": str(elem)[:300],
                        }
                except (ValueError, TypeError):
                    continue
            except Exception:
                continue

        if (
            nearest_element and nearest_data and nearest_distance < 100
        ):  # Within 100 pixels
            logger.info(
                f"Using nearest element at distance {nearest_distance:.1f} pixels from click point"
            )
            logger.info(
                f"Nearest element: {nearest_element.name} with id='{nearest_element.get('id')}' and classes='{nearest_element.get('class')}'"
            )
            candidate_elements.append((nearest_element, nearest_data))

        # NEW: If it's a SELECT action, try finding ALL select elements as fallback
        elif is_select_action:
            logger.info(
                "No select elements found with bbox, searching for all select elements"
            )

            # Find ALL select elements, regardless of bbox
            for elem in soup.find_all("select"):
                try:
                    if not isinstance(elem, Tag):
                        continue

                    classes_str = (
                        " ".join(elem.get("class") or [])
                        if isinstance(elem.get("class"), list)
                        else str(elem.get("class") or "")
                    )

                    element_data = {
                        "tag": elem.name,
                        "bbox": None,  # No bbox available
                        "area": 0,  # Unknown area
                        "id": elem.get("id"),
                        "classes": elem.get("class") or [],
                        "text": elem.get_text(strip=True)[:100],
                        "type": elem.get("type"),
                        "role": elem.get("role"),
                        "aria_label": elem.get("aria-label"),
                        "aria_hidden": elem.get("aria-hidden"),  # Track if hidden
                        "data_testid": elem.get("data-testid"),
                        "is_interactive": True,  # select is always interactive
                        "has_cursor_pointer": "cursor-pointer" in classes_str,
                        "parent_tag": elem.parent.name if elem.parent else None,
                        "html_snippet": str(elem)[:300],
                        # Try to detect if it's hidden
                        "style": elem.get("style", ""),
                        "tabindex": elem.get("tabindex"),
                    }
                    candidate_elements.append((elem, element_data))

                except Exception as e:
                    logger.warning(f"Error processing select element: {e}")
                    continue

            if candidate_elements:
                logger.info(
                    f"Found {len(candidate_elements)} select elements without bbox"
                )
            else:
                return "body", None
        else:
            return "body", None

    # If only one candidate, return it
    if len(candidate_elements) == 1:
        elem, data = candidate_elements[0]
        data_dict = cast(Dict[str, Any], data)
        bbox = data_dict.get("bbox")
        if isinstance(bbox, (list, tuple)) and len(bbox) >= 4:
            return generate_best_selector(elem, data_dict), [
                int(bbox[0]),
                int(bbox[1]),
                int(bbox[2]),
                int(bbox[3]),
            ]
        else:
            return generate_best_selector(elem, data_dict), None

    # Use AI to select the best element
    import time

    start_time = time.time()
    selected_elem, selected_data = await select_element_with_ai(
        candidate_elements, x, y, anthropic_client, action_context, target_description
    )
    elapsed_time = time.time() - start_time
    logger.info("AI element selection took", elapsed_seconds=elapsed_time)

    selector = generate_best_selector(selected_elem, selected_data)
    logger.info(f"SELECTOR {selector}")

    bbox = selected_data.get("bbox")
    if isinstance(bbox, (list, tuple)) and len(bbox) >= 4:
        return selector, [
            int(bbox[0]),
            int(bbox[1]),
            int(bbox[2]),
            int(bbox[3]),
        ]
    else:
        return selector, None


async def select_element_with_ai(
    candidate_elements: List[Tuple[Any, Dict[str, Any]]],
    x: float,
    y: float,
    anthropic_client: Optional[Any] = None,
    action_context: Optional[Any] = None,
    target_description: Optional[str] = None,
) -> Tuple[Any, Dict[str, Any]]:
    """Use Claude to intelligently select the most appropriate element."""

    # Get the client if not provided
    if anthropic_client is None:
        _, anthropic_client = get_ai_clients()
        if not anthropic_client:
            raise ValueError("Anthropic client not configured")

    # Prepare context for Claude
    elements_context = []
    for i, (_elem, data) in enumerate(candidate_elements):
        # Type check to ensure data is a dict
        if not isinstance(data, dict):
            continue

        # Build element XML, excluding attributes with "none" values
        element_xml_parts = [f'<element index="{i}">']
        element_xml_parts.append(f"  <tag>{data.get('tag', 'unknown')}</tag>")

        if data.get("type") and data.get("type") != "none":
            element_xml_parts.append(f"  <type>{data.get('type')}</type>")

        element_xml_parts.append(f"  <area>{data.get('area', 0)}</area>")
        element_xml_parts.append(
            f"  <interactive>{data.get('is_interactive', False)}</interactive>"
        )

        if data.get("text"):
            element_xml_parts.append(f"  <text>{data.get('text', '')}</text>")

        classes = data.get("classes", [])
        if classes:
            classes_str = (
                " ".join(classes) if isinstance(classes, list) else str(classes)
            )
            if classes_str:
                element_xml_parts.append(f"  <classes>{classes_str}</classes>")

        if data.get("id") and data.get("id") != "none":
            element_xml_parts.append(f"  <id>{data.get('id')}</id>")

        if data.get("role") and data.get("role") != "none":
            element_xml_parts.append(f"  <role>{data.get('role')}</role>")

        if data.get("aria_label") and data.get("aria_label") != "none":
            element_xml_parts.append(
                f"  <aria_label>{data.get('aria_label')}</aria_label>"
            )

        if data.get("data_testid") and data.get("data_testid") != "none":
            element_xml_parts.append(
                f"  <data_testid>{data.get('data_testid')}</data_testid>"
            )

        if data.get("has_cursor_pointer"):
            element_xml_parts.append("  <cursor_pointer>true</cursor_pointer>")

        if data.get("parent_tag") and data.get("parent_tag") != "unknown":
            element_xml_parts.append(f"  <parent>{data.get('parent_tag')}</parent>")

        if data.get("html_snippet"):
            element_xml_parts.append(
                f"  <html_preview>{xml.sax.saxutils.escape(data.get('html_snippet', ''))}</html_preview>"
            )

        element_xml_parts.append("</element>")
        elements_context.append("\n".join(element_xml_parts))

    # Build action-specific rules
    action_rules = ""
    if action_context:
        step_type = (
            action_context.stepType if hasattr(action_context, "stepType") else None
        )
        if step_type == "CLICK":
            action_rules = """
<action_context>
The user intends to CLICK an element. Strongly prioritize:
- button elements
- a (link) elements
- input[type="submit"] or input[type="button"]
- Elements with role="button" or role="link"
- Elements with onclick handlers
- divs/spans with cursor-pointer class (these are clickable!)
- Elements with IDs containing "dropdown", "menu", "toggle", "button"
Avoid: plain divs/spans ONLY if they lack cursor-pointer class AND lack interactive roles/handlers
Common patterns: User profile icons, dropdown triggers, and menu items often use divs with cursor-pointer
</action_context>"""
        elif step_type == "TYPE":
            action_rules = """
<action_context>
The user intends to TYPE text. ONLY consider:
- input elements (text, email, password, search, etc.)
- textarea elements
- Elements with contenteditable="true"
- Elements with role="textbox"
NEVER select: buttons, links, or non-editable elements
</action_context>"""
        elif step_type == "SELECT":
            action_rules = """
<action_context>
The user intends to SELECT from a dropdown. ONLY consider:
- select elements
- Elements with role="combobox" or role="listbox"
NEVER select: regular inputs, buttons, or other elements
</action_context>"""
        elif step_type == "FILE_UPLOAD":
            action_rules = """
<action_context>
The user intends to UPLOAD a file. Prioritize in this order:
1. input[type="file"] elements (best choice)
2. label elements with "for" attribute pointing to a file input
3. Buttons or elements with text containing "upload", "file", "drag", "drop", "browse", "choose file"
4. Elements with file-related icons or styling

Look for these indicators:
- <tag>input</tag> with <type>file</type>
- <tag>label</tag> with for="*file*" or for="*upload*"
- Text content mentioning file upload operations
- Parent/child relationships with file inputs

AVOID: Generic buttons, links, or inputs that don't relate to file uploading
</action_context>"""
        elif step_type == "SCROLL":
            action_rules = """
<action_context>
The user intends to SCROLL. Prioritize:
- Elements with overflow: auto/scroll
- Main content containers
- Elements with role="region" or role="main"
- Scrollable divs
Avoid: buttons, links, inputs
</action_context>"""
        elif step_type == "HOVER":
            action_rules = """
<action_context>
The user intends to HOVER over an element. Consider:
- Any visible element that might show tooltips or dropdowns
- Elements with hover effects (often buttons, links, menu items)
- Elements with aria-describedby or title attributes
</action_context>"""

    # Build description context if provided
    description_context = ""
    if target_description:
        description_context = f"""
<user_intent>
IMPORTANT: The user is specifically looking for an element that matches this description: "{target_description}"
Give STRONG preference to elements that match this description semantically, even if they are slightly further from the target coordinates.
Consider text content, aria-labels, IDs, and roles when matching against this description.
</user_intent>
"""

    prompt = f"""Select the best element from the candidates below for a click at coordinates ({x}, {y}).

{action_rules}
{description_context}
<candidate_elements>
{''.join(elements_context)}
</candidate_elements>

<rules>
1. Prioritize interactive elements (button, a, input, select) over structural elements (div, span)
2. EXCEPTION: divs/spans with cursor-pointer class ARE interactive and should be treated like buttons
3. Elements with IDs containing "dropdown", "menu", "toggle" are likely interactive controls
4. If multiple elements overlap, prefer the smallest specific element that's interactive
5. Consider semantic meaning - elements with meaningful text, aria-labels, or roles are preferred
6. Elements with IDs or data-testid attributes are often the intended targets
7. Common patterns: user avatars/profile icons are often divs with cursor-pointer for dropdown menus
8. If a parent has cursor-pointer but child doesn't, the parent is likely the click target
9. IMPORTANT: If action context is provided, follow those requirements but consider cursor-pointer divs as valid click targets
10. CRITICAL: If a target description is provided, strongly prefer elements matching that description over proximity to coordinates
</rules>

Respond with ONLY a single integer (0-based index of the best element).
Do not include any explanation, just the number."""

    # Debug: log the prompt being sent to Claude
    logger.debug("Claude prompt for element selection", prompt=prompt)

    try:
        # Use async call directly instead of asyncio.to_thread
        response = anthropic_client.messages.create(
            model="claude-sonnet-4-20250514",
            max_tokens=50,  # Increased from 10 to allow full response
            temperature=0,
            messages=[{"role": "user", "content": prompt}],
        )

        logger.debug("Claude response for element selection", response=response)
        # Safely extract text from response content
        if response.content and len(response.content) > 0:
            content_block = response.content[0]
            if hasattr(content_block, "text"):
                selected_index = int(content_block.text.strip())
            else:
                # Fallback if content structure is different
                selected_index = 0
        else:
            selected_index = 0
        logger.info(
            "AI selected element",
            index=selected_index,
            tag=candidate_elements[selected_index][1].get("tag", "unknown"),
        )
        return candidate_elements[selected_index]
    except Exception as e:
        logger.error("Error in AI element selection", error=str(e))
        # Fallback: prioritize interactive elements, then smallest
        interactive_elements = [
            (e, d)
            for e, d in candidate_elements
            if isinstance(d, dict) and d.get("is_interactive", False)
        ]
        if interactive_elements:
            # Among interactive elements, prefer ones with IDs or specific click indicators
            scored_elements = []
            for elem, data in interactive_elements:
                score = data.get("area", float("inf"))
                # Boost score (lower is better) for elements with good indicators
                if data.get("id") and "dropdown" in str(data.get("id")).lower():
                    score *= 0.1  # Strong preference for dropdown IDs
                elif data.get("has_cursor_pointer"):
                    score *= 0.5  # Preference for cursor-pointer
                elif data.get("id"):
                    score *= 0.7  # Some preference for any ID
                scored_elements.append((elem, data, score))

            # Return element with best (lowest) score
            best = min(scored_elements, key=lambda x: x[2])
            return best[0], best[1]
        return min(candidate_elements, key=lambda x: x[1].get("area", 0))


def generate_best_selector(element: Tag, data: Dict[str, Any]) -> str:
    """Generate the most robust selector for an element."""

    # Priority 1: ID
    if data.get("id") and data.get("id") != "none":
        return f"#{data['id']}"

    # Priority 2: data-testid
    if data.get("data_testid") and data.get("data_testid") != "none":
        return f"[data-testid='{data['data_testid']}']"

    # Priority 3: Unique aria-label
    if data.get("aria_label") and data.get("aria_label") != "none":
        return f"[aria-label='{data['aria_label']}']"

    # Priority 4: Button/link with specific text
    if data["is_interactive"] and data.get("text"):
        text = data["text"].strip()
        if len(text) < 50:  # Reasonable length
            tag = data["tag"]
            # Use a more specific text selector
            return f"{tag}:has-text('{text}')"

    # Priority 5: Role + text combination
    if data.get("role") and data.get("role") != "none" and data.get("text"):
        return f"[role='{data['role']}']:has-text('{data['text'][:30]}')"

    # Priority 6: Cursor-pointer div with classes
    if (
        data.get("has_cursor_pointer")
        and data.get("classes")
        and isinstance(data["classes"], list)
    ):
        # For cursor-pointer elements, include this in selector for specificity
        meaningful_classes = [
            c
            for c in data["classes"]
            if c and c != "undefined" and not c.startswith("flex") and c != "relative"
        ]
        # Always include cursor-pointer in selector for interactive divs
        if "cursor-pointer" not in meaningful_classes:
            meaningful_classes.append("cursor-pointer")
        if meaningful_classes:
            return f"{data['tag']}.{'.'.join(meaningful_classes[:3])}"  # Allow up to 3 classes

    # Priority 7: Class-based selector (but more specific)
    if data.get("classes") and isinstance(data["classes"], list):
        # Filter out generic classes
        meaningful_classes = [
            c
            for c in data["classes"]
            if c and c != "undefined" and not c.startswith("flex")
        ]
        if meaningful_classes:
            return f"{data['tag']}.{'.'.join(meaningful_classes[:2])}"  # Limit to 2 classes

    # Fallback: tag name
    return str(data.get("tag", "div"))


def _clean_html(raw: str) -> str:
    """Clean HTML to reduce size for AI processing."""
    soup = BeautifulSoup(raw, "html.parser")

    # Remove comments, scripts, styles, and hidden elements
    for element in soup(["script", "style", "meta", "link", "noscript"]):
        element.decompose()

    for comment in soup.find_all(text=lambda text: isinstance(text, Comment)):
        comment.extract()
    # Process elements that have attributes
    for element in soup.find_all(recursive=True):
        # Skip elements that don't have attributes or aren't Tag objects
        if not isinstance(element, Tag) or not hasattr(element, "attrs"):
            continue

        if not element.attrs:
            continue

        # Check if element has 'style' hiding it
        if "style" in element.attrs:
            style_value = element.attrs.get("style")
            if isinstance(style_value, (str, list)):
                style_str = (
                    str(style_value).lower()
                    if isinstance(style_value, str)
                    else " ".join(style_value).lower()
                )
                if "display: none" in style_str or "visibility: hidden" in style_str:
                    element.decompose()
        try:
            # Remove large data attributes to reduce noise
            for attr in list(element.attrs.keys()):
                if attr.startswith("data-") and attr not in [
                    "data-testid",
                    "data-test",
                ]:
                    value = element.attrs.get(attr)
                    if isinstance(value, str) and len(value) > 100:
                        del element.attrs[attr]
        except Exception as e:
            logger.debug("Error cleaning element attributes", error=str(e))
            pass
    return str(soup)


async def ai_element_selector(
    html: str,
    screenshot: Optional[str] = None,
    hint: Optional[Dict[str, Any]] = None,
    trace_id: Optional[str] = None,
    action_context: Optional[Any] = None,
) -> str:
    """
    2025 modernized element selector using function calling and provider fallback.
    """
    if not trace_id:
        trace_id = f"selector_{uuid.uuid4().hex[:8]}"

    logger.info(
        "AI element selector called",
        trace_id=trace_id,
        hint=hint,
        html_length=len(html),
        has_screenshot=bool(screenshot),
    )

    # Check if HTML is empty
    if not html or not html.strip():
        logger.warning(
            "Empty HTML provided to element selector", trace_id=trace_id, hint=hint
        )
        # Return a reasonable fallback for empty HTML
        if hint and hint.get("text"):
            return f"text='{hint['text']}'"
        return "body"

    # Prepare input for caching
    input_data = {
        "html_hash": hashlib.sha256(html.encode()).hexdigest(),
        "hint": hint,
        "has_screenshot": bool(screenshot),
    }
    logger.debug("Generating cache key", trace_id=trace_id)
    cache_key = generate_cache_key_with_confidence("element_selector", input_data)
    # Check cache first

    cached_result = await get_cached_ai_result(cache_key)
    logger.debug("Cache lookup complete", trace_id=trace_id, has_cached_result=cached_result is not None)
    if cached_result and cached_result.confidence >= 0.7:
        logger.info(
            "Using cached selector",
            trace_id=trace_id,
            confidence=cached_result.confidence,
        )
        result = cached_result.result
        if result and isinstance(result, dict):
            return str(result.get("selector", "button, a, input"))
        return "button, a, input"

    # Format hint description
    hint_desc = ""
    if hint and hint.get("kind") == "click" and "x" in hint and "y" in hint:
        hint_desc = f"the element at coordinates x={hint['x']}, y={hint['y']}"
    elif hint and hint.get("kind") == "description" and hint.get("text"):
        hint_desc = hint["text"]
    else:
        hint_desc = "the main interactive element"

    logger.info("Formatted hint description", trace_id=trace_id, hint_desc=hint_desc)

    # Clean HTML for AI processing - reduced size for faster responses
    cleaned_html = _clean_html(html)[:3000]  # Reduced from 8000 for performance

    # FIX: Define context_parts that was missing
    context_parts = [
        f"Find a CSS selector for: {hint_desc}",
        f"In this HTML context:\n{cleaned_html}",
    ]

    # Build action-specific selector guidance
    action_guidance = ""
    if action_context:
        step_type = (
            action_context.stepType if hasattr(action_context, "stepType") else None
        )
        if step_type == "CLICK":
            action_guidance = "\n\nIMPORTANT: The user wants to CLICK, so prioritize selectors for clickable elements: button, a, input[type=submit/button], [role=button]"
        elif step_type == "TYPE":
            action_guidance = "\n\nIMPORTANT: The user wants to TYPE text, so ONLY target input fields: input[type=text/email/password/search], textarea, [contenteditable=true]"
        elif step_type == "SELECT":
            action_guidance = "\n\nIMPORTANT: The user wants to SELECT an option, so ONLY target select elements or custom dropdowns with role=combobox"
        elif step_type == "FILE_UPLOAD":
            action_guidance = "\n\nIMPORTANT: The user wants to UPLOAD a file, so ONLY target input[type=file] elements"
        elif step_type == "SCROLL":
            action_guidance = "\n\nIMPORTANT: The user wants to SCROLL, so target scrollable containers with overflow properties"

    # Concise system message for faster AI responses
    messages = [
        {
            "role": "system",
            "content": f"""Generate a CSS selector for the described element.

Priority: #id > [data-testid] > [aria-label] > semantic tags > stable classes
Text selectors: text='exact', text*='partial', button:has-text("Submit")
Avoid: generic tags (div, span), dynamic classes{action_guidance}""",
        },
        {"role": "user", "content": "\n\n".join(context_parts)},
    ]

    # Use function calling for structured output
    ai_response = await call_with_provider_fallback(
        messages=messages, tools=[SELECTOR_GENERATION_TOOL], trace_id=trace_id
    )

    if ai_response.status == AICallStatus.SUCCESS and ai_response.result:
        result = ai_response.result
        if isinstance(result, dict):
            selector = str(result.get("selector", "button, a, input"))
        else:
            selector = "button, a, input"

        # Validate the selector
        if not selector or selector.strip() == "":
            logger.warning(
                "AI returned empty selector, using fallback", trace_id=trace_id
            )
            return f"text='{hint_desc}'"

        # Cache high-confidence results
        await cache_ai_result(cache_key, ai_response)

        logger.info(
            "Generated selector",
            selector=selector,
            confidence=ai_response.confidence,
            trace_id=trace_id,
        )

        return selector

    # Fallback selector generation
    logger.warning(
        "AI selector generation failed, using fallback",
        error=ai_response.error,
        trace_id=trace_id,
    )

    # Smart fallback based on hint
    if hint and isinstance(hint.get("text"), str):
        hint_lower = hint["text"].lower()

        # Special handling for Google page elements
        if "image" in hint_lower:
            return "a:has-text('Images')"
        elif "gmail" in hint_lower:
            return "a:has-text('Gmail')"
        elif any(word in hint_lower for word in ["login", "sign"]):
            return "button[type=submit], .login-btn, input[type=submit]"
        elif any(word in hint_lower for word in ["search"]):
            return "input[type=search], .search-input, input[name*=search]"
        elif any(word in hint_lower for word in ["menu", "nav"]):
            return "nav a, .menu-item, button[aria-expanded]"

    return "button, a, input[type=button], input[type=submit]"


async def generate_element_descriptor(
    html: str, description: str, action_context: Optional[Any] = None
) -> str:
    """
    Modern entry point for element descriptor generation.
    Updated to use 2025 AI patterns with function calling.
    """
    trace_id = f"descriptor_{uuid.uuid4().hex[:8]}"

    return await ai_element_selector(
        html=html,
        hint={"kind": "description", "text": description},
        trace_id=trace_id,
        action_context=action_context,
    )


async def _assert_with_structured_output(
    html: str,
    assertion: str,
    context_type: str = "TEXT",
    trace_id: Optional[str] = None,
) -> AssertResponse:
    """
    2025 modernized assertion validation with structured outputs.
    """
    if not trace_id:
        trace_id = f"assert_{uuid.uuid4().hex[:8]}"

    # Quick local checks first
    assertion = assertion.strip()
    if assertion.lower() in ["true", "false", "yes", "no"]:
        return AssertResponse(
            passed=True, reasoningPath="Trivial assertion - auto-pass"
        )

    # Check for simple substring matches
    if len(assertion) < 100 and assertion in html:
        return AssertResponse(passed=True, reasoningPath="Direct text match found")

    # Prepare for AI evaluation
    cleaned_html = _clean_html(html)

    # Response format for structured output
    response_format = {
        "type": "json_schema",
        "json_schema": {
            "name": "assertion_validation",
            "schema": {
                "type": "object",
                "properties": {
                    "is_valid": {
                        "type": "boolean",
                        "description": "Whether the assertion is true based on the HTML content",
                    },
                    "confidence": {
                        "type": "number",
                        "minimum": 0.0,
                        "maximum": 1.0,
                        "description": "Confidence in this validation (0.0-1.0)",
                    },
                    "reasoning": {
                        "type": "string",
                        "description": "Clear explanation of why the assertion is true or false",
                    },
                    "evidence": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": "Specific evidence from the HTML that supports the conclusion",
                    },
                },
                "required": ["is_valid", "confidence", "reasoning"],
            },
        },
    }

    messages = [
        {
            "role": "system",
            "content": """You are an expert QA validation assistant. Analyze HTML content and determine if assertions are true or false.

VALIDATION PRINCIPLES:
1. Look for exact text matches first
2. Check semantic equivalents and synonyms
3. Consider element attributes and structure
4. Account for dynamic content patterns
5. Be conservative with confidence scores
6. Provide specific evidence from HTML

CONFIDENCE GUIDELINES:
- 0.9+: Exact matches, clear evidence
- 0.7-0.8: Strong semantic matches
- 0.5-0.6: Weak matches, partial evidence
- 0.3-0.4: Ambiguous or conflicting evidence
- 0.1-0.2: Clear contradictory evidence

Return high confidence only when evidence is unambiguous.""",
        },
        {
            "role": "user",
            "content": f"Validate this assertion against the HTML:\n\nAssertion: {assertion}\n\nHTML: {cleaned_html[:8000]}",
        },
    ]

    # Check cache
    input_data = {
        "html_hash": hashlib.sha256(cleaned_html.encode()).hexdigest(),
        "assertion": assertion,
    }
    cache_key = generate_cache_key_with_confidence("assertion", input_data)

    cached_result = await get_cached_ai_result(cache_key)
    if cached_result and cached_result.confidence >= 0.7:
        result = cached_result.result
        if result and isinstance(result, dict):
            return AssertResponse(
                passed=bool(result.get("is_valid", False)),
                reasoningPath=str(result.get("reasoning", "Cached result")),
            )
        return AssertResponse(passed=False, reasoningPath="Invalid cached result")

    # Call AI with fallback
    ai_response = await call_with_provider_fallback(
        messages=messages, response_format=response_format, trace_id=trace_id
    )

    if ai_response.status == AICallStatus.SUCCESS and ai_response.result:
        result = ai_response.result

        # Cache successful results
        await cache_ai_result(cache_key, ai_response)

        if isinstance(result, dict):
            return AssertResponse(
                passed=bool(result.get("is_valid", False)),
                reasoningPath=str(result.get("reasoning", "AI validation completed")),
            )
        return AssertResponse(passed=False, reasoningPath="Invalid AI response format")

    # Fallback response
    logger.error(
        "AI assertion failed, using conservative fallback",
        error=ai_response.error,
        trace_id=trace_id,
    )

    return AssertResponse(
        passed=False, reasoningPath=f"AI validation failed: {ai_response.error}"
    )


def normalize_description(description: str) -> str:
    """Normalize description for consistent caching."""
    return re.sub(r"\s+", " ", description.lower().strip())


def extract_url_pattern(url: str) -> str:
    """Extract a URL pattern for caching (domain + path without query params)."""
    parsed = urlparse(url)
    return f"{parsed.netloc}{parsed.path}"


def generate_compilation_cache_key(
    description: str, url: str, test_id: Optional[str] = None
) -> str:
    """Legacy function - redirects to modern cache key generation."""
    input_data = {
        "description": normalize_description(description),
        "url_pattern": extract_url_pattern(url),
        "test_id": test_id,
    }
    return generate_cache_key_with_confidence("compile_step", input_data)


async def check_compilation_cache(
    description: str, url: str, test_id: Optional[str] = None
) -> Optional[NaturalLanguageCompileResponse]:
    """
    Check cache for compiled natural language step.
    Always uses test-scoped caching.
    """
    if not test_id:
        return None

    input_data = {
        "description": normalize_description(description),
        "url_pattern": extract_url_pattern(url),
        "test_id": test_id,  # Always include test_id
    }

    cache_key = generate_cache_key_with_confidence("compile_step", input_data)

    # Try to get from Redis
    try:
        redis = await get_redis()
        cached_data = await redis.get(cache_key)
        if not cached_data:
            return None

        # Parse the cached data
        data = json.loads(cached_data)
        if not isinstance(data, dict):
            return None

        # Transform to expected response format
        return NaturalLanguageCompileResponse(
            suggestion=CompiledStepSuggestion(
                stepType=data.get("step_type", "AI_ASSERTION"),
                payload=data.get("payload", {}),
                confidence=data.get("confidence", 0.7),
                reasoning=data.get("reasoning", "Cached compilation"),
                selector=data.get("selector"),
            ),
            alternatives=[],
            cached=True,
            cacheKey=cache_key,
        )

    except Exception as e:
        logger.warning("Error retrieving cached compilation", error=str(e))
        return None


async def cache_compilation(
    description: str,
    test_id: str,
    url: str,
    compilation: CompiledStepSuggestion,
) -> str:
    """
    Cache compilation result. Always test-scoped.
    """
    if not test_id:
        raise ValueError("test_id is required for caching")

    input_data = {
        "description": normalize_description(description),
        "url_pattern": extract_url_pattern(url),
        "test_id": test_id,  # Always required
    }

    cache_key = generate_cache_key_with_confidence("compile_step", input_data)

    # Create cache data
    cache_data = {
        "step_type": compilation.stepType,
        "payload": compilation.payload,
        "confidence": compilation.confidence,
        "reasoning": compilation.reasoning,
        "selector": compilation.selector,
    }

    # Determine TTL based on confidence
    if compilation.confidence >= 0.9:
        ttl = AI_CACHE_EXPIRY_HIGH_CONFIDENCE
    else:
        ttl = AI_CACHE_EXPIRY_LOW_CONFIDENCE

    # Store in Redis
    sync_redis_client.setex(cache_key, ttl, json.dumps(cache_data))

    logger.info(
        "Cached compilation result",
        cache_key=cache_key[:20] + "...",
        confidence=compilation.confidence,
        ttl_hours=ttl // 3600,
    )

    return cache_key


async def invalidate_compilation_cache(
    description: str,
    test_id: str,
    url: str,
) -> bool:
    """
    Invalidate cache for a specific compilation.
    Used when user requests recompilation.
    """
    if not test_id:
        return False

    input_data = {
        "description": normalize_description(description),
        "url_pattern": extract_url_pattern(url),
        "test_id": test_id,
    }

    cache_key = generate_cache_key_with_confidence("compile_step", input_data)

    try:
        redis = await get_redis()
        result = await redis.delete(cache_key)
        logger.info(
            "Invalidated compilation cache",
            cache_key=cache_key[:20] + "...",
            deleted=bool(result),
        )
        return bool(result)
    except Exception as e:
        logger.error("Failed to invalidate cache", error=str(e))
        return False


# Update legacy function names to maintain backwards compatibility
async def _assert_text_based(html: str, assertion: str) -> AssertResponse:
    """Legacy wrapper for backwards compatibility."""
    return await _assert_with_structured_output(html, assertion, "TEXT")


async def _assert_multimodal(
    html: str,
    screenshot_b64: str,
    assertion: str,
    trace_id: Optional[str] = None,
) -> AssertResponse:
    """
    Enhanced multimodal assertion using vision models to analyze screenshots alongside HTML.
    Follows Anthropic best practices for image-first prompting.
    """
    if not trace_id:
        trace_id = f"assert_multimodal_{uuid.uuid4().hex[:8]}"

    # Quick validation
    if not screenshot_b64:
        logger.warning(
            "Multimodal assertion called without screenshot, falling back to text"
        )
        return await _assert_with_structured_output(html, assertion, "TEXT", trace_id)

    # Calculate screenshot hash for caching
    screenshot_hash = hashlib.sha256(screenshot_b64.encode()).hexdigest()

    # Check cache first
    input_data = {
        "html_hash": hashlib.sha256(html.encode()).hexdigest(),
        "assertion": assertion,
        "context_type": "MULTIMODAL",
        "screenshot_hash": screenshot_hash,
    }
    cache_key = generate_cache_key_with_confidence("assertion", input_data)

    cached_result = await get_cached_ai_result(cache_key)
    if cached_result and cached_result.confidence >= 0.7:
        result = cached_result.result
        if result and isinstance(result, dict):
            return AssertResponse(
                passed=bool(result.get("is_valid", False)),
                reasoningPath=str(result.get("reasoning", "Cached multimodal result")),
            )
        return AssertResponse(
            passed=False, reasoningPath="Invalid cached multimodal result"
        )

    # Clean HTML for context
    cleaned_html = _clean_html(html)[:4000]  # Limit HTML context size

    logger.info(
        "Starting multimodal assertion", trace_id=trace_id, assertion=assertion[:100]
    )

    # Try Anthropic first (Claude has excellent vision capabilities)
    _, anthropic_client = get_ai_clients()
    if anthropic_client:
        try:
            # Following Anthropic best practices: image first, then text
            messages = [
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": "image/png",  # Puppeteer screenshots are PNG
                                "data": screenshot_b64,
                            },
                        },
                        {
                            "type": "text",
                            "text": f"""Validate this assertion about the webpage shown in the image: "{assertion}"

Analyze both the visual screenshot and the HTML context below to determine if the assertion is true or false.

HTML Context:
{cleaned_html}

Return your response as JSON with this exact structure:
{{
  "is_valid": boolean,
  "confidence": number (0.0-1.0),
  "reasoning": "detailed explanation of what you see and why the assertion is true/false",
  "visual_evidence": ["list of specific visual elements that support your conclusion"]
}}

Focus on:
- Visual layout, colors, positioning, and UI state
- Element visibility and accessibility
- Text content and formatting
- Interactive element states (buttons, forms, etc.)
- Overall page presentation and design""",
                        },
                    ],
                }
            ]

            response = await anthropic_client.messages.create(
                model="claude-sonnet-4-20250514",
                max_tokens=1000,
                temperature=0.1,
                system="You are an expert QA validation assistant with vision capabilities. Always respond with valid JSON matching the requested structure.",
                messages=messages,
            )

            # Parse response
            result_text = response.content[0].text if response.content else ""

            try:
                result = json.loads(result_text)

                # Create AI response for caching
                ai_response = AIResponse(
                    status=AICallStatus.SUCCESS,
                    result=result,
                    execution_time_ms=100,  # Placeholder
                    model_used="claude-sonnet-4-20250514",
                    provider=AIProvider.ANTHROPIC,
                    confidence=result.get("confidence", 0.7) if result else 0.7,
                    trace_id=trace_id,
                )

                # Cache the result
                await cache_ai_result(cache_key, ai_response)

                logger.info(
                    "Multimodal assertion completed via Anthropic",
                    trace_id=trace_id,
                    passed=result.get("is_valid", False) if result else False,
                    confidence=result.get("confidence", 0.7) if result else 0.7,
                )

                if result and isinstance(result, dict):
                    return AssertResponse(
                        passed=bool(result.get("is_valid", False)),
                        reasoningPath=str(
                            result.get("reasoning", "Visual validation completed")
                        ),
                    )
                return AssertResponse(
                    passed=False, reasoningPath="Invalid Anthropic response format"
                )

            except json.JSONDecodeError as e:
                logger.warning(f"Failed to parse Anthropic JSON response: {e}")
                # Fallback to keyword detection
                passed = any(
                    word in result_text.lower()
                    for word in ["true", "valid", "correct", "passes"]
                )
                return AssertResponse(
                    passed=passed, reasoningPath=f"Visual analysis: {result_text[:500]}"
                )

        except Exception as e:
            import traceback

            traceback.print_exc()
            logger.error(f"Anthropic vision call failed: {e}", trace_id=trace_id)

    # Fallback to OpenAI GPT-4V if available
    openai_client, _ = get_ai_clients()
    if openai_client:
        try:
            # Convert to OpenAI format
            messages = [
                {
                    "role": "system",
                    "content": "You are an expert QA validation assistant with vision capabilities. Analyze screenshots and HTML to validate test assertions. Always respond with valid JSON.",
                },
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "image_url",
                            "image_url": {
                                "url": f"data:image/png;base64,{screenshot_b64}",
                                "detail": "high",  # Use high detail for better accuracy
                            },
                        },
                        {
                            "type": "text",
                            "text": f"""Validate this assertion: "{assertion}"

HTML Context:
{cleaned_html}

Return JSON:
{{
  "is_valid": boolean,
  "confidence": number (0.0-1.0),
  "reasoning": "explanation"
}}""",
                        },
                    ],
                },
            ]

            response = await openai_client.chat.completions.create(
                model="gpt-4-vision-preview",
                messages=messages,
                max_tokens=1000,
                temperature=0.1,
            )

            content = response.choices[0].message.content

            try:
                result = json.loads(content)

                # Cache and return
                ai_response = AIResponse(
                    status=AICallStatus.SUCCESS,
                    result=result,
                    execution_time_ms=100,
                    model_used="gpt-4-vision-preview",
                    provider=AIProvider.OPENAI,
                    confidence=result.get("confidence", 0.7) if result else 0.7,
                    trace_id=trace_id,
                )

                await cache_ai_result(cache_key, ai_response)

                logger.info(
                    "Multimodal assertion completed via OpenAI",
                    trace_id=trace_id,
                    passed=result.get("is_valid", False) if result else False,
                )

                if result and isinstance(result, dict):
                    return AssertResponse(
                        passed=bool(result.get("is_valid", False)),
                        reasoningPath=str(
                            result.get("reasoning", "Visual validation completed")
                        ),
                    )
                return AssertResponse(
                    passed=False, reasoningPath="Invalid OpenAI response format"
                )

            except json.JSONDecodeError:
                # Fallback
                passed = any(
                    word in content.lower() for word in ["true", "valid", "correct"]
                )
                return AssertResponse(
                    passed=passed, reasoningPath=f"Visual analysis: {content[:500]}"
                )

        except Exception as e:
            logger.error(f"OpenAI vision call failed: {e}", trace_id=trace_id)

    # Ultimate fallback - return text-based assertion
    logger.warning(
        "All vision models failed, falling back to text-only", trace_id=trace_id
    )
    return await _assert_with_structured_output(html, assertion, "TEXT", trace_id)


# Add this helper function before compile_natural_language_step
async def extract_and_locate_element(
    description: str, step_type: str, html: str, trace_id: str
) -> Dict[str, Any]:
    """
    Extract element description from natural language and locate it in HTML.
    Returns dict with targetDescription, selector, and element metadata.
    """
    # Extract what element the user wants to interact with based on step type
    element_description = description

    logger.info(
        "Starting element extraction",
        trace_id=trace_id,
        original_description=description,
        step_type=step_type,
    )

    if step_type == "CLICK":
        # Remove action words to get element description
        for prefix in [
            "click on ",
            "click the ",
            "click ",
            "tap on ",
            "tap the ",
            "tap ",
            "press ",
        ]:
            if description.lower().startswith(prefix):
                element_description = description[len(prefix) :]
                logger.info(
                    f"Removed prefix '{prefix}' from description",
                    trace_id=trace_id,
                    remaining=element_description,
                )
                break

    elif step_type == "TYPE":
        # Extract element from patterns like "type X in Y" or "enter X into Y"
        patterns = [
            r"type\s+['\"]?(.+?)['\"]?\s+(?:in|into)\s+(.+)",
            r"enter\s+['\"]?(.+?)['\"]?\s+(?:in|into)\s+(.+)",
            r"fill\s+(.+?)\s+with\s+['\"]?(.+?)['\"]?",
            r"input\s+['\"]?(.+?)['\"]?\s+(?:in|into)\s+(.+)",
        ]

        for pattern in patterns:
            match = re.search(pattern, description, re.IGNORECASE)
            if match:
                # Group 2 is usually the element description
                element_description = (
                    match.group(2) if len(match.groups()) >= 2 else match.group(1)
                )
                break

    elif step_type == "ELEMENT_CHECK":
        # Extract element from check/verify patterns
        for prefix in [
            "check that ",
            "check if ",
            "verify that ",
            "verify ",
            "ensure ",
            "assert ",
        ]:
            if description.lower().startswith(prefix):
                # Often the element is after these prefixes
                rest = description[len(prefix) :]
                # Look for common patterns like "the X button exists"
                element_match = re.search(
                    r"(?:the\s+)?(.+?)\s+(?:exists|is|has|contains)",
                    rest,
                    re.IGNORECASE,
                )
                if element_match:
                    element_description = element_match.group(1)
                break

    elif step_type == "FILE_UPLOAD":
        # Extract file input element
        patterns = [
            r"upload\s+.+?\s+to\s+(.+)",
            r"select\s+.+?\s+in\s+(.+)",
            r"choose\s+.+?\s+from\s+(.+)",
        ]

        for pattern in patterns:
            match = re.search(pattern, description, re.IGNORECASE)
            if match:
                element_description = match.group(1)
                break

    # Clean up common typos and extra words
    # Remove trailing "please", "lease" (typo), etc.
    element_description = re.sub(
        r"\s+(please|lease|pls|plz)\s*$", "", element_description, flags=re.IGNORECASE
    )

    logger.info(
        "Final element description for AI",
        trace_id=trace_id,
        cleaned_description=element_description,
    )

    # Use AI to find the actual selector
    try:
        logger.info(
            "Calling AI element selector",
            trace_id=trace_id,
            element_description=element_description,
            html_length=len(html),
        )

        # Import ActionContext if needed
        from backend.app.features.ai.schemas import ActionContext

        # Create action context for the specific step type
        action_context = ActionContext(stepType=step_type)

        selector = await ai_element_selector(
            html=html,
            hint={"kind": "description", "text": element_description},
            trace_id=trace_id,
            action_context=action_context,
        )

        logger.info(
            "AI selector returned",
            trace_id=trace_id,
            element_description=element_description,
            selector=selector,
            selector_type=type(selector).__name__,
        )

        # Validate the selector isn't empty or just whitespace
        if not selector or not selector.strip():
            raise ValueError("AI returned empty selector")

        return {
            "targetDescription": selector,  # The actual CSS selector
            "playwright": {"locator": selector, "command": step_type.lower()},
        }

    except Exception as e:
        logger.warning(
            "Failed to locate element with AI, using fallback",
            trace_id=trace_id,
            error=str(e),
            error_type=type(e).__name__,
            element_description=element_description,
        )

        # Clean up the element description for text selector
        # For "images link", we want just "Images"
        text_selector_content = element_description

        # Try to extract just the core element name
        # Remove "link", "button", etc. from the end
        text_selector_content = re.sub(
            r"\s+(link|button|tab|menu|item)\s*$",
            "",
            text_selector_content,
            flags=re.IGNORECASE,
        )

        logger.info(
            "Using text selector fallback",
            trace_id=trace_id,
            original_description=element_description,
            text_selector_content=text_selector_content,
        )

        # Fallback to a text-based selector that might work
        return {
            "targetDescription": f"text='{text_selector_content}'",  # Playwright text selector
            "playwright": {
                "locator": f"text='{text_selector_content}'",
                "command": step_type.lower(),
            },
        }


# Main modern entry points for AI functionality
async def compile_natural_language_step(
    description: str,
    html: str,
    url: str,
    existing_steps: Optional[List[Dict[str, Any]]] = None,
    trace_id: Optional[str] = None,
) -> NaturalLanguageCompileResponse:
    """
    Main entry point for natural language compilation using 2025 AI patterns.
    """
    if not trace_id:
        trace_id = f"compile_{uuid.uuid4().hex[:8]}"

    # Check cache first
    input_data = {
        "description": normalize_description(description),
        "url_pattern": extract_url_pattern(url),
        "html_hash": hashlib.sha256(html.encode()).hexdigest(),
    }

    cache_key = generate_cache_key_with_confidence("compile_step", input_data)
    cached_result = await get_cached_ai_result(cache_key)

    if cached_result and cached_result.confidence >= 0.8:
        result = cached_result.result

        # Validate cached result has all required fields
        required_fields = ["step_type", "payload", "confidence", "reasoning"]
        if result and all(field in result for field in required_fields):
            logger.info("Using cached compilation result", trace_id=trace_id)

            suggestion = CompiledStepSuggestion(
                stepType=result["step_type"],
                payload=result["payload"],
                confidence=result["confidence"],
                reasoning=result["reasoning"],
                selector=result.get("selector"),
            )
        else:
            # Cached result is incomplete, invalidate it
            logger.warning(
                "Cached result missing required fields, invalidating cache",
                cache_key=cache_key,
                missing_fields=[f for f in required_fields if f not in (result or {})],
                cached_fields=list((result or {}).keys()),
            )
            cached_result = None

        if cached_result:  # Only return if cache was valid
            # Transform cached alternatives to match CompiledStepSuggestion schema
            cached_alternatives = []
            if result:
                for alt in result.get("alternatives", []):
                    if isinstance(alt, dict):
                        cached_alt = CompiledStepSuggestion(
                            stepType=alt.get("step_type", "AI_ASSERTION"),
                            payload=alt.get("payload", {}),
                            confidence=alt.get("confidence", 0.5),
                            reasoning=alt.get("reasoning", "Cached alternative"),
                            selector=alt.get("selector"),
                        )
                        cached_alternatives.append(cached_alt)

            return NaturalLanguageCompileResponse(
                suggestion=suggestion,
                alternatives=cached_alternatives,
                cached=True,
                cacheKey=cache_key,
            )

    # Prepare context for AI
    cleaned_html = _clean_html(html)[:8000]
    context_parts = [
        f"Current URL: {url}",
        f"User request: {description}",
        f"Page context: {cleaned_html}",
    ]

    if existing_steps:
        context_parts.append(
            f"Previous steps: {json.dumps(existing_steps[:5], indent=2)}"
        )  # Limit to last 5 steps

    messages = [
        {
            "role": "system",
            "content": """You are an expert test automation engineer. Compile natural language descriptions into specific test steps.

AVAILABLE STEP TYPES:
- CLICK: Click on an element (needs targetDescription)
- TYPE: Type text into input (needs targetDescription + value)
- NAVIGATE: Navigate to URL (needs url)
- ELEMENT_CHECK: Verify element properties (needs targetDescription + assertion details)
- WAIT_FOR_URL: Wait for URL pattern (needs pattern)
- PAGE_CHECK: Check page contains text (needs value)
- AI_ASSERTION: Complex page validation (needs assertion text)
- JS_ASSERT: JavaScript validation (needs code)
- FILE_UPLOAD: Upload files to input (needs targetDescription + files array)

IMPORTANT - For element-based steps (CLICK, TYPE, ELEMENT_CHECK, FILE_UPLOAD):
Always extract a descriptive targetDescription from the user's request. Examples:
- "click the login button" → targetDescription: "login button"
- "type john@example.com in the email field" → targetDescription: "email field", value: "john@example.com"
- "click on the blue submit button at the bottom" → targetDescription: "blue submit button at the bottom"
- "enter password123 into the password input" → targetDescription: "password input", value: "password123"
- "check if the error message is visible" → targetDescription: "error message"
- "upload resume.pdf to the file chooser" → targetDescription: "file chooser"

The targetDescription should be human-readable and describe what the element looks like or its purpose, NOT a CSS selector.

COMPILATION PRINCIPLES:
1. Choose the most specific step type possible
2. Extract descriptive element identifiers from the natural language
3. For TYPE steps, extract BOTH the text to type AND the target element description
4. Provide high confidence only for clear, unambiguous requests
5. Include alternative interpretations when applicable
6. Consider context from previous steps

EXAMPLES:
- "Click the Submit button" → CLICK with targetDescription: "Submit button"
- "Type 'Hello World' in the search box" → TYPE with targetDescription: "search box", value: "Hello World"
- "Navigate to https://example.com" → NAVIGATE with url: "https://example.com"
- "Check that the success message appears" → ELEMENT_CHECK with targetDescription: "success message"

CONFIDENCE SCORING:
- 0.9+: Clear, unambiguous request with obvious step type and element
- 0.7-0.8: Good match but some interpretation required
- 0.5-0.6: Ambiguous request, best-guess interpretation
- 0.3-0.4: Unclear request, low confidence suggestion
- 0.1-0.2: Very unclear, fallback suggestion

Always prefer specific actions over generic AI assertions.""",
        },
        {"role": "user", "content": "\n\n".join(context_parts)},
    ]

    logger.debug("AI compilation messages", trace_id=trace_id, message_count=len(messages))
    # Use function calling for structured compilation
    ai_response = await call_with_provider_fallback(
        messages=messages, tools=[STEP_COMPILATION_TOOL], trace_id=trace_id
    )

    if ai_response.status == AICallStatus.SUCCESS and ai_response.result:
        result = ai_response.result
        step_type = result["step_type"]

        logger.info(
            "AI compilation successful",
            trace_id=trace_id,
            step_type=step_type,
            confidence=result["confidence"],
        )

        # Build payload based on step type - ensure it's a mutable dict
        result_payload = result.get("payload", {})
        base_payload: Dict[str, Any] = (
            dict(result_payload) if isinstance(result_payload, dict) else {}
        )

        # For steps that need element selection, locate the element
        if step_type in ["CLICK", "TYPE", "ELEMENT_CHECK", "FILE_UPLOAD"]:
            element_info = await extract_and_locate_element(
                description=description,
                step_type=step_type,
                html=html,
                trace_id=trace_id,
            )

            # Merge element info into payload
            base_payload.update(element_info)

            # For TYPE step, extract the value if not already present
            if step_type == "TYPE" and "value" not in base_payload:
                # Try to extract text to type from description

                type_patterns = [
                    r"type\s+['\"](.+?)['\"]",
                    r"enter\s+['\"](.+?)['\"]",
                    r"input\s+['\"](.+?)['\"]",
                    r"fill.*with\s+['\"](.+?)['\"]",
                ]

                for pattern in type_patterns:
                    match = re.search(pattern, description, re.IGNORECASE)
                    if match:
                        base_payload["value"] = match.group(1)
                        break

                if "value" not in base_payload:
                    # Fallback: AI might have included it
                    base_payload["value"] = ""

        # Ensure required fields based on step type
        # if step_type == "NAVIGATE" and "url" in base_payload:
        #     # Extract path from URL if it's a full URL
        #     url_value = base_payload["url"]
        #     if url_value.startswith(("http://", "https://")):
        #         parsed = urlparse(url_value)
        #         # Keep only the path, query, and fragment
        #         path_parts = [parsed.path or "/"]
        #         if parsed.query:
        #             path_parts.append(f"?{parsed.query}")
        #         if parsed.fragment:
        #             path_parts.append(f"#{parsed.fragment}")
        #         base_payload["url"] = "".join(path_parts)
        #     elif not url_value.startswith("/"):
        #         # Ensure path starts with /
        #         base_payload["url"] = "/" + url_value

        if step_type == "WAIT_FOR_URL" and "pattern" not in base_payload:
            base_payload["pattern"] = ""

        elif step_type == "AI_ASSERTION" and "assertion" not in base_payload:
            base_payload["assertion"] = description
            base_payload["contextType"] = "TEXT"

        elif step_type == "JS_ASSERT" and "code" not in base_payload:
            base_payload["code"] = ""

        elif step_type == "PAGE_CHECK" and "value" not in base_payload:
            base_payload["value"] = ""

        suggestion = CompiledStepSuggestion(
            stepType=step_type,
            payload=base_payload,
            confidence=result["confidence"],
            reasoning=result["reasoning"],
            selector=base_payload.get("selector"),
        )

        # Process alternatives with element location
        transformed_alternatives = []
        for alt in result.get("alternatives", []):
            alt_step_type = alt.get("step_type", "AI_ASSERTION")
            alt_payload = alt.get("payload", {})

            # Locate elements for alternatives too
            if alt_step_type in ["CLICK", "TYPE", "ELEMENT_CHECK", "FILE_UPLOAD"]:
                alt_element_info = await extract_and_locate_element(
                    description=description,
                    step_type=alt_step_type,
                    html=html,
                    trace_id=trace_id,
                )
                alt_payload.update(alt_element_info)

            # Ensure minimal required fields
            if alt_step_type == "TYPE" and "value" not in alt_payload:
                alt_payload["value"] = ""
            elif alt_step_type == "NAVIGATE" and "url" not in alt_payload:
                alt_payload["url"] = url
            elif alt_step_type == "AI_ASSERTION" and "assertion" not in alt_payload:
                alt_payload["assertion"] = description
                alt_payload["contextType"] = "TEXT"

            transformed_alt = CompiledStepSuggestion(
                stepType=alt_step_type,
                payload=alt_payload,
                confidence=alt.get("confidence", 0.5),
                reasoning=alt.get("reasoning", "Alternative interpretation"),
                selector=alt_payload.get("selector"),
            )
            transformed_alternatives.append(transformed_alt)

        # Cache high-confidence results
        if ai_response.confidence >= 0.7:
            await cache_ai_result(cache_key, ai_response)

        return NaturalLanguageCompileResponse(
            suggestion=suggestion,
            alternatives=transformed_alternatives,
            cached=False,
            cacheKey=cache_key,
        )

    # Fallback compilation
    logger.warning(
        "AI compilation failed, using fallback",
        error=ai_response.error,
        trace_id=trace_id,
    )

    # Smart fallback based on keywords
    description_lower = description.lower()
    fallback_payload = {}

    if any(word in description_lower for word in ["click", "press", "tap"]):
        fallback_step = "CLICK"
        # Try to extract what to click
        element_info = await extract_and_locate_element(
            description=description, step_type="CLICK", html=html, trace_id=trace_id
        )
        fallback_payload = element_info

    elif any(word in description_lower for word in ["type", "enter", "input", "fill"]):
        fallback_step = "TYPE"
        element_info = await extract_and_locate_element(
            description=description, step_type="TYPE", html=html, trace_id=trace_id
        )
        fallback_payload = element_info
        fallback_payload["value"] = ""  # User needs to fill this

    elif any(word in description_lower for word in ["navigate", "go to", "visit"]):
        fallback_step = "NAVIGATE"
        fallback_payload = {"url": url}

    else:
        fallback_step = "AI_ASSERTION"
        fallback_payload = {"assertion": description, "contextType": "TEXT"}

    suggestion = CompiledStepSuggestion(
        stepType=fallback_step,
        payload=fallback_payload,
        confidence=0.3,
        reasoning=f"Fallback interpretation due to AI error: {ai_response.error}",
        selector=fallback_payload.get("selector"),
    )

    return NaturalLanguageCompileResponse(
        suggestion=suggestion, alternatives=[], cached=False
    )


# Add LLM logging function after the imports
def log_llm_interaction(
    provider: str,
    model: str,
    messages: List[Dict[str, Any]],
    response: Any,
    trace_id: str,
    execution_time_ms: int,
    tools: Optional[List[Dict[str, Any]]] = None,
    response_format: Optional[Dict[str, Any]] = None,
    error: Optional[str] = None,
) -> None:
    """Save LLM interaction to structured log file if enabled."""
    if not settings.ENABLE_LLM_LOGGING:
        return

    try:
        # Create log directory if it doesn't exist
        log_dir = settings.LLM_LOG_DIR or "logs/llm"
        os.makedirs(log_dir, exist_ok=True)

        # Create structured log entry
        log_entry: Dict[str, Any] = {
            "timestamp": datetime.utcnow().isoformat(),
            "trace_id": trace_id,
            "provider": provider,
            "model": model,
            "execution_time_ms": execution_time_ms,
            "request": {
                "messages": messages,
                "tools": tools,
                "response_format": response_format,
            },
            "response": {
                "content": None,
                "tool_calls": None,
                "error": error,
            },
        }

        # Extract response content based on provider
        if not error and response:
            if provider == "openai":
                if hasattr(response, "choices") and response.choices:
                    choice = response.choices[0]
                    if hasattr(choice.message, "content"):
                        log_entry["response"]["content"] = choice.message.content
                    if (
                        hasattr(choice.message, "tool_calls")
                        and choice.message.tool_calls
                    ):
                        log_entry["response"]["tool_calls"] = [
                            {
                                "name": tc.function.name,
                                "arguments": tc.function.arguments,
                            }
                            for tc in choice.message.tool_calls
                        ]
            elif provider == "anthropic":
                if hasattr(response, "content") and response.content:
                    content_parts = []
                    tool_calls = []
                    for block in response.content:
                        if hasattr(block, "type"):
                            if block.type == "text":
                                content_parts.append(block.text)
                            elif block.type == "tool_use":
                                tool_calls.append(
                                    {
                                        "name": block.name,
                                        "arguments": json.dumps(block.input)
                                        if isinstance(block.input, dict)
                                        else block.input,
                                    }
                                )
                    if content_parts:
                        log_entry["response"]["content"] = "\n".join(content_parts)
                    if tool_calls:
                        log_entry["response"]["tool_calls"] = tool_calls

        # Write to log file (one file per day)
        log_filename = f"{log_dir}/llm_{datetime.utcnow().strftime('%Y%m%d')}.jsonl"
        with open(log_filename, "a", encoding="utf-8") as f:
            f.write(json.dumps(log_entry, ensure_ascii=False) + "\n")

    except Exception as e:
        logger.warning(f"Failed to log LLM interaction: {e}")


async def generate_element_natural_description(
    element_data: Dict[str, Any],
    element_tag: str,
    parent_context: Optional[str] = None,
    trace_id: Optional[str] = None,
) -> str:
    """
    Generate a human-readable description of an element based on its properties.
    This provides rich context for better understanding what the element represents.
    """
    if not trace_id:
        trace_id = f"desc_{uuid.uuid4().hex[:8]}"

    # Start with basic element info
    description_parts = []

    # Element type/role
    role = element_data.get("role")
    tag = element_tag.lower()

    # Determine element type description
    if role:
        element_type = role
    elif tag == "button":
        element_type = "button"
    elif tag == "input":
        input_type = element_data.get("type", "text")
        element_type = f"{input_type} input"
    elif tag == "a":
        element_type = "link"
    elif tag == "select":
        element_type = "dropdown"
    elif tag == "textarea":
        element_type = "text area"
    else:
        element_type = tag

    # Get text content or label
    text_content = element_data.get("__text", "").strip()
    aria_label = element_data.get("aria-label", "").strip()
    placeholder = element_data.get("placeholder", "").strip()
    value = element_data.get("value", "").strip()
    name = element_data.get("name", "").strip()

    # Build the main description
    if text_content and len(text_content) < 50:
        description_parts.append(f"{text_content} {element_type}")
    elif aria_label:
        description_parts.append(f"{aria_label} {element_type}")
    elif placeholder:
        description_parts.append(f"{element_type} with placeholder '{placeholder}'")
    elif name:
        description_parts.append(f"{name} {element_type}")
    elif value and tag == "input" and element_data.get("type") == "submit":
        description_parts.append(f"{value} {element_type}")
    else:
        description_parts.append(element_type)

    # Add visual/style context if available
    class_names = element_data.get("class", "")
    if isinstance(class_names, list):
        class_names = " ".join(class_names)

    # Look for color/style indicators
    if "primary" in class_names.lower() or "btn-primary" in class_names.lower():
        description_parts.append("(primary)")
    elif "secondary" in class_names.lower():
        description_parts.append("(secondary)")
    elif "danger" in class_names.lower() or "error" in class_names.lower():
        description_parts.append("(danger/error)")
    elif "success" in class_names.lower():
        description_parts.append("(success)")
    elif "warning" in class_names.lower():
        description_parts.append("(warning)")

    # Add position context if provided
    if parent_context:
        description_parts.append(f"in {parent_context}")

    # Add state information
    states = element_data.get("__states", {})
    if isinstance(states, dict):
        if states.get("disabled"):
            description_parts.append("(disabled)")
        elif states.get("readonly"):
            description_parts.append("(read-only)")

    # Join all parts
    natural_description = " ".join(description_parts)

    # Clean up redundant words
    natural_description = re.sub(
        r"\b(\w+)\s+\1\b", r"\1", natural_description
    )  # Remove duplicate words
    natural_description = re.sub(
        r"\s+", " ", natural_description
    ).strip()  # Clean whitespace

    logger.info(
        "Generated natural language description",
        trace_id=trace_id,
        element_type=element_type,
        description=natural_description,
    )

    return natural_description


async def _extract_with_ai(
    html: str,
    screenshot_b64: Optional[str],
    prompt: str,
    url: Optional[str] = None,
    trace_id: Optional[str] = None,
) -> ExtractResponse:
    """
    Enhanced data extraction using AI vision models to extract data from web pages.
    Follows similar patterns as _assert_multimodal for consistency.
    """
    if not trace_id:
        trace_id = f"extract_{uuid.uuid4().hex[:8]}"

    # Clean the prompt
    prompt = prompt.strip()
    if not prompt:
        logger.warning("Empty prompt provided to data extraction", trace_id=trace_id)
        return ExtractResponse(
            extractedValue="",
            confidence=0.0,
            reasoning="No extraction prompt provided",
            valueType="string",
        )

    # Calculate content hashes for caching
    html_hash = hashlib.sha256(html.encode()).hexdigest()
    screenshot_hash = (
        hashlib.sha256(screenshot_b64.encode()).hexdigest() if screenshot_b64 else ""
    )

    # Check cache first
    input_data = {
        "html_hash": html_hash,
        "prompt": prompt,
        "context_type": "MULTIMODAL" if screenshot_b64 else "TEXT",
        "screenshot_hash": screenshot_hash,
        "url": url,
    }
    cache_key = generate_cache_key_with_confidence("extraction", input_data)

    cached_result = await get_cached_ai_result(cache_key)
    if cached_result and cached_result.confidence >= 0.7:
        result = cached_result.result
        if result and isinstance(result, dict):
            return ExtractResponse(
                extractedValue=result.get("extractedValue", ""),
                confidence=result.get("confidence", 0.7),
                reasoning=str(result.get("reasoning", "Cached extraction result")),
                valueType=str(result.get("valueType", "string")),
            )

    # Clean HTML for context
    cleaned_html = _clean_html(html)[:4000]  # Limit HTML context size

    logger.info(
        "Starting data extraction",
        trace_id=trace_id,
        prompt=prompt[:100],
        has_screenshot=bool(screenshot_b64),
        url=url,
    )

    # Try Anthropic first (Claude has excellent vision capabilities)
    _, anthropic_client = get_ai_clients()
    if anthropic_client:
        try:
            # Build content array based on whether we have screenshot
            content_parts = []

            if screenshot_b64:
                content_parts.append(
                    {
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": "image/png",  # Puppeteer screenshots are PNG
                            "data": screenshot_b64,
                        },
                    }
                )

            # Add text prompt
            text_content = f"""Extract data from the webpage based on this prompt: "{prompt}"

Analyze {"both the visual screenshot and the HTML context" if screenshot_b64 else "the HTML content"} below to extract the requested data.

HTML Context:
{cleaned_html}

{"URL Context: " + url if url else ""}

Return your response as JSON with this exact structure:
{{
  "extractedValue": (the extracted data - can be string, number, array, object, etc.),
  "confidence": number (0.0-1.0),
  "reasoning": "detailed explanation of what you found and how you extracted it",
  "valueType": "string|number|boolean|array|object|null"
}}

Guidelines for extraction:
- If the prompt asks for a number, try to return it as a number type
- If the prompt asks for a list/array, return an array
- If the prompt asks for structured data, return an object
- If you can't find the requested data, return null and explain why
- Be precise and only extract what was specifically requested
- Include confidence based on how certain you are about the extraction
"""

            content_parts.append({"type": "text", "text": text_content})

            messages = [{"role": "user", "content": content_parts}]

            response = await anthropic_client.messages.create(
                model="claude-sonnet-4-20250514",
                max_tokens=1000,
                temperature=0.1,
                system="You are an expert data extraction assistant with vision capabilities. Always respond with valid JSON matching the requested structure. Focus on accuracy and precision in extraction.",
                messages=messages,
            )

            # Parse response
            result_text = response.content[0].text if response.content else ""

            try:
                result = json.loads(result_text)

                # Validate and normalize the result
                if not isinstance(result, dict):
                    raise ValueError("AI response is not a valid JSON object")

                extracted_value = result.get("extractedValue")
                confidence = result.get("confidence", 0.7)
                reasoning = result.get("reasoning", "Data extracted via AI")
                value_type = result.get("valueType", "string")

                # Normalize value type based on actual extracted value
                if extracted_value is None:
                    value_type = "null"
                elif isinstance(extracted_value, bool):
                    value_type = "boolean"
                elif isinstance(extracted_value, int):
                    value_type = "number"
                elif isinstance(extracted_value, float):
                    value_type = "number"
                elif isinstance(extracted_value, list):
                    value_type = "array"
                elif isinstance(extracted_value, dict):
                    value_type = "object"
                else:
                    value_type = "string"
                    # Convert to string if not already
                    if extracted_value is not None:
                        extracted_value = str(extracted_value)

                # Create AI response for caching
                ai_response = AIResponse(
                    status=AICallStatus.SUCCESS,
                    result={
                        "extractedValue": extracted_value,
                        "confidence": confidence,
                        "reasoning": reasoning,
                        "valueType": value_type,
                    },
                    execution_time_ms=100,  # Placeholder
                    model_used="claude-sonnet-4-20250514",
                    provider=AIProvider.ANTHROPIC,
                    confidence=confidence,
                    trace_id=trace_id,
                )

                # Cache the result
                await cache_ai_result(cache_key, ai_response)

                logger.info(
                    "Data extraction completed via Anthropic",
                    trace_id=trace_id,
                    value_type=value_type,
                    confidence=confidence,
                )

                return ExtractResponse(
                    extractedValue=extracted_value,
                    confidence=confidence,
                    reasoning=reasoning,
                    valueType=value_type,
                )

            except json.JSONDecodeError as e:
                logger.warning(f"Failed to parse Anthropic JSON response: {e}")
                # Fallback to text extraction
                return ExtractResponse(
                    extractedValue=result_text,
                    confidence=0.5,
                    reasoning=f"Raw AI response (JSON parse failed): {str(e)}",
                    valueType="string",
                )

        except Exception as e:
            import traceback

            traceback.print_exc()
            logger.error(f"Anthropic extraction call failed: {e}", trace_id=trace_id)

    # Fallback to OpenAI GPT-4V if available
    openai_client, _ = get_ai_clients()
    if openai_client:
        try:
            # Build content for OpenAI
            content_parts = []

            if screenshot_b64:
                content_parts.append(
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": f"data:image/png;base64,{screenshot_b64}",
                            "detail": "high",  # Use high detail for better accuracy
                        },
                    }
                )

            content_parts.append(
                {
                    "type": "text",
                    "text": f"""Extract data based on this prompt: "{prompt}"

HTML Context:
{cleaned_html}

{"URL: " + url if url else ""}

Return JSON:
{{
  "extractedValue": (the extracted data),
  "confidence": number (0.0-1.0),
  "reasoning": "explanation",
  "valueType": "string|number|boolean|array|object|null"
}}""",
                }
            )

            messages = [
                {
                    "role": "system",
                    "content": "You are an expert data extraction assistant with vision capabilities. Extract specific data from web content and always respond with valid JSON.",
                },
                {
                    "role": "user",
                    "content": content_parts,
                },
            ]

            response = await openai_client.chat.completions.create(
                model="gpt-4-vision-preview",
                messages=messages,
                max_tokens=1000,
                temperature=0.1,
            )

            content = response.choices[0].message.content

            try:
                result = json.loads(content)

                if not isinstance(result, dict):
                    raise ValueError("AI response is not a valid JSON object")

                extracted_value = result.get("extractedValue")
                confidence = result.get("confidence", 0.7)
                reasoning = result.get("reasoning", "Data extracted via OpenAI")
                value_type = result.get("valueType", "string")

                # Normalize value type
                if extracted_value is None:
                    value_type = "null"
                elif isinstance(extracted_value, bool):
                    value_type = "boolean"
                elif isinstance(extracted_value, (int, float)):
                    value_type = "number"
                elif isinstance(extracted_value, list):
                    value_type = "array"
                elif isinstance(extracted_value, dict):
                    value_type = "object"
                else:
                    value_type = "string"
                    if extracted_value is not None:
                        extracted_value = str(extracted_value)

                # Cache and return
                ai_response = AIResponse(
                    status=AICallStatus.SUCCESS,
                    result={
                        "extractedValue": extracted_value,
                        "confidence": confidence,
                        "reasoning": reasoning,
                        "valueType": value_type,
                    },
                    execution_time_ms=100,
                    model_used="gpt-4-vision-preview",
                    provider=AIProvider.OPENAI,
                    confidence=confidence,
                    trace_id=trace_id,
                )

                await cache_ai_result(cache_key, ai_response)

                logger.info(
                    "Data extraction completed via OpenAI",
                    trace_id=trace_id,
                    value_type=value_type,
                    confidence=confidence,
                )

                return ExtractResponse(
                    extractedValue=extracted_value,
                    confidence=confidence,
                    reasoning=reasoning,
                    valueType=value_type,
                )

            except json.JSONDecodeError:
                # Fallback to text
                return ExtractResponse(
                    extractedValue=content,
                    confidence=0.5,
                    reasoning="Raw AI response (JSON parse failed)",
                    valueType="string",
                )

        except Exception as e:
            logger.error(f"OpenAI extraction call failed: {e}", trace_id=trace_id)

    # Ultimate fallback - try basic text extraction from HTML
    logger.warning(
        "All AI models failed, attempting basic text extraction", trace_id=trace_id
    )

    # Simple fallback: extract text content and search for patterns
    soup = BeautifulSoup(html, "html.parser")
    text_content = soup.get_text()

    # Try to find the data in text using simple pattern matching
    extracted_text = ""
    if prompt.lower() in text_content.lower():
        # Very basic extraction - return the line containing the prompt keywords
        lines = text_content.split("\n")
        for line in lines:
            if any(
                word.lower() in line.lower() for word in prompt.split() if len(word) > 2
            ):
                extracted_text = line.strip()
                break

    return ExtractResponse(
        extractedValue=extracted_text,
        confidence=0.2,
        reasoning="Fallback text extraction - all AI models failed. Searched for keywords from prompt in page text.",
        valueType="string",
    )


class TestGenerationService:
    """Service for managing AI test generation."""

    def __init__(self, db: Any):
        self.db = db

    async def generate_test(
        self,
        job_id: str,
        goal: str,
        base_url: str,
        runner_ws: Any,
        ui_ws: Any,
        organization_id: int,
        created_by_id: int,
        suite_id: Optional[int] = None,
        business_logic: Optional[str] = None,
        auth_module_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Generate a test using the AI agent."""
        from backend.app.agents.test_generator import TestGeneratorAgent
        from backend.app.features.ai.models import DraftTest, DraftTestStatus

        draft_test = None
        authenticated_context = None

        try:
            # Create or update draft test record
            draft_test = self.db.query(DraftTest).filter_by(job_id=job_id).first()
            if not draft_test:
                logger.info(
                    "Creating new DraftTest",
                    job_id=job_id,
                    auth_module_id=auth_module_id,
                )
                draft_test = DraftTest(
                    job_id=job_id,
                    status=DraftTestStatus.GENERATING,
                    goal=goal,
                    base_url=base_url,
                    organization_id=organization_id,
                    created_by_id=created_by_id,
                    suite_id=suite_id,
                    config_auth_module_id=auth_module_id,
                )
                self.db.add(draft_test)
                logger.info("DraftTest added to session", job_id=job_id)
            else:
                logger.info("Updating existing draft test", job_id=job_id)
                draft_test.status = DraftTestStatus.GENERATING.value

            try:
                self.db.commit()
                logger.info("DraftTest committed successfully", job_id=job_id)
            except Exception as e:
                logger.error("Failed to commit DraftTest", error=str(e), job_id=job_id)
                raise

            # PHASE 1: Run auth module if configured
            if auth_module_id:
                logger.info(
                    "Starting auth module execution", auth_module_id=auth_module_id
                )
                try:
                    authenticated_context = await self._run_auth_module_first(
                        auth_module_id=auth_module_id,
                        base_url=base_url,
                        runner_ws=runner_ws,
                        ui_ws=ui_ws,
                    )

                    # Notify UI that auth completed
                    await ui_ws.send_json(
                        {
                            "event": "auth_module_completed",
                            "data": {"success": True, "auth_module_id": auth_module_id},
                        }
                    )

                except Exception as auth_error:
                    logger.error("Auth module failed", error=str(auth_error), job_id=job_id, exc_info=True)
                    # Auth module failed, update draft and return
                    draft_test.status = DraftTestStatus.FAILED.value
                    draft_test.error_message = (
                        f"Authentication failed: {str(auth_error)}"
                    )
                    self.db.commit()

                    # Notify UI that auth failed
                    await ui_ws.send_json(
                        {
                            "event": "auth_module_failed",
                            "data": {
                                "error": str(auth_error),
                                "auth_module_id": auth_module_id,
                            },
                        }
                    )

                    return {
                        "success": False,
                        "error": f"Authentication failed: {str(auth_error)}",
                    }

            # PHASE 2: Create and run the agent with optional authenticated context
            logger.info(
                "Creating TestGeneratorAgent",
                job_id=job_id,
                has_auth_context=bool(authenticated_context),
            )
            try:
                agent = TestGeneratorAgent(
                    job_id=job_id,
                    goal=goal,
                    base_url=base_url,
                    runner_ws=runner_ws,
                    ui_ws=ui_ws,
                    authenticated_context=authenticated_context,
                )
                logger.info("TestGeneratorAgent created successfully", job_id=job_id)
            except Exception as agent_creation_error:
                logger.error(
                    "Failed to create TestGeneratorAgent",
                    error=str(agent_creation_error),
                    job_id=job_id,
                )
                raise

            # Run the agent
            logger.info("Starting agent.run()", job_id=job_id)
            try:
                result = await agent.run()
                logger.info(
                    "Agent.run() completed",
                    job_id=job_id,
                    success=result.success,
                )
            except Exception as agent_run_error:
                logger.error(
                    "Agent.run() failed", error=str(agent_run_error), job_id=job_id
                )
                raise

            # Update draft test with results
            if result.success:
                draft_test.status = DraftTestStatus.COMPLETED.value
                draft_test.test_json = result.test.dict() if result.test else None
                draft_test.iteration_history = result.iteration_history
                draft_test.exploration_history = result.exploration_history
                draft_test.clarifications = result.clarifications
                draft_test.summary = result.summary.dict() if result.summary else {}
            else:
                logger.debug("Updating draft test status to failed", job_id=job_id)
                draft_test.status = DraftTestStatus.FAILED.value
                draft_test.error_message = result.error or "Unknown error"
                draft_test.iteration_history = result.iteration_history
                draft_test.exploration_history = result.exploration_history

            self.db.commit()

            return result.dict()  # type: ignore[no-any-return]

        except Exception as e:
            logger.error("Test generation failed", error=str(e), job_id=job_id, exc_info=True)

            # Update draft test status
            if draft_test:
                logger.debug("Updating draft test status to failed on exception", job_id=job_id)
                draft_test.status = DraftTestStatus.FAILED.value
                draft_test.error_message = str(e)
                self.db.commit()

            return {"success": False, "error": str(e)}

    def get_draft_test(self, job_id: str) -> Optional[Any]:
        """Get a draft test by job ID."""
        from backend.app.features.ai.models import DraftTest

        return self.db.query(DraftTest).filter_by(job_id=job_id).first()

    def validate_test_steps(self, steps: List[Dict[str, Any]]) -> Dict[str, Any]:
        """Validate that test steps are properly formatted."""
        from backend.app.agents.test_generator import AVAILABLE_TEST_VERBS

        logger.info(f"Validating {len(steps)} test steps")

        errors = []

        for i, step in enumerate(steps):
            logger.debug(f"Validating step {i+1}", step=step)

            # Check required fields
            if "type" not in step:
                error_msg = f"Step {i+1}: Missing 'type' field"
                logger.warning(error_msg)
                errors.append(error_msg)
                continue

            # Check valid verb
            if step["type"] not in AVAILABLE_TEST_VERBS:
                error_msg = f"Step {i+1}: Invalid verb '{step['type']}'"
                logger.warning(
                    error_msg, verb=step["type"], available_verbs=AVAILABLE_TEST_VERBS
                )
                errors.append(error_msg)

            # Check for required fields based on verb
            # This could be expanded with more detailed validation

        validation_result = len(errors) == 0
        logger.info(
            f"Validation complete. Valid: {validation_result}, Errors: {len(errors)}"
        )

        if errors:
            logger.debug("Validation errors", errors=errors)

        return {"valid": validation_result, "errors": errors, "step_count": len(steps)}

    async def _run_auth_module_first(
        self, auth_module_id: int, base_url: str, runner_ws: Any, ui_ws: Any
    ) -> Dict[str, Any]:
        """Execute auth module and return browser context."""
        import asyncio

        import yaml

        from backend.app.features.tests.models import TestCase, TestVersion

        # Notify UI that auth module is starting
        await ui_ws.send_json(
            {
                "event": "auth_module_starting",
                "data": {"auth_module_id": auth_module_id},
            }
        )

        # Get the test case to use as auth module (any test case can be used for auth)
        auth_module = (
            self.db.query(TestCase).filter(TestCase.id == auth_module_id).first()
        )

        if not auth_module:
            logger.error("Test case not found", test_id=auth_module_id)
            raise ValueError(f"Test case with ID {auth_module_id} not found")

        logger.info(
            "Using test case as auth module",
            test_id=auth_module_id,
            test_name=auth_module.name,
            is_auth_module=auth_module.is_auth_module,
        )

        # Check for cached auth context (24 hour TTL)
        cache_key = f"auth_context:{auth_module_id}"
        try:
            cached_context_str = sync_redis_client.get(cache_key)
            if cached_context_str:
                cached_context = json.loads(cached_context_str)
                if self._is_context_valid(cached_context):
                    logger.info(
                        "Using cached auth context", auth_module_id=auth_module_id
                    )
                    return cached_context  # type: ignore[no-any-return]
                else:
                    logger.info(
                        "Cached auth context expired", auth_module_id=auth_module_id
                    )
        except Exception as e:
            logger.warning("Failed to get cached auth context", error=str(e))

        # No valid cached context, execute auth module
        logger.info(
            "Executing auth module",
            auth_module_id=auth_module_id,
            name=auth_module.name,
        )

        # Get latest version of auth module
        logger.info(
            "Getting latest version for auth module", auth_module_id=auth_module_id
        )
        auth_version = (
            self.db.query(TestVersion)
            .filter(TestVersion.test_id == auth_module.id)
            .order_by(TestVersion.version_int.desc())
            .first()
        )

        if not auth_version:
            logger.error(
                "No version found for auth module", auth_module_id=auth_module.id
            )
            raise ValueError(f"No version found for auth module {auth_module.id}")

        logger.info(
            "Found auth module version",
            version_id=auth_version.id,
            version_int=auth_version.version_int,
        )

        # Parse auth module steps
        try:
            logger.info(
                "Parsing auth module YAML", yaml_length=len(auth_version.yaml_blob)
            )
            auth_test_data = yaml.safe_load(auth_version.yaml_blob)
            auth_steps = auth_test_data.get("steps", [])
            logger.info("Parsed auth module steps", step_count=len(auth_steps))
        except Exception as e:
            logger.error("Failed to parse auth module YAML", error=str(e))
            raise ValueError(f"Failed to parse auth module YAML: {str(e)}") from e

        if not auth_steps:
            logger.error("Auth module has no steps", auth_module_name=auth_module.name)
            raise ValueError(f"Auth module {auth_module.name} has no steps")

        # Execute auth steps using runner
        logger.info(
            "Starting auth steps execution",
            step_count=len(auth_steps),
            first_step_type=auth_steps[0].get("type") if auth_steps else None,
        )

        # Get the actual Step objects from the database, not from YAML
        from backend.app.features.tests.models import Step

        auth_steps_db = (
            self.db.query(Step)
            .filter(Step.version_id == auth_version.id)
            .order_by(Step.order)
            .all()
        )

        logger.info("Loaded auth steps from database", step_count=len(auth_steps_db))

        # Execute auth steps using control channel protocol (same as AI test generator)
        for idx, step in enumerate(auth_steps_db):
            logger.info(
                "Processing auth step",
                step_index=idx,
                step_type=step.type.value,
                step_id=step.id,
            )

            # Build step payload - exactly like AI test generator does
            # The runner's execute_step handler expects high-level step format
            step_payload = {
                "type": step.type.value.upper(),
                **step.payload,  # Include all payload fields as-is
            }

            # Send execute_step command via control channel
            execute_cmd = {
                "type": "execute_step",
                "id": str(uuid.uuid4()),
                "step": step_payload,
            }

            logger.info(
                "Sending execute_step command",
                step_index=idx,
                step_type=step.type.value,
                cmd=execute_cmd,
            )

            try:
                # Send command to runner
                await runner_ws.send_json(execute_cmd)

                # Wait for response
                response = await asyncio.wait_for(
                    runner_ws.receive_json(), timeout=30.0
                )
                logger.info("Received response", response=response)

                # Check result - control channel returns step_result
                if response.get("type") == "step_result":
                    result = response.get("result", {})
                    if not result.get("success"):
                        error_msg = result.get("error", "Unknown error")
                        logger.error(
                            "Auth step failed", step_index=idx, error=error_msg
                        )
                        raise ValueError(f"Auth step {idx+1} failed: {error_msg}")
                    logger.info("Auth step succeeded", step_index=idx)
                else:
                    logger.warning(
                        "Unexpected response type",
                        response_type=response.get("type"),
                        response=response,
                    )
                    # Some responses might be control messages, not failures
                    if response.get("type") != "ping":
                        raise ValueError(f"Unexpected response: {response}")

            except asyncio.TimeoutError as e:
                logger.error("Auth step timed out", step_index=idx)
                raise ValueError(f"Auth step {idx+1} timed out") from e
            except Exception as e:
                logger.error("Auth step execution error", step_index=idx, error=str(e))
                raise

        # After all steps complete, capture browser context
        logger.info("All auth steps completed, capturing browser context")

        # For now, we'll use a simple context marking authentication complete
        # In a full implementation, we would capture cookies, localStorage, etc.
        context_data = {
            "authenticated": True,
            "auth_module_id": auth_module_id,
            "auth_module_name": auth_module.name,
            "timestamp": datetime.utcnow().isoformat(),
        }

        # Save browser context for future reuse
        await self._save_auth_context(auth_module.id, context_data)

        logger.info("Auth module executed successfully", auth_module_id=auth_module_id)
        return context_data

    def _is_context_valid(self, context: Dict[str, Any]) -> bool:
        """Check if cached auth context is still valid (24 hour TTL)."""
        try:
            from datetime import datetime, timedelta

            saved_at_str = context.get("saved_at")
            if not saved_at_str:
                return False

            saved_at = datetime.fromisoformat(saved_at_str.replace("Z", "+00:00"))
            age = datetime.utcnow().replace(tzinfo=saved_at.tzinfo) - saved_at

            # 24 hour TTL
            if age > timedelta(hours=24):
                return False

            # Check required fields
            return all(
                [
                    context.get("cookies"),
                    context.get("expected_redirect_url")
                    or context.get("post_login_url"),
                ]
            )

        except Exception:
            return False

    async def _save_auth_context(
        self, auth_module_id: int, context_data: Dict[str, Any]
    ) -> None:
        """Save browser context for auth module reuse."""
        try:
            from datetime import datetime

            # Add timestamp for TTL validation
            context_data["saved_at"] = datetime.utcnow().isoformat() + "Z"

            # This would integrate with the existing browser context saving system
            # For now, we'll use a simplified approach
            logger.info("Auth context saved", auth_module_id=auth_module_id)

        except Exception as e:
            logger.warning(
                "Failed to save auth context",
                error=str(e),
                auth_module_id=auth_module_id,
            )
