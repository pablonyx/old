import asyncio
import json
import uuid
from datetime import datetime
from typing import Any, AsyncGenerator, Dict, List, Optional

import anthropic  # The actual Anthropic SDK
import redis.asyncio as redis
import structlog
import yaml
from bs4 import BeautifulSoup, Tag  # already used further below
from fastapi import (
    APIRouter,
    Body,
    Depends,
    HTTPException,
    status,
)
from sqlalchemy.orm import Session

from backend.app.core import settings
from backend.app.core.db import get_db

# Your custom function
from backend.app.db.redis import redis_client
from backend.app.dependencies import get_current_user
from backend.app.features.ai.healing import heal_step
from backend.app.features.ai.schemas import (
    AssertRequest,
    AssertResponse,
    ChooseElementRequest,
    ClarificationAnswerRequest,
    ClarificationAnswerResponse,
    CompilationApprovalRequest,
    CompilationApprovalResponse,
    CompilationCacheCheckRequest,
    CompilationCacheCheckResponse,
    CompilationCacheInvalidateRequest,
    CompilationCacheInvalidateResponse,
    CompiledStepSuggestion,
    ConvertAIStepRequest,
    ConvertAIStepResponse,
    DeleteDraftTestResponse,
    DraftRecordingResponse,
    DraftTestListItem,
    ElementChoiceResponse,
    ExecuteObjectiveRequest,
    ExecuteObjectiveResponse,
    ExecuteStepRequest,
    ExtractRequest,
    ExtractResponse,
    GenerateStepTitleResponse,
    GenerateTestDescriptionRequest,
    GenerateTestDescriptionResponse,
    HealRequest,
    HealResponse,
    Hint,
    LocateRequest,
    LocateResponse,
    NaturalLanguageCompileRequest,
    NaturalLanguageCompileResponse,
    PromoteDraftTestResponse,
    TestEndpointResponse,
    TestGenerationStartRequest,
    TestGenerationStartResponse,
    TestGenerationStatusResponse,
)
from backend.app.features.ai.service import (
    AICallStatus,
    _assert_multimodal,
    _clean_html,
    _extract_with_ai,
    cache_compilation,
    call_with_provider_fallback,
    check_compilation_cache,
    compile_natural_language_step,
    extract_bounding_box,
    find_element_by_coordinates_with_ai,
    generate_compilation_cache_key,
    generate_element_descriptor,
    generate_element_natural_description,
)
from backend.app.features.users.models import User
from backend.app.features.users.schemas import SessionResponse
from backend.app.middleware.runner_auth import verify_runner_api_key
from backend.app.redis_client import get_redis
from backend.app.shared import event_bus

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/ai", tags=["ai"])

# Redis client will be initialized on first use
_redis_client: Optional[redis.Redis] = None


async def _get_redis() -> redis.Redis:
    """Get or create Redis client."""
    global _redis_client
    if _redis_client is None:
        _redis_client = await get_redis()
    return _redis_client


def safe_selector(tailwind_selector: str) -> str:
    """
    Clean up Tailwind/dynamic class selectors for reliable parsing.
    """
    import re

    # Remove 'false' and 'true' class names from boolean conditionals
    selector = re.sub(r"\.(true|false)(?=\.|$)", "", tailwind_selector)

    # Remove bracketed Tailwind modifiers like [&_svg]:size-4
    selector = re.sub(r"\[[^\]]*\]", "", selector)

    # Remove hover/dark/focus pseudo-class prefixes
    selector = re.sub(r"\.(hover|dark|focus|active):[^\s.]+", "", selector)

    # Remove duplicate dots
    selector = re.sub(r"\.+", ".", selector)

    # Clean up any trailing dots
    selector = selector.rstrip(".")

    return selector


