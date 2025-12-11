# Migration Guide: Runner v1 to v2

This guide helps you migrate from the legacy Runner v1 to the new Runner v2 architecture.

## Overview of Changes

Runner v2 is a complete rewrite with fundamental architectural improvements:

| Feature | v1 | v2 |
|---------|----|----|
| Language | JavaScript | TypeScript |
| Protocol | Untyped JSON | Typed with Zod schemas |
| Architecture | Monolithic | Modular handlers |
| Element Discovery | Basic selectors | AI-powered with caching |
| State Management | Global variables | Context injection |
| Caching | None | Redis-backed |
| Observability | Limited | Real-time streaming |
| Testing | Minimal | 80%+ coverage |

## Breaking Changes

### 1. Command Structure

**v1 Format:**
```javascript
{
  cmd: "click",
  selector: "#button",
  // Mixed arguments
}
```

**v2 Format:**
```typescript
{
  id: "cmd-123",
  verb: "CLICK",
  args: {
    selector: "#button"
  },
  meta: {
    userVisibleTitle: "Click submit button"
  }
}
```

### 2. WebSocket Protocol

**v1:** Single WebSocket endpoint with mixed messages

**v2:** Dual-channel design:
- `/control` - Command execution
- `/observe` - Event streaming

### 3. Handler Definition

**v1 Handler:**
```javascript
// handlers/click.js
module.exports = async function(cmd, ctx) {
  await ctx.page.click(cmd.selector);
  return { success: true };
};
```

**v2 Handler:**
```typescript
// handlers/CLICK.ts
import type { VerbHandler, CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export class ClickHandler implements VerbHandler {
  readonly verb = "CLICK";

  async execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
    const { selector } = cmd.args;

    try {
      await ctx.page.click(selector);
      return {
        id: cmd.id,
        verb: this.verb,
        status: "passed"
      };
    } catch (error) {
      return {
        id: cmd.id,
        verb: this.verb,
        status: "error",
        error: error.message
      };
    }
  }
}

export default new ClickHandler();
```

### 4. Element Selection

**v1:** Direct selector usage
```javascript
await ctx.page.click(selector);
```

**v2:** AI-powered with caching
```typescript
const elementSelector = await ctx.locateElement(description);
await ctx.page.click(elementSelector);
```

### 5. Variable Storage

**v1:** Global state object
```javascript
ctx.state[varName] = value;
```

**v2:** Structured storage in result
```typescript
return {
  id: cmd.id,
  verb: this.verb,
  status: "passed",
  store: {
    [varName]: value
  }
};
```

## Migration Steps

### Step 1: Update Docker Configuration

Update your Docker build to use v2:

```dockerfile
# Before
FROM runner:latest

# After
FROM runner:v2
```

Or use environment variable:
```python
os.environ['RUNNER_VERSION'] = 'v2'
```

### Step 2: Update Command Format

Transform your command payloads:

```python
# v1 format
command = {
    'cmd': 'click',
    'selector': '#submit'
}

# v2 format
command = {
    'id': f'cmd-{uuid.uuid4()}',
    'verb': 'CLICK',
    'args': {
        'selector': '#submit'
    }
}
```

### Step 3: Update WebSocket Client

```python
# v1 - Single connection
ws = websocket.WebSocket()
ws.connect("ws://runner:9222")

# v2 - Control channel
ws = websocket.WebSocket()
ws.connect("ws://runner:9222/control")

# Send command with proper format
ws.send(json.dumps({
    'type': 'execute',
    'payload': command
}))
```

### Step 4: Handle New Result Format

```python
# v1 result
if result['success']:
    print("Command succeeded")

# v2 result
if result['status'] == 'passed':
    print("Command succeeded")
else:
    print(f"Error: {result['error']}")
```

### Step 5: Migrate Custom Handlers

1. Convert to TypeScript
2. Implement VerbHandler interface
3. Use RunnerContext utilities
4. Return typed RunResult

## New Features to Leverage

### 1. Natural Language Actions

```typescript
{
  verb: "ACT_NL",
  args: {
    description: "click the blue submit button",
    useVision: true
  }
}
```

### 2. AI Assertions

```typescript
{
  verb: "AI_ASSERTION",
  args: {
    assertion: "The shopping cart shows 3 items",
    useScreenshot: true
  }
}
```

### 3. Element Caching

Elements are automatically cached for performance:
```typescript
// First call - AI discovery
await ctx.locateElement("login button"); // ~500ms

// Subsequent calls - cached
await ctx.locateElement("login button"); // ~5ms
```

### 4. Recording Mode

Start browser recording:
```json
{ "type": "startRecording" }
```

### 5. Redis Persistence

Configure Redis for distributed caching:
```bash
REDIS_URL=redis://localhost:6379 npm start
```

## Common Patterns

### Wait for Element

**v1:**
```javascript
await ctx.page.waitForSelector(selector);
```

**v2:**
```typescript
{
  verb: "WAIT",
  args: {
    selector: selector,
    state: "visible"
  }
}
```

### Extract Text

**v1:**
```javascript
const text = await ctx.page.$eval(selector, el => el.textContent);
ctx.state.myVar = text;
```

**v2:**
```typescript
{
  verb: "STORE",
  args: {
    variableName: "myVar",
    selector: selector,
    attribute: "textContent"
  }
}
```

### Conditional Logic

**v1:**
```javascript
if (await ctx.page.$(selector)) {
  // Element exists
}
```

**v2:**
```typescript
{
  verb: "ELEMENT_CHECK",
  args: {
    selector: selector,
    assertion: "exists"
  }
}
```

## Debugging

### Enable Debug Logging

```bash
DEBUG=runner:* npm start
```

### View Step History

```json
{ "type": "dumpStepsFormatted" }
```

### Monitor Events

Connect to observe channel:
```bash
wscat -c ws://localhost:9222/observe
```

## Rollback Plan

If you need to rollback to v1:

1. Set environment variable: `RUNNER_VERSION=v1`
2. Restart runner containers
3. Revert command format changes

Both versions can run in parallel for gradual migration.

## Getting Help

- Check handler implementations in `/handlers`
- Review test files for usage examples
- Enable debug logging for troubleshooting
- File issues on GitHub

## Checklist

- [ ] Updated Docker configuration
- [ ] Migrated command format
- [ ] Updated WebSocket clients
- [ ] Converted custom handlers
- [ ] Updated result handling
- [ ] Tested in staging environment
- [ ] Monitored performance metrics
- [ ] Documented custom changes
