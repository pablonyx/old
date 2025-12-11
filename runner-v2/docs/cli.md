# Runner v2 CLI Usage

## Overview

Runner v2 can be used as a command-line tool to execute test scripts written in YAML format. The `test-runner.mjs` script provides a simple interface to run tests against the Runner v2 WebSocket server.

## Prerequisites

1. Start the Runner v2 server:
```bash
pnpm start
# or for development
pnpm dev
```

2. Ensure the WebSocket server is running on port 9222 (default).

## Running Tests

### Basic Usage

```bash
./test-runner.mjs test-file.yaml
```

### With Custom WebSocket URL

```bash
WS_URL=ws://localhost:9223/control ./test-runner.mjs test-file.yaml
```

### With Environment Variables

```bash
BASE_URL=https://staging.example.com ./test-runner.mjs test-file.yaml
```

## Test File Format

Test files are written in YAML format with a list of steps:

```yaml
# login-test.yaml
- verb: GOTO
  args:
    url: "{{BASE_URL}}/login"

- verb: TYPE
  args:
    targetDescription: "Username input field"
    value: "testuser@example.com"
    clearFirst: true

- verb: TYPE
  args:
    targetDescription: "Password input field"
    value: "{{PASSWORD}}"

- verb: CLICK
  args:
    targetDescription: "Login button"
    waitForNavigation: true

- verb: WAIT
  args:
    for: "url"
    urlPattern: ".*/dashboard"
    timeout: 5000

- verb: STORE
  args:
    variableName: "USER_NAME"
    extractionMethod: "javascript"
    javascriptCode: "document.querySelector('.user-name').textContent"

- verb: AI_ASSERTION
  args:
    assertion: "The user {{USER_NAME}} is logged in and dashboard is visible"
```

## Available Verbs

### Navigation
- `GOTO` - Navigate to a URL
- `WAIT_FOR_URL` - Wait for URL to match pattern
- `OPEN_TAB` - Open a new browser tab

### Interaction
- `CLICK` - Click an element
- `TYPE` - Type text into an input
- `SELECT` - Select dropdown option
- `HOVER` - Hover over element
- `SCROLL` - Scroll page or element
- `PASTE` - Paste from clipboard
- `FILE_UPLOAD` - Upload files

### Data & Variables
- `STORE` - Extract and store data in variables
- `COPY` - Copy text from element
- `COPY_TO_CLIPBOARD` - Copy to system clipboard

### Assertions
- `ELEMENT_CHECK` - Check element properties
- `PAGE_CHECK` - Check page properties
- `AI_ASSERTION` - AI-powered assertions
- `JS_ASSERT` - JavaScript assertions

### Waiting
- `WAIT` - Wait for time/element/condition

### Advanced
- `ACT_NL` - Natural language actions
- `EMAIL_CREATE_INBOX` - Create temp email
- `WAIT_FOR_EMAIL` - Wait for email
- `EMAIL_EXTRACT` - Extract from email

## Variable System

### Using Variables

Variables can be used in any text field with `{{VARIABLE_NAME}}` syntax:

```yaml
- verb: TYPE
  args:
    selector: "#search"
    value: "Search for {{SEARCH_TERM}}"
```

### System Variables

- `{{BASE_URL}}` - Base URL for the test environment
- `{{CURRENT_URL}}` - Current page URL
- `{{ENV_NAME}}` - Environment name

### Setting Variables

Variables can be set via:
1. Environment variables when running the test
2. `STORE` verb to extract from page
3. Results from other steps (stored in `result.store`)

## Examples

### Login and Search
```yaml
# login-and-search.yaml
- verb: GOTO
  args:
    url: "{{BASE_URL}}"

- verb: ACT_NL
  args:
    instruction: "Login with username 'demo@example.com' and password 'demo123'"

- verb: WAIT_FOR_URL
  args:
    urlPattern: ".*/dashboard"

- verb: TYPE
  args:
    targetDescription: "Search box in the header"
    value: "{{SEARCH_QUERY}}"

- verb: CLICK
  args:
    targetDescription: "Search button"

- verb: AI_ASSERTION
  args:
    assertion: "Search results are displayed for '{{SEARCH_QUERY}}'"
```

### Multi-tab Testing
```yaml
# multi-tab.yaml
- verb: GOTO
  args:
    url: "https://example.com"
    targetTab: 0

- verb: OPEN_TAB
  args:
    url: "https://github.com"
    switchTo: true

- verb: TYPE
  args:
    selector: "input[name='q']"
    value: "playwright"
    targetTab: 1

- verb: CLICK
  args:
    targetDescription: "First search result"
    targetTab: 1
```

### Form Validation
```yaml
# form-validation.yaml
- verb: GOTO
  args:
    url: "{{BASE_URL}}/register"

- verb: TYPE
  args:
    targetDescription: "Email field"
    value: "invalid-email"

- verb: CLICK
  args:
    targetDescription: "Submit button"

- verb: ELEMENT_CHECK
  args:
    targetDescription: "Email error message"
    checks:
      visible: true
      text: "Please enter a valid email"

- verb: TYPE
  args:
    targetDescription: "Email field"
    value: "valid@example.com"
    clearFirst: true

- verb: ELEMENT_CHECK
  args:
    targetDescription: "Email error message"
    checks:
      visible: false
```

## Error Handling

The test runner will:
1. Display each step as it executes
2. Show detailed error messages if a step fails
3. Stop execution on the first failure
4. Display the total execution time

## Security

### Restricted Operations

For security, the following are blocked by default:
- Navigation to `file://` URLs
- Clicking on `file://` links

### Hostname Restrictions

Set `ALLOWED_HOSTNAMES` to restrict navigation:
```bash
ALLOWED_HOSTNAMES="example.com,*.example.com,github.com" ./test-runner.mjs test.yaml
```

## Performance Tuning

### Cache Settings
```bash
# Increase element cache size
ELEMENT_CACHE_MAX_KEYS=5000 ./test-runner.mjs test.yaml
```

### Frame Streaming
```bash
# Reduce frame rate for better performance
FRAME_FPS=2 ./test-runner.mjs test.yaml
```

### Browser Pool Mode
```bash
# Keep browser open across runs for faster startup
PERSIST_BROWSER=true ./test-runner.mjs test.yaml
```

When `PERSIST_BROWSER=true` is set:
- Browser stays open between test runs
- Significantly faster test startup (no browser launch overhead)
- Context is reused but pages are reset to `about:blank`
- Ideal for development and rapid test iteration

## Debugging

### Enable Debug Logging
```bash
DEBUG=true ./test-runner.mjs test.yaml
```

### Run with Visible Browser
```bash
HEADLESS=false ./test-runner.mjs test.yaml
```

### Slow Down Execution
Add wait steps between actions:
```yaml
- verb: CLICK
  args:
    selector: "#button"

- verb: WAIT
  args:
    for: "time"
    milliseconds: 1000
```
