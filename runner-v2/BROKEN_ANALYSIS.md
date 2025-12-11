# Runner-v2 Broken Functionality Analysis

## Critical Issues

### 1. **DOM Settle Function Completely Disabled** 🚨
**Location**: `/runner-v2/core/domSettle.ts`
**Problem**: The entire DOM settling logic is commented out and replaced with a simple 500ms sleep
**Impact**:
- Race conditions in all 13 handlers that use it
- Tests will be flaky and unreliable
- Dynamic content won't be properly waited for
- Animations and AJAX requests won't complete before next action

**Fix Required**:
```typescript
// Restore the original implementation that includes:
// - MutationObserver for DOM changes
// - Animation monitoring
// - Network activity tracking
// - Configurable timeouts
```

### 2. **EventThrottler Implementation Broken**
**Location**: `/runner-v2/record/eventThrottler.ts`
**Problems**:
- Missing `isThrottled()` method that tests expect
- Implementation doesn't match test expectations (no leading execution)
- 10 test failures in eventThrottler.test.ts

**Fix Required**:
- Add `isThrottled()` method to track throttle state
- Modify implementation to execute immediately on first call (leading: true)
- Update tests or implementation to match expected behavior

### 3. **ACT_NL Handler Interface Mismatch**
**Location**: `/runner-v2/handlers/ACT_NL.ts`
**Problem**: Handler passes different options than tests expect
- Tests expect: `{ includeScreenshot, criteria }`
- Handler provides: `{ requireInteractive, requireVisible, contextKeywords }`
- 12 test failures

**Fix Required**:
- Either update tests to match new interface
- Or update handler to match test expectations
- Ensure consistency across the codebase

## Major Missing Features

### 1. **LLM/AI Integration Not Implemented**
**Affected Files**:
- `AI_ASSERTION.ts` - No LLM client for assertions
- `STORE.ts` - AI extraction method not working
- `WAIT.ts` - AI-based waiting not implemented
- `ACT_NL.ts` - Vision support incomplete

**Fix Required**:
- Implement LLM client in RunnerContext
- Add proper AI service integration
- Or remove AI features from spec until ready

### 2. **Missing Critical Handlers**
**Not Implemented**:
- `FLEXIBLE_SELECT` - For custom dropdowns (critical for modern UIs)
- `STEP_MODULE` - For test reusability
- `NL_AGENT_VERDICT` - For natural language testing

**Fix Required**:
- Implement FLEXIBLE_SELECT as priority (many sites use custom dropdowns)
- Add STEP_MODULE for test modularity
- Implement or remove NL_AGENT_VERDICT from spec

## Configuration & Error Handling Issues

### 1. **No Global Error Handlers**
**Problem**: Unhandled errors crash the runner silently
**Fix Required**:
```typescript
// Add to start.ts:
process.on('unhandledRejection', handler);
process.on('uncaughtException', handler);
```

### 2. **Missing Environment Variable Validation**
**Problem**: Runner fails silently when env vars missing
**Fix Required**:
- Create `.env.example` with all required variables
- Add startup validation for critical env vars
- Provide helpful error messages

### 3. **WebSocket Connection Issues**
**Problem**: No retry logic or graceful degradation
**Fix Required**:
- Add connection retry with exponential backoff
- Implement connection health monitoring
- Better error messages for connection failures

## Test Suite Issues

### 1. **Failing Tests** (26 total failures)
- EventThrottler: 10 failures
- ACT_NL: 12 failures
- Observer Integration: 4 failures

**Fix Required**:
- Update tests to match current implementation
- Or fix implementation to match test expectations
- Ensure all tests pass before deployment

### 2. **Logger Context Issues**
**Problem**: Tests fail with "Cannot read properties of undefined"
**Fix Required**:
- Ensure logger is properly initialized in test contexts
- Add null checks for logger usage

## Variable System Issues

### 1. **Format Inconsistency**
**Problem**: Some handlers expect `{{VAR}}` others use `${VAR}`
**Fix Required**:
- Standardize on `{{VAR}}` format everywhere
- Update all handlers to use consistent format

### 2. **Incomplete Variable Support**
**Problem**: Many handlers only interpolate selectors, not values
**Fix Required**:
- Add `ctx.interpolateString()` to all text fields
- Ensure consistent variable support across all handlers

## Priority Fixes (In Order)

1. **Restore DOM Settle Function** - Critical for reliability
2. **Fix EventThrottler** - Needed for recording functionality
3. **Fix ACT_NL Interface** - Breaking test automation
4. **Add Global Error Handlers** - Improve debugging
5. **Implement FLEXIBLE_SELECT** - Critical for modern web apps
6. **Standardize Variable Format** - Consistency issues
7. **Add Environment Validation** - Prevent silent failures
8. **Fix Failing Tests** - Ensure quality
9. **Implement LLM Integration** - Or remove from spec
10. **Add WebSocket Retry Logic** - Improve reliability

## Estimated Impact

Without these fixes:
- **Test Reliability**: ~30-40% failure rate due to race conditions
- **Browser Compatibility**: Limited to simple, static sites
- **Debugging**: Very difficult without proper error handling
- **User Experience**: Frustrating due to inconsistent behavior

With fixes implemented:
- **Test Reliability**: >95% success rate
- **Browser Compatibility**: Works with modern dynamic web apps
- **Debugging**: Clear error messages and logging
- **User Experience**: Smooth and predictable
