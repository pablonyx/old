from typing import List, Optional

from pydantic import BaseModel


class TestFileExport(BaseModel):
    """Model for exported test file data."""

    test_name: str
    code: str
    file_name: str


class TestExportResponse(BaseModel):
    """Response model for test export endpoint."""

    test_name: str
    code: str
    file_name: str


class SuiteExportResponse(BaseModel):
    """Response model for suite export endpoint."""

    suite_name: str
    suite_description: Optional[str] = None
    test_files: List[TestFileExport]
    test_count: int
    base_url: Optional[str] = None
