"""Central registry to ensure all models are imported and registered with SQLAlchemy."""

# Import all models to ensure they're registered before any queries
# This prevents "failed to locate a name" errors for relationships

# Core models
from backend.app.features.ai_chat.models import ChatSession

# from backend.app.features.auth.models import AuthModule
from backend.app.features.files.models import FileLibrary, FileReference
from backend.app.features.github.models import GitHubRepoConfig
from backend.app.features.integrations.models import (
    EmailRecipient,
    GmailIntegration,
    LinearIntegration,
    SlackIntegration,
)
from backend.app.features.invites.models import Invite
from backend.app.features.organizations.models import Membership, Organization
from backend.app.features.runs.models import (
    Run,
    StepResult,
)
from backend.app.features.scenario_tables.models import (
    ScenarioTable,
    TestScenarioTableLink,
)

# Other feature models
from backend.app.features.suites.models import Schedule, Suite, SuiteRun

# Swarm models
from backend.app.features.swarm.models import BugEvidence, BugReport, SwarmJob

# Test-related models
from backend.app.features.tests.models import (
    BaseUrl,
    TestCase,
    TestVersion,
)

# New User QA models
from backend.app.features.user_qa_scout.models import ScoutRun, ScoutRunStatus
from backend.app.features.user_qa_swarm.models import (
    FlowRun,
    FlowRunStatus,
    PersonaType,
)
from backend.app.features.user_qa_synth.models import UserFlow
from backend.app.features.users.models import User

# This module should be imported early in the application lifecycle
__all__ = [
    "Organization",
    "Membership",
    "Invite",
    "User",
    "TestCase",
    "TestVersion",
    "StepResult",
    "Run",
    "BaseUrl",
    "Suite",
    "SuiteRun",
    "ScoutRun",
    "ScoutRunStatus",
    "UserFlow",
    "FlowRun",
    "FlowRunStatus",
    "PersonaType",
    "SwarmJob",
    "BugReport",
    "BugEvidence",
    "Schedule",
    # "AuthModule",
    "LinearIntegration",
    "GmailIntegration",
    "SlackIntegration",
    "EmailRecipient",
    "GitHubRepoConfig",
    "FileLibrary",
    "FileReference",
    "ScenarioTable",
    "TestScenarioTableLink",
    "ChatSession",
]