@router.post("/locate", response_model=LocateResponse)
async def locate_element(
    data: Any = Body(...), user_data: SessionResponse = Depends(get_current_user)
) -> LocateResponse:
    request = LocateRequest(**data)
    """
    Enhanced element locator that combines coordinate-based and AI-based approaches.

    This endpoint provides:
    1. Coordinate-based element finding for click hints
    2. AI-powered element finding for description hints
    3. Caching for performance
    4. Rich element information including role, name, attributes, and states
    5. Natural language descriptions for better context
    """
    trace_id = f"locate_{uuid.uuid4().hex[:8]}"
    is_select = request.actionContext.stepType == "SELECT"

    try:
        # Initialize Anthropic client
        anthropic_client = anthropic.Anthropic(api_key=settings.ANTHROPIC_API_KEY)

        # Check cache first
        # cache_key_val = cache_key(request.dict())
        # redis_client.get(cache_key_val)
        # if cached:
        #     return LocateResponse(**json.loads(cached))

        # Handle click-based location with AI
        if (
            request.hint.kind == "click"
            and request.hint.x is not None
            and request.hint.y is not None
        ):
            # Use the new AI-enhanced function with action context
            selector, bbox = await find_element_by_coordinates_with_ai(
                request.html,
                request.hint.x,
                request.hint.y,
                anthropic_client,
                request.actionContext,
            )
            # The enhanced find_element_by_coordinates now returns both simple and rich data
            # for compatibility, so we extract the rich response data from the last element in the function

            # Look for existing rich metadata attributes already set in function
            from bs4 import BeautifulSoup

            soup = BeautifulSoup(request.html, "html.parser")
            cleaned_selector = safe_selector(selector)
            element = None
            try:
                element = soup.select_one(cleaned_selector)
                attributes = (
                    dict(element.attrs) if element and hasattr(element, "attrs") else {}
                )

                # Extract text content if not already present
                if "__text" not in attributes and element:
                    text = element.text.strip() if hasattr(element, "text") else ""
                    if text:
                        attributes["__text"] = text

                # Extract element states if not already present
                if "__states" not in attributes and element:
                    if element.has_attr("data-states"):
                        try:
                            states_data = element.get("data-states", "{}")
                            if isinstance(states_data, str):
                                states = json.loads(states_data)
                                attributes["__states"] = states
                        except (json.JSONDecodeError, TypeError):
                            pass

                    # If no valid states were found, compute them
                    if "__states" not in attributes:
                        default_states: Dict[str, bool] = {
                            "visible": True,
                            "enabled": not bool(element.get("disabled", "")),
                            "editable": element.name.lower()
                            in ["input", "textarea", "select"]
                            and not bool(element.get("readonly", "")),
                        }
                        attributes["__states"] = json.dumps(default_states)

                # Convert list attributes to strings to ensure compatibility
                for key, value in attributes.items():
                    if isinstance(value, list) and key not in ["__states"]:
                        attributes[key] = " ".join(str(v) for v in value)

                # Generate natural language description
                natural_description = await generate_element_natural_description(
                    element_data=attributes,
                    element_tag=element.name if element else "unknown",
                    trace_id=trace_id,
                )

                response = LocateResponse(
                    elementDescriptor=selector,
                    primarySelector=selector,
                    generatedSelectors=[selector],
                    role=attributes.get("role"),
                    name=attributes.get("aria-label") or attributes.get("name"),
                    attributes=attributes,
                    boundingBox=bbox,
                    confidence=1.0,  # High confidence for coordinate-based finding
                    naturalLanguageDescription=natural_description,
                )
            except Exception:
                # Fallback to basic response
                response = LocateResponse(
                    elementDescriptor=selector,
                    primarySelector=selector,
                    boundingBox=bbox,
                    confidence=1.0,
                    naturalLanguageDescription="element at clicked location",
                )

            # ── NEW: force-select logic ────────────────────────
            if is_select:
                element = _ensure_select_element(element, soup)
                if not element:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="No <select> element found near the given point",
                    )
                selector = _basic_selector_for_select(element)
            # ────────────────────────────────────────────────────

        # Handle description-based location
        elif request.hint.kind == "description" and request.hint.text:
            # Reduce HTML to only the useful bits before sending to AI
            cleaned_html = _clean_html(request.html)
            # Use AI to generate selectors on cleaned HTML with action context
            selector = await generate_element_descriptor(
                cleaned_html, request.hint.text, request.actionContext
            )
            # Find the element to get additional info
            from bs4 import BeautifulSoup

            soup = BeautifulSoup(cleaned_html, "html.parser")
            element = None
            selectors = []
            # Try each selector
            for single_selector in selector.split(","):
                single_selector = single_selector.strip()
                selectors.append(single_selector)
                try:
                    element = soup.select_one(single_selector)
                    if element:
                        break
                except Exception:
                    continue

            # ── NEW: force-select logic ────────────────────────
            if is_select:
                element = _ensure_select_element(element, soup)
                if not element:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="Description did not yield a <select> element",
                    )
                # Override selector list to guarantee <select>
                selectors = [_basic_selector_for_select(element)]
            # ────────────────────────────────────────────────────

            # Extract element information
            bbox = extract_bounding_box(element)

            attributes = (
                dict(element.attrs) if element and hasattr(element, "attrs") else {}
            )

            # Extract text content
            if element and hasattr(element, "attrs"):
                text = element.text.strip() if hasattr(element, "text") else ""
                if text:
                    attributes["__text"] = text

                # Extract element states
                if element.has_attr("data-states"):
                    try:
                        states_data = element.get("data-states", "{}")
                        if isinstance(states_data, str):
                            states = json.loads(states_data)
                            attributes["__states"] = json.dumps(states)
                        else:
                            # Compute states if data is not a string
                            computed_states_1: Dict[str, bool] = {
                                "visible": True,
                                "enabled": not bool(element.get("disabled", "")),
                                "editable": element.name.lower()
                                in ["input", "textarea", "select"]
                                and not bool(element.get("readonly", "")),
                            }
                            attributes["__states"] = json.dumps(computed_states_1)
                    except (json.JSONDecodeError, TypeError):
                        # Compute states if extraction fails
                        computed_states_2: Dict[str, bool] = {
                            "visible": True,
                            "enabled": not bool(element.get("disabled", "")),
                            "editable": element.name.lower()
                            in ["input", "textarea", "select"]
                            and not bool(element.get("readonly", "")),
                        }
                        attributes["__states"] = json.dumps(computed_states_2)
                else:
                    # Compute states directly
                    computed_states_3: Dict[str, bool] = {
                        "visible": True,
                        "enabled": not bool(element.get("disabled", "")),
                        "editable": element.name.lower()
                        in ["input", "textarea", "select"]
                        and not bool(element.get("readonly", "")),
                    }
                    attributes["__states"] = json.dumps(computed_states_3)

            # Convert list attributes to strings to ensure compatibility with pydantic model
            for key, value in attributes.items():
                if isinstance(value, list) and key not in ["__states"]:
                    attributes[key] = " ".join(str(v) for v in value)

            # Generate natural language description
            natural_description = await generate_element_natural_description(
                element_data=attributes,
                element_tag=element.name if element else "unknown",
                trace_id=trace_id,
            )

            response = LocateResponse(
                elementDescriptor=selectors[0]
                if selectors
                else "body",  # Primary selector
                primarySelector=selectors[0] if selectors else "body",
                generatedSelectors=selectors,
                role=attributes.get("role"),
                name=attributes.get("aria-label") or attributes.get("name"),
                attributes=attributes,
                boundingBox=bbox,
                confidence=0.95,  # High confidence with AI
                naturalLanguageDescription=natural_description,
            )

        # Handle hybrid hint type
        elif (
            request.hint.kind == "hybrid"
            and request.hint.x is not None
            and request.hint.y is not None
            and request.hint.text
        ):
            try:
                # Find candidates near coordinates
                candidates = []
                soup = BeautifulSoup(request.html, "html.parser")

                # Get all elements with bounding boxes near the coordinates
                for elem in soup.find_all(attrs={"data-bbox": True}):
                    try:
                        if not isinstance(elem, Tag):
                            continue
                        bbox_str = elem.get("data-bbox", "")
                        if isinstance(bbox_str, list):
                            bbox_str = " ".join(str(x) for x in bbox_str)

                        if not bbox_str:
                            continue
                        coords = [float(x) for x in bbox_str.split(",")]
                        if len(coords) >= 4:
                            elem_x, elem_y, elem_w, elem_h = coords[:4]

                            # Check if coordinates are within the element
                            if (
                                elem_x <= request.hint.x <= elem_x + elem_w
                                and elem_y <= request.hint.y <= elem_y + elem_h
                            ):
                                candidates.append(elem)
                    except (ValueError, TypeError):
                        continue

                if not candidates:
                    # Fallback to pure description if no elements at coordinates
                    logger.warning(
                        f"No elements found at ({request.hint.x}, {request.hint.y}), "
                        f"falling back to description: {request.hint.text}"
                    )
                    # Create a new request with description hint
                    fallback_request = LocateRequest(
                        hint=Hint(kind="description", text=request.hint.text),
                        html=request.html,
                        actionContext=request.actionContext,
                        page_context=request.page_context,
                    )
                    return await locate_element(fallback_request, user_data)

                # Use the enhanced AI selection with description
                selector, bbox = await find_element_by_coordinates_with_ai(
                    request.html,
                    request.hint.x,
                    request.hint.y,
                    anthropic_client,
                    request.actionContext,
                    target_description=request.hint.text,  # Pass the description
                )

                # Look up the element to get metadata
                cleaned_selector = safe_selector(selector)
                element = soup.select_one(cleaned_selector)

                if element:
                    attributes = (
                        dict(element.attrs) if hasattr(element, "attrs") else {}
                    )

                    # Extract text content
                    if "__text" not in attributes:
                        text = element.text.strip() if hasattr(element, "text") else ""
                        if text:
                            attributes["__text"] = text

                    # Extract element states
                    if "__states" not in attributes:
                        hybrid_default_states: Dict[str, bool] = {
                            "visible": True,
                            "enabled": not bool(element.get("disabled", "")),
                            "editable": element.name.lower()
                            in ["input", "textarea", "select"]
                            and not bool(element.get("readonly", "")),
                        }
                        attributes["__states"] = json.dumps(hybrid_default_states)

                    # Convert list attributes to strings
                    for key, value in attributes.items():
                        if isinstance(value, list) and key not in ["__states"]:
                            attributes[key] = " ".join(str(v) for v in value)

                    # Generate natural language description
                    natural_description = await generate_element_natural_description(
                        element_data=attributes,
                        element_tag=element.name,
                        trace_id=trace_id,
                    )

                    response = LocateResponse(
                        elementDescriptor=selector,
                        primarySelector=selector,
                        generatedSelectors=[selector],
                        role=attributes.get("role"),
                        name=attributes.get("aria-label") or attributes.get("name"),
                        attributes=attributes,
                        boundingBox=bbox,
                        confidence=0.95,  # High confidence for hybrid approach
                        naturalLanguageDescription=natural_description,
                    )
                else:
                    # Basic response if element lookup fails
                    response = LocateResponse(
                        elementDescriptor=selector,
                        primarySelector=selector,
                        boundingBox=bbox,
                        confidence=0.9,
                        naturalLanguageDescription=f"Element matching '{request.hint.text}' at location",
                    )

                logger.info(
                    "Hybrid element location successful",
                    selector=selector,
                    description=request.hint.text,
                    coordinates=(request.hint.x, request.hint.y),
                )

            except Exception as e:
                logger.error(f"Hybrid location failed: {e}")
                # Fallback to description-based location
                fallback_request = LocateRequest(
                    hint=Hint(kind="description", text=request.hint.text),
                    html=request.html,
                    actionContext=request.actionContext,
                    page_context=request.page_context,
                )
                return await locate_element(fallback_request, user_data)

        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid hint: must provide appropriate data for hint type",
            )

        # Cache the result
        # redis_client.setex(cache_key_val, AI_CACHE_EXPIRY, json.dumps(response.dict()))

        return response

    except Exception:
        import traceback

        traceback.print_exc()
        # Return a fallback response
        return LocateResponse(
            elementDescriptor="body",
            primarySelector="body",
            confidence=0.0,
        )


@router.post(
    "/assert",
    response_model=AssertResponse,
    dependencies=[Depends(verify_runner_api_key)],
)
async def ai_assertion_(
    request: AssertRequest,
) -> AssertResponse:
    """
    Enhanced AI assertion endpoint supporting both text and multimodal validation.

    This endpoint is protected by runner API key authentication and is only
    accessible by authenticated test runners (not regular users).

    - TEXT: Uses HTML content only for validation
    - MULTIMODAL: Uses screenshot + HTML for visual validation
    """
    try:
        trace_id = f"assert_{uuid.uuid4().hex[:8]}"

        logger.info(
            "AI assertion request received",
            trace_id=trace_id,
            has_screenshot=bool(request.screenshot),
            assertion_preview=request.assertion[:100],
        )

        # Validate multimodal requirements

        # Validate screenshot size if provided
        if request.screenshot:
            try:
                # Rough base64 size check (actual decoded size will be ~75% of this)
                screenshot_size_mb = len(request.screenshot) / (1024 * 1024)
                if screenshot_size_mb > 10:  # 10MB limit
                    raise HTTPException(
                        status_code=400,
                        detail=f"Screenshot too large ({screenshot_size_mb:.1f}MB). Maximum 10MB allowed.",
                    )
            except Exception as e:
                raise HTTPException(
                    status_code=400, detail="Invalid screenshot data"
                ) from e

        # Route to appropriate assertion handler
        screenshot_data = request.screenshot or ""  # Ensure screenshot is not None
        result = await _assert_multimodal(
            html=request.html,
            screenshot_b64=screenshot_data,
            assertion=request.assertion,
            trace_id=trace_id,
        )

        logger.info(
            "AI assertion completed",
            trace_id=trace_id,
            passed=result.passed,
        )

        return result

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"AI assertion failed: {e}")
        return AssertResponse(
            passed=False,
            reasoningPath=f"Assertion failed due to internal error: {str(e)}",
        )


@router.post(
    "/extract",
    response_model=ExtractResponse,
    dependencies=[Depends(verify_runner_api_key)],
)
async def ai_extraction(
    request: ExtractRequest,
) -> ExtractResponse:
    """
    Enhanced AI extraction endpoint for variable storage.

    This endpoint is protected by runner API key authentication and is only
    accessible by authenticated test runners (not regular users).

    Uses AI to extract specific data from HTML content and screenshots based on natural language prompts.
    """
    try:
        trace_id = f"extract_{uuid.uuid4().hex[:8]}"

        logger.info(
            "AI extraction request received",
            trace_id=trace_id,
            has_screenshot=bool(request.screenshot),
            prompt_preview=request.prompt[:100],
            url=request.url or "unknown",
        )

        # Validate screenshot size if provided
        if request.screenshot:
            try:
                # Rough base64 size check (actual decoded size will be ~75% of this)
                screenshot_size_mb = len(request.screenshot) / (1024 * 1024)
                if screenshot_size_mb > 10:  # 10MB limit
                    raise HTTPException(
                        status_code=400,
                        detail=f"Screenshot too large ({screenshot_size_mb:.1f}MB). Maximum 10MB allowed.",
                    )
            except Exception as e:
                raise HTTPException(
                    status_code=400, detail="Invalid screenshot data"
                ) from e

        # Clean the HTML to reduce token usage
        cleaned_html = _clean_html(request.html)

        # Call AI service to extract value
        result = await _extract_with_ai(
            html=cleaned_html,
            screenshot_b64=request.screenshot or "",
            prompt=request.prompt,
            url=request.url,
            trace_id=trace_id,
        )

        logger.info(
            "AI extraction completed",
            trace_id=trace_id,
            value_type=result.valueType,
            confidence=result.confidence,
        )

        return result

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"AI extraction failed: {e}")
        return ExtractResponse(
            extractedValue=None,
            confidence=0.0,
            reasoning=f"Extraction failed due to internal error: {str(e)}",
            valueType="null",
        )


