"""AI Execution service for natural language test steps."""

import json
import uuid
from datetime import datetime
from typing import Any, AsyncGenerator, Dict, List, Optional

import structlog
from anthropic import AsyncAnthropic
from sqlalchemy.orm import Session

from ...agents.ai_engine import AIEngine, AIExecutionContext
from ...core.config import settings
from ...db.redis import redis_client
from .ai_execution_schemas import (
    AIExecutionAction,
    AIExecutionRequest,
    AIExecutionResponse,
    AISubstep,
)

logger = structlog.get_logger(__name__)


class AIExecutionService:
    """Service for executing AI natural language objectives."""

    def __init__(self) -> None:
        """Initialize the AI execution service."""
        self.anthropic_client = AsyncAnthropic(api_key=settings.ANTHROPIC_API_KEY)

    async def execute_objective(
        self, request: AIExecutionRequest
    ) -> AIExecutionResponse:
        """
        Execute a natural language objective and return actions.

        This is called by the runner when executing an AI_NL step.
        """
        logger.info(f"Executing AI objective: {request.objective}")

        # Create AI engine instance
        logger.debug("Creating AI engine instance")
        engine = AIEngine(self.anthropic_client)

        # Prepare context
        # Convert dom_snapshot to dict if it's a string
        dom_snapshot = request.dom_snapshot
        if isinstance(dom_snapshot, str) and dom_snapshot:
            try:
                import json

                dom_snapshot = json.loads(dom_snapshot)
            except Exception:
                # If it's not JSON, keep it as is
                pass

        logger.debug("AI engine context", current_url=request.current_url)
        context = AIExecutionContext(
            url=request.current_url,
            screenshot_base64=request.screenshot_base64
            if request.include_visual_context
            else None,
            dom_snapshot=dom_snapshot,
            page_text=request.page_text,
        )

        try:
            logger.debug("Executing objective")
            # Execute objective
            actions, thinking_log, total_cost = await engine.execute_objective(
                objective=request.objective,
                context=context,
                max_steps=request.max_attempts,
                cost_limit=request.cost_limit,
            )

            # Convert to response format
            response_actions = []
            logger.debug("AI engine actions", action_count=len(actions))
            for idx, action in enumerate(actions):
                # Log each action for debugging
                logger.info(
                    f"AI Execution Service: Converting action {idx}",
                    verb=action.verb,
                    args_keys=list(action.args.keys()) if action.args else [],
                    has_targetDescription="targetDescription" in (action.args or {}),
                    targetDescription=action.args.get("targetDescription")
                    if action.args
                    else None,
                )

                response_actions.append(
                    AIExecutionAction(
                        verb=action.verb,
                        args=action.args,
                        reasoning=action.reasoning,
                        confidence=action.confidence,
                    )
                )

            # Generate substeps for UI display
            substeps = self._generate_substeps(thinking_log, actions)

            # Determine success based on thinking log
            success = self._determine_success(thinking_log)

            return AIExecutionResponse(
                success=success,
                actions=response_actions,
                thinking_process=thinking_log,
                substeps=substeps,
                total_cost=total_cost,
                error=None if success else "Failed to complete objective",
            )

        except Exception as e:
            logger.error(f"AI execution failed: {e}")
            return AIExecutionResponse(
                success=False,
                actions=[],
                thinking_process=[f"Error: {str(e)}"],
                substeps=[
                    AISubstep(
                        id=str(uuid.uuid4()),
                        type="result",
                        content=f"Failed: {str(e)}",
                        status="failed",
                        timestamp=datetime.utcnow().timestamp(),
                    )
                ],
                total_cost=0.0,
                error=str(e),
            )

    def _generate_substeps(
        self, thinking_log: List[str], actions: List[Any]
    ) -> List[AISubstep]:
        """Generate substeps from thinking log and actions for UI display."""
        substeps = []

        # Extract the actual AI thinking from the logs
        ai_thinking_content = None

        for log_entry in thinking_log:
            # Parse timestamp from log entry
            if "] " in log_entry:
                timestamp_str, content = log_entry.split("] ", 1)
                # Extract timestamp
                try:
                    # Remove the [ from timestamp
                    timestamp_str = timestamp_str.strip("[")
                    timestamp = datetime.fromisoformat(timestamp_str).timestamp()
                except Exception:
                    timestamp = datetime.utcnow().timestamp()
            else:
                content = log_entry
                timestamp = datetime.utcnow().timestamp()

            # Skip redundant log entries
            if content in [
                "Analyzing page and objective...",
                "Current URL:",
                "Parameters:",
            ]:
                continue
            if content.startswith("Starting objective:") or content.startswith(
                "Current URL:"
            ):
                continue

            # Extract content from <thinking> tags
            import re

            thinking_match = re.search(
                r"<thinking>\s*([\s\S]*?)\s*</thinking>", content
            )
            if thinking_match:
                ai_thinking_content = thinking_match.group(1).strip()
                # Add the thinking as a collapsible substep
                substep = AISubstep(
                    id=str(uuid.uuid4()),
                    type="thinking",
                    content=ai_thinking_content,
                    status="completed",
                    timestamp=timestamp,
                )
                substeps.append(substep)
                continue

            # Handle "AI:" prefixed content - usually contains thinking tags
            if content.startswith("AI:"):
                # Skip - this usually contains the <thinking> tags we already extracted
                continue

            # Handle tool usage entries
            if "Using tool:" in content:
                # Extract tool name and parameters
                tool_match = re.match(
                    r"Using tool:\s*(\w+)(?:\s*with input:\s*(.*))?", content
                )
                if tool_match:
                    tool_name = tool_match.group(1)
                    tool_input = tool_match.group(2) or ""

                    # Map tool to action verb
                    tool_map = {
                        "click": "CLICK",
                        "type": "TYPE",
                        "verify_content": "PAGE_CHECK",
                        "complete_objective": "COMPLETE",
                        "find_element": "FIND",
                        "navigate": "NAVIGATE",
                        "analyze_page": "ANALYZE",
                    }
                    verb = tool_map.get(tool_name.lower(), tool_name.upper())

                    # Create a cleaner action description
                    action_desc = f"{verb}"
                    if tool_input:
                        try:
                            params = json.loads(tool_input) if tool_input else {}
                            if "description" in params:
                                action_desc += f": {params['description']}"
                            elif "text" in params:
                                action_desc += f": \"{params['text']}\""
                            elif "content" in params:
                                action_desc += f": {params['content']}"
                        except Exception:
                            pass

                    substep = AISubstep(
                        id=str(uuid.uuid4()),
                        type="action",
                        content=action_desc,
                        status="completed",
                        timestamp=timestamp,
                        metadata={"action": verb},
                    )
                    substeps.append(substep)
                    continue

            # Handle action entries
            if "Action:" in content:
                # Extract just the action description
                action_match = re.match(r"Action:\s*([A-Z_]+)\s*-\s*(.*)", content)
                if action_match:
                    verb = action_match.group(1)
                    desc = action_match.group(2)

                    substep = AISubstep(
                        id=str(uuid.uuid4()),
                        type="action",
                        content=f"{verb}: {desc}",
                        status="completed",
                        timestamp=timestamp,
                        metadata={"action": verb},
                    )
                    substeps.append(substep)
                    continue

            # Handle completion/result entries
            if (
                "Objective completed" in content
                or "completed successfully" in content.lower()
            ):
                substep = AISubstep(
                    id=str(uuid.uuid4()),
                    type="result",
                    content="Objective completed successfully",
                    status="completed",
                    timestamp=timestamp,
                )
                substeps.append(substep)
                continue

            # Handle errors
            if "Error during" in content or "Failed" in content:
                substep = AISubstep(
                    id=str(uuid.uuid4()),
                    type="result",
                    content=content,
                    status="failed",
                    timestamp=timestamp,
                )
                substeps.append(substep)
                continue

        return substeps

    def _determine_success(self, thinking_log: List[str]) -> bool:
        """Determine if the objective was successfully completed based on thinking log."""
        # Look for completion indicators in the thinking log
        for entry in thinking_log:
            if "completed successfully" in entry.lower():
                return True
            elif "objective failed" in entry.lower() or "impossible" in entry.lower():
                return False

        # If no clear indicator, assume success if actions were taken
        return any("Action:" in entry for entry in thinking_log)

    def _generate_cache_key(self, step_id: str, mode: str) -> str:
        """Generate cache key for AI step execution."""
        return f"ai_step_cache:{step_id}:{mode}"

    async def get_cached_execution(
        self, step_id: str, mode: str = "ai"
    ) -> Optional[Dict[str, Any]]:
        """Get cached AI step execution if available."""
        cache_key = self._generate_cache_key(step_id, mode)
        cached_data = await redis_client.get(cache_key)

        if cached_data:
            try:
                return json.loads(cached_data)  # type: ignore[no-any-return]
            except json.JSONDecodeError:
                logger.error(f"Failed to decode cached data for {cache_key}")
                return None
        return None

    async def cache_execution(
        self,
        step_id: str,
        mode: str,
        actions: List[AIExecutionAction],
        metadata: Dict[str, Any],
        ttl: int = 86400 * 7,  # 7 days default
    ) -> None:
        """Cache successful AI step execution."""
        cache_key = self._generate_cache_key(step_id, mode)
        cache_data = {
            "actions": [
                {
                    "verb": action.verb,
                    "args": action.args,
                    "reasoning": action.reasoning,
                    "confidence": action.confidence,
                }
                for action in actions
            ],
            "metadata": metadata,
            "cached_at": datetime.utcnow().isoformat(),
        }

        await redis_client.setex(cache_key, ttl, json.dumps(cache_data))
        logger.info(f"Cached AI execution for {step_id}")

    async def execute_step_streaming(
        self,
        step_id: str,
        prompt: str,
        mode: str,
        run_context: Dict[str, Any],
        db: Optional[Session] = None,
    ) -> AsyncGenerator[Dict[str, Any], None]:
        """
        Execute AI step with SSE streaming support.

        Yields events:
        - planning: AI is thinking
        - substep: A substep has been generated
        - metrics: Execution metrics
        - done: Execution complete
        """
        # Check cache first if in compiled mode
        if mode == "compiled":
            cached = await self.get_cached_execution(step_id, mode)
            if cached:
                # Yield cached substeps
                for idx, action in enumerate(cached["actions"]):
                    yield {"event": "substep", "data": {"index": idx, "step": action}}

                # Yield metrics
                yield {"event": "metrics", "data": cached["metadata"]}

                # Done
                yield {
                    "event": "done",
                    "data": {"cached_substeps": cached["actions"], "from_cache": True},
                }
                return

        # Execute with AI
        # yield {
        #     "event": "planning",
        #     "data": {"message": "Analyzing page and planning actions..."},
        # }

        # Prepare request
        ai_request = AIExecutionRequest(
            objective=prompt,
            current_url=run_context.get("current_url", ""),
            dom_snapshot=run_context.get("dom_snapshot", ""),
            screenshot_base64=run_context.get("screenshot_base64"),
            page_text=run_context.get("page_text", ""),
            include_visual_context=run_context.get("include_visual_context", True),
            max_attempts=5,
            timeout=30000,
            cost_limit=0.1,
            lock_success_path=False,
        )

        start_time = datetime.utcnow()

        try:
            # Execute objective
            response = await self.execute_objective(ai_request)

            # Stream substeps
            for idx, action in enumerate(response.actions):
                yield {
                    "event": "substep",
                    "data": {
                        "index": idx,
                        "step": {
                            "verb": action.verb,
                            "args": action.args,
                            "reasoning": action.reasoning,
                            "confidence": action.confidence,
                        },
                    },
                }

            # Calculate metrics
            duration_ms = int((datetime.utcnow() - start_time).total_seconds() * 1000)

            metadata = {
                "llm_cost_cents": response.total_cost * 100,  # Convert to cents
                "duration_ms": duration_ms,
                "tokens_prompt": 0,  # TODO: Get from AI engine
                "tokens_completion": 0,  # TODO: Get from AI engine
                "success": response.success,
            }

            # Yield metrics
            yield {"event": "metrics", "data": metadata}

            # Cache if successful
            if response.success:
                await self.cache_execution(step_id, "ai", response.actions, metadata)

            # Done
            yield {
                "event": "done",
                "data": {
                    "cached_substeps": [
                        {
                            "verb": action.verb,
                            "args": action.args,
                            "reasoning": action.reasoning,
                            "confidence": action.confidence,
                        }
                        for action in response.actions
                    ],
                    "from_cache": False,
                },
            }

        except Exception as e:
            logger.error(f"AI step execution failed: {e}")
            yield {"event": "error", "data": {"error": str(e)}}
