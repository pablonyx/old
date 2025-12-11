import { test, expect } from "vitest";
import { StealthConfig } from "../core/config.js";

test.describe("Stealth Configuration", () => {
  test("should load UA_OVERRIDE from environment", () => {
    const env = {
      ...process.env,
      UA_OVERRIDE: 'Custom User Agent'
    };
    const config = new StealthConfig(env);
    expect(config.getRandomUserAgent()).toBe('Custom User Agent');
  });

  test("should parse EXTRA_HEADERS from JSON", () => {
    const env = {
      ...process.env,
      EXTRA_HEADERS: '{"X-Custom": "value", "X-Test": "test"}'
    };
    const config = new StealthConfig(env);
    const headers = config.getExtraHeaders();
    expect(headers).toEqual({
      'x-custom': 'value',
      'x-test': 'test'
    });
  });

  test("should normalize header keys to lowercase", () => {
    const env = {
      ...process.env,
      EXTRA_HEADERS: '{"X-Custom": "value", "Content-Type": "application/json"}'
    };
    const config = new StealthConfig(env);
    const headers = config.getExtraHeaders();
    expect(headers).toEqual({
      'x-custom': 'value',
      'content-type': 'application/json'
    });
  });

  test("should add CF-Access headers when available", () => {
    const env = {
      ...process.env,
      CF_ACCESS_CLIENT_ID: 'test-id',
      CF_ACCESS_CLIENT_SECRET: 'test-secret'
    };
    const config = new StealthConfig(env);
    const headers = config.getExtraHeaders();
    expect(headers['cf-access-client-id']).toBe('test-id');
    expect(headers['cf-access-client-secret']).toBe('test-secret');
  });

  test("should parse CHROME_FLAGS from JSON array", () => {
    const env = {
      ...process.env,
      CHROME_FLAGS: '["--flag1", "--flag2=value"]'
    };
    const config = new StealthConfig(env);
    const flags = config.getChromeFlags();
    expect(flags).toContain('--flag1');
    expect(flags).toContain('--flag2=value');
  });

  test("should parse CHROME_FLAGS from comma-separated string", () => {
    const env = {
      ...process.env,
      CHROME_FLAGS: '--flag1, --flag2=value , --flag3'
    };
    const config = new StealthConfig(env);
    const flags = config.getChromeFlags();
    expect(flags).toContain('--flag1');
    expect(flags).toContain('--flag2=value');
    expect(flags).toContain('--flag3');
  });

  test("should merge suite config with environment", () => {
    const env = {
      ...process.env,
      UA_OVERRIDE: 'Env User Agent'
    };
    const suiteConfig = {
      userAgent: 'Suite User Agent',
      extraHeaders: { 'X-Suite': 'header' },
      chromeFlags: ['--suite-flag']
    };
    const config = new StealthConfig(env, suiteConfig);

    // Suite config should override environment
    expect(config.getRandomUserAgent()).toBe('Suite User Agent');
    expect(config.getExtraHeaders()).toEqual({ 'x-suite': 'header' });
    expect(config.getChromeFlags()).toContain('--suite-flag');
  });

  test("should enable/disable stealth via suite config", () => {
    const env = { ...process.env };

    // Test disabling stealth
    const configDisabled = new StealthConfig(env, { stealth: false });
    expect(configDisabled.enabled).toBe(false);

    // Test enabling stealth
    const configEnabled = new StealthConfig(env, { stealth: true });
    expect(configEnabled.enabled).toBe(true);
  });

  test("should parse proxy configuration", () => {
    const env = {
      ...process.env,
      RES_PROXY: 'http://user:pass@proxy.example.com:8080'
    };
    const config = new StealthConfig(env);
    const proxy = config.getProxy();
    expect(proxy).toEqual({
      server: 'http://proxy.example.com:8080',
      username: 'user',
      password: 'pass'
    });
  });

  test("should handle proxy without auth", () => {
    const env = {
      ...process.env,
      RES_PROXY: 'http://proxy.example.com:8080'
    };
    const config = new StealthConfig(env);
    const proxy = config.getProxy();
    expect(proxy).toEqual({
      server: 'http://proxy.example.com:8080'
    });
  });

  test("should throw on invalid EXTRA_HEADERS JSON", () => {
    const env = {
      ...process.env,
      EXTRA_HEADERS: 'invalid json'
    };
    const config = new StealthConfig(env);
    expect(() => config.getExtraHeaders()).toThrow('Failed to parse EXTRA_HEADERS JSON');
  });
});