@router.post(
    "/heal-step",
    response_model=HealResponse,
    dependencies=[Depends(verify_runner_api_key)],
)
async def heal_step_endpoint(
    request: HealRequest,
    db: Session = Depends(get_db),
) -> HealResponse:
    """
    AI-powered step healing endpoint for automatic test recovery.

    This endpoint is protected by runner API key authentication and is only
    accessible by authenticated test runners (not regular users).

    When a test step fails due to element not found errors, this endpoint
    analyzes the page and suggests a new selector that should work.
    """
    try:
        logger.info(
            "AI healing request received",
            run_id=request.run_id,
            step_id=request.step_id,
            step_type=request.step_type,
            error_preview=request.error[:100],
        )
        cleaned_html = _clean_html(request.html)

        # Call the healing service
        result = await heal_step(
            html=cleaned_html,
            screenshot_b64=request.screenshot,
            step_type=request.step_type,
            original_selector=request.original_selector,
            error_context=request.error,
        )

        # Store healing in database for audit trail

        # healing_record = StepHealing(
        #     run_id=request.run_id,
        #     step_id=request.step_id,
        #     original_selector=request.original_selector,
        #     healed_selector=result["selector"],
        #     status="applied",
        #     details={
        #         "confidence": result["confidence"],
        #         "reason": result["reason"],
        #         "trace_id": result.get("trace_id"),
        #         "execution_time_ms": result.get("execution_time_ms"),
        #     }
        # )
        # db.add(healing_record)
        # db.commit()

        return HealResponse(
            selector=result["selector"],
            confidence=result["confidence"],
            reason=result["reason"],
            trace_id=result.get("trace_id"),
        )

    except Exception as e:
        import traceback

        traceback.print_exc()
        logger.error(
            "AI healing failed",
            run_id=request.run_id,
            step_id=request.step_id,
            error=str(e),
        )
        raise HTTPException(
            status_code=422, detail=f"Healing not possible: {str(e)}"
        ) from e


@router.post("/compile", response_model=NaturalLanguageCompileResponse)
async def compile_natural_language(
    request: NaturalLanguageCompileRequest,
    user_data: SessionResponse = Depends(get_current_user),
) -> NaturalLanguageCompileResponse:
    """
    Compile a natural language description into a specific test step.

    This endpoint uses AI to analyze the user's description and current page state
    to suggest the most appropriate test step type and configuration.
    """
    try:
        # ALWAYS check cache first (no useCache parameter)
        cached_result = await check_compilation_cache(
            request.description, request.url, request.testId
        )

        if cached_result:
            return cached_result

        # Compile using AI
        result = await compile_natural_language_step(
            description=request.description,
            html=request.html,
            url=request.url,
            existing_steps=request.existingSteps,
        )

        # Automatically cache successful high-confidence results
        if result.suggestion.confidence >= 0.7:
            test_id = request.testId or ""  # Ensure test_id is not None
            await cache_compilation(
                description=request.description,
                test_id=test_id,
                url=request.url,
                compilation=result.suggestion,
            )

        return result

    except Exception as e:
        import traceback

        traceback.print_exc()

        # Provide helpful error messages and suggestions
        error_message = str(e)
        suggestion_text = None

        if "too complex" in error_message.lower():
            suggestion_text = "Try breaking this into multiple simpler steps"
        elif "ambiguous" in error_message.lower():
            suggestion_text = "Be more specific about which element to interact with"
        elif "timeout" in error_message.lower():
            suggestion_text = (
                "The AI service is temporarily unavailable. Please try again"
            )
        else:
            suggestion_text = "Try rephrasing your description more clearly"

        # Return a safe fallback with helpful error information
        return NaturalLanguageCompileResponse(
            suggestion=CompiledStepSuggestion(
                stepType="AI_ASSERTION",
                payload={"assertion": request.description, "contextType": "TEXT"},
                confidence=0.0,
                reasoning=f"Compilation failed: {error_message}. {suggestion_text}",
                selector=None,
            ),
            alternatives=[],
            cached=False,
            error=error_message,
            suggestion_text=suggestion_text,
        )


@router.post("/compile/approve", response_model=CompilationApprovalResponse)
async def approve_compilation(
    request: CompilationApprovalRequest,
    user_data: SessionResponse = Depends(get_current_user),
) -> CompilationApprovalResponse:
    """
    Approve and cache a compilation for future use.

    Once approved, this compilation will be used automatically
    for the same title and URL pattern in future runs.
    """
    try:
        cache_key = await cache_compilation(
            description=request.title,
            test_id=request.testId,
            url=request.url,
            compilation=request.approvedCompilation,
        )

        # Log the successful caching operation
        logger.info(
            "Compilation approved and cached",
            cache_key=cache_key[:20] + "...",
            confidence=request.approvedCompilation.confidence,
            step_type=request.approvedCompilation.stepType,
        )

        return CompilationApprovalResponse(
            status="approved",
            cacheKey=cache_key,
            message="Compilation cached successfully",
        )

    except Exception as e:
        logger.error("Failed to cache compilation", error=str(e))
        return CompilationApprovalResponse(
            status="error",
            error=str(e),
            message="Failed to cache compilation",
        )


@router.post("/compile/invalidate", response_model=CompilationCacheInvalidateResponse)
async def invalidate_compilation_cache(
    request: CompilationCacheInvalidateRequest,
    user_data: SessionResponse = Depends(get_current_user),
) -> CompilationCacheInvalidateResponse:
    """
    Invalidate cached compilation for recompilation.
    """
    try:
        description = request.get("description", "")
        test_id = request.get("testId")
        url = request.get("url", "")

        # Generate cache key
        cache_key = generate_compilation_cache_key(description, url, test_id)

        # Delete from Redis
        deleted = await redis_client.delete(cache_key)

        logger.info(
            "Invalidated compilation cache",
            cache_key=cache_key[:20] + "...",
            deleted=deleted,
        )

        return CompilationCacheInvalidateResponse(
            status="success",
            message=f"Cache invalidated: {deleted} entries removed",
        )

    except Exception as e:
        logger.error("Failed to invalidate cache", error=str(e))
        return CompilationCacheInvalidateResponse(status="error", message=str(e))


@router.post("/check-compilation-cache", response_model=CompilationCacheCheckResponse)
async def check_compilation_cache_endpoint(
    request: CompilationCacheCheckRequest,
    current_user: Optional[User] = Depends(get_current_user),
    # current_api_key: Optional[ApiKey] = Depends(get_current_api_key),
) -> CompilationCacheCheckResponse:
    """Check if a compilation exists in cache."""
    description = request.description
    url = request.url
    test_id = request.testId

    result = await check_compilation_cache(description, url, test_id)

    if result:
        return CompilationCacheCheckResponse(cached=True, result=result)
    else:
        return CompilationCacheCheckResponse(cached=False)


@router.post("/generate-title", response_model=GenerateStepTitleResponse)
async def generate_step_title(
    step: Dict[str, Any],
    user_data: SessionResponse = Depends(get_current_user),
) -> GenerateStepTitleResponse:
    """
    Generate a concise title from a step implementation.

    This endpoint takes a step with type and configuration and generates
    a human-readable title that summarizes what the step does.
    """
    step_type = step.get("type", "").upper()
    payload = step.get("payload", {})

    # Build context from step fields to create a concise title
    title_parts = []

    # Helper function to get element description from cache or targetDescription
    def get_element_description(payload: Dict[str, Any]) -> str:
        cache = payload.get("cache", {})
        if isinstance(cache, str):
            try:
                cache = json.loads(cache)
            except Exception:
                cache = {}

        # Prefer natural language description from cache
        natural_desc = cache.get("naturalLanguageDescription")
        if natural_desc:
            return str(natural_desc)

        # Fallback to targetDescription
        target_desc = payload.get("targetDescription", "element")
        return str(target_desc)

    if step_type == "CLICK":
        target = get_element_description(payload)
        title_parts.append(f"Click {target}")
        if payload.get("pressEnter"):
            title_parts.append("+ Enter")

    elif step_type == "TYPE":
        target = get_element_description(payload)
        text = payload.get("value", "text")
        # Truncate long text for title
        if len(text) > 30:
            text = text[:27] + "..."
        title_parts.append(f"Type '{text}' in {target}")

    elif step_type == "NAVIGATE":
        url = payload.get("url", "URL")
        # Extract domain or path for concise title
        try:
            from urllib.parse import urlparse

            parsed = urlparse(url)
            if parsed.netloc:
                title_parts.append(f"Go to {parsed.netloc}")
            else:
                title_parts.append(f"Navigate to {url}")
        except Exception:
            title_parts.append(f"Navigate to {url}")

    elif step_type == "ELEMENT_CHECK":
        target = get_element_description(payload)
        assertion_type = payload.get("assertionType", "EXISTS")

        if assertion_type == "ELEMENT_TEXT":
            expected = payload.get("expectedValue", "")
            if len(expected) > 20:
                expected = expected[:17] + "..."
            title_parts.append(f"Check {target} text: '{expected}'")
        elif assertion_type == "ELEMENT_ATTRIBUTE":
            attr = payload.get("attributeName", "attribute")
            expected = payload.get("expectedValue", "")
            if len(expected) > 15:
                expected = expected[:12] + "..."
            title_parts.append(f"Check {target} {attr}='{expected}'")
        elif assertion_type == "ELEMENT_STATE":
            state = payload.get("elementState", "visible")
            title_parts.append(f"Check {target} is {state}")
        else:
            title_parts.append(f"Check {target} exists")

    elif step_type == "AI_ASSERTION":
        assertion = payload.get("assertion", "")
        # Keep AI assertions concise
        if len(assertion) > 50:
            assertion = assertion[:47] + "..."
        title_parts.append(f"Verify: {assertion}")

    elif step_type == "JS_ASSERT":
        code = payload.get("code", "")
        # Very short preview for JS code
        if len(code) > 30:
            code = code[:27] + "..."
        title_parts.append(f"JS: {code}")

    elif step_type == "WAIT_FOR_URL":
        pattern = payload.get("pattern", "")
        if len(pattern) > 30:
            pattern = pattern[:27] + "..."
        title_parts.append(f"Wait for URL: {pattern}")

    elif step_type == "FILE_UPLOAD":
        files = payload.get("files", [])
        file_count = len(files) if isinstance(files, list) else 0
        target = get_element_description(payload)
        title_parts.append(f"Upload {file_count} file(s) to {target}")

    # If we have a simple title, return it
    if title_parts:
        simple_title = " ".join(title_parts)
        if len(simple_title) < 50:
            return GenerateStepTitleResponse(title=simple_title, confidence="0.9")

    # Otherwise, use AI to generate a concise title
    messages = [
        {
            "role": "system",
            "content": (
                "You are a test automation expert. Generate a brief, concise title "
                "for a test step based on its configuration. The title should be no more than "
                "50 characters and clearly indicate what the step does. Use imperative mood. "
                "For input fields, use 'into [field name] input' instead of 'in #[selector]'. "
                "For example, use 'Type 'email@example.com' into email input' rather than "
                "'Type 'email@example.com' in #email'. For click actions, describe the action "
                "naturally like 'Click to Explore Assistants' instead of using selectors like "
                "'Click [aria-label=\"Explore Assistants\"]'."
            ),
        },
        {
            "role": "user",
            "content": f"Step type: {step_type}\nConfiguration: {json.dumps(payload, indent=2)}",
        },
    ]

    try:
        response = await call_with_provider_fallback(
            messages=messages, trace_id=f"title-gen-{uuid.uuid4().hex[:8]}"
        )

        if response.status == AICallStatus.SUCCESS and response.result:
            title = response.result.get("content", "").strip()
            # Ensure title isn't too long
            if len(title) > 50:
                title = title[:47] + "..."
            confidence_str = str(getattr(response, "confidence", 0.8))
            return GenerateStepTitleResponse(title=title, confidence=confidence_str)
    except Exception as e:
        logger.error(f"Failed to generate title: {e}")

    # Fallback
    return GenerateStepTitleResponse(
        title=f"{step_type.title()} Action", confidence="0.5"
    )


