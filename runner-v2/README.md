# Runner v2

A modern test execution engine built on Playwright with TypeScript, WebSocket control, and Claude AI integration for intelligent element selection.

## Key Features

- **AI-Powered Element Selection**: Uses Claude Sonnet for intelligent element matching when traditional selectors fail
- **AI-Powered Wait Conditions**: Intelligent waiting based on natural language conditions using Claude's vision and reasoning
- **Accessibility Tree Support**: Leverages browser accessibility APIs for better element discovery
- **Smart Caching**: Redis-backed element cache with positive/negative caching
- **WebSocket Control**: Real-time command execution and event streaming
- **Multi-Source Element Discovery**: Combines DOM queries, accessibility tree, and AI selection
- **Production-Ready Stealth Mode**: Bypass bot detection with Playwright Extra stealth plugin
- **Bot Protection Handling**: Automatic detection and handling of Cloudflare and Clerk challenges
- **Configurable Browser**: Custom user agents, headers, Chrome flags, and proxy support
- **Warm Runner Support**: Configuration isolation and automatic reset between test runs

## Environment Variables

```bash
# Required for AI element selection
ANTHROPIC_API_KEY=your-anthropic-api-key

# Optional
REDIS_URL=redis://localhost:6379
CONTROL_WS=ws://backend:8000/api/v1/ws/control/{session_id}
HEADLESS=false
DEBUG=true
VIEWPORT_WIDTH=1280
VIEWPORT_HEIGHT=720

# Stealth Mode (Anti-Detection)
STEALTH_ENABLED=true              # Enable stealth features (default: true)
UA_OVERRIDE="Mozilla/5.0..."      # Override with specific User-Agent
UA_POOL='["Mozilla/5.0..."]'     # JSON array of user agents
EXTRA_HEADERS='{"X-Header":"value"}' # Additional HTTP headers
CHROME_FLAGS='["--flag1"]'        # Extra Chrome launch flags
HUMAN_DELAY_MS=120                # Typing delay per character (ms)
RES_PROXY=http://user:pass@proxy:8080  # Residential proxy URL
PROXY_COUNTRY=US                  # Country code for proxy locale (US, UK, DE, FR, JP)
```

## How Element Selection Works

When the runner receives a command like "Click the Submit button", it follows this process:

1. **Cache Check**: First checks if we've previously located this element
2. **DOM Candidates**: Scans the page for interactive elements (buttons, links, inputs, etc.)
3. **Accessibility Tree**: Queries the browser's accessibility API for semantic information
4. **Scoring**: Each candidate is scored based on:
   - Text content match
   - Role/type match (e.g., "button" in description matches button elements)
   - Accessibility properties (aria-label, placeholder, etc.)
   - Visibility and enabled state
5. **AI Selection**: If no high-confidence match, Claude selects from top 10 candidates
6. **Caching**: Successful selections are cached for faster future lookups

## Example Usage

### Running with Docker Compose

```bash
# Set your Anthropic API key
export ANTHROPIC_API_KEY=sk-ant-api03-...

# Run the runner
docker-compose -f docker-compose.runner.yml up
```

### Standalone Mode

```bash
# Install dependencies
pnpm install

# Build
pnpm run build

# Set environment
export ANTHROPIC_API_KEY=sk-ant-api03-...

# Run
pnpm start
```

### Client Mode (connects to backend)

```bash
export CONTROL_WS=ws://localhost:8000/api/v1/ws/control/test-session
export ANTHROPIC_API_KEY=sk-ant-api03-...
pnpm start
```

## New Handler Implementations

### GET_PAGE_INFO
Returns comprehensive page information including:
- Title and URL
- All interactive elements (inputs, buttons, links)
- Form structure
- Viewport dimensions

### FIND_ELEMENTS
Searches for elements matching a pattern using:
- Text content
- Accessibility properties
- Element attributes
- Returns multiple matches with confidence scores

### GET_CLICKABLE_ELEMENTS
Identifies all clickable elements on the page:
- Links, buttons, inputs
- Elements with click handlers
- Elements with interactive roles

## Architecture Changes

1. **LLM Client** (`core/llmClient.ts`): Simplified interface for Claude integration
2. **Accessibility Scanner** (`observe/accessibleScan.ts`): Browser accessibility API integration
3. **Enhanced Observer** (`observe/observeHandler.ts`): Multi-source element discovery with scoring

## Development

```bash
# Run tests
pnpm test

# Type checking
pnpm typecheck

# Development mode with auto-restart
pnpm dev
```

## Performance Considerations

- Element discovery typically takes 50-200ms without AI
- AI selection adds ~500-1000ms when needed
- Caching reduces repeated selections to <10ms
- Accessibility tree scanning is fast (<50ms) on most pages

## Debugging

Enable debug logs to see element selection details:

```bash
export DEBUG=true
```

This will show:
- Cache hits/misses
- Candidate scoring details
- AI selection reasoning
- Performance timings

## Stealth Mode and Bot Protection

Runner v2 includes comprehensive stealth capabilities to bypass bot detection systems. See the [Stealth Configuration Guide](docs/stealth-configuration.md) for detailed information on:

- Configuring stealth mode options
- Handling Cloudflare challenges
- Dealing with Clerk CAPTCHA
- Testing stealth effectiveness
- Troubleshooting detection issues

Quick example:
```bash
# Run with full stealth mode
STEALTH_ENABLED=true \
UA_OVERRIDE="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" \
CHROME_FLAGS='["--disable-blink-features=AutomationControlled"]' \
npm start
```

## AI-Powered Wait Conditions

The WAIT step now supports AI-powered intelligent waiting using Claude's vision and reasoning capabilities. Instead of hardcoding wait times, you can describe what to wait for in natural language.

### How It Works

1. **Visual Analysis**: Takes screenshots and analyzes page content
2. **Context Awareness**: Considers recent test steps to understand what's happening
3. **Progressive Waiting**: Dynamically adjusts wait intervals based on observations
4. **Smart Timeouts**: Knows when to give up if conditions aren't being met

### Usage

```yaml
# Wait for content generation
- type: WAIT
  useAi: true
  condition: "Wait until the AI-generated summary appears in the results section"
  duration: 30000  # Maximum wait time in milliseconds

# Wait for file upload
- type: WAIT
  useAi: true
  condition: "Wait for the upload progress bar to complete and success message to appear"
  duration: 60000

# Wait for async search results
- type: WAIT
  useAi: true
  condition: "Wait until search results are loaded and at least 5 results are visible"
  duration: 20000

# Wait for animation completion
- type: WAIT
  useAi: true
  condition: "Wait for the accordion to expand and all content to be visible"
  duration: 5000
```

### AI Wait Features

- **Natural Language Conditions**: Describe what to wait for in plain English
- **Visual Understanding**: Uses screenshots to see loading spinners, progress bars, etc.
- **Smart Intervals**: Waits 1-5 seconds between checks based on page activity
- **Detailed Reasoning**: Logs what the AI observes and why it continues/stops waiting
- **Confidence Scores**: AI provides confidence levels for its decisions

### Requirements

- `ANTHROPIC_API_KEY` environment variable must be set
- Uses Claude Sonnet 4 model with tool calling
- Screenshots are automatically captured for visual analysis

### Example Test

```javascript
const waitCommand = {
  id: 'wait-1',
  verb: 'WAIT',
  args: {
    useAi: true,
    condition: 'Wait until the loading spinner disappears and results are shown',
    duration: 30000
  }
};

const result = await executeWait(waitCommand, ctx);
console.log('Wait completed:', result.store.finalReasoning);
console.log('Total time:', result.store.totalWaitTime, 'ms');
```
