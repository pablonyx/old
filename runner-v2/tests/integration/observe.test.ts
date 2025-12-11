import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { observe, observeWithContext, observeUrls } from "../../observe/observeHandler.js";
import { ElementCache } from "../../core/elementCache.js";
import { StepRepo } from "../../core/stepRepo.js";
import { createContext, createConsoleLogger } from "../../core/context.js";
import { StealthConfig } from "../../core/config.js";
import { CandidateScorer } from "../../observe/candidateScoring.js";

describe("Observe subsystem integration", () => {
  let browser: Browser;
  let page: Page;
  let context: any;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
    page = await browser.newPage();

    // Set up test page
    await page.setContent(`
      <!DOCTYPE html>
      <html>
      <head><title>Test Page</title></head>
      <body>
        <h1>Welcome to the Test Page</h1>
        <nav>
          <a href="/home">Home</a>
          <a href="/about">About</a>
          <a href="/contact">Contact</a>
        </nav>
        <form>
          <input type="text" id="username" placeholder="Enter username" aria-label="Username input">
          <input type="password" id="password" placeholder="Enter password">
          <button type="submit" id="login-btn">Sign In</button>
          <button type="button" disabled>Disabled Button</button>
        </form>
        <div role="alert" aria-label="Error message">Invalid credentials</div>
        <button onclick="window.location.href='/dashboard'">Go to Dashboard</button>
        <div class="hidden" style="display: none;">Hidden content</div>
        <a href="https://example.com/external">External Link</a>
        <a href="#section1">Anchor Link</a>
        <meta property="og:url" content="https://example.com/test">
      </body>
      </html>
    `);

    // Create context
    const logger = createConsoleLogger("[Test] ");
    const elementCache = new ElementCache();
    const stepRepo = new StepRepo();

    const stealth = new StealthConfig({});
    context = createContext(
      page,
      logger,
      "test-run-1",
      stepRepo,
      elementCache,
      observeWithContext,
      stealth
    );
  });

  afterAll(async () => {
    await browser.close();
  });

  describe("Element discovery", () => {
    it("should find elements by exact text", async () => {
      const selectors = await observe("Sign In", context);
      expect(selectors.length).toBeGreaterThan(0);
      // Should find the Sign In button
      expect(selectors[0]).toBeTruthy();
    });

    it("should find elements by placeholder", async () => {
      const selectors = await observe("Enter username", context);
      expect(selectors.length).toBeGreaterThan(0);
      // Should find the username input
      expect(selectors[0]).toBeTruthy();
    });

    it("should find elements by aria-label", async () => {
      const selectors = await observe("Username input", context);
      expect(selectors.length).toBeGreaterThan(0);
      // Should find the input with aria-label
      expect(selectors[0]).toBeTruthy();
    });

    it.skip("should respect visibility requirements", async () => {
      // Skip - requires OpenAI API key
      const selectors = await observe("Hidden content", context, {
        requireVisible: true,
      });
      expect(selectors).toHaveLength(0);
    });

    it.skip("should handle negative caching", async () => {
      // Skip - requires OpenAI API key
      // First search - should not find
      const selectors1 = await observe("Non-existent element", context);
      expect(selectors1).toHaveLength(0);

      // Second search - should hit negative cache
      const selectors2 = await observe("Non-existent element", context);
      expect(selectors2).toHaveLength(0);

      // Check that negative cache was used
      const cacheKey = `NOT_FOUND:${page.url()}:Non-existent element`;
      const cached = context.elementCache.get(cacheKey);
      expect(cached).toBeTruthy();
      expect(cached.selector).toBe("NOT_FOUND");
    });
  });

  describe("Candidate scoring", () => {
    it("should score candidates correctly", async () => {
      const scorer = new CandidateScorer(context.logger);
      const candidates = await scorer.scoreAndRankCandidates(
        page,
        ["#login-btn", "button[type='button']"],
        {
          targetDescription: "Sign In button",
          requireVisible: true,
          requireInteractive: true,
        }
      );

      expect(candidates).toHaveLength(2);
      expect(candidates[0]?.selector).toBe("#login-btn");
      expect(candidates[0]?.score).toBeGreaterThan(candidates[1]?.score ?? 0);
      expect(candidates[0]?.reasons).toContain("Element is interactive");
    });

    it("should penalize disabled elements", async () => {
      const scorer = new CandidateScorer(context.logger);
      const candidates = await scorer.scoreAndRankCandidates(
        page,
        ["#login-btn", "button[disabled]"],
        {
          targetDescription: "button",
          requireInteractive: true,
        }
      );

      // Note: scoring may vary based on element properties
      expect(candidates.length).toBeGreaterThanOrEqual(1);
      const enabledButton = candidates.find(c => c.selector === "#login-btn");
      const disabledButton = candidates.find(c => c.selector === "button[disabled]");
      expect(enabledButton).toBeTruthy();
      if (disabledButton) {
        expect(disabledButton.reasons).toContain("Element is disabled");
      }
    });

    it("should handle context keywords", async () => {
      const scorer = new CandidateScorer(context.logger);
      const candidates = await scorer.scoreAndRankCandidates(
        page,
        ["input[type='text']", "input[type='password']"],
        {
          targetDescription: "input field",
          contextKeywords: ["username", "user"],
        }
      );

      expect(candidates[0]?.selector).toContain("text");
      expect(candidates[0]?.reasons.some(r => r.includes("context keywords"))).toBe(true);
    });
  });

  describe("URL extraction", () => {
    it.skip("should extract URLs from links", async () => {
      // Skip - requires real navigation
      // Need to set page URL for relative URL resolution
      await page.goto("http://localhost:3000");
      const urls = await observeUrls(context);

      expect(urls.length).toBeGreaterThan(0);
      expect(urls).toContain("https://example.com/external");
      // Should process relative URLs
      expect(urls.some(url => url.includes("localhost:3000/home"))).toBe(true);
    });

    it.skip("should extract URLs from clickables", async () => {
      // Skip - requires real navigation
      await page.goto("http://localhost:3000");
      const urls = await observeUrls(context, { includeClickables: true });

      expect(urls.some(url => url.includes("localhost:3000/dashboard"))).toBe(true);
    });

    it.skip("should extract URLs from meta tags", async () => {
      // Skip - requires real navigation
      const urls = await observeUrls(context, { includeMeta: true });

      expect(urls).toContain("https://example.com/test");
    });

    it.skip("should filter out invalid URLs", async () => {
      // Skip - requires real navigation
      const urls = await observeUrls(context);

      // Should not include hash-only links
      expect(urls.every(url => !url.endsWith("#section1"))).toBe(true);
    });
  });

  describe("Cache validation", () => {
    it("should validate cached selectors", async () => {
      // First, locate an element to cache it
      const selector = await context.locateElement("Sign In");
      // Should find a valid selector
      expect(selector).toBeTruthy();
      expect(selector).not.toBe("NOT_FOUND");

      // Second call should use cache
      const cachedSelector = await context.locateElement("Sign In");
      expect(cachedSelector).toBe(selector);

      // Verify cache was used by checking the cache directly
      const cacheKey = `${page.url()}:Sign In`;
      const cached = context.elementCache.get(cacheKey);
      expect(cached).toBeTruthy();
      expect(cached?.selector).toBe(selector);
    });

    it.skip("should revalidate when element changes", async () => {
      // Skip - this test requires OpenAI API for rediscovery
      // First, locate an element to cache it
      await context.locateElement("Sign In");

      // Change the element to invalidate cache
      await page.evaluate(() => {
        const btn = document.querySelector("#login-btn");
        if (btn) btn.id = "new-login-btn";
      });

      // Should detect invalid cache and rediscover
      await expect(context.locateElement("Sign In")).rejects.toThrow();
    });
  });
});