@router.post(
    "/generate-test-description", response_model=GenerateTestDescriptionResponse
)
async def generate_test_business_logic_description(
    request: GenerateTestDescriptionRequest,
    user_data: SessionResponse = Depends(get_current_user),
) -> GenerateTestDescriptionResponse:
    """
    Generate a business logic description for a test based on its steps.

    This endpoint analyzes the test steps and generates a description
    that explains what business logic or user flow the test validates.
    """
    steps = request.steps
    test_name = request.test_name or ""
    test_url = getattr(request, "test_url", "")

    if not steps:
        return GenerateTestDescriptionResponse(
            description="This test validates basic functionality.",
            confidence="0.5",
        )

    # Build a narrative from the steps
    step_descriptions = []
    has_form_submission = False
    has_validation = False
    has_navigation = False

    for step in steps:
        step_type = step.get("type", "")
        payload = step.get("payload", {})

        if step_type == "NAVIGATE":
            url = payload.get("url", "")
            has_navigation = True
            # Extract page context from URL
            if "login" in url.lower():
                step_descriptions.append("navigates to login page")
            elif "register" in url.lower() or "signup" in url.lower():
                step_descriptions.append("navigates to registration page")
            elif "checkout" in url.lower():
                step_descriptions.append("navigates to checkout")
            elif "profile" in url.lower():
                step_descriptions.append("navigates to profile page")
            else:
                step_descriptions.append(f"navigates to {url}")

        elif step_type == "CLICK":
            target = payload.get("title") or payload.get("targetDescription", "element")
            # Detect form submissions
            if any(
                keyword in target.lower()
                for keyword in [
                    "submit",
                    "save",
                    "login",
                    "register",
                    "checkout",
                    "confirm",
                ]
            ):
                has_form_submission = True
            step_descriptions.append(f"clicks {target}")

        elif step_type == "TYPE":
            target = payload.get("title") or payload.get("targetDescription", "field")
            value = payload.get("value", "text")
            # Mask sensitive data but keep context
            if "password" in target.lower():
                value = "[password]"
            elif "@" in value and "." in value:
                value = "[email address]"
            elif value.isdigit() and len(value) > 10:
                value = "[phone number]"
            elif any(card in value for card in ["4111", "5555", "3782"]):
                value = "[credit card]"
            step_descriptions.append(f"enters {value} into {target}")

        elif step_type == "ELEMENT_CHECK":
            target = payload.get("title") or payload.get("targetDescription", "element")
            assertion_type = payload.get("assertionType", "EXISTS")
            has_validation = True

            if assertion_type == "EXISTS":
                step_descriptions.append(f"verifies {target} exists")
            elif assertion_type == "ELEMENT_TEXT":
                expected = payload.get("expectedValue", "")
                # Check for error messages
                if any(
                    error in expected.lower()
                    for error in ["error", "invalid", "required", "failed"]
                ):
                    step_descriptions.append(f"verifies error message: '{expected}'")
                elif any(
                    success in expected.lower()
                    for success in ["success", "complete", "thank you"]
                ):
                    step_descriptions.append(f"verifies success message: '{expected}'")
                else:
                    step_descriptions.append(f"verifies {target} shows '{expected}'")
            elif assertion_type == "ELEMENT_STATE":
                state = payload.get("elementState", "visible")
                step_descriptions.append(f"verifies {target} is {state}")
            else:
                step_descriptions.append(f"validates {target}")

        elif step_type == "AI_ASSERTION":
            assertion = payload.get("assertion", "")
            has_validation = True
            step_descriptions.append(f"verifies: {assertion}")

        elif step_type == "FILE_UPLOAD":
            target = payload.get("title") or payload.get(
                "targetDescription", "file input"
            )
            files = payload.get("files", [])
            step_descriptions.append(f"uploads {len(files)} file(s) to {target}")

        elif step_type == "WAIT_FOR_URL":
            pattern = payload.get("pattern", "")
            has_navigation = True
            step_descriptions.append(f"waits for URL pattern: {pattern}")

        elif step_type == "JS_ASSERT":
            has_validation = True
            step_descriptions.append("performs custom JavaScript validation")

        elif step_type == "PAGE_CHECK":
            value = payload.get("value", "")
            has_validation = True
            step_descriptions.append(f"verifies page contains '{value}'")

    # Build the narrative with context
    step_narrative = ", ".join(step_descriptions[:10])  # Limit to first 10 steps
    if len(step_descriptions) > 10:
        step_narrative += f", and {len(step_descriptions) - 10} more actions"

    # Add context hints for the AI
    context_hints = []
    if has_form_submission:
        context_hints.append("includes form submission")
    if has_validation:
        context_hints.append("includes validation checks")
    if has_navigation:
        context_hints.append("involves page navigation")

    if context_hints:
        step_narrative += f" ({', '.join(context_hints)})"

    messages = [
        {
            "role": "system",
            "content": """You are a QA expert who writes concise, specific test descriptions focused on business logic validation.

Given test steps, generate a description that follows this pattern:
"Validates that [specific functionality] works correctly when [specific conditions/scenarios]"

Focus on:
- The specific business logic or user flow being tested
- The conditions or scenarios under which it's being validated
- Any specific data or states being verified

Keep it to ONE sentence that clearly states what business rule or behavior is being validated.

Examples:
- "Validates that user authentication works correctly when invalid credentials are provided and proper error messages are displayed."
- "Validates that the shopping cart checkout process works correctly when applying multiple discount codes and verifying the final price calculation."
- "Validates that user profile updates work correctly when changing email addresses and ensuring email verification is required."
- "Validates that the search functionality works correctly when filtering by multiple criteria and sorting results by relevance."
- "Validates that file uploads work correctly when handling multiple file types and enforcing size limits."
""",
        },
        {
            "role": "user",
            "content": f"""Test name: {test_name}
Base URL: {test_url}
Test steps: {step_narrative}

Generate a concise business logic description for this test.""",
        },
    ]

    try:
        response = await call_with_provider_fallback(
            messages=messages, trace_id=f"test-desc-{uuid.uuid4().hex[:8]}"
        )

        if response.status == AICallStatus.SUCCESS and response.result:
            description = response.result.get("content", "").strip()

            # Ensure description starts with "Validates that"
            if not description.startswith("Validates that"):
                description = (
                    "Validates that " + description[0].lower() + description[1:]
                )

            confidence_str = str(getattr(response, "confidence", 0.8))
            return GenerateTestDescriptionResponse(
                description=description, confidence=confidence_str
            )
    except Exception as e:
        logger.error(f"Failed to generate test description: {e}")

    # Fallback descriptions based on steps - updated to follow new pattern
    if any(
        s.get("type") == "TYPE"
        and "password" in s.get("payload", {}).get("targetDescription", "").lower()
        for s in steps
    ):
        fallback = "Validates that the login functionality works correctly when users enter credentials and access is properly granted or denied."
    elif any(s.get("type") == "FILE_UPLOAD" for s in steps):
        fallback = "Validates that file upload functionality works correctly when uploading files and verifying successful processing."
    elif any(s.get("type") == "ELEMENT_CHECK" for s in steps):
        fallback = "Validates that UI elements display correctly when loading the page and all expected components are visible."
    else:
        fallback = f"Validates that {test_name or 'the feature'} works correctly when performing user interactions and expected outcomes are achieved."

    return GenerateTestDescriptionResponse(description=fallback, confidence="0.6")


