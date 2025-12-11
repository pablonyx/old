"""Service layer for recording sessions."""

from datetime import datetime
from typing import Dict, Optional

from .schemas import RecordingSession


class RecordingSessionManager:
    """Manages recording sessions."""

    def __init__(self) -> None:
        self.sessions: Dict[str, RecordingSession] = {}

    async def create_session(self, studio_session_id: str) -> RecordingSession:
        """Create a new recording session."""
        session = RecordingSession(
            session_id=f"rec-{studio_session_id}", studio_session_id=studio_session_id
        )
        self.sessions[session.session_id] = session
        return session

    async def get_session(self, session_id: str) -> Optional[RecordingSession]:
        """Get an existing session."""
        return self.sessions.get(session_id)

    async def end_session(self, session_id: str) -> None:
        """End a recording session."""
        session = self.sessions.get(session_id)
        if session:
            session.ended_at = datetime.utcnow()
            # In production, you might want to persist this to a database
            # For now, we just keep it in memory
