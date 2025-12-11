"""Schemas for AI execution feature."""

from typing import List, Optional, Dict, Any, Union
from pydantic import BaseModel, Field
from datetime import datetime


class AIExecutionRequest(BaseModel):
    """Request schema for AI natural language execution."""
    objective: str = Field(..., description="Natural language objective to execute")
    current_url: str = Field(..., description="Current page URL")
    dom_snapshot: Union[str, Dict[str, Any]] = Field(default="", description="DOM HTML snapshot")
    screenshot_base64: Optional[str] = Field(None, description="Base64 encoded screenshot")
    page_text: str = Field(default="", description="Extracted page text")
    include_visual_context: bool = Field(True, description="Include screenshot in AI context")
    max_attempts: int = Field(5, description="Maximum attempts to achieve objective")
    timeout: int = Field(30000, description="Timeout in milliseconds")
    cost_limit: float = Field(0.1, description="Maximum cost limit for AI calls")
    lock_success_path: bool = Field(False, description="Lock successful action path for reuse")


class AIExecutionAction(BaseModel):
    """Individual action to be executed."""
    verb: str = Field(..., description="Action verb (CLICK, TYPE, etc)")
    args: Dict[str, Any] = Field(default_factory=dict, description="Action arguments")
    reasoning: Optional[str] = Field(None, description="AI reasoning for this action")
    confidence: float = Field(1.0, description="Confidence score 0-1")


class AISubstep(BaseModel):
    """Substep for UI display during execution."""
    id: str
    type: str  # thinking, action, analyzing, result
    content: str
    status: str  # pending, running, completed, failed
    timestamp: float


class AIExecutionResponse(BaseModel):
    """Response schema for AI execution."""
    success: bool = Field(..., description="Whether objective was achieved")
    actions: List[AIExecutionAction] = Field(default_factory=list, description="Actions to execute")
    thinking_process: List[str] = Field(default_factory=list, description="AI thinking log")
    substeps: List[AISubstep] = Field(default_factory=list, description="UI substeps")
    total_cost: float = Field(0.0, description="Total cost of AI calls")
    error: Optional[str] = Field(None, description="Error message if failed")