@router.post("/test-generator", response_model=TestGenerationStartResponse)
async def start_test_generation(
    request: TestGenerationStartRequest,
    user_data: SessionResponse = Depends(get_current_user),
) -> TestGenerationStartResponse:
    """
    Start AI-powered test generation from a natural language goal.

    This endpoint initiates an asynchronous test generation process that:
    1. Spins up a test generator agent
    2. Explores the application autonomously
    3. Asks for human clarification when needed
    4. Produces a complete, runnable test script
    """
    # Feature flag check
    if not settings.FEATURE_FLAG_AI_TEST_GEN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="AI test generation feature is not enabled",
        )

    goal = request.goal
    suite_id = request.suite_id  # Optional suite association
    start_from_logged_in_state = request.start_from_logged_in_state
    auth_module_id = request.auth_module_id
    base_url = request.base_url

    if not goal:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Goal is required"
        )

    # Validate auth module configuration
    if start_from_logged_in_state and not auth_module_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Auth module must be selected when starting from logged in state",
        )

    # Verify auth module exists and belongs to organization if provided
    if auth_module_id:
        from backend.app.core.db import get_db
        from backend.app.features.tests.models import TestCase

        db = next(get_db())
        auth_module = (
            db.query(TestCase)
            .filter(
                TestCase.id == auth_module_id,
                TestCase.organization_id == user_data.organization_id,
                TestCase.is_auth_module is True,
            )
            .first()
        )

        if not auth_module:
            logger.error(
                "Auth module not found during validation",
                auth_module_id=auth_module_id,
                organization_id=user_data.organization_id,
                start_from_logged_in_state=start_from_logged_in_state,
            )
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Auth module not found"
            )

    # Generate job ID
    job_id = f"test-gen-{uuid.uuid4().hex}"

    # Import here to avoid circular imports
    from backend.app.features.ai.tasks import run_test_generation

    # Start async task
    task = run_test_generation.delay(
        job_id=job_id,
        goal=goal,
        organization_id=user_data.organization_id,
        base_url=base_url,
        user_id=user_data.user.id,  # Use the integer user ID, not the WorkOS string ID
        suite_id=suite_id,
        auth_module_id=auth_module_id,
    )

    logger.info(
        "Started test generation",
        job_id=job_id,
        task_id=task.id,
        goal=goal[:100],
        organization_id=user_data.organization_id,
        suite_id=suite_id,
    )

    return TestGenerationStartResponse(
        job_id=job_id,
        task_id=task.id,
        status="started",
        message="Test generation started. Connect to WebSocket for live updates.",
        websocket_url=f"/api/v1/ws/ai/test-gen/{job_id}",
    )


@router.get("/test-generator/{job_id}", response_model=TestGenerationStatusResponse)
async def get_test_generation_status(
    job_id: str,
    user_data: SessionResponse = Depends(get_current_user),
) -> TestGenerationStatusResponse:
    """Get the status of a test generation job."""
    # Import here to avoid circular imports
    from backend.app.core.db import get_db
    from backend.app.features.ai.models import DraftTest

    db = next(get_db())

    try:
        draft_test = (
            db.query(DraftTest)
            .filter(
                DraftTest.job_id == job_id,
                DraftTest.organization_id == user_data.organization_id,
            )
            .first()
        )

        if not draft_test:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Test generation job not found",
            )

        return TestGenerationStatusResponse(
            job_id=job_id,
            status=draft_test.status,
            goal=draft_test.goal,
            base_url=draft_test.base_url,
            test_yaml=draft_test.test_yaml,
            test_json=draft_test.test_json,
            error_message=draft_test.error_message,
            started_at=draft_test.started_at.isoformat()
            if draft_test.started_at
            else None,
            completed_at=draft_test.completed_at.isoformat()
            if draft_test.completed_at
            else None,
            clarifications_count=len(draft_test.clarifications or []),
            exploration_history=draft_test.exploration_history,
            rrweb_url=draft_test.rrweb_url,
            rrweb_event_count=draft_test.rrweb_event_count,
            duration_ms=draft_test.duration_ms,
            clarifications=draft_test.clarifications,
        )
    finally:
        db.close()


# WebSocket endpoint moved to websocket_endpoints.py to avoid auth issues


# New Draft Management Endpoints


@router.get("/drafts", response_model=List[DraftTestListItem])
async def list_draft_tests(
    suite_id: Optional[int] = None,
    status: Optional[str] = None,
    user_data: SessionResponse = Depends(get_current_user),
) -> List[DraftTestListItem]:
    """
    List draft tests for the current organization.

    Optionally filter by suite_id and/or status.
    """
    from backend.app.core.db import get_db
    from backend.app.features.ai.models import DraftTest, DraftTestStatus

    db = next(get_db())

    try:
        query = db.query(DraftTest).filter(
            DraftTest.organization_id == user_data.organization_id
        )

        if suite_id is not None:
            query = query.filter(DraftTest.suite_id == suite_id)

        if status:
            try:
                status_enum = DraftTestStatus(status.lower())
                query = query.filter(DraftTest.status == status_enum)
            except ValueError:
                # If invalid status, return empty list
                return []

        drafts = query.order_by(DraftTest.created_at.desc()).all()

        return [
            DraftTestListItem(
                id=draft.id,
                job_id=draft.job_id,
                goal=draft.goal,
                base_url=draft.base_url,
                status=draft.status,
                suite_id=draft.suite_id,
                created_at=draft.created_at.isoformat(),
                started_at=draft.started_at.isoformat() if draft.started_at else None,
                completed_at=draft.completed_at.isoformat()
                if draft.completed_at
                else None,
                has_clarifications=bool(draft.clarifications),
                clarification_question=draft.clarification_question
                if hasattr(draft, "clarification_question")
                else None,
                error_message=draft.error_message,
                test_json=draft.test_json,
                test_yaml=draft.test_yaml,
                exploration_history=draft.exploration_history,
                rrweb_url=draft.rrweb_url,
                rrweb_event_count=draft.rrweb_event_count,
                duration_ms=draft.duration_ms,
                clarifications=draft.clarifications,
            )
            for draft in drafts
        ]
    finally:
        db.close()


@router.post("/drafts/{job_id}/answer", response_model=ClarificationAnswerResponse)
async def answer_clarification(
    job_id: str,
    request: ClarificationAnswerRequest,
    user_data: SessionResponse = Depends(get_current_user),
) -> ClarificationAnswerResponse:
    """
    Submit an answer to a clarification request.

    The answer will be forwarded to the test generation agent via Redis.
    """
    answer = request.answer
    if not answer:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Answer is required"
        )

    # Verify the draft exists and belongs to the user's org
    from backend.app.core.db import get_db
    from backend.app.features.ai.models import DraftTest

    db = next(get_db())

    try:
        draft = (
            db.query(DraftTest)
            .filter(
                DraftTest.job_id == job_id,
                DraftTest.organization_id == user_data.organization_id,
            )
            .first()
        )

        if not draft:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Draft test not found"
            )

        if draft.status not in ["generating", "waiting_clarification"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Draft test is not actively generating",
            )

        # Publish answer to Redis for the agent
        response_channel = f"ai:test-gen:{job_id}:response"
        redis_client = await _get_redis()
        await redis_client.publish(
            response_channel,
            json.dumps(
                {
                    "event": "clarification_answer",
                    "answer": answer,
                    "timestamp": datetime.utcnow().isoformat(),
                }
            ),
        )

        logger.info(
            "Clarification answer submitted", job_id=job_id, answer_preview=answer[:50]
        )

        return ClarificationAnswerResponse(
            status="submitted", message="Answer submitted to agent"
        )

    finally:
        db.close()


