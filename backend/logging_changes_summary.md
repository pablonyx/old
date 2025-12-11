# Comprehensive Logging Added to test_generator.py

## Summary of Changes

I've added comprehensive logging to help debug what context Claude is receiving in the AI chat agent. The logging reveals several key insights:

### 1. Logging Added

#### In `test_generator.py`:
- **System Prompt Logging**: Logs the exact system prompt being used (mode, length, and content preview)
- **Tool Definitions Logging**: Logs all tool names and the sanitized name mapping
- **Initial Message Logging**: Logs the initial message sent to Claude
- **Per-Iteration Logging**: Before each Claude API call, logs:
  - Iteration number and current state
  - Message count in conversation
  - Final steps count and exploration history count
  - Current URL
  - Preview of each message in the conversation
  - Tool types available (exploration vs test_step tools)
- **Response Logging**: Logs Claude's response structure (content blocks and types)
- **Tool Use Logging**: Detailed logging of each tool Claude uses
- **Reasoning Logging**: Logs Claude's text reasoning
- **Tool Results Logging**: Logs when tool results are added back to conversation

#### In `agent.py` (StudioChatAgent):
- Added logging to show that custom system prompt is being set
- Added logging in the Claude call to show what system prompt is actually being used

### 2. Architecture Issue Discovered

The logging revealed a critical architectural issue:

1. **TestGeneratorAgent** expects to use its own `run()` method which manages the Claude conversation
2. **StudioChatAgent** bypasses this and manages its own Claude conversation loop
3. The custom system prompt was being set as `self.agent.system_prompt` but TestGeneratorAgent doesn't have this attribute
4. TestGeneratorAgent's `run()` method uses a local `system_prompt` variable based on mode

### 3. Fix Implemented

1. Modified `TestGeneratorAgent.__init__` to accept an optional `system_prompt` parameter
2. Store it as `self.custom_system_prompt`
3. In the `run()` method, when mode is "studio_chat", use the custom system prompt if provided
4. Modified `StudioChatAgent` to pass the system prompt during initialization
5. Updated the Claude call in StudioChatAgent to use `self.agent.custom_system_prompt`

### 4. What the Logs Will Show

When you run the agent now, you'll see:
- The exact system prompt Claude is receiving
- Whether it's using the custom prompt or falling back to default
- The full conversation history at each iteration
- Which tools Claude is considering using
- Claude's reasoning process
- Any errors or issues in tool execution

This comprehensive logging will help identify why the agent might not be realizing it's already on a URL and can get page info.

### 5. Key Insights

The main issue appears to be that StudioChatAgent manages its own conversation loop instead of using TestGeneratorAgent's built-in conversation management. This creates a disconnect where:
- The agent's sophisticated prompt engineering in `run()` isn't used
- The iteration tracking and state management is bypassed
- The custom system prompt needs special handling

### 6. Next Steps

With this logging in place, you should be able to see:
1. If the custom system prompt is being used correctly
2. What context Claude has at each iteration
3. Why it might be asking to navigate when already on a page
4. The exact tool calls and responses

Run the agent and check the logs for lines starting with:
- `=== CLAUDE SYSTEM PROMPT ===`
- `=== CLAUDE TOOL DEFINITIONS ===`
- `=== CLAUDE API CALL - ITERATION X ===`
- `=== CLAUDE RESPONSE - ITERATION X ===`
- `=== STUDIO CHAT CLAUDE CALL ===`
