// Suite-level configuration interface
export interface SuiteConfig {
  stealth?: boolean;
  userAgent?: string;
  extraHeaders?: Record<string, string>;
  chromeFlags?: string[];
}

// Default user agents
const DEFAULT_USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
];

/**
 * Stealth configuration class - thread-safe per run
 */
export class StealthConfig {
  public readonly enabled: boolean;
  public readonly humanDelayMs: number;
  private readonly env: NodeJS.ProcessEnv;
  private readonly suiteConfig: SuiteConfig;

  constructor(env: NodeJS.ProcessEnv, suiteConfig: SuiteConfig = {}) {
    this.env = env;
    this.suiteConfig = suiteConfig;

    // Determine if stealth is enabled
    // Support both STEALTH_ENABLED and STEALTH_MODE for compatibility
    this.enabled = suiteConfig.stealth !== undefined
      ? suiteConfig.stealth
      : (env['STEALTH_ENABLED'] !== 'false' && env['STEALTH_MODE'] !== 'false');

    this.humanDelayMs = parseInt(env['HUMAN_DELAY_MS'] || '120');
  }

  // Parse UA pool safely
  private getUserAgentPool(): string[] {
    const uaPoolEnv = this.env['UA_POOL'];
    if (!uaPoolEnv) return DEFAULT_USER_AGENTS;

    // Handle newline-separated list
    if (uaPoolEnv.includes('\n')) {
      return uaPoolEnv.split('\n').filter(ua => ua.trim());
    }

    // Try JSON parse
    try {
      const parsed = JSON.parse(uaPoolEnv);
      return Array.isArray(parsed) ? parsed : DEFAULT_USER_AGENTS;
    } catch {
      // Single UA string
      return [uaPoolEnv];
    }
  }

  getRandomUserAgent(): string {
    // Check for suite-level override first
    if (this.suiteConfig.userAgent) {
      return this.suiteConfig.userAgent;
    }

    // Check for single UA override
    const uaOverride = this.env['UA_OVERRIDE'];
    if (uaOverride) {
      return uaOverride;
    }

    // Otherwise use pool
    const pool = this.getUserAgentPool();
    if (pool.length === 0) return DEFAULT_USER_AGENTS[0]!;
    return pool[Math.floor(Math.random() * pool.length)]!;
  }

  // Get extra HTTP headers
  getExtraHeaders(): Record<string, string> {
    const normalized: Record<string, string> = {};

    // Start with suite config headers (normalized)
    if (this.suiteConfig.extraHeaders) {
      for (const [key, value] of Object.entries(this.suiteConfig.extraHeaders)) {
        normalized[key.toLowerCase()] = value;
      }
    }

    // Merge with environment headers (normalized)
    const envHeaders = this.env['EXTRA_HEADERS'];
    if (envHeaders) {
      try {
        const parsed = JSON.parse(envHeaders);
        if (typeof parsed === 'object' && parsed !== null) {
          for (const [key, value] of Object.entries(parsed)) {
            normalized[key.toLowerCase()] = String(value);
          }
        }
      } catch (e) {
        throw new Error(`Failed to parse EXTRA_HEADERS JSON: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // Add CF-Access headers if available
    if (this.env['CF_ACCESS_CLIENT_ID'] && this.env['CF_ACCESS_CLIENT_SECRET']) {
      normalized['cf-access-client-id'] = this.env['CF_ACCESS_CLIENT_ID'];
      normalized['cf-access-client-secret'] = this.env['CF_ACCESS_CLIENT_SECRET'];
    }

    return normalized;
  }

  // Get Chrome launch flags
  getChromeFlags(): string[] {
    // Start with suite config flags
    const flags = [...(this.suiteConfig.chromeFlags || [])];

    // Add environment flags
    const envFlags = this.env['CHROME_FLAGS'];
    if (envFlags) {
      try {
        // Try parsing as JSON array first
        const parsed = JSON.parse(envFlags);
        if (Array.isArray(parsed)) {
          flags.push(...parsed);
        }
      } catch {
        // Fall back to comma-separated
        flags.push(...envFlags.split(',').map(f => f.trim()).filter(Boolean));
      }
    }

    return flags;
  }

  // Get proxy configuration for Playwright
  getProxy(): { server: string; username?: string; password?: string } | null {
    const proxyUrl = this.env['RES_PROXY'];
    if (!proxyUrl) return null;

    try {
      const url = new URL(proxyUrl);
      const proxy: { server: string; username?: string; password?: string } = {
        server: `${url.protocol}//${url.hostname}${url.port ? ':' + url.port : ''}`
      };

      if (url.username) {
        proxy.username = decodeURIComponent(url.username);
      }
      if (url.password) {
        proxy.password = decodeURIComponent(url.password);
      }

      return proxy;
    } catch (e) {
      console.error('[StealthConfig] Failed to parse proxy URL:', e);
      return null;
    }
  }

  // Get locale and timezone based on proxy (future: use MaxMind GeoIP)
  getProxyLocale(): { locale: string; timezoneId: string } {
    // For now, use env vars or defaults
    const proxyCountry = this.env['PROXY_COUNTRY'] || 'US';

    const countrySettings: Record<string, { locale: string; timezone: string }> = {
      'US': { locale: 'en-US', timezone: 'America/New_York' },
      'UK': { locale: 'en-GB', timezone: 'Europe/London' },
      'DE': { locale: 'de-DE', timezone: 'Europe/Berlin' },
      'FR': { locale: 'fr-FR', timezone: 'Europe/Paris' },
      'JP': { locale: 'ja-JP', timezone: 'Asia/Tokyo' },
    };

    const settings = countrySettings[proxyCountry] || countrySettings['US']!;
    return { locale: settings.locale, timezoneId: settings.timezone };
  }
}

/**
 * @deprecated Since version 0.2.0. Will be removed in version 1.0.0.
 * Use `new StealthConfig(env)` directly for per-run configuration isolation.
 *
 * This global singleton instance prevents proper configuration isolation between
 * concurrent test runs and will be removed in a future version.
 *
 * Migration example:
 * ```typescript
 * // Old (deprecated):
 * import { stealthConfig } from './config.js';
 *
 * // New (recommended):
 * import { StealthConfig } from './config.js';
 * const stealth = new StealthConfig(process.env);
 * ```
 */
export const stealthConfig = new StealthConfig(process.env);
