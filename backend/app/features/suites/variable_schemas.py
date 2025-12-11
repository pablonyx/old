from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class VariableType(str, Enum):
    """Variable data types"""

    STRING = "string"
    NUMBER = "number"
    BOOLEAN = "boolean"


class VariableConfig(BaseModel):
    """Configuration for a suite variable"""

    value: Any = Field(..., description="The variable value")
    type: VariableType = Field(VariableType.STRING, description="Variable type")
    description: Optional[str] = Field(None, description="Variable description")

    class Config:
        from_attributes = True


class VariableUsageLocation(BaseModel):
    """Where a variable is used in the suite"""

    test_id: int
    test_name: str
    step_index: int
    step_type: str
    field: Optional[str] = None
    action: str  # "set" or "use"


class SuiteVariablesResponse(BaseModel):
    """Response containing suite variables and their usage"""

    defined: Dict[str, VariableConfig] = Field(
        default_factory=dict,
        description="Variables defined at the suite level"
    )
    inherited: Dict[str, Any] = Field(
        default_factory=dict,
        description="Variables inherited from organization"
    )
    usage: Dict[str, List[VariableUsageLocation]] = Field(
        default_factory=dict,
        description="Where each variable is used"
    )


class CreateVariableRequest(BaseModel):
    """Request to create or update a suite variable"""

    name: str = Field(..., pattern="^[A-Z][A-Z0-9_]*$")
    config: VariableConfig