@router.post("/drafts/{job_id}/promote", response_model=PromoteDraftTestResponse)
async def promote_draft_test(
    job_id: str,
    user_data: SessionResponse = Depends(get_current_user),
) -> PromoteDraftTestResponse:
    """
    Promote a completed draft test to a real test.

    This will:
    1. Validate the test steps
    2. Create a new TestCase in the tests table
    3. Mark the draft as PROMOTED
    4. Return the new test slug for navigation
    """
    from backend.app.core.db import get_db
    from backend.app.features.ai.models import DraftTest, DraftTestStatus
    from backend.app.features.ai.service import TestGenerationService
    from backend.app.features.tests.service import generate_unique_slug

    db = next(get_db())

    try:
        # Get the draft
        draft = (
            db.query(DraftTest)
            .filter(
                DraftTest.job_id == job_id,
                DraftTest.organization_id == user_data.organization_id,
            )
            .first()
        )

        if not draft:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Draft test not found"
            )

        if draft.status != DraftTestStatus.COMPLETED:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Only completed drafts can be promoted",
            )

        if not draft.test_json:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST, detail="Draft has no test data"
            )

        # Extract and log steps
        steps_data = draft.test_json.get("steps", [])
        logger.info(
            "Extracted steps from draft",
            job_id=job_id,
            step_count=len(steps_data),
            step_types=[step.get("type") for step in steps_data],
            steps_summary=[
                {
                    "index": idx,
                    "type": step.get("type"),
                    "title": step.get("title", "No title"),
                    "fields": list(step.keys()),
                }
                for idx, step in enumerate(steps_data[:5])  # Log first 5 steps
            ],
        )

        # Validate the test steps
        service = TestGenerationService(db)
        validation_result = service.validate_test_steps(steps_data)

        if not validation_result["valid"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Test validation failed: {', '.join(validation_result['errors'])}",
            )

        # Create the test case
        test_data = draft.test_json
        test_name = test_data.get("name", f"AI Generated: {draft.goal[:50]}")

        # Log the raw draft data
        logger.info(
            "Starting draft promotion - Raw draft data",
            job_id=job_id,
            draft_id=draft.id,
            draft_status=draft.status,
            draft_goal=draft.goal,
            test_json_keys=list(test_data.keys()) if test_data else None,
            test_name=test_name,
        )

        # Generate unique slug
        slug = generate_unique_slug(test_name, user_data.organization_id, db)

        # Create test case using crud function
        from backend.app.features.tests.crud import create_test_case
        from backend.app.features.tests.schemas import TestCaseCreate

        logger.info(
            "Creating test case",
            job_id=job_id,
            test_name=test_name,
            slug=slug,
            suite_id=draft.suite_id,
            organization_id=user_data.organization_id,
        )

        test_case = create_test_case(
            db,
            user_data.organization_id,
            draft.created_by_id,
            TestCaseCreate(
                name=test_name,
                slug=slug,
                description=test_data.get("description", draft.goal),
                suite_id=draft.suite_id,
                business_logic_description=draft.goal,
                default_tags=[],
                file_ids=[],
                auth_module_id=draft.config_auth_module_id,
            ),
        )

        logger.info(
            "Test case created successfully",
            job_id=job_id,
            test_id=test_case.id,
            test_slug=test_case.slug,
        )

        # Create test version with steps
        from backend.app.features.tests.models import TestVersion

        # Create YAML from the test data
        test_yaml = yaml.dump(test_data, sort_keys=False)

        logger.info(
            "Creating test version",
            job_id=job_id,
            test_id=test_case.id,
            yaml_length=len(test_yaml),
            yaml_preview=test_yaml[:200] + "..." if len(test_yaml) > 200 else test_yaml,
        )

        test_version = TestVersion(
            organization_id=user_data.organization_id,
            test_id=test_case.id,
            branch="main",
            version_int=1,
            yaml_blob=test_yaml,
            author_id=draft.created_by_id,
        )
        db.add(test_version)
        db.flush()  # Get the test_version.id before creating steps

        # Create steps from the test data
        from backend.app.features.tests.models import Step

        steps = test_data.get("steps", [])

        logger.info(
            "Creating individual step records",
            job_id=job_id,
            test_version_id=test_version.id,
            total_steps=len(steps),
        )

        for idx, step_data in enumerate(steps):
            step_type = step_data.get("type")
            step_title = step_data.get("title", f"Step {idx + 1}")

            logger.debug(
                "Creating step",
                job_id=job_id,
                step_index=idx,
                step_type=step_type,
                step_title=step_title,
                step_fields=list(step_data.keys()),
                step_data=step_data,
            )

            step = Step(
                version_id=test_version.id,
                order=idx,
                type=step_data.get("type"),
                # name=step_title,
                payload=step_data,
            )
            db.add(step)

        # Mark draft as promoted
        draft.status = DraftTestStatus.PROMOTED.value.lower()

        db.commit()

        logger.info(
            "Draft test promoted successfully",
            job_id=job_id,
            draft_id=draft.id,
            test_id=test_case.id,
            test_slug=slug,
            test_version_id=test_version.id,
            steps_created=len(steps),
            promotion_summary={
                "original_goal": draft.goal,
                "test_name": test_name,
                "test_description": test_data.get("description", "N/A"),
                "step_types": [s.get("type") for s in steps],
                "yaml_size": len(test_yaml),
                "suite_id": draft.suite_id,
            },
        )

        return PromoteDraftTestResponse(
            status="success",
            test_id=test_case.id,
            slug=slug,
            message="Test promoted successfully",
        )

    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        import traceback

        traceback.print_exc()
        db.rollback()
        logger.error("Failed to promote draft", error=str(e), job_id=job_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to promote draft: {str(e)}",
        ) from e
    finally:
        db.close()


@router.delete("/drafts/{job_id}", response_model=DeleteDraftTestResponse)
async def delete_draft_test(
    job_id: str,
    user_data: SessionResponse = Depends(get_current_user),
) -> DeleteDraftTestResponse:
    """
    Delete/cancel a draft test.

    This will:
    1. Stop any running container
    2. Mark the draft as CANCELLED
    3. Clean up any associated resources
    """
    from backend.app.core.db import get_db
    from backend.app.features.ai.models import DraftTest, DraftTestStatus

    db = next(get_db())

    try:
        # Get the draft
        draft = (
            db.query(DraftTest)
            .filter(
                DraftTest.job_id == job_id,
                DraftTest.organization_id == user_data.organization_id,
            )
            .first()
        )

        if not draft:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Draft test not found"
            )

        # If in progress, try to stop the container
        if draft.status in [
            DraftTestStatus.GENERATING,
            DraftTestStatus.WAITING_CLARIFICATION,
        ]:
            try:
                # Send cancellation signal via Redis
                cancel_channel = f"ai:test-gen:{job_id}:cancel"
                redis_client = await _get_redis()
                await redis_client.publish(cancel_channel, json.dumps({"cancel": True}))

                # Give it a moment to clean up
                await asyncio.sleep(1)
            except Exception as e:
                logger.warning("Failed to send cancellation signal", error=str(e))

        # Update status to failed (cancelled)
        draft.status = DraftTestStatus.FAILED
        draft.error_message = "Cancelled by user"
        draft.completed_at = datetime.utcnow()

        db.commit()

        logger.info("Draft test cancelled", job_id=job_id, previous_status=draft.status)

        return DeleteDraftTestResponse(status="success", message="Draft test cancelled")

    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        logger.error("Failed to cancel draft", error=str(e), job_id=job_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to cancel draft: {str(e)}",
        ) from e
    finally:
        db.close()


@router.get("/draft-tests/{job_id}/recording", response_model=DraftRecordingResponse)
async def get_draft_recording(
    job_id: str,
    user_data: SessionResponse = Depends(get_current_user),
) -> DraftRecordingResponse:
    """
    Get the rrweb recording URL for a draft test.

    Returns a presigned URL that can be used to download the recording.
    """
    from backend.app.core.db import get_db
    from backend.app.features.ai.models import DraftTest
    from backend.app.features.ai.recording_service import get_recording_service

    db = next(get_db())

    try:
        # Verify the draft exists and belongs to the user's org
        draft = (
            db.query(DraftTest)
            .filter(
                DraftTest.job_id == job_id,
                DraftTest.organization_id == user_data.organization_id,
            )
            .first()
        )

        if not draft:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Draft test not found"
            )

        if not draft.rrweb_url:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No recording available for this draft test",
            )

        # Get presigned URL from S3
        recording_service = get_recording_service()
        url = await recording_service.get_recording_url(job_id)

        if not url:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Recording not found in storage",
            )

        return DraftRecordingResponse(
            url=url,
            event_count=draft.rrweb_event_count,
            duration_ms=draft.duration_ms,
        )
    finally:
        db.close()


@router.get("/draft-tests/{job_id}/recording/stream")
async def stream_draft_recording(
    job_id: str,
    user_data: SessionResponse = Depends(get_current_user),
) -> Any:
    """
    Stream the rrweb recording data directly.

    Returns the gzipped NDJSON data for the recording.
    """
    from fastapi.responses import StreamingResponse

    from backend.app.core.db import get_db
    from backend.app.features.ai.models import DraftTest
    from backend.app.features.ai.recording_service import get_recording_service

    db = next(get_db())

    try:
        # Verify the draft exists and belongs to the user's org
        draft = (
            db.query(DraftTest)
            .filter(
                DraftTest.job_id == job_id,
                DraftTest.organization_id == user_data.organization_id,
            )
            .first()
        )

        if not draft:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Draft test not found"
            )

        if not draft.rrweb_url:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No recording available for this draft test",
            )
    finally:
        db.close()

    # Stream the recording data
    recording_service = get_recording_service()
    return StreamingResponse(
        recording_service.stream_recording(job_id),
        media_type="application/x-ndjson",
        headers={"Content-Encoding": "gzip", "Cache-Control": "public, max-age=3600"},
    )


