# Runner v2 Architecture

## Overview

Runner v2 is a complete rewrite of the Keystone test execution engine, designed with modern software architecture principles. It provides a clean, type-safe, and observable system for browser automation.

## Design Principles

### 1. Protocol-First Design
- Clean separation between orchestration (backend) and execution (runner)
- No Playwright dependencies leak into the protocol layer
- Well-defined command/response patterns with Zod validation

### 2. Type Safety Throughout
- Full TypeScript with strict mode enabled
- Runtime validation using Zod schemas
- Minimal `any` usage (target: <5 instances)

### 3. Cache-Aware Architecture
- Element selectors cached to avoid redundant AI calls
- Redis-backed when available, in-memory fallback
- Negative caching for not-found elements (30s TTL)
- Validation mechanism ensures cached selectors remain valid

### 4. Observable Execution
- Real-time frame streaming at 4fps
- Structured logging with correlation IDs
- Network event capture
- Step-by-step execution history

### 5. LLM Integration
- Natural language element discovery
- Multimodal assertions with screenshots
- Support for multiple providers (OpenAI, Anthropic)

## System Components

### Core Layer

#### Protocol (`core/protocol.ts`)
Defines the communication contract:
```typescript
interface CommandPayload {
  id: string;
  verb: string;
  args: Record<string, unknown>;
}

interface RunResult {
  id: string;
  verb: string;
  status: "passed" | "failed" | "error" | "skipped";
  error?: string;
  cacheKey?: string;
  store?: Record<string, unknown>;
}
```

#### Context (`core/context.ts`)
Dependency injection container providing:
- Page instance
- Element cache
- Step repository
- LLM client
- Logger
- Helper methods (interpolation, element location, DOM settling)

#### Browser Driver (`core/browserDriver.ts`)
Manages Playwright lifecycle:
- Browser launch with configurable options
- Context and page creation
- Frame streaming (browser-specific optimizations)
- Screenshot capture
- Auto-injection of recorder script in STUDIO_MODE

#### Element Cache (`core/elementCache.ts`)
Performance optimization layer:
- TTL-based caching (5 minutes default)
- Negative caching for not-found results
- Validation with DOM element checks
- Redis persistence when available

#### Step Repository (`core/stepRepo.ts`)
Execution history storage:
- Command/result pairs with timestamps
- Redis-backed persistence
- Query capabilities (by verb, status, time range)
- JSON export for debugging

#### Dispatcher (`core/dispatcher.ts`)
Dynamic handler loading:
- Scans handlers directory
- Filters TypeScript definitions
- Creates handler registry
- Routes commands to handlers

### Handler System

All handlers follow a consistent pattern:

```typescript
export const verb = "MY_VERB";

export async function execute(
  cmd: CommandPayload,
  ctx: RunnerContext
): Promise<RunResult> {
  const args = cmd.args as MyVerbArgs;

  try {
    // 1. Validate arguments
    // 2. Locate elements (if needed)
    // 3. Execute action
    // 4. Wait for DOM to settle
    // 5. Return result with caching
  } catch (error) {
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: error.message
    };
  }
}
```

### WebSocket Server

Dual-channel architecture for separation of concerns:

#### Control Channel (`/control`)
- Command execution
- Screenshot requests
- Step dumping
- Recording control

#### Observe Channel (`/observe`)
- Frame streaming (4fps default)
- Console logs
- Network events
- Performance metrics

#### Protocol Extensions
- Heartbeat mechanism (PING/PONG every 25s)
- Idle detection for ELB compatibility
- Message batching for performance

### Recording System

Browser interaction recording for test creation:

#### Browser Script (`record/recorder.js`)
- Event capture (click, type, select, etc.)
- Smart event merging
- Selector generation
- Visual feedback

#### Event Processing
- Debounced typing events
- Click+type sequence merging
- Meaningful step title generation

## Data Flow

### Command Execution Flow
```
Backend → WebSocket → Dispatcher → Handler → Context → Playwright
   ↓                                              ↓
   ←──────────── Result ←──────────────────────────
```

### Caching Flow
```
Handler → ElementCache → Redis/Memory
   ↓          ↓
   ↓      Validate()
   ↓          ↓
   └──── Use Cached Selector
```

### Frame Streaming Flow
```
Browser → Screenshot → Base64 → WebSocket → Client
  ↑                                           ↓
  └────── 250ms interval (4fps) ──────────────┘
```

## Handler Categories

### Navigation & Basic Interaction
- `GOTO` - Navigate to URL with optional authentication
- `CLICK` - Click elements with retry logic
- `TYPE` - Type text with clear-first option
- `SELECT` - Select dropdown options (value/text/index)

### Waiting & Synchronization
- `WAIT` - Time/element/condition waiting
- `WAIT_FOR_URL` - URL change detection
- `waitDomSettle()` - Helper for DOM mutation settling

### Assertions & Checks
- `ELEMENT_CHECK` - Property validation
- `PAGE_CHECK` - Page-level assertions
- `AI_ASSERTION` - LLM-powered multimodal checks
- `JS_ASSERT` - Custom JavaScript validation

### Data Operations
- `STORE` - Variable extraction (JS/AI)
- `COPY` - Element text copying
- `PASTE` - Clipboard pasting
- `COPY_TO_CLIPBOARD` - System clipboard access

### Advanced Features
- `ACT_NL` - Natural language actions
- `observe` - AI element discovery
- `EMAIL_*` - Email testing suite
- `FILE_UPLOAD` - File upload handling

## Performance Optimizations

### Caching Strategy
1. **Positive Cache**: Valid selectors cached for 5 minutes
2. **Negative Cache**: Not-found results cached for 30 seconds
3. **Validation**: DOM checks ensure cache validity
4. **Eviction**: TTL-based with Redis expiry

### Frame Streaming
- Chrome: 4fps with 80% JPEG quality
- Firefox/Safari: 250ms interval, 60% quality, 5s timeout
- Adaptive based on network conditions

### Resource Management
- Connection pooling for Redis
- Playwright context reuse
- Efficient selector strategies

## Testing Strategy

### Unit Tests
- Handler logic isolation
- Mock context injection
- Cache behavior verification

### Integration Tests
- WebSocket protocol compliance
- End-to-end command execution
- Recording functionality

### Coverage Requirements
- Line coverage: 80%+
- Function coverage: 80%+
- Critical paths: 100%

## Security Considerations

### Input Validation
- Zod schemas for all inputs
- Selector sanitization
- URL validation

### Isolation
- Separate browser contexts
- No shared state between tests
- Clean teardown

### Secrets Management
- Environment variable injection
- No hardcoded credentials
- Secure interpolation

## Deployment

### Docker Container
- Multi-stage build
- Minimal runtime image
- Pre-compiled TypeScript
- Health check endpoint

### Environment Variables
- `REDIS_URL` - Cache persistence
- `OPENAI_API_KEY` - AI features
- `STUDIO_MODE` - Recorder injection
- `PW_BROWSER` - Browser selection

### Monitoring
- Structured JSON logging
- Performance metrics
- Error tracking
- WebSocket connection monitoring

## Future Enhancements

### Planned Features
1. CDPSession for better Chrome integration
2. HAR file recording
3. Network request mocking
4. Parallel test execution
5. Visual regression testing

### Architecture Evolution
1. gRPC alternative to WebSocket
2. Distributed caching
3. Multi-region support
4. Plugin system for custom handlers
