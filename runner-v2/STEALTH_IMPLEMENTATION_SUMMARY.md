# Stealth Mode Implementation Summary

## ✅ Implementation Complete

Successfully implemented minimal stealth mode for runner-v2 with the following features:

### Files Modified/Created:
1. **core/browserDriver.ts** - Added stealth integration (~30 lines)
2. **utils/canvasSpoof.js** - Canvas fingerprint noise (6 lines)
3. **core/pageGuards.ts** - Block detection utilities
4. **README.md** - Updated documentation

### Key Features Implemented:

#### 1. Playwright-Extra Stealth Plugin
- Automatically applied when `STEALTH_ENABLED !== 'false'`
- Removes `navigator.webdriver` flag
- Spoofs plugins array (confirmed: 5 plugins vs 0)
- Patches Chrome automation indicators

#### 2. Anti-Detection Launch Args
```typescript
"--disable-blink-features=AutomationControlled"
```

#### 3. Proxy Support
```typescript
if (process.env['RES_PROXY']) {
  launchOptions.proxy = { server: process.env['RES_PROXY'] };
}
```

#### 4. Canvas Fingerprint Spoofing
- Injected via `addInitScript`
- Adds random noise to canvas data URLs

#### 5. Human-like Input Methods
```typescript
page.humanType(selector, text)  // Realistic typing delays
page.humanClick(selector)       // Random delay before clicks
```

#### 6. Block Detection API
```typescript
import { isBlocked, isPerplexityBlocked } from './core/pageGuards.js';
```

### Test Results:
- ✅ WebDriver detection: **PASSED**
- ✅ Plugin count: **5** (vs 0 without stealth)
- ✅ Build successful: TypeScript compilation passes
- ✅ Runtime: Stealth features activate correctly

### Environment Variables:
- `STEALTH_ENABLED=true` (default)
- `RES_PROXY=http://user:pass@proxy:8080`
- `UA_POOL='["Mozilla/5.0..."]'`
- `HUMAN_DELAY_MS=120`

### Usage:
```bash
# Run with stealth
STEALTH_ENABLED=true node dist/start.js

# Run with proxy
RES_PROXY=http://proxy:8080 node dist/start.js

# Disable stealth
STEALTH_ENABLED=false node dist/start.js
```

### Next Steps for Production:
1. Copy `canvasSpoof.js` during build process
2. Add to Docker build steps
3. Test with actual Perplexity.ai using residential proxy
4. Monitor CloudWatch metrics for block rates

The implementation is clean, minimal (~100 total lines), and easily reversible via environment variable.