@router.post("/choose-element", response_model=ElementChoiceResponse)
async def choose_element(
    request: ChooseElementRequest,
    # user_data: SessionResponse = Depends(get_current_user),
) -> ElementChoiceResponse:
    """
    AI-powered element selection from a list of candidates.

    Given a list of candidate elements and a description of what we're looking for,
    uses Claude to pick the best matching element and return its full metadata.
    """
    candidates = request.candidates
    description = request.description

    if not candidates:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="No candidates provided"
        )

    if not description:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Description is required"
        )

    # If only one candidate, return it directly
    if len(candidates) == 1:
        return ElementChoiceResponse(
            selected=candidates[0],
            reasoning="Only one candidate available",
            confidence=candidates[0].get("confidence", 0.9),
        )

    # Prepare candidate summary for Claude
    candidate_summaries = []
    for idx, candidate in enumerate(candidates):
        attrs = candidate.get("attributes", {})
        summary = f"""
Candidate {idx + 1}:
- Selector: {candidate.get('selector', 'unknown')}
- Tag: {attrs.get('__tagName', 'unknown')}
- Text: {attrs.get('__text', '')[:100]}
- ID: {attrs.get('id', 'none')}
- Name: {attrs.get('name', 'none')}
- Type: {attrs.get('type', 'none')}
- Aria-label: {attrs.get('aria-label', 'none')}
- Data-testid: {attrs.get('data-testid', 'none')}
- Label text: {candidate.get('labelText', 'none')}
- Natural description: {candidate.get('naturalLanguageDescription', 'none')}
- Confidence score: {candidate.get('confidence', 0)}
"""
        candidate_summaries.append(summary.strip())

    # Create the prompt for Claude
    messages = [
        {
            "role": "system",
            "content": """You are an expert at selecting the best matching HTML element from a list of candidates.
Given a description of what element to find and a list of candidate elements with their attributes,
select the ONE best matching element.

Consider:
1. How well the element's text, labels, and attributes match the description
2. The element type (button, input, link, etc.) matching what's expected
3. The confidence scores provided by the initial search
4. Semantic meaning and context

Return your choice as JSON with this structure:
{
  "selected_index": <0-based index of the best candidate>,
  "reasoning": "<brief explanation of why this element was chosen>",
  "confidence": <0.0 to 1.0 confidence in this selection>
}""",
        },
        {
            "role": "user",
            "content": f"""Find the best element matching this description: "{description}"

Here are the candidates:

{chr(10).join(candidate_summaries)}

Select the best matching element.""",
        },
    ]

    try:
        # Use the Anthropic client following the docs pattern
        from backend.app.features.ai.service import call_with_provider_fallback

        response = await call_with_provider_fallback(
            messages=messages,
            trace_id=f"choose-element-{uuid.uuid4().hex[:8]}",
            response_format="json",
        )

        if response.status == AICallStatus.SUCCESS and response.result:
            try:
                # Parse the JSON response
                content = response.result.get("content", "{}")
                selection = json.loads(content)

                selected_index = selection.get("selected_index", 0)

                # Validate index
                if 0 <= selected_index < len(candidates):
                    selected_candidate = candidates[selected_index]

                    return ElementChoiceResponse(
                        selected=selected_candidate,
                        reasoning=selection.get("reasoning", "AI selected best match"),
                        confidence=selection.get(
                            "confidence", selected_candidate.get("confidence", 0.8)
                        ),
                    )
                else:
                    # Fallback to highest confidence candidate
                    best_candidate = max(
                        candidates, key=lambda c: c.get("confidence", 0)
                    )
                    return ElementChoiceResponse(
                        selected=best_candidate,
                        reasoning="Invalid selection, using highest confidence candidate",
                        confidence=best_candidate.get("confidence", 0.7),
                    )

            except json.JSONDecodeError:
                # Fallback to highest confidence
                best_candidate = max(candidates, key=lambda c: c.get("confidence", 0))
                return ElementChoiceResponse(
                    selected=best_candidate,
                    reasoning="Failed to parse AI response, using highest confidence candidate",
                    confidence=best_candidate.get("confidence", 0.7),
                )
        else:
            # AI call failed, use simple heuristic
            best_candidate = max(candidates, key=lambda c: c.get("confidence", 0))
            return ElementChoiceResponse(
                selected=best_candidate,
                reasoning="AI unavailable, using highest confidence candidate",
                confidence=best_candidate.get("confidence", 0.7),
            )

    except Exception as e:
        logger.error(f"Element selection failed: {e}")
        # Fallback to first candidate
        return ElementChoiceResponse(
            selected=candidates[0],
            reasoning=f"Selection failed: {str(e)}",
            confidence=0.5,
        )


@router.get("/live/{job_id}/events", response_model=List[Dict[str, Any]])
async def get_live_events(
    job_id: str,
    after: Optional[str] = None,
    user_data: SessionResponse = Depends(get_current_user),
) -> List[Dict[str, Any]]:
    """
    Get persisted live generation events for a job.

    This allows the UI to recover the event stream after page refreshes
    or reconnections. Events are stored in Redis Streams with automatic TTL.

    Args:
        job_id: The test generation job ID
        after: Optional stream ID to fetch events after (for incremental fetches)

    Returns:
        List of events with their stream IDs included
    """
    # Verify the job belongs to the user's organization
    from backend.app.core.db import get_db
    from backend.app.features.ai.models import DraftTest

    db = next(get_db())
    try:
        draft = (
            db.query(DraftTest)
            .filter(
                DraftTest.job_id == job_id,
                DraftTest.organization_id == user_data.organization_id,
            )
            .first()
        )

        if not draft:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Draft test not found"
            )
    finally:
        db.close()

    # Fetch events from Redis
    return event_bus.fetch(job_id, after or "0-0")  # type: ignore[no-any-return]


# ────────────────────────────────────────────────
# AI Natural Language Execution Endpoint
# ────────────────────────────────────────────


@router.post("/test-endpoint", response_model=TestEndpointResponse)
async def test_endpoint() -> TestEndpointResponse:
    """Test endpoint to verify loading."""
    return TestEndpointResponse(status="ok", message="Test endpoint working")


# Execute natural language objectives with AI
@router.post("/execute-objective", response_model=ExecuteObjectiveResponse)
async def execute_objective(
    request: ExecuteObjectiveRequest,
    # user_data: SessionResponse = Depends(get_current_user),
) -> ExecuteObjectiveResponse:
    """
    Execute a natural language objective using AI.

    This endpoint:
    - Analyzes the current page context
    - Plans a sequence of actions to achieve the objective
    - Returns the actions for the runner to execute

    Modes:
    - "ai" (default): Single-shot execution using AIExecutionService
    - "ai_nl_execution": Exploration-first adaptive execution using TestGeneratorAgent
    """
    # TRACE: Step 3 - Backend endpoint receives request
    logger.info(
        "🔍 [AI_NL_TRACE] Step 3: execute_objective endpoint received request",
        objective=request.objective,
        objective_length=len(request.objective),
        objective_preview=request.objective[:50]
        if len(request.objective) > 50
        else request.objective,
        full_objective=request.objective,
        mode=request.mode,
        session_id=request.session_id,
        has_verifyOnce=hasattr(request, "verifyOnce"),
        step_id=request.step_id if hasattr(request, "step_id") else None,
        contains_period="." in request.objective,
        contains_then="then" in request.objective.lower(),
        contains_reload="reload" in request.objective.lower(),
    )

    try:
        # Check if this is being called from the runner (not a standalone execution)
        # The step_id is passed when AI_NL handler calls this endpoint
        has_session = bool(request.session_id)
        has_step_id = bool(request.step_id) if hasattr(request, "step_id") else False
        step_id_value = request.step_id if hasattr(request, "step_id") else None

        is_from_runner = has_session and has_step_id and step_id_value is not None

        logger.info(
            "[ENDPOINT] execute_objective detection logic",
            session_id=request.session_id,
            step_id=step_id_value,
            has_session=has_session,
            has_step_id=has_step_id,
            step_id_value=step_id_value,
            step_id_type=type(step_id_value).__name__,
            is_from_runner=is_from_runner,
            mode=request.mode,
            request_dict=request.dict()
            if hasattr(request, "dict")
            else "NO_DICT_METHOD",
        )

        # Route based on mode (or legacy verifyOnce)
        if request.mode == "ai_nl_execution" or (
            hasattr(request, "verifyOnce") and not request.verifyOnce
        ):
            # TRACE: Step 4 - Routing to TestGeneratorAgent
            logger.info(
                "🔍 [AI_NL_TRACE] Step 4: Routing to exploration mode (TestGeneratorAgent)",
                is_from_runner=is_from_runner,
                objective_preview=request.objective[:50],
            )

            # ARCHITECTURAL CHANGE (Jan 2025): Always use TestGeneratorAgent for ALL AI_NL execution
            #
            # Previously, we had a branch here that used AIExecutionService for runner-originated
            # requests and TestGeneratorAgent for standalone requests. This caused multi-step
            # objectives to fail because AIExecutionService generates all actions at once without
            # observing page state between actions.
            #
            # Example failure case: "Type message AND THEN click new chat AND THEN wait AND THEN type another message"
            # - AIExecutionService would generate all 4 actions based on initial page state
            # - Actions 2-4 would fail because they were planned before action 1 changed the page
            #
            # TestGeneratorAgent solves this by:
            # 1. Executing actions one at a time
            # 2. Observing page state after each action
            # 3. Planning next actions based on current state
            # 4. Using the existing runner WebSocket connection via RunnerProxy
            #
            # The RunnerProxy in agent_runner.py handles format conversion between TestGeneratorAgent
            # and the runner, so this works seamlessly with existing infrastructure.
            logger.info(
                "[ENDPOINT] Using TestGeneratorAgent for ALL AI_NL execution",
                session_id=request.session_id,
                step_id=request.step_id,
                is_from_runner=is_from_runner,
                objective=request.objective,
            )

            # Use exploration-first agent runner for ALL cases
            from .agent_runner import run_agent

            # TRACE: Step 5 - Calling run_agent
            logger.info(
                "🔍 [AI_NL_TRACE] Step 5: Calling run_agent for exploration mode",
                objective=request.objective,
                objective_length=len(request.objective),
                is_from_runner=is_from_runner,
            )

            # Call run_agent and return the response
            response = await run_agent(request)
            logger.info(
                "[ENDPOINT] Agent runner completed",
                success=response.success if response else None,
                actions_count=len(response.actions) if response else 0,
                from_runner=is_from_runner,
            )
            return response

        # Default to single-shot AI execution service
        logger.info("[ENDPOINT] Using single-shot AI execution mode")
        from .ai_execution_schemas import AIExecutionRequest
        from .ai_execution_service import AIExecutionService

        # Extract request data
        logger.info("[ENDPOINT] Creating AI execution request")
        ai_request = AIExecutionRequest(
            objective=request.objective,
            current_url=request.current_url,
            dom_snapshot=request.dom_snapshot,
            screenshot_base64=request.screenshot_base64,
            page_text=request.page_text,
            include_visual_context=request.include_visual_context,
            max_attempts=request.max_attempts,
            timeout=request.timeout,
            cost_limit=request.cost_limit,
            lock_success_path=request.lock_success_path,
        )

        logger.info(
            f"[ENDPOINT] AI objective execution requested (single-shot mode): {ai_request.objective}"
        )

        if not settings.ANTHROPIC_API_KEY:
            logger.error("[ENDPOINT] No ANTHROPIC_API_KEY configured")
            raise HTTPException(
                status_code=500,
                detail="AI service not configured. Please set ANTHROPIC_API_KEY.",
            )

        try:
            logger.info("[ENDPOINT] Initializing AI execution service")
            service = AIExecutionService()
            logger.info("[ENDPOINT] Starting AI execution")
            response = await service.execute_objective(ai_request)

            logger.info(
                f"[ENDPOINT] AI execution completed: {len(response.actions)} actions generated"
            )

            # Convert response to dict format expected by runner
            result = ExecuteObjectiveResponse(
                success=response.success,
                actions=[
                    {
                        "verb": action.verb,
                        "args": action.args,
                        "reasoning": action.reasoning,
                        "confidence": action.confidence,
                    }
                    for action in response.actions
                ],
                thinking_process=response.thinking_process,
                substeps=[
                    {
                        "id": substep.id,
                        "type": substep.type,
                        "content": substep.content,
                        "status": substep.status,
                        "timestamp": substep.timestamp,
                    }
                    for substep in response.substeps
                ],
                total_cost=response.total_cost,
                error=response.error,
            )

            logger.info("[ENDPOINT] Returning response from single-shot mode")
            return result

        except Exception as e:
            logger.error(f"[ENDPOINT] AI execution failed: {str(e)}", exc_info=True)
            raise HTTPException(
                status_code=500, detail=f"AI execution failed: {str(e)}"
            ) from e
    except Exception as e:
        import traceback

        logger.error(f"[ENDPOINT] execute_objective failed: {str(e)}")
        logger.error(traceback.format_exc())
        raise HTTPException(
            status_code=500, detail=f"AI execution failed: {str(e)}"
        ) from e
    finally:
        logger.info("[ENDPOINT] execute_objective finished")


