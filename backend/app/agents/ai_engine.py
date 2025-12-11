"""Base AI Engine for shared AI logic without human interaction."""

import json
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple, Union

import structlog
from anthropic import AsyncAnthropic
from pydantic import BaseModel

from backend.app.agents.types import (
    AIActionArgs,
    ElementInfo,
)

logger = structlog.get_logger(__name__)


class AIAction(BaseModel):
    """Represents an action the AI wants to take."""

    verb: str
    args: AIActionArgs
    reasoning: str
    confidence: float = 0.9


class AIExecutionContext(BaseModel):
    """Context provided to the AI for execution."""

    url: str
    screenshot_base64: Optional[str] = None
    dom_snapshot: Optional[Union[str, Dict[str, Any]]] = None
    page_text: Optional[str] = None
    available_elements: Optional[List[ElementInfo]] = None


class AIEngine:
    """Core AI logic for browser automation without human interaction."""

    def __init__(self, anthropic_client: AsyncAnthropic):
        self.client = anthropic_client
        self.thinking_log: List[str] = []
        self.total_cost: float = 0.0
        self.actions_taken: List[AIAction] = []

    def _log_thinking(self, thought: str) -> None:
        """Log AI thinking process."""
        self.thinking_log.append(f"[{datetime.utcnow().isoformat()}] {thought}")
        logger.info(f"AI thinking: {thought}")

    def _get_system_prompt(self) -> str:
        """Get the system prompt for the AI."""
        return """You are an AI test automation assistant. Given an objective, analyze the current page and determine the actions needed to accomplish it.

You have access to the following tools to interact with the browser:
- analyze_page: Get detailed information about the current page
- find_element: Find elements by description
- click: Click on an element
- type: Type text into an input field
- navigate: Navigate to a URL
- wait: Wait for a specific duration or condition
- verify_content: Check if specific content exists on the page
- reload_page: Reload/refresh the current page

Important guidelines:
1. Think step by step about how to achieve the objective
2. Be specific about which elements to interact with
3. Verify success after taking actions
4. If you can't find an element, try different descriptions
5. Maximum 10 actions per objective
6. Always verify you've completed the objective before finishing
7. When using the 'type' tool, ALWAYS describe the target as an "input field", "textarea", "textbox", or similar to ensure proper element selection. Never just say "chat" or "message" - always include "input field" or "textarea" in your description.

CRITICAL RULES FOR MULTI-STEP OBJECTIVES:
1. Parse EVERY word in the objective carefully
2. If the objective says "do X and then Y" or "do X, then Y", you MUST complete BOTH X and Y
3. Common multi-step patterns:
   - "Send a message and reload" = TYPE message + CLICK send button + RELOAD page (3 actions)
   - "Send a message, then reload" = TYPE message + CLICK send button + RELOAD page (3 actions)
4. Typing text alone does NOT complete a "send" action - you need to click send or press Enter
5. "Reload" means refreshing/reloading the page - this requires a separate action

BEFORE using complete_objective:
- Count how many distinct actions were in the objective
- Count how many actions you've taken
- If actions taken < required actions, DO NOT call complete_objective yet

When you complete the objective or determine it's impossible, use the complete_objective tool."""

    def _make_tool(
        self, name: str, description: str, parameters: Dict[str, Any]
    ) -> Dict[str, Any]:
        """Create a tool definition for the AI."""
        return {
            "name": name,
            "description": description,
            "input_schema": {
                "type": "object",
                "properties": parameters,
                "required": list(parameters.keys()),
            },
        }

    def _create_tools(self) -> List[Dict[str, Any]]:
        """Create tool definitions for browser automation."""
        return [
            self._make_tool(
                "analyze_page",
                "Get detailed information about the current page including title, URL, and key elements",
                {},
            ),
            self._make_tool(
                "find_element",
                "Find elements on the page by description",
                {
                    "description": {
                        "type": "string",
                        "description": "Natural language description of the element to find",
                    },
                    "multiple": {
                        "type": "boolean",
                        "description": "Whether to find multiple matching elements",
                        "default": False,
                    },
                },
            ),
            self._make_tool(
                "click",
                "Click on an element",
                {
                    "element_description": {
                        "type": "string",
                        "description": "Description of the element to click",
                    },
                    "reasoning": {
                        "type": "string",
                        "description": "Why you're clicking this element",
                    },
                },
            ),
            self._make_tool(
                "type",
                "Type text into an input field (must be an actual input, textarea, or select element)",
                {
                    "element_description": {
                        "type": "string",
                        "description": "Description of the input field - MUST include words like 'input', 'field', 'textbox', or 'textarea' to ensure proper element selection",
                    },
                    "text": {"type": "string", "description": "Text to type"},
                    "clear_first": {
                        "type": "boolean",
                        "description": "Whether to clear existing text first",
                        "default": True,
                    },
                    "press_enter": {
                        "type": "boolean",
                        "description": "Whether to press Enter after typing (useful for submitting forms or sending messages)",
                        "default": False,
                    },
                    "reasoning": {
                        "type": "string",
                        "description": "Why you're typing this text",
                    },
                },
            ),
            self._make_tool(
                "navigate",
                "Navigate to a URL",
                {
                    "url": {"type": "string", "description": "The URL to navigate to"},
                    "reasoning": {
                        "type": "string",
                        "description": "Why you're navigating to this URL",
                    },
                },
            ),
            self._make_tool(
                "wait",
                "Wait for a specific duration",
                {
                    "duration_ms": {
                        "type": "number",
                        "description": "Duration to wait in milliseconds",
                    },
                    "reasoning": {
                        "type": "string",
                        "description": "Why you need to wait",
                    },
                },
            ),
            self._make_tool(
                "verify_content",
                "Check if specific content exists on the page",
                {
                    "content": {"type": "string", "description": "Content to look for"},
                    "should_exist": {
                        "type": "boolean",
                        "description": "Whether the content should exist",
                        "default": True,
                    },
                },
            ),
            self._make_tool(
                "reload_page",
                "Reload/refresh the current page",
                {
                    "reasoning": {
                        "type": "string",
                        "description": "Why you're reloading the page",
                    },
                },
            ),
            self._make_tool(
                "complete_objective",
                "Indicate that the objective is complete or impossible - ONLY use this after completing ALL required actions in the objective",
                {
                    "success": {
                        "type": "boolean",
                        "description": "Whether the objective was successfully completed",
                    },
                    "reasoning": {
                        "type": "string",
                        "description": "Explanation of the outcome",
                    },
                },
            ),
        ]

    def _map_tool_to_verb(self, tool_name: str) -> str:
        """Map AI tool names to runner verb names."""
        mapping = {
            "click": "CLICK",
            "type": "TYPE",
            "wait": "WAIT",
            "navigate": "NAVIGATE",
            "find_element": "FIND_ELEMENTS",
            "verify_content": "PAGE_CHECK",
        }
        return mapping.get(tool_name, tool_name.upper())

    def _process_tool_call(
        self, tool_name: str, tool_input: Dict[str, Any], context: AIExecutionContext
    ) -> Optional[AIAction]:
        """Process a tool call and return an action if applicable."""
        # self._log_thinking(f"Using tool: {tool_name} with input: {tool_input}")

        if tool_name == "analyze_page":
            # This is just for AI understanding, no action needed
            return None

        elif tool_name == "find_element":
            # This is for discovery, might return element info but no action
            return None

        elif tool_name == "click":
            return AIAction(
                verb="CLICK",
                args={
                    "targetDescription": tool_input["element_description"],
                    "disableAiRecovery": False,
                },
                reasoning=tool_input.get("reasoning", ""),
                confidence=0.9,
            )

        elif tool_name == "type":
            # Ensure the description includes input-related keywords
            description = tool_input["element_description"]
            desc_lower = description.lower()
            input_keywords = ["input", "field", "textbox", "textarea", "box"]

            # If description doesn't include input keywords, enhance it
            if not any(keyword in desc_lower for keyword in input_keywords):
                description = f"{description} input field"
                # self._log_thinking(f"Enhanced type target description: {description}")

            action = AIAction(
                verb="TYPE",
                args={
                    "targetDescription": description,
                    "value": tool_input["text"],
                    "replaceContent": tool_input.get("clear_first", True),
                    "pressEnter": tool_input.get("press_enter", False),
                    "disableAiRecovery": False,
                },
                reasoning=tool_input.get("reasoning", ""),
                confidence=0.9,
            )

            # Log the action being created for debugging
            logger.info(
                "AI Engine: Created TYPE action",
                verb=action.verb,
                targetDescription=action.args.get("targetDescription"),
                value=action.args.get("value"),
                all_args=action.args,
                reasoning=action.reasoning,
            )

            return action

        elif tool_name == "navigate":
            return AIAction(
                verb="NAVIGATE",
                args={"url": tool_input["url"]},
                reasoning=tool_input.get("reasoning", ""),
                confidence=1.0,
            )

        elif tool_name == "wait":
            return AIAction(
                verb="WAIT",
                args={"duration": tool_input["duration_ms"]},
                reasoning=tool_input.get("reasoning", ""),
                confidence=1.0,
            )

        elif tool_name == "verify_content":
            return AIAction(
                verb="PAGE_CHECK",
                args={
                    "value": tool_input["content"],
                    "caseSensitive": False,
                    "searchVisibleOnly": True,
                },
                reasoning=f"Verifying content: {tool_input['content']}",
                confidence=0.95,
            )

        elif tool_name == "reload_page":
            return AIAction(
                verb="RELOAD",
                args={},
                reasoning=tool_input.get("reasoning", "Reloading the page"),
                confidence=1.0,
            )

        elif tool_name == "complete_objective":
            # This signals completion, no action needed
            # self._log_thinking(f"Objective completed: {tool_input}")
            return None

        return None

    def _estimate_cost(self, input_tokens: int, output_tokens: int) -> float:
        """Estimate cost for Claude API call."""
        # Claude 3 Opus pricing (adjust as needed)
        input_cost_per_1k = 0.015
        output_cost_per_1k = 0.075

        cost = (input_tokens / 1000 * input_cost_per_1k) + (
            output_tokens / 1000 * output_cost_per_1k
        )
        return cost

    async def execute_objective(
        self,
        objective: str,
        context: AIExecutionContext,
        max_steps: int = 10,
        cost_limit: float = 0.10,
    ) -> Tuple[List[AIAction], List[str], float]:
        """
        Execute an objective and return actions, thinking log, and cost.

        Returns:
            Tuple of (actions, thinking_log, total_cost)
        """
        self.thinking_log = []
        self.actions_taken = []
        self.total_cost = 0.0

        # self._log_thinking(f"Starting objective: {objective}")
        # self._log_thinking(f"Current URL: {context.url}")

        messages = [
            {
                "role": "user",
                "content": f"""Current page context:
URL: {context.url}
{f"Page text preview: {context.page_text[:500]}..." if context.page_text else ""}

Objective: {objective}

IMPORTANT: Read the objective carefully and complete ALL parts of it. If the objective contains multiple actions (e.g., "Send a message and reload the page"), you MUST complete ALL actions before calling complete_objective.

Please analyze the page and complete this objective.""",
            }
        ]

        # Add screenshot if available
        if context.screenshot_base64:
            messages[0]["content"] = [  # type: ignore
                {"type": "text", "text": messages[0]["content"]},
                {
                    "type": "image",
                    "source": {
                        "type": "base64",
                        "media_type": "image/png",
                        "data": context.screenshot_base64,
                    },
                },
            ]

        objective_complete = False
        step_count = 0

        for _ in range(max_steps):
            if objective_complete:
                break

            if self.total_cost >= cost_limit:
                # self._log_thinking(f"Cost limit reached: ${self.total_cost:.4f}")
                break

            step_count += 1
            try:
                # Make AI call
                response = await self.client.messages.create(
                    model="claude-sonnet-4-20250514",
                    messages=messages,  # type: ignore
                    tools=self._create_tools(),  # type: ignore
                    system=self._get_system_prompt(),
                    max_tokens=1000,
                )

                # Estimate and track cost
                # Note: This is an approximation, actual token counts may vary
                input_tokens = len(json.dumps(messages)) // 4  # Rough estimate
                # Convert response content to serializable format for token counting
                serializable_content = []
                for block in response.content:
                    if hasattr(block, "text"):
                        serializable_content.append(
                            {"type": "text", "text": block.text}
                        )
                    elif hasattr(block, "name") and hasattr(block, "input"):
                        serializable_content.append(
                            {
                                "type": "tool_use",
                                "id": getattr(
                                    block, "id", None
                                ),  # Include the tool use ID
                                "name": block.name,
                                "input": block.input,
                            }
                        )
                output_tokens = len(json.dumps(serializable_content)) // 4
                step_cost = self._estimate_cost(input_tokens, output_tokens)
                self.total_cost += step_cost

                # Log the serializable content for debugging
                logger.debug(
                    "AI response content blocks",
                    blocks=[
                        {
                            "type": block.get("type")
                            if isinstance(block, dict)
                            else getattr(block, "type", "unknown"),
                            "has_id": "id" in block
                            if isinstance(block, dict)
                            else hasattr(block, "id"),
                            "has_name": "name" in block
                            if isinstance(block, dict)
                            else hasattr(block, "name"),
                        }
                        for block in (
                            serializable_content
                            if isinstance(serializable_content, list)
                            else []
                        )
                    ],
                )

                # Process response - convert to serializable format
                messages.append({"role": "assistant", "content": serializable_content})  # type: ignore

                for content_block in response.content:
                    if content_block.type == "text":
                        self._log_thinking(content_block.text)

                    elif content_block.type == "tool_use" and hasattr(
                        content_block, "input"
                    ):
                        tool_name = content_block.name
                        tool_input = content_block.input

                        # Process tool call
                        action = self._process_tool_call(tool_name, tool_input, context)  # type: ignore
                        if action:
                            self.actions_taken.append(action)
                            # self._log_thinking(
                            #     f"Action: {action.verb} - {action.reasoning}"
                            # )

                        # Check if objective is complete
                        if tool_name == "complete_objective":
                            objective_complete = True
                            tool_input.get("success", False)  # type: ignore
                            # self._log_thinking(f"Objective {'completed successfully' if success else 'failed'}: {tool_input.get('reasoning', '')}")  # type: ignore

                        # Simulate tool response (in real implementation, this would come from runner)
                        # Ensure we have the tool_use_id
                        if not hasattr(content_block, "id"):
                            logger.error(
                                "Tool use block missing ID",
                                tool_name=tool_name,
                                block_type=type(content_block).__name__,
                            )
                            # Generate a fallback ID if needed
                            tool_use_id = f"tool_{step_count}_{tool_name}"
                        else:
                            tool_use_id = content_block.id

                        tool_response = {
                            "type": "tool_result",
                            "tool_use_id": tool_use_id,
                            "content": "Tool executed successfully",
                        }
                        messages.append({"role": "user", "content": [tool_response]})  # type: ignore

            except Exception as e:
                self._log_thinking(f"Error during AI execution: {str(e)}")
                logger.error(
                    f"AI execution error: {e}",
                    exc_info=True,
                    step_count=step_count,
                    total_cost=self.total_cost,
                    messages_count=len(messages),
                    last_message_role=messages[-1]["role"] if messages else None,
                )
                # If it's a validation error, log the messages for debugging
                if "Field required" in str(e) or "invalid_request_error" in str(e):
                    logger.debug(
                        "Messages causing validation error",
                        messages_preview=[
                            {
                                "role": msg["role"],
                                "content_type": type(msg.get("content")).__name__,
                                "content_length": len(str(msg.get("content", ""))),
                            }
                            for msg in messages[-3:]
                        ],  # Last 3 messages
                    )
                break

        if not objective_complete and step_count >= max_steps:
            self._log_thinking(
                f"Maximum steps ({max_steps}) reached without completing objective"
            )

        return self.actions_taken, self.thinking_log, self.total_cost

    def get_thinking_log(self) -> List[str]:
        """Get the thinking log."""
        return self.thinking_log

    def get_total_cost(self) -> float:
        """Get the total cost of AI calls."""
        return self.total_cost

    def get_actions(self) -> List[AIAction]:
        """Get the actions taken."""
        return self.actions_taken
