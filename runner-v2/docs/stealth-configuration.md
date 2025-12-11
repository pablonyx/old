# Stealth Mode and Bot Protection Configuration

This guide explains how to configure runner-v2's stealth mode features to bypass bot detection systems like Cloudflare Bot Fight Mode and Clerk's CAPTCHA protection.

## Overview

Runner-v2 includes comprehensive stealth capabilities:
- Playwright Extra stealth plugin integration
- User-Agent spoofing
- Custom HTTP headers
- Chrome launch flags
- Cloudflare challenge detection and handling
- Clerk CAPTCHA detection
- Human-like input simulation

## Configuration Options

### Environment Variables

#### Basic Stealth Control
- `STEALTH_ENABLED` (default: `true`) - Enable/disable stealth mode
- `HUMAN_DELAY_MS` (default: `120`) - Delay between keystrokes for human-like typing

#### User Agent Configuration
- `UA_OVERRIDE` - Set a specific User-Agent string
- `UA_POOL` - JSON array or newline-separated list of User-Agents to randomly select from
- `PROXY_COUNTRY` - Country code for locale settings (US, UK, DE, FR, JP)

#### Headers and Flags
- `EXTRA_HEADERS` - JSON object of additional HTTP headers
- `CHROME_FLAGS` - JSON array or comma-separated list of Chrome launch flags

#### Suite Configuration
- `SUITE_CONFIG` - JSON object with suite-level overrides
- `SUITE_CONFIG_PATH` - Path to JSON file with suite configuration

### Suite Configuration Format

Suite configuration can override environment variables:

```json
{
  "stealth": true,
  "userAgent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
  "extraHeaders": {
    "X-Custom-Header": "value",
    "Accept-Language": "en-US,en;q=0.9"
  },
  "chromeFlags": [
    "--disable-blink-features=AutomationControlled",
    "--disable-features=IsolateOrigins,site-per-process"
  ]
}
```

## Usage Examples

### Basic Stealth Mode

```bash
# Run with default stealth settings
STEALTH_ENABLED=true npm start
```

### Custom User Agent

```bash
# Single User-Agent
UA_OVERRIDE="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36" npm start

# User-Agent pool
UA_POOL='["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36"]' npm start
```

### Custom Headers

```bash
EXTRA_HEADERS='{"X-Forwarded-For": "1.2.3.4", "Accept-Language": "en-US,en;q=0.9"}' npm start
```

### Chrome Flags

```bash
# JSON array
CHROME_FLAGS='["--disable-blink-features=AutomationControlled", "--no-sandbox"]' npm start

# Comma-separated
CHROME_FLAGS="--disable-blink-features=AutomationControlled,--no-sandbox" npm start
```

### Suite Configuration

```bash
# Via environment variable
SUITE_CONFIG='{"stealth": true, "userAgent": "Custom UA"}' npm start

# Via file
SUITE_CONFIG_PATH=/path/to/config.json npm start
```

### Proxy Configuration

```bash
# Residential proxy with country-specific settings
RES_PROXY="http://user:pass@proxy.example.com:8080" PROXY_COUNTRY=US npm start
```

## Bot Protection Handling

### Cloudflare Detection

The runner automatically detects and handles Cloudflare challenges:
- Browser verification pages ("Checking your browser...")
- JavaScript challenges
- Cloudflare Access pages (logged but not bypassed)

When a Cloudflare challenge is detected:
1. Runner waits up to 30 seconds for the challenge to resolve
2. Checks for `cf_clearance` cookie
3. Retries navigation if needed

### Clerk CAPTCHA Detection

The runner detects Clerk CAPTCHA challenges:
- Visible CAPTCHA elements
- Bot detection error messages
- Suspicious activity warnings

When detected, the runner:
1. Returns a `CAPTCHA_REQUIRED` error
2. Suggests enabling stealth mode
3. Provides details for debugging

## Stealth Features

### 1. WebDriver Flag Removal
Removes `navigator.webdriver` property that identifies automated browsers.

### 2. Plugin Spoofing
Adds fake browser plugins to appear more human-like.

### 3. Canvas Fingerprinting
Adds subtle noise to canvas operations to prevent fingerprinting.

### 4. Human-like Input
- Random delays between keystrokes
- Ghost cursor movements for clicks
- Natural typing patterns