@router.post("/execute-step", response_model=None)
async def execute_step_streaming(
    request: ExecuteStepRequest,
    # user_data: SessionResponse = Depends(get_current_user),
) -> Any:
    """
    Execute AI step with SSE streaming support for real-time updates.

    Supports both AI mode (generates steps dynamically) and compiled mode (uses cached steps).
    """
    from fastapi.responses import StreamingResponse

    from .ai_execution_service import AIExecutionService

    step_id = request.get("step_id", "")
    prompt = request.get("prompt", "")
    mode = request.get("mode", "ai")
    run_context = request.get("run_context", {})

    if not step_id or not prompt:
        raise HTTPException(status_code=400, detail="step_id and prompt are required")

    service = AIExecutionService()

    async def event_generator() -> AsyncGenerator[str, None]:
        """Generate SSE events."""
        async for event in service.execute_step_streaming(
            step_id=step_id, prompt=prompt, mode=mode, run_context=run_context
        ):
            # Format as SSE
            event_type = event.get("event", "message")
            event_data = json.dumps(event.get("data", {}))
            yield f"event: {event_type}\ndata: {event_data}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",  # Disable Nginx buffering
        },
    )


@router.post("/convert-ai-step", response_model=ConvertAIStepResponse)
async def convert_ai_step_to_regular_steps(
    request: ConvertAIStepRequest,
    user_data: SessionResponse = Depends(get_current_user),
) -> ConvertAIStepResponse:
    """
    Convert an AI_NL step to regular test steps.

    This endpoint:
    1. Takes an AI_NL step with cached substeps
    2. Converts each substep to a proper test step
    3. Returns the converted steps to replace the AI_NL step
    """
    step_data = request.step
    getattr(request, "stepIndex", 0)

    if not step_data:
        raise HTTPException(status_code=400, detail="Step data is required")

    # Validate it's an AI_NL step with cached substeps
    if step_data.get("type") != "AI_NL":
        raise HTTPException(status_code=400, detail="Step must be of type AI_NL")

    cached_substeps = step_data.get("payload", {}).get("cachedSubsteps", [])
    if not cached_substeps:
        raise HTTPException(
            status_code=400, detail="Step must have cached substeps to convert"
        )

    converted_steps = []

    for idx, substep in enumerate(cached_substeps):
        verb = substep.get("verb", "").upper()
        args = substep.get("args", {})
        reasoning = substep.get("reasoning", "")

        # Map AI verbs to step types
        step_type_mapping = {
            "NAVIGATE": "NAVIGATE",
            "GOTO": "NAVIGATE",
            "CLICK": "CLICK",
            "TYPE": "TYPE",
            "SELECT": "SELECT",
            "WAIT": "WAIT",
            "ASSERT": "AI_ASSERTION",
            "CHECK_ELEMENT": "ELEMENT_CHECK",
            "HOVER": "HOVER",
            "SCROLL": "SCROLL",
            "RELOAD": "RELOAD",
            "COPY": "COPY",
            "PASTE": "PASTE",
        }

        step_type = step_type_mapping.get(verb)
        if not step_type:
            logger.warning(f"Unknown verb {verb}, skipping conversion")
            continue

        # Build step payload based on type
        step_payload = {
            "id": f"{step_data['payload']['id']}-{idx}",
            "schema": "1.0.0",
            "title": reasoning or f"{verb} action",
            "creationMode": "ai_converted",
        }

        # Map args to step fields based on type
        if step_type == "NAVIGATE":
            step_payload["url"] = args.get("url", args.get("targetDescription", ""))

        elif step_type == "CLICK":
            # Use cache selector if available, otherwise use targetDescription
            if "cache" in args and args["cache"].get("selector"):
                step_payload["targetDescription"] = args["cache"]["selector"]
                step_payload["targetType"] = "css"
            else:
                step_payload["targetDescription"] = args.get("targetDescription", "")
                step_payload["targetType"] = "description"

        elif step_type == "TYPE":
            # Use cache selector if available, otherwise use targetDescription
            if "cache" in args and args["cache"].get("selector"):
                step_payload["targetDescription"] = args["cache"]["selector"]
            else:
                step_payload["targetDescription"] = args.get("targetDescription", "")
            step_payload["value"] = args.get("value", args.get("text", ""))

        elif step_type == "SELECT":
            # Use cache selector if available, otherwise use targetDescription
            if "cache" in args and args["cache"].get("selector"):
                step_payload["targetDescription"] = args["cache"]["selector"]
            else:
                step_payload["targetDescription"] = args.get("targetDescription", "")
            step_payload["selectionMethod"] = args.get("selectionMethod", "text")
            step_payload["optionText"] = args.get("optionText", "")
            step_payload["optionValue"] = args.get("optionValue", "")
            step_payload["optionIndex"] = args.get("optionIndex", 0)

        elif step_type == "AI_ASSERTION":
            step_payload["assertion"] = args.get(
                "assertion", args.get("targetDescription", "")
            )

        elif step_type == "ELEMENT_CHECK":
            # Use cache selector if available, otherwise use targetDescription
            if "cache" in args and args["cache"].get("selector"):
                step_payload["targetDescription"] = args["cache"]["selector"]
            else:
                step_payload["targetDescription"] = args.get("targetDescription", "")
            step_payload["assertionType"] = args.get("assertionType", "EXISTS")
            step_payload["expectedValue"] = args.get("expectedValue", "")

        elif step_type == "WAIT":
            step_payload["duration"] = args.get("duration", 1000)

        elif step_type == "SCROLL":
            # Use cache selector if available, otherwise use targetDescription
            if "cache" in args and args["cache"].get("selector"):
                step_payload["targetDescription"] = args["cache"]["selector"]
            else:
                step_payload["targetDescription"] = args.get(
                    "targetDescription", "body"
                )
            step_payload["direction"] = args.get("direction", "down")
            step_payload["amount"] = str(args.get("amount", 300))

        elif step_type == "HOVER":
            # Use cache selector if available, otherwise use targetDescription
            if "cache" in args and args["cache"].get("selector"):
                step_payload["targetDescription"] = args["cache"]["selector"]
            else:
                step_payload["targetDescription"] = args.get("targetDescription", "")
            step_payload["duration"] = str(args.get("duration", 0))

        # Add all other args as-is for completeness
        for key, value in args.items():
            if key not in step_payload and key != "targetDescription":
                step_payload[key] = value

        # Preserve cache if it exists in args
        if "cache" in args:
            step_payload["cache"] = args["cache"]

        converted_step = {"type": step_type, "payload": step_payload}

        converted_steps.append(converted_step)

    # Log the conversion
    logger.info(
        "Converted AI_NL step to regular steps",
        original_step_id=step_data.get("payload", {}).get("id"),
        original_objective=step_data.get("payload", {}).get("objective"),
        converted_count=len(converted_steps),
        step_types=[s["type"] for s in converted_steps],
    )

    return ConvertAIStepResponse(
        success=True,
        convertedSteps=converted_steps,
        originalStepId=step_data.get("payload", {}).get("id"),
        message=f"Successfully converted to {len(converted_steps)} regular steps",
    )


# ────────────────────────────────────────────────
# NEW helpers – must appear before locate_element
# ────────────────────────────────────────────────


def _ensure_select_element(element: Any, soup: BeautifulSoup) -> Any:
    """
    Given a BeautifulSoup `element`, return the nearest <select> element.

    1. If the current element **is** a <select>, return it.
    2. Otherwise walk up the ancestors until a <select> is found.
    3. As a last resort, return the first <select> in the document.
    """
    if element and element.name == "select":
        return element

    # Walk up the tree
    current = element
    while current:
        if getattr(current, "name", None) == "select":
            return current
        current = getattr(current, "parent", None)

    # Fallback – any select in the page
    return soup.find("select")


def _basic_selector_for_select(el: Any) -> str:
    """
    Build a simple, stable selector for a <select> element.
    Preference order: id  »  name  »  plain tag.
    """
    if not el:
        return "select"
    if el.get("id"):
        return f"select#{el['id']}"
    if el.get("name"):
        return f"select[name='{el['name']}']"
    return "select"


# ────────────────────────────────────────────────
