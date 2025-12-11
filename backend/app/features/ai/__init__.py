"""
AI feature - provides AI-powered element location and assertions for web testing.
"""

from .schemas import (
    AIAssertionRequest,
    AIAssertionResponse,
    AssertRequest,
    AssertResponse,
    Hint,
    LocateRequest,
    LocateResponse,
)
from .service import (
    _assert_multimodal,
    _assert_text_based,
    _clean_html,
    ai_element_selector,
    cache_key,
    # call_claude_for_selector,
    # call_openai_for_selector,
    extract_bounding_box,
    find_element_by_coordinates_with_ai,
    generate_element_descriptor,
)

__all__ = [
    # Schemas
    "Hint",
    "LocateRequest",
    "LocateResponse",
    "AssertRequest",
    "AssertResponse",
    "AIAssertionRequest",
    "AIAssertionResponse",
    # Services
    "cache_key",
    "extract_bounding_box",
    "find_element_by_coordinates_with_ai",
    "_clean_html",
    # "call_openai_for_selector",
    # "call_claude_for_selector",
    "ai_element_selector",
    "generate_element_descriptor",
    "_assert_text_based",
    "_assert_multimodal",
]
