# Debug Guide for Chat Correlation Issue

## What Was Fixed

The issue was that the `messageMap` was stored as React state, which caused a closure problem. When `processAgentMessage` was called for the tool_result, it was using an old version of the messageMap from its closure, which was empty.

**Solution**: Changed `messageMap` from state to a ref (`messageMapRef.current`) so it always has the latest value.

## How to Test

1. **Start the backend and frontend**:
   ```bash
   # Terminal 1
   make dev-backend

   # Terminal 2
   cd frontend && npm run dev
   ```

2. **Open the browser** to http://localhost:3002 and go to the Studio

3. **Start a chat** and ask to test a login page

4. **Watch the console logs** - you should now see:
   - `[useChat] Added message to map: <id> type: tool_call`
   - `[useChat] Tool result detected, looking for parent: <id>`
   - `[useChat] Found parent message: <id> adding child` ← This is the key!
   - `[ChatInterface] Rendering message: {...hasChildren: 1}` ← Shows child count

5. **Click on tool call messages** - they should expand to show detailed results

## What to Look For

### Success Indicators:
- Tool call messages show a chevron and count badge (e.g., `[▼ 2]`)
- Clicking expands to show tool results with specialized viewers
- Console shows successful parent-child correlation

### If Still Not Working:
1. **Check message structure** - In Network tab, look at WebSocket messages:
   - Tool calls should have `id` field
   - Tool results should have `parent_call_id` matching tool call's `id`

2. **Check for errors** in console - particularly around messageMapRef

3. **Verify the backend** is sending both message types with proper IDs

## Key Code Locations:

- **Backend**: `backend/app/agents/test_generator.py`
  - `_send_chat_message()` - sends messages with IDs
  - `_handle_exploration_tool()` - sends tool results with parent_call_id

- **Frontend**: `frontend/src/features/ai-chat/`
  - `hooks/useChat.ts` - correlation logic
  - `components/AgentMessage.tsx` - expandable UI
  - `components/ToolResultViewer.tsx` - result display
