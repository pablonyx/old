"""Minimal Natural Language executor for swarm tests - no UI streaming needed."""

import asyncio
from typing import Any, Dict, List, Optional

import structlog
import websockets
from websockets.exceptions import WebSocketException

from backend.app.agents.schemas import AgentMode
from backend.app.agents.test_generator import TestGeneratorAgent
from backend.app.tasks.nl_executor_wrapper import RunnerV2WebSocketWrapper

logger = structlog.get_logger(__name__)


class SwarmNLExecutor:
    """Minimal NL executor for swarm tests - no UI streaming needed."""

    async def execute(
        self,
        description: str,
        ws_url: str = "",
        runner_ws: Any = None,
        base_url: str = "",
        persona_context: str = "",
        authenticated_context: Optional[Dict[str, Any]] = None,
        variables: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Execute natural language description and return results.

        Args:
            description: Natural language test description
            ws_url: WebSocket URL for runner connection (optional if runner_ws provided)
            runner_ws: Pre-connected runner WebSocket proxy (optional)
            base_url: Base URL for the test
            persona_context: Additional context based on persona type
            authenticated_context: Auth context if auth module was executed
            variables: Variables to pass to the test generator agent

        Returns:
            Dict with execution results including success, summary, steps, and errors
        """
        logger.info(
            "Starting NL execution for swarm",
            ws_url=ws_url if ws_url else "using proxy",
            base_url=base_url,
            has_persona_context=bool(persona_context),
            has_auth=bool(authenticated_context),
        )

        ws = None
        close_ws = False  # Track if we need to close the WebSocket
        try:
            # Use provided runner_ws or connect to new one
            if runner_ws:
                # Use the provided WebSocket proxy
                logger.info("Using provided runner WebSocket proxy")
            else:
                # Connect to runner with timeout
                ws = await asyncio.wait_for(
                    websockets.connect(ws_url),
                    timeout=30,  # 30 second timeout
                )
                runner_ws = RunnerV2WebSocketWrapper(ws)
                close_ws = True  # We opened it, we should close it

            # Create a simple mock UI WebSocket that just collects messages
            ui_messages: List[Dict[str, Any]] = []

            class MockUIWS:
                async def send_json(self, data: Dict[str, Any]) -> None:
                    ui_messages.append(data)

            # Create agent with persona-enhanced description
            full_description = description
            if persona_context:
                full_description += f"\n\n{persona_context}"

            agent = TestGeneratorAgent(
                job_id=f"swarm-nl-{asyncio.get_event_loop().time()}",
                goal=full_description,
                base_url=base_url,
                runner_ws=runner_ws,
                ui_ws=MockUIWS(),
                mode=AgentMode.NL_EXECUTION,
                authenticated_context=authenticated_context,
                variables=variables or {},
            )

            # Run the agent with timeout
            result = await asyncio.wait_for(
                agent.run(),
                timeout=300,  # 5 minute timeout for execution
            )

            # Extract key information from collected messages
            steps_executed = 0
            errors: List[Dict[str, Any]] = []
            current_url = base_url or "unknown"

            # Count actual navigation/interaction steps from ui_messages
            for msg in ui_messages:
                event_type = msg.get("event") or msg.get("type")

                if event_type == "tool_call":
                    tool = msg.get("data", {}).get("tool", "")
                    # Count exploration actions as steps (except info gathering)
                    if tool.startswith("exploration.") and tool not in [
                        "exploration.get_page_info",
                        "exploration.screenshot",
                        "exploration.get_page_text",
                        "exploration.get_clickable_elements",
                        "exploration.find_elements",
                    ]:
                        steps_executed += 1

                elif event_type == "tool_result":
                    tool_data = msg.get("data", {})
                    if not tool_data.get("success", True):
                        errors.append(
                            {
                                "step": steps_executed,
                                "error": tool_data.get("error", "Unknown error"),
                                "timestamp": asyncio.get_event_loop().time(),
                            }
                        )
                    # Try to extract current URL from page info results
                    if tool_data.get("page_info", {}).get("url"):
                        current_url = tool_data["page_info"]["url"]

            # Get summary from agent if available
            summary = "Natural language execution completed"
            if hasattr(agent, "nl_execution_result") and agent.nl_execution_result:
                nl_result = agent.nl_execution_result
                summary = nl_result.get("summary", summary)
                # Override success if nl_execution_result has it
                if "success" in nl_result:
                    result.success = nl_result["success"]

            logger.info(
                "NL execution completed",
                success=result.success,
                steps_executed=steps_executed,
                error_count=len(errors),
                final_url=current_url,
            )

            return {
                "success": result.success,
                "summary": summary,
                "steps_executed": steps_executed,
                "errors": errors,
                "final_url": current_url,
            }

        except asyncio.TimeoutError:
            logger.error("NL execution timed out")
            return {
                "success": False,
                "summary": "Execution timed out",
                "steps_executed": 0,
                "errors": [
                    {
                        "step": 0,
                        "error": "Execution timed out",
                        "timestamp": asyncio.get_event_loop().time(),
                    }
                ],
                "final_url": "unknown",
            }
        except WebSocketException as e:
            logger.error(f"WebSocket error during NL execution: {e}")
            return {
                "success": False,
                "summary": f"WebSocket error: {str(e)}",
                "steps_executed": 0,
                "errors": [
                    {
                        "step": 0,
                        "error": f"WebSocket error: {str(e)}",
                        "timestamp": asyncio.get_event_loop().time(),
                    }
                ],
                "final_url": "unknown",
            }
        except Exception as e:
            logger.error(f"Unexpected error during NL execution: {e}", exc_info=True)
            return {
                "success": False,
                "summary": f"Execution failed: {str(e)}",
                "steps_executed": 0,
                "errors": [
                    {
                        "step": 0,
                        "error": str(e),
                        "timestamp": asyncio.get_event_loop().time(),
                    }
                ],
                "final_url": "unknown",
            }
        finally:
            if ws and close_ws:
                await ws.close()
