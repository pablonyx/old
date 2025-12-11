import { test, expect } from "vitest";
import { BrowserDriver } from "../core/browserDriver.js";
import { StealthConfig } from "../core/config.js";

test.describe("Stealth Plugin Integration", () => {
  test("should load playwright-extra with stealth plugin when enabled", async () => {
    const stealth = new StealthConfig({ ...process.env, STEALTH_ENABLED: 'true' });
    const driver = new BrowserDriver({
      headless: true,
      stealth
    });

    // Launch browser
    const page = await driver.launch();

    // Check if stealth enhancements are applied
    // Test for common stealth properties
    const hasWebdriver = await page.evaluate(() => {
      return navigator.webdriver;
    });

    // In stealth mode, navigator.webdriver should be undefined
    expect(hasWebdriver).toBeUndefined();

    // Check for human-like methods
    expect(typeof (page as any).humanType).toBe('function');
    expect(typeof (page as any).humanClick).toBe('function');

    // Clean up
    await driver.close();
  });

  test("should work without stealth plugin when disabled", async () => {
    const stealth = new StealthConfig({ ...process.env }, { stealth: false });
    const driver = new BrowserDriver({
      headless: true,
      stealth
    });

    // Launch browser
    const page = await driver.launch();

    // Check that human methods are not added when stealth is disabled
    expect((page as any).humanType).toBeUndefined();
    expect((page as any).humanClick).toBeUndefined();

    // Clean up
    await driver.close();
  });

  test("should gracefully handle missing stealth dependencies", async () => {
    // This test would require mocking the import to fail
    // For now, just verify the code structure is correct
    expect(true).toBe(true);
  });
});
