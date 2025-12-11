import { test, expect } from "vitest";
import { StealthConfig } from "../core/config.js";

test.describe("Configuration Reset for Warm Runners", () => {
  test("should create independent StealthConfig instances", () => {
    // First run with specific suite config
    const env1 = {
      ...process.env,
      STEALTH_ENABLED: 'true',
      UA_OVERRIDE: 'FirstRunAgent'
    };
    const suiteConfig1 = {
      userAgent: 'Suite1Agent',
      extraHeaders: { 'X-Suite': '1' }
    };
    const config1 = new StealthConfig(env1, suiteConfig1);

    // Second run with different config
    const env2 = {
      ...process.env,
      STEALTH_ENABLED: 'false',
      UA_OVERRIDE: 'SecondRunAgent'
    };
    const suiteConfig2 = {
      userAgent: 'Suite2Agent',
      extraHeaders: { 'X-Suite': '2' }
    };
    const config2 = new StealthConfig(env2, suiteConfig2);

    // Verify configs are independent
    expect(config1.enabled).toBe(true);
    expect(config2.enabled).toBe(false);
    expect(config1.getRandomUserAgent()).toBe('Suite1Agent');
    expect(config2.getRandomUserAgent()).toBe('Suite2Agent');
    expect(config1.getExtraHeaders()).toEqual({ 'x-suite': '1' });
    expect(config2.getExtraHeaders()).toEqual({ 'x-suite': '2' });
  });

  test("should reset to environment-only config", () => {
    // Initial run with suite config
    const env = {
      ...process.env,
      STEALTH_ENABLED: 'true',
      UA_OVERRIDE: 'EnvAgent',
      EXTRA_HEADERS: '{"X-Env": "test"}'
    };
    const suiteConfig = {
      userAgent: 'SuiteAgent',
      extraHeaders: { 'X-Suite': 'override' },
      chromeFlags: ['--suite-flag']
    };

    // Create config with suite overrides
    const configWithSuite = new StealthConfig(env, suiteConfig);
    expect(configWithSuite.getRandomUserAgent()).toBe('SuiteAgent');
    expect(configWithSuite.getExtraHeaders()).toEqual({ 'x-suite': 'override' });
    expect(configWithSuite.getChromeFlags()).toContain('--suite-flag');

    // Simulate reset (as done in SESSION_ID handler)
    const configReset = new StealthConfig(env);
    expect(configReset.getRandomUserAgent()).toBe('EnvAgent');
    expect(configReset.getExtraHeaders()).toEqual({ 'x-env': 'test' });
    expect(configReset.getChromeFlags()).not.toContain('--suite-flag');
  });

  test("should handle proxy reset correctly", () => {
    // First run with proxy
    const env1 = {
      ...process.env,
      RES_PROXY: 'http://user1:pass1@proxy1.example.com:8080'
    };
    const config1 = new StealthConfig(env1);
    const proxy1 = config1.getProxy();
    expect(proxy1).toEqual({
      server: 'http://proxy1.example.com:8080',
      username: 'user1',
      password: 'pass1'
    });

    // Reset with different proxy
    const env2 = {
      ...process.env,
      RES_PROXY: 'http://proxy2.example.com:3128'
    };
    const config2 = new StealthConfig(env2);
    const proxy2 = config2.getProxy();
    expect(proxy2).toEqual({
      server: 'http://proxy2.example.com:3128'
    });

    // Verify configs are independent
    expect(config1.getProxy()).not.toEqual(config2.getProxy());
  });

  test("should isolate CF-Access tokens between runs", () => {
    // First run with CF tokens
    const env1 = {
      ...process.env,
      CF_ACCESS_CLIENT_ID: 'client1',
      CF_ACCESS_CLIENT_SECRET: 'secret1'
    };
    const config1 = new StealthConfig(env1);
    const headers1 = config1.getExtraHeaders();
    expect(headers1['cf-access-client-id']).toBe('client1');
    expect(headers1['cf-access-client-secret']).toBe('secret1');

    // Reset without CF tokens
    const env2 = { ...process.env };
    delete env2.CF_ACCESS_CLIENT_ID;
    delete env2.CF_ACCESS_CLIENT_SECRET;
    const config2 = new StealthConfig(env2);
    const headers2 = config2.getExtraHeaders();
    expect(headers2['cf-access-client-id']).toBeUndefined();
    expect(headers2['cf-access-client-secret']).toBeUndefined();
  });
});