### 5. Chrome Automation Flags
Disables Chrome features that expose automation:
- `--disable-blink-features=AutomationControlled`
- Removes "Chrome is being controlled by automated software" banner

## Testing Stealth Mode

### Manual Testing

Use the included test script:

```bash
cd runner-v2
node test-stealth.mjs
```

This will:
1. Test without stealth (shows detection)
2. Test with stealth (should pass)
3. Test Cloudflare navigation

### Automated Tests

Run the test suite:

```bash
npm test tests/stealth.test.ts
```

### Bot Detection Sites

Test your configuration against:
- https://bot.sannysoft.com - Comprehensive bot detection tests
- https://arh.antoinevastel.com/bots/areyouheadless - Headless detection
- https://pixelscan.net - Browser fingerprinting analysis

## Troubleshooting

### Still Being Detected?

1. **Enable all stealth features**:
   ```bash
   STEALTH_ENABLED=true \
   UA_OVERRIDE="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" \
   CHROME_FLAGS='["--disable-blink-features=AutomationControlled"]' \
   npm start
   ```

2. **Use residential proxy**:
   - Data center IPs are often flagged
   - Residential proxies appear more legitimate

3. **Add realistic headers**:
   ```bash
   EXTRA_HEADERS='{"Accept-Language": "en-US,en;q=0.9", "Accept-Encoding": "gzip, deflate, br"}' npm start
   ```

4. **Slow down interactions**:
   ```bash
   HUMAN_DELAY_MS=200 npm start
   ```

### Cloudflare Challenges Not Resolving

1. Check if stealth mode is enabled
2. Verify User-Agent is not flagged
3. Try different Chrome flags
4. Check IP reputation
5. Enable debug logging to see challenge details

### Clerk CAPTCHA Always Appearing

1. Enable all stealth features
2. Use human-like delays
3. Ensure cookies are preserved between runs
4. Check if IP is rate-limited
5. Consider using different User-Agents

## Best Practices

1. **Always use stealth mode** for production tests
2. **Rotate User-Agents** to avoid patterns
3. **Use realistic headers** that match the User-Agent
4. **Add human-like delays** between actions
5. **Monitor detection rates** and adjust configuration
6. **Use quality proxies** for better success rates
7. **Keep stealth plugins updated** for latest evasions

## Warm Runner Configuration Reset

When using warm runners (runners that persist between test runs), the stealth configuration is automatically reset between runs to prevent configuration bleed-over:

### Automatic Reset Behavior

When a warm runner receives a new session ID via the `SESSION_ID` command:

1. **Configuration Reset**:
   - Creates a fresh `StealthConfig` instance using only environment variables
   - Suite-specific configurations are discarded
   - Prevents settings from one test affecting another

2. **State Cleanup**:
   - Clears the variable store
   - Re-initializes system variables (BASE_URL, CURRENT_URL, ENV_NAME)
   - Navigates to `about:blank` to clear page state
   - Clears cookies (unless `AUTH_CONTEXT` is set)

3. **Isolation Guarantees**:
   - Each test run gets a clean configuration
   - User agents, headers, and flags don't persist
   - Proxy settings are refreshed from environment

### Configuration Precedence

For warm runners, configuration follows this precedence:
1. Initial launch: Environment variables + Suite config (if provided)
2. Session switch: Environment variables only (suite config cleared)
3. Next test: New suite config can be provided via `SUITE_CONFIG`

### Best Practices for Warm Runners

1. **Persistent Settings**: Use environment variables for settings that should apply to all runs:
   ```bash
   STEALTH_ENABLED=true \
   CHROME_FLAGS='["--disable-blink-features=AutomationControlled"]' \
   npm start
   ```

2. **Run-Specific Settings**: Use suite configuration for per-test overrides:
   ```bash
   SUITE_CONFIG='{"userAgent": "Test-specific UA"}' npm start
   ```

3. **Avoid State Dependencies**: Don't rely on configuration persisting between runs

4. **Testing Reset Behavior**: Use the config reset tests:
   ```bash
   npm test tests/config-reset.test.ts
   ```

## Security Considerations

- Never log sensitive headers or cookies
- Rotate credentials and proxies regularly
- Monitor for detection patterns
- Keep runner-v2 updated for latest protections
- Test configuration changes in development first
- Be aware of warm runner reset behavior when debugging
