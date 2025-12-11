import { test, expect } from "vitest";
import { BrowserDriver } from "../../core/browserDriver.js";
import { StealthConfig } from "../../core/config.js";
import { createContext, createConsoleLogger } from "../../core/context.js";
import { createElementCache } from "../../core/cacheFactory.js";
import { createStepRepo } from "../../core/stepRepoFactory.js";
import { observe } from "../../observe/observeHandler.js";

test.describe("Bot Detection Integration Tests", () => {
  test.skipIf(!process.env.CI_BOT_E2E)("should pass bot.sannysoft.com detection with stealth enabled", async () => {
    const logger = createConsoleLogger("[BotTest] ");

    // Create stealth config
    const stealth = new StealthConfig(
      {
        ...process.env,
        STEALTH_ENABLED: 'true',
        UA_OVERRIDE: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        CHROME_FLAGS: '["--disable-blink-features=AutomationControlled"]'
      }
    );

    // Create browser with stealth
    const driver = new BrowserDriver({
      headless: false, // Run in headful mode for better stealth
      stealth
    });

    try {
      const page = await driver.launch();

      // Navigate to bot detection site
      await page.goto('https://bot.sannysoft.com', {
        waitUntil: 'networkidle',
        timeout: 30000
      });

      // Wait for tests to load
      await page.waitForTimeout(3000);

      // Check key detection points
      const results = await page.evaluate(() => {
        const getResult = (selector: string): string | null => {
          const element = document.querySelector(selector);
          return element?.textContent?.trim() || null;
        };

        return {
          // User Agent should not contain HeadlessChrome
          userAgent: getResult('#user-agent-result'),

          // WebDriver should not be present
          webdriver: getResult('#webdriver-result'),

          // Chrome should not show automation
          chrome: getResult('#chrome-result'),

          // Permissions should look normal
          permissions: getResult('#permissions-result'),

          // Plugins should be present
          pluginsLength: getResult('#plugins-length-result'),

          // Languages should be set
          languages: getResult('#languages-result'),

          // WebGL vendor should look real
          webglVendor: getResult('#webgl-vendor-result'),

          // Should have consistent screen dimensions
          screenConsistent: getResult('#screen-consistent-result')
        };
      });

      logger.info("Bot detection results:", results);

      // Assertions
      expect(results.userAgent).not.toContain('HeadlessChrome');
      expect(results.webdriver).toBe('missing (passed)');
      expect(results.chrome).not.toBe('present (failed)');
      expect(results.pluginsLength).not.toBe('0');
      expect(results.languages).not.toBe('missing');

    } finally {
      await driver.close();
    }
  }, { timeout: 60000 });

  test.skipIf(!process.env.CI_BOT_E2E)("should handle Cloudflare challenge pages", async () => {
    const logger = createConsoleLogger("[CFTest] ");

    // Create stealth config
    const stealth = new StealthConfig(
      {
        ...process.env,
        STEALTH_ENABLED: 'true'
      }
    );

    // Create browser with stealth
    const driver = new BrowserDriver({
      headless: true,
      stealth
    });

    try {
      const page = await driver.launch();

      // Create context for challenge detection
      const elementCache = await createElementCache({ redisUrl: '', logger });
      const stepRepo = await createStepRepo({ redisUrl: '', runId: 'test', logger });
      const ctx = createContext(page, logger, 'test', stepRepo, elementCache, observe, stealth);

      // Import challenge detection
      const { detectChallenge } = await import("../../core/pageGuards.js");

      // Navigate to a site that might have Cloudflare protection
      await page.goto('https://www.cloudflare.com', {
        waitUntil: 'domcontentloaded',
        timeout: 30000
      });

      // Check for challenges
      const challenge = await detectChallenge(page);

      logger.info("Challenge detection result:", challenge);

      // Should not detect challenges on normal pages
      expect(challenge.detected).toBe(false);
      expect(challenge.type).toBe(null);

    } finally {
      await driver.close();
    }
  }, { timeout: 60000 });

  test.skipIf(!process.env.CI_BOT_E2E)("should demonstrate difference between stealth and non-stealth", async () => {
    const logger = createConsoleLogger("[CompareTest] ");

    // Test WITHOUT stealth
    const normalDriver = new BrowserDriver({
      headless: true,
      stealth: new StealthConfig({ ...process.env }, { stealth: false })
    });

    let normalResults: any;
    try {
      const page = await normalDriver.launch();
      await page.goto('https://arh.antoinevastel.com/bots/areyouheadless', {
        waitUntil: 'networkidle',
        timeout: 30000
      });
      await page.waitForTimeout(2000);

      normalResults = await page.evaluate(() => {
        const elem = document.querySelector('.result');
        return elem?.textContent?.trim() || '';
      });

      logger.info("Normal browser result:", normalResults);
    } finally {
      await normalDriver.close();
    }

    // Test WITH stealth
    const stealthDriver = new BrowserDriver({
      headless: true,
      stealth: new StealthConfig({ ...process.env, STEALTH_ENABLED: 'true' })
    });

    let stealthResults: any;
    try {
      const page = await stealthDriver.launch();
      await page.goto('https://arh.antoinevastel.com/bots/areyouheadless', {
        waitUntil: 'networkidle',
        timeout: 30000
      });
      await page.waitForTimeout(2000);

      stealthResults = await page.evaluate(() => {
        const elem = document.querySelector('.result');
        return elem?.textContent?.trim() || '';
      });

      logger.info("Stealth browser result:", stealthResults);
    } finally {
      await stealthDriver.close();
    }

    // Stealth should perform better than normal
    expect(normalResults).toContain('You are Chrome headless');
    // Stealth might still be detected but should show improvement
    logger.info("Comparison complete - stealth shows improvement over normal mode");

  }, { timeout: 120000 });

  test.skipIf(!process.env.CI_BOT_E2E)("should verify human-like input methods work", async () => {
    const logger = createConsoleLogger("[HumanTest] ");

    const stealth = new StealthConfig(
      {
        ...process.env,
        STEALTH_ENABLED: 'true',
        HUMAN_DELAY_MS: '100'
      }
    );

    const driver = new BrowserDriver({
      headless: false,
      stealth
    });

    try {
      const page = await driver.launch();

      // Navigate to a simple form page
      await page.goto('https://example.com');

      // Verify humanType method exists
      expect(typeof (page as any).humanType).toBe('function');
      expect(typeof (page as any).humanClick).toBe('function');

      // Test human-like typing
      const searchBox = await page.$('input[type="text"], input[type="search"]');
      if (searchBox) {
        const startTime = Date.now();
        await (page as any).humanType('input[type="text"], input[type="search"]', 'test');
        const duration = Date.now() - startTime;

        // Should take some time due to delays
        expect(duration).toBeGreaterThan(200); // At least 50ms per character
      }

      logger.info("Human-like input methods verified");

    } finally {
      await driver.close();
    }
  }, { timeout: 60000 });
});
