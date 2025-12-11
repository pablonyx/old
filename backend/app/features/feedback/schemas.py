from typing import List, Literal, Optional

from pydantic import BaseModel


class FeedbackContext(BaseModel):
    url: str
    user_agent: str
    viewport: str
    timestamp: str


class ConsoleError(BaseModel):
    message: str
    timestamp: str


class FeedbackCreate(BaseModel):
    message: str
    type: Literal["bug", "feedback"]
    screenshot: Optional[str] = None
    context: FeedbackContext
    console_errors: List[ConsoleError] = []


class FeedbackResponse(BaseModel):
    success: bool
    message: str = "Feedback submitted successfully"
