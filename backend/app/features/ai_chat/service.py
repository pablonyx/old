"""Service layer for AI chat feature."""

import asyncio
import json
import uuid
from datetime import datetime
from typing import Any, AsyncGenerator, Dict, Optional

import redis.asyncio
import structlog
from sqlalchemy.orm import Session

from backend.app.features.ai_chat.models import ChatSession, ChatSessionStatus
from backend.app.features.ai_chat.schemas import StartChatRequest, StartChatResponse
from backend.app.redis_client import get_redis

logger = structlog.get_logger(__name__)


class ChatService:
    """Service for managing AI chat sessions."""

    # Class-level tracking of active agents
    _active_agents: Dict[str, asyncio.Task[None]] = {}

    def __init__(self, db: Session):
        self.db = db

    async def _get_redis_client(self) -> redis.asyncio.Redis:
        """Get async Redis client from connection pool."""
        client = await get_redis()
        return client  # type: ignore[no-any-return]

    async def start_chat_session(
        self, request: StartChatRequest, user_id: int, organization_id: int
    ) -> StartChatResponse:
        """Start a new chat session."""
        # Generate unique job ID
        job_id = f"chat-{uuid.uuid4().hex[:8]}"

        # Check if there's already an active agent for this studio session
        for existing_job_id, task in list(self._active_agents.items()):
            if not task.done():
                # Get the chat session to check studio_session_id
                existing_session = self.get_chat_session(existing_job_id)
                if (
                    existing_session
                    and existing_session.studio_session_id == request.studio_session_id
                ):
                    logger.warning(
                        f"Cancelling existing chat agent for studio session {request.studio_session_id}"
                    )
                    task.cancel()
                    del self._active_agents[existing_job_id]

        # Create database record
        chat_session = ChatSession(
            job_id=job_id,
            studio_session_id=request.studio_session_id,
            test_id=request.test_id,
            user_id=user_id,
            organization_id=organization_id,
            status=ChatSessionStatus.ACTIVE,
            created_at=datetime.utcnow(),
            conversation_history=[],
            steps_created=[],
            total_tokens_used=0,
            total_cost_usd=0,
        )
        self.db.add(chat_session)
        self.db.commit()

        # Start the agent in background
        logger.info(
            f"Starting chat agent for job {job_id}, studio session {request.studio_session_id}"
        )
        task = asyncio.create_task(
            self._run_agent(
                job_id=job_id,
                studio_session_id=request.studio_session_id,
                test_id=request.test_id,
                user_id=user_id,
                organization_id=organization_id,
                initial_message=request.initial_message,
            )
        )

        # Track the task
        self._active_agents[job_id] = task

        # Add error logging callback
        def log_task_exception(task: asyncio.Task[None]) -> None:
            try:
                if task.cancelled():
                    logger.info(f"Chat agent task cancelled for job {job_id}")
                elif task.exception():
                    logger.error(
                        f"Chat agent task failed: {task.exception()}",
                        exc_info=task.exception(),
                    )
            finally:
                # Clean up from active agents
                if job_id in self._active_agents:
                    del self._active_agents[job_id]

        task.add_done_callback(log_task_exception)

        # Return WebSocket URL
        # The actual route is /api/v1/ai-chat/ai/chat/ws/{job_id}
        # because the router has prefix="/ai-chat" and the WebSocket route is "/ai/chat/ws/{job_id}"
        # ws_url = f"/api/v1/ai-chat/ai/chat/ws/{job_id}"
        ws_url = f"/api/v1/ai/chat/ws/{job_id}"
        return StartChatResponse(job_id=job_id, ws_url=ws_url)

    async def _run_agent(
        self,
        job_id: str,
        studio_session_id: str,
        test_id: Optional[int],
        user_id: int,
        organization_id: int,
        initial_message: Optional[str],
    ) -> None:
        """Run the chat agent in background."""
        try:
            from backend.app.features.ai_chat.agent import StudioChatAgent

            agent = StudioChatAgent(
                job_id=job_id,
                studio_session_id=studio_session_id,
                test_id=test_id,
                user_id=user_id,
                organization_id=organization_id,
                redis_client=await self._get_redis_client(),
            )

            # If there's an initial message, send it after a short delay
            if initial_message:
                await asyncio.sleep(0.5)  # Give WebSocket time to connect
                await self.send_user_message(
                    job_id=job_id, message=initial_message, context={}
                )

            # Run the agent
            await agent.run()

        except Exception as e:
            logger.error(f"Agent failed: {e}", exc_info=True)
            # Update status in database
            try:
                chat_session = self.get_chat_session(job_id)
                if chat_session:
                    chat_session.status = ChatSessionStatus.FAILED
                    chat_session.completed_at = datetime.utcnow()
                    self.db.commit()
            except Exception:
                logger.exception("Failed to update chat session status")

            # Send error to UI
            redis_client = await self._get_redis_client()
            await redis_client.xadd(
                "ai:chat",
                {
                    "data": json.dumps(
                        {
                            "job_id": job_id,
                            "event": "agent_error",
                            "data": {"error": str(e)},
                            "ts": datetime.utcnow().isoformat(),
                        }
                    )
                },
            )

    def get_chat_session(self, job_id: str) -> Optional[ChatSession]:
        """Get chat session by job ID."""
        return self.db.query(ChatSession).filter_by(job_id=job_id).first()

    async def send_user_message(
        self, job_id: str, message: str, context: Optional[Dict[str, Any]] = None
    ) -> None:
        """Send a user message to the agent via Redis stream."""
        event = {
            "job_id": job_id,
            "event": "user_message",
            "origin": "ui",
            "payload": {"text": message, "context": context or {}},
            "ts": datetime.utcnow().isoformat(),
        }

        redis_client = await self._get_redis_client()
        await redis_client.xadd("ai:chat", {"data": json.dumps(event)})

        logger.info(f"User message sent for job {job_id}")

    async def stream_chat_events(
        self, job_id: str, last_id: str = "0"
    ) -> AsyncGenerator[Dict[str, Any], None]:
        """Stream chat events from Redis for a specific job."""
        stream_key = "ai:chat"
        redis_client = await self._get_redis_client()

        while True:
            try:
                # Read messages from stream
                messages = await redis_client.xread(
                    {stream_key: last_id}, block=1000  # 1 second timeout
                )

                if messages:
                    for _stream_name, stream_messages in messages:
                        for msg_id, data in stream_messages:
                            # Parse event
                            event_data = json.loads(data.get("data", "{}"))

                            # Filter by job ID
                            if event_data.get("job_id") == job_id:
                                yield event_data

                            # Update last ID
                            last_id = msg_id

                # Check if session is still active
                chat_session = self.get_chat_session(job_id)
                if chat_session and chat_session.status != ChatSessionStatus.ACTIVE:
                    # Send completion event
                    yield {
                        "event": "chat_complete",
                        "data": {
                            "status": chat_session.status,
                            "steps_created": len(chat_session.steps_created or []),
                        },
                    }
                    break

            except Exception as e:
                logger.error(f"Error streaming events: {e}")
                yield {"event": "error", "data": {"error": str(e)}}
                break

    async def stop_chat_session(self, job_id: str) -> None:
        """Stop a chat session."""
        # Send stop event
        redis_client = await self._get_redis_client()
        await redis_client.xadd(
            "ai:chat",
            {
                "data": json.dumps(
                    {
                        "job_id": job_id,
                        "event": "stop",
                        "ts": datetime.utcnow().isoformat(),
                    }
                )
            },
        )

        # Update database
        chat_session = self.get_chat_session(job_id)
        if chat_session and chat_session.status == ChatSessionStatus.ACTIVE:
            chat_session.status = ChatSessionStatus.CANCELLED
            chat_session.completed_at = datetime.utcnow()
            self.db.commit()
