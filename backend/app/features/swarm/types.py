"""Type definitions for swarm feature."""

from typing import Dict, List, Optional

from typing_extensions import TypedDict


class PageCatalogEntry(TypedDict):
    """Entry in the page catalog discovered by recon agent."""

    url: str
    summary: str
    title: Optional[str]
    description: Optional[str]


class AgentSpec(TypedDict):
    """Specification for an edge-case discovery agent."""

    name: str
    focus: str
    pages: List[str]
    techniques: List[str]
    testing_approach: str


class AgentStrategy(TypedDict):
    """Testing strategy for an agent."""

    name: str
    focus: str
    techniques: List[str]


class BugDiscovery(TypedDict):
    """Bug discovered by an agent."""

    agent_name: str
    url: str
    title: str
    description: str
    severity: str
    steps_to_reproduce: List[str]
    expected_behavior: str
    actual_behavior: str
    evidence: Optional[Dict[str, str]]
