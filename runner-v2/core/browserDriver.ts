import type { Browser, BrowserContext, Page } from "playwright";
import { chromium as pwChromium, firefox, webkit } from "playwright";
import type { FrameEvent } from "./protocol.js";
import { metrics } from "./metrics.js";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { StealthConfig } from "./config.js";

// Import playwright-extra types
import { addExtra } from "playwright-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";

// Create a typed interface for the enhanced chromium
type ChromiumWithStealth = ReturnType<typeof addExtra>;

// Will be initialized on first use - always use stealth-enhanced chromium
let chromium: ChromiumWithStealth | typeof pwChromium | null = null;

// Initialize chromium - always with stealth capabilities (can be enabled/disabled at runtime)
async function getChromium(): Promise<ChromiumWithStealth | typeof pwChromium> {
  if (chromium) return chromium;

  try {
    // Always create stealth-enhanced chromium
    // This ensures consistent fingerprinting capabilities across all runs
    chromium = addExtra(pwChromium);
    (chromium as any).use(StealthPlugin());
    // Chromium initialized with stealth capabilities
  } catch (error) {
    console.warn("[BrowserDriver] Failed to initialize stealth plugin, using standard Playwright:", error);
    chromium = pwChromium;
  }

  return chromium;
}

export interface BrowserDriverOptions {
  headless?: boolean;
  viewport?: { width: number; height: number };
  userAgent?: string;
  extraHTTPHeaders?: Record<string, string>;
  recordVideo?: boolean;
  stealth?: StealthConfig; // Optional stealth config
  args?: string[]; // Additional browser launch arguments
}

export class BrowserDriver {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private pages: Map<number, Page> = new Map();
  private currentTabId: number = 0;
  private frameStreamInterval: NodeJS.Timeout | null = null;
  private frameCallback: ((frame: FrameEvent) => void) | null = null;
  private browserName: string = "chromium";
  private crashHandler: ((event: { event: string }) => void) | null = null;
  private isRelaunching: boolean = false;
  private persistBrowser: boolean = false;
  private static sharedInstance: BrowserDriver | null = null;
  private isScreenshotInProgress: boolean = false;
  private screenshotTimeouts: number = 0;
  private adaptiveFps: number = 3;
  private stealth: StealthConfig;

  constructor(private readonly options: BrowserDriverOptions = {}) {
    this.persistBrowser = process.env['PERSIST_BROWSER'] === 'true';
    // Always create StealthConfig if not provided to ensure defaults are available
    this.stealth = options.stealth || new StealthConfig(process.env);
  }

  /**
   * Update stealth configuration (used for warm runner resets)
   */
  updateStealthConfig(stealth: StealthConfig): void {
    this.stealth = stealth;
    // Stealth configuration updated
  }

  /**
   * Get or create a shared browser instance for persistent mode
   */
  static getSharedInstance(options: BrowserDriverOptions = {}): BrowserDriver {
    if (!BrowserDriver.sharedInstance) {
      BrowserDriver.sharedInstance = new BrowserDriver(options);
    }
    return BrowserDriver.sharedInstance;
  }

  /**
   * Check if browser context can be reused
   */
  canReuseContext(): boolean {
    if (!this.persistBrowser) return false;
    if (!this.browser || !this.context) return false;
    if (this.pages.size === 0) return false;

    // Additional check for browser connectivity
    try {
      if (!this.browser.isConnected()) {
        // Browser is not connected, cannot reuse
        return false;
      }

      // Check if we can still interact with the browser
      // This is a synchronous check that should be fast
      const contexts = this.browser.contexts();
      if (!contexts || contexts.length === 0) {
        // No contexts available, cannot reuse
        return false;
      }

      return true;
    } catch (e) {
      console.error("[BrowserDriver] Error checking browser state:", e);
      return false;
    }
  }

  /**
   * Reuse existing context and reset pages
   */
  async reuseContext(): Promise<Page> {
    if (!this.canReuseContext()) {
      throw new Error("No context available to reuse");
    }

    // Reusing existing browser context
    metrics.recordBrowserEvent("reuse");

    try {
      // Validate browser and context are still alive
      if (!this.browser || !this.browser.isConnected()) {
        console.error("[BrowserDriver] Browser is not connected, cannot reuse context");
        throw new Error("Browser is not connected");
      }

      if (!this.context) {
        console.error("[BrowserDriver] Context is null, cannot reuse");
        throw new Error("Context is null");
      }

      // Test context responsiveness
      try {
        await this.context.pages();
      } catch (e) {
        console.error("[BrowserDriver] Context is not responsive:", e);
        throw new Error("Context is not responsive");
      }

      // Clear all pages except the first one
      for (const [tabId, page] of this.pages.entries()) {
        if (tabId !== 0) {
          try {
            await page.close();
          } catch (e) {
            console.warn(`[BrowserDriver] Error closing tab ${tabId}:`, e);
          }
        }
      }

      // Reset to single page
      const page = this.pages.get(0);
      if (!page) {
        console.error("[BrowserDriver] Main page not found, creating new one");
        // Create a new page if the main one is gone
        const newPage = await this.context.newPage();
        this.pages.clear();
        this.pages.set(0, newPage);
        await this.setupPageHandlers(newPage, 0);
        return newPage;
      }

      // Validate page is still responsive
      try {
        await page.evaluate(() => true);
      } catch (e) {
        console.error("[BrowserDriver] Main page is not responsive, creating new one");
        const newPage = await this.context.newPage();
        this.pages.clear();
        this.pages.set(0, newPage);
        await this.setupPageHandlers(newPage, 0);
        return newPage;
      }

      // Navigate to blank page to clear state
      try {
        await page.goto("about:blank", { timeout: 5000 });
      } catch (e) {
        console.warn("[BrowserDriver] Error navigating to blank page:", e);
      }

      // Clear the tab map and re-add main page
      this.pages.clear();
      this.pages.set(0, page);
      this.currentTabId = 0;

      // Context reuse successful
      return page;
    } catch (error) {
      console.error("[BrowserDriver] Failed to reuse context:", error);
      // Reset state to allow fresh launch
      this.browser = null;
      this.context = null;
      this.pages.clear();
      throw error;
    }
  }

  async launch(): Promise<Page> {
    // If persist mode and context exists, reuse it
    if (this.persistBrowser && this.canReuseContext()) {
      try {
        return await this.reuseContext();
      } catch (error) {
        console.warn("[BrowserDriver] Failed to reuse context, launching fresh:", error);
        // Fall through to launch new browser
      }
    }

    // Detect browser from environment
    const browserType = process.env['PW_BROWSER'] || 'chromium';
    this.browserName = browserType;

    // Select the appropriate browser
    let launchBrowser;
    switch (browserType) {
      case 'firefox':
        launchBrowser = firefox;
        break;
      case 'webkit':
        launchBrowser = webkit;
        break;
      default:
        launchBrowser = await getChromium();
        break;
    }

    // Prepare launch arguments per browser type
    let launchArgs: string[] = [];
    if (browserType === 'chromium') {
      // Get chrome flags from stealth config
      const chromeFlags = this.stealth.getChromeFlags();

      // If we have a proxy configured via RES_PROXY, filter out any --proxy-server flags
      const stealthProxy = this.stealth.getProxy();
      const filteredFlags = stealthProxy
        ? chromeFlags.filter(flag => !flag.startsWith('--proxy-server'))
        : chromeFlags;

      launchArgs = [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--use-fake-device-for-media-stream",  // Enable fake media devices
        "--use-fake-ui-for-media-stream",      // Auto-accept permission prompts
        ...(this.stealth.enabled ? ["--disable-blink-features=AutomationControlled"] : []),
        ...filteredFlags,
        ...(this.options.args || [])
      ];
    }
    // Firefox and WebKit have their own specific args if needed

    // Get proxy configuration early so we can filter args
    const proxy = this.stealth.getProxy();

    // If we have a proxy configured via RES_PROXY, filter out ALL --proxy-server flags
    if (proxy) {
      launchArgs = launchArgs.filter(arg => !arg.startsWith('--proxy-server'));
    }

    // Launch options
    const launchOptions: any = {
      headless: this.options.headless ?? true,
      args: launchArgs,
    };
    if (proxy) {
      launchOptions.proxy = proxy;
      // Using proxy from RES_PROXY environment variable
    }

    try {
      this.browser = await launchBrowser.launch(launchOptions);
    } catch (error) {
      if (proxy) {
        console.error("[BrowserDriver] Failed to launch browser with proxy configuration:", error);
        console.error("[BrowserDriver] Proxy details:", {
          server: proxy.server,
          hasAuth: !!(proxy.username && proxy.password)
        });
        throw new Error(`Browser launch failed with proxy: ${error instanceof Error ? error.message : String(error)}`);
      }
      throw error;
    }

    // Get user agent from pool or use provided
    let userAgent = this.options.userAgent;
    if (!userAgent && this.stealth.enabled) {
      userAgent = this.stealth.getRandomUserAgent();
    }

    // Get locale/timezone based on proxy if available
    const localeSettings = this.stealth.enabled && proxy
      ? this.stealth.getProxyLocale()
      : { locale: 'en-US', timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone };

    // Merge extra headers from options and stealth config (normalized)
    const extraHeaders: Record<string, string> = {};

    // Add options headers (normalized)
    if (this.options.extraHTTPHeaders) {
      for (const [key, value] of Object.entries(this.options.extraHTTPHeaders)) {
        extraHeaders[key.toLowerCase()] = value;
      }
    }

    // Add stealth headers (already normalized by getExtraHeaders)
    // Only add stealth headers that don't already exist (user headers take precedence)
    const stealthHeaders = this.stealth.getExtraHeaders();
    for (const [key, value] of Object.entries(stealthHeaders)) {
      if (!(key in extraHeaders)) {
        extraHeaders[key] = value;
      }
    }

    const contextOptions: Record<string, unknown> = {
      viewport: this.options.viewport ?? { width: 1280, height: 720 },
      userAgent,
      ...(Object.keys(extraHeaders).length > 0 ? { extraHTTPHeaders: extraHeaders } : {}),
      ...(this.stealth.enabled ? localeSettings : {})
    };

    if (this.options.recordVideo) {
      contextOptions['recordVideo'] = {
        dir: "/tmp/videos",
        size: this.options.viewport ?? { width: 1280, height: 720 },
      };
    }

    this.context = await this.browser!.newContext(contextOptions);

    // Grant microphone permissions for all origins
    await this.context.grantPermissions(['microphone']);

    const page = await this.context.newPage();
    this.pages.set(0, page);
    this.currentTabId = 0;

    // Browser page created

    // Setup page event handlers
    await this.setupPageHandlers(page, 0);

    // Inject canvas spoof if stealth enabled
    if (this.stealth.enabled) {
      try {
        const __dirname = dirname(fileURLToPath(import.meta.url));
        const canvasSpoofPath = join(__dirname, '../utils/canvasSpoof.js');
        await page.addInitScript({ path: canvasSpoofPath });
      } catch (error) {
        console.error("[BrowserDriver] Failed to inject canvas spoof:", error);
      }
    }

    // Auto-inject recorder in STUDIO_MODE
    if (process.env['STUDIO_MODE'] === '1' || process.env['STUDIO_MODE'] === 'true') {
      try {
        const recorderScript = await this.getRecorderScript();
        await page.addInitScript(recorderScript);
        // Recorder script injected for Studio mode
      } catch (error) {
        console.error("[BrowserDriver] Failed to inject recorder script:", error);
      }
    }

    this.context.on("close", async () => {
      if (!this.isRelaunching && !this.persistBrowser) {
        console.error("[BrowserDriver] Context closed unexpectedly!");
        await this.handlePageCrash();
      } else if (this.persistBrowser) {
        // Context closed in persistent mode - will create new one on next use
        // Reset state to allow fresh launch on next use
        this.context = null;
        this.browser = null; // Also reset browser reference as it's likely dead
        this.pages.clear();
      }
    });

    return page;
  }

  async close(): Promise<void> {
    this.isRelaunching = true; // Prevent crash handler from triggering
    this.stopFrameStream();

    // In persistent mode, just clean up but don't close browser
    if (this.persistBrowser) {
      // Persistent mode - keeping browser open

      // Navigate all pages to blank
      for (const page of this.pages.values()) {
        try {
          await page.goto("about:blank");
        } catch (e) {
          // Ignore navigation errors
        }
      }

      return;
    }

    // Normal close - shut down everything
    // Close all pages
    for (const page of this.pages.values()) {
      await page.close();
    }
    this.pages.clear();

    if (this.context) {
      await this.context.close();
      this.context = null;
    }

    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }

  private async handlePageCrash(): Promise<void> {
    if (this.isRelaunching) {
      return;
    }

    this.isRelaunching = true;
    // Starting page recovery
    metrics.recordBrowserEvent("crash");

    try {
      // Save URLs from all tabs
      const tabUrls = new Map<number, string>();
      for (const [tabId, page] of this.pages.entries()) {
        try {
          tabUrls.set(tabId, page.url());
        } catch (e) {
          // Page might be dead
        }
      }

      // Close all pages and context without triggering handlers
      try {
        for (const page of this.pages.values()) {
          await page.close();
        }
        this.pages.clear();

        if (this.context) {
          await this.context.close();
          this.context = null;
        }
      } catch (e) {
        // Ignore errors during cleanup
      }

      // Create new context and page
      const contextOptions: Record<string, unknown> = {
        viewport: this.options.viewport ?? { width: 1280, height: 720 },
        userAgent: this.options.userAgent,
      };

      // Normalize headers for crash recovery
      if (this.options.extraHTTPHeaders) {
        const normalizedHeaders: Record<string, string> = {};
        for (const [key, value] of Object.entries(this.options['extraHTTPHeaders'])) {
          normalizedHeaders[key.toLowerCase()] = value;
        }
        contextOptions['extraHTTPHeaders'] = normalizedHeaders;
      }

      if (this.options.recordVideo) {
        contextOptions['recordVideo'] = {
          dir: "/tmp/videos",
          size: this.options.viewport ?? { width: 1280, height: 720 },
        };
      }

      this.context = await this.browser!.newContext(contextOptions);

      // Recreate tabs and restore URLs
      for (const [tabId, url] of tabUrls.entries()) {
        const page = await this.context.newPage();
        this.pages.set(tabId, page);
        await this.setupPageHandlers(page, tabId);

        // Re-inject recorder if in STUDIO_MODE
        if (process.env['STUDIO_MODE'] === '1' || process.env['STUDIO_MODE'] === 'true') {
          try {
            const recorderScript = await this.getRecorderScript();
            await page.addInitScript(recorderScript);
          } catch (error) {
            console.error(`[BrowserDriver] Failed to re-inject recorder script in tab ${tabId}:`, error);
          }
        }

        // Navigate to last URL if available
        if (url && url !== "about:blank") {
          try {
            await page.goto(url);
            // Restored tab
          } catch (e) {
            console.error(`[BrowserDriver] Failed to restore URL in tab ${tabId}:`, e);
          }
        }
      }

      // If no tabs were restored, create a new one
      if (this.pages.size === 0) {
        const page = await this.context.newPage();
        this.pages.set(0, page);
        await this.setupPageHandlers(page, 0);
      }

      // Notify observers
      if (this.crashHandler) {
        this.crashHandler({ event: "pageReloaded" });
      }

      // Page recovery complete
      metrics.recordBrowserEvent("recovery");
    } catch (error) {
      console.error("[BrowserDriver] Failed to recover from crash:", error);
      throw error;
    } finally {
      this.isRelaunching = false;
    }
  }

  setCrashHandler(handler: (event: { event: string }) => void): void {
    this.crashHandler = handler;
  }

  /**
   * Get the viewport size of the current page
   */
  viewportSize(tabId?: number): { width: number; height: number } | null {
    const page = this.pages.get(tabId ?? this.currentTabId);
    if (!page) {
      return null;
    }
    return page.viewportSize();
  }

  /**
   * Get current page (overloaded to work without params for controlClient)
   */
  getPage(tabId?: number): Page | null {
    if (tabId === undefined) {
      // When called without params, return current page
      return this.pages.get(this.currentTabId) || null;
    }
    const page = this.pages.get(tabId);
    if (!page) {
      throw new Error(`Tab ${tabId} not found. Available tabs: ${Array.from(this.pages.keys()).join(", ")}`);
    }
    return page;
  }

  async openTab(): Promise<number> {
    if (!this.context) {
      throw new Error("Browser not launched. Call launch() first.");
    }

    const tabId = Math.max(-1, ...Array.from(this.pages.keys())) + 1;
    const page = await this.context.newPage();
    this.pages.set(tabId, page);
    await this.setupPageHandlers(page, tabId);

    // Inject recorder if in STUDIO_MODE
    if (process.env['STUDIO_MODE'] === '1' || process.env['STUDIO_MODE'] === 'true') {
      try {
        const recorderScript = await this.getRecorderScript();
        await page.addInitScript(recorderScript);
      } catch (error) {
        console.error(`[BrowserDriver] Failed to inject recorder in new tab ${tabId}:`, error);
      }
    }

    // Opened new tab
    metrics.recordTabCount(this.pages.size);
    return tabId;
  }

  async closeTab(tabId: number): Promise<void> {
    if (tabId === 0) {
      throw new Error("Cannot close the main tab (tab 0)");
    }

    const page = this.pages.get(tabId);
    if (!page) {
      throw new Error(`Tab ${tabId} not found`);
    }

    await page.close();
    this.pages.delete(tabId);
    // Closed tab
    metrics.recordTabCount(this.pages.size);
  }

  getTabIds(): number[] {
    return Array.from(this.pages.keys()).sort((a, b) => a - b);
  }

  private async setupPageHandlers(page: Page, tabId: number): Promise<void> {
    // Set up console logging
    page.on("console", () => {
      // Browser console message
    });

    // Set up error handling
    page.on("pageerror", (error) => {
      console.error(`[Browser Error Tab ${tabId}]`, error);
    });

    // Set up crash detection
    page.on("crash", async () => {
      console.error(`[BrowserDriver] Page in tab ${tabId} crashed! Attempting to relaunch...`);
      await this.handlePageCrash();
    });

    // Inject canvas spoof for new tabs if stealth enabled
    if (this.stealth.enabled && tabId !== 0) {
      try {
        const __dirname = dirname(fileURLToPath(import.meta.url));
        const canvasSpoofPath = join(__dirname, '../utils/canvasSpoof.js');
        await page.addInitScript({ path: canvasSpoofPath });
      } catch (error) {
        console.error(`[BrowserDriver] Failed to inject canvas spoof in tab ${tabId}:`, error);
      }
    }

    // Enhance page with stealth capabilities
    this.enhancePageWithStealth(page);
  }

  /**
   * Start streaming frames at specified FPS
   * @param callback Function to call with each frame
   * @param fps Frames per second (default 10 for better quality)
   */
  startFrameStream(
    callback: (frame: FrameEvent) => void,
    fps?: number,
  ): void {
    const page = this.pages.get(this.currentTabId);
    if (!page) {
      throw new Error("No active page. Call launch() first.");
    }

    // Use environment variable or default - reduced from 10 to 3 to prevent timeout errors
    // 3 FPS provides a good balance between responsiveness and performance
    const targetFps = fps || Number(process.env['FRAME_FPS']) || this.adaptiveFps;
    this.frameCallback = callback;

    // Reset adaptive tracking
    this.screenshotTimeouts = 0;

    // For non-chromium browsers, use screenshot interval approach
    if (this.browserName !== 'chromium') {
      let quality = 85;  // Initial quality

      const captureFrame = async (): Promise<void> => {
        try {
          // Skip if a screenshot is already in progress
          if (this.isScreenshotInProgress) {
            // Only log occasionally to avoid spam
            if (Math.random() < 0.1) { // 10% chance
              // Skipping frame - screenshot already in progress
            }
            return;
          }

            const page = this.pages.get(this.currentTabId);
            if (!page) return;

            // Skip frame if on about:blank or page not ready
            const currentUrl = page.url();
            if (!currentUrl || currentUrl === 'about:blank' || currentUrl === '') {
              return;
            }

            // Additional check: ensure page is actually loaded and responsive
            try {
              await page.evaluate(() => document.readyState);
            } catch (e) {
              // Page not ready yet, skip this frame
              return;
            }

            // Mark screenshot as in progress
            this.isScreenshotInProgress = true;
            const startTime = Date.now();

            const screenshot = await page.screenshot({
              type: "jpeg",
              quality: quality,  // Increased from 60 to 85
              fullPage: false,
              timeout: 3000,  // Reduced from 5000 to 3000
            });

            const viewport = page.viewportSize();
            if (!viewport) {
              this.isScreenshotInProgress = false;
              return;
            }

            const frame: FrameEvent = {
              event: "frame",
              data: screenshot.toString("base64"),
              timestamp: Date.now(),
              width: viewport.width,
              height: viewport.height,
            };

            this.frameCallback?.(frame);

            // Track screenshot performance
            const screenshotDuration = Date.now() - startTime;
            if (screenshotDuration > 1000) {
              // If screenshot took more than 1 second, reduce FPS
              this.adaptiveFps = Math.max(1, this.adaptiveFps - 0.5);
              quality = 70;  // Reduce from 85/90
              // Screenshot slow, reducing FPS
            } else if (screenshotDuration < 200 && this.adaptiveFps < targetFps) {
              // If screenshot is fast, gradually increase FPS
              this.adaptiveFps = Math.min(targetFps, this.adaptiveFps + 0.1);
              quality = 85; // Revert to original quality
            }
          } catch (error: any) {
            if (error.name === 'TimeoutError') {
              this.screenshotTimeouts++;
              if (this.screenshotTimeouts > 2) {
                // Reduce quality on repeated timeouts
                quality = 70;  // Reduce from 85/90
                // Reducing screenshot quality due to timeouts
              }
              console.error("[Frame Stream] Screenshot timeout", { timeouts: this.screenshotTimeouts });

              // If we get too many timeouts, reduce FPS significantly
              if (this.screenshotTimeouts > 3) {
                this.adaptiveFps = 1;
                quality = 70; // Reduce from 85/90
                // Too many timeouts, reducing to 1 FPS
              }
            } else {
              console.error("[Frame Stream Error]", error);
            }
          } finally {
            // Always mark screenshot as complete
            this.isScreenshotInProgress = false;
          }
        };

      // Use recursive setTimeout for dynamic interval adjustment
      const scheduleNextFrame = () => {
        this.frameStreamInterval = setTimeout(() => {
          captureFrame().then(() => {
            // Schedule next frame only after current one completes
            if (this.frameCallback) {
              scheduleNextFrame();
            }
          });
        }, 1000 / this.adaptiveFps);
      };

      // Force initial frame immediately
      captureFrame().then(() => {
        // Start the regular streaming after initial frame
        scheduleNextFrame();
      });
    } else {
      // For chromium, use WebP for better compression and quality

      const captureFrame = async (): Promise<void> => {
        try {
          // Skip if a screenshot is already in progress
            if (this.isScreenshotInProgress) {
              // Only log occasionally to avoid spam
              if (Math.random() < 0.1) { // 10% chance
                // Skipping frame - screenshot already in progress
              }
              return;
            }

            const page = this.pages.get(this.currentTabId);
            if (!page) return;

            // Skip frame if on about:blank or page not ready
            const currentUrl = page.url();
            if (!currentUrl || currentUrl === 'about:blank' || currentUrl === '') {
              return;
            }

            // Additional check: ensure page is actually loaded and responsive
            try {
              await page.evaluate(() => document.readyState);
            } catch (e) {
              // Page not ready yet, skip this frame
              return;
            }

            // Mark screenshot as in progress
            this.isScreenshotInProgress = true;
            const startTime = Date.now();

            // Add hard timeout to prevent indefinite hangs
            const hardTimeout = 5000; // 5 seconds max
            const timeoutPromise = new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('Screenshot hard timeout')), hardTimeout)
            );

            let screenshot: Buffer;
            try {
              screenshot = await Promise.race([
                page.screenshot({
                  type: "webp" as any,  // WebP provides better quality at same file size
                  quality: 90,  // Increased from 80 to 90
                  fullPage: false,
                  timeout: 3000,  // Reduced from 5000 to 3000
                }),
                timeoutPromise
              ]);
            } catch (webpError: any) {
              // Fallback to JPEG if WebP not supported or times out
              try {
                screenshot = await Promise.race([
                  page.screenshot({
                    type: "jpeg",
                    quality: 90,  // Increased quality
                    fullPage: false,
                    timeout: 3000,  // Reduced from 5000 to 3000
                  }),
                  timeoutPromise
                ]);
              } catch (jpegError: any) {
                // If both fail, skip this frame
                console.error('[Frame Stream] Screenshot failed:', jpegError);
                if (jpegError.name === 'TimeoutError') {
                  this.screenshotTimeouts++;
                  if (this.screenshotTimeouts > 3) {
                    this.adaptiveFps = 1;
                    // Too many timeouts, reducing to 1 FPS
                  }
                }
                this.isScreenshotInProgress = false;
                return;
              }
            }

            const viewport = page.viewportSize();
            if (!viewport) {
              this.isScreenshotInProgress = false;
              return;
            }

            const frame: FrameEvent = {
              event: "frame",
              data: screenshot.toString("base64"),
              timestamp: Date.now(),
              width: viewport.width,
              height: viewport.height,
            };

            this.frameCallback?.(frame);

            // Track screenshot performance
            const screenshotDuration = Date.now() - startTime;
            if (screenshotDuration > 1000) {
              // If screenshot took more than 1 second, reduce FPS
              this.adaptiveFps = Math.max(1, this.adaptiveFps - 0.5);
              // Screenshot slow, reducing FPS
            } else if (screenshotDuration < 200 && this.adaptiveFps < targetFps) {
              // If screenshot is fast, gradually increase FPS
              this.adaptiveFps = Math.min(targetFps, this.adaptiveFps + 0.1);
            }
          } catch (error) {
            console.error("[Frame Stream Error]", error);
          } finally {
            // Always mark screenshot as complete
            this.isScreenshotInProgress = false;
          }
        };

      // Use recursive setTimeout for dynamic interval adjustment
      const scheduleNextFrame = () => {
        this.frameStreamInterval = setTimeout(() => {
          captureFrame().then(() => {
            // Schedule next frame only after current one completes
            if (this.frameCallback) {
              scheduleNextFrame();
            }
          });
        }, 1000 / this.adaptiveFps);
      };

      // Force initial frame immediately
      captureFrame().then(() => {
        // Start the regular streaming after initial frame
        scheduleNextFrame();
      });
    }
  }

  stopFrameStream(): void {
    if (this.frameStreamInterval) {
      clearTimeout(this.frameStreamInterval);
      this.frameStreamInterval = null;
    }
    this.frameCallback = null;
    this.isScreenshotInProgress = false;
    // Reset adaptive FPS for next session
    this.adaptiveFps = 3;
    this.screenshotTimeouts = 0;
  }

  /**
   * Take a screenshot on demand
   */
  async screenshot(fullPage: boolean = false, tabId?: number): Promise<Buffer> {
    const page = this.pages.get(tabId ?? this.currentTabId);
    if (!page) {
      throw new Error("No page available for screenshot");
    }

    return await page.screenshot({
      type: "png",
      fullPage,
    });
  }

  /**
   * Get current page URL
   */
  url(tabId?: number): string {
    const page = this.pages.get(tabId ?? this.currentTabId);
    if (!page) {
      throw new Error("No page available");
    }
    return page.url();
  }

  /**
   * Get page title
   */
  async title(tabId?: number): Promise<string> {
    const page = this.pages.get(tabId ?? this.currentTabId);
    if (!page) {
      throw new Error("No page available");
    }
    return await page.title();
  }

  setCurrentTab(tabId: number): void {
    if (!this.pages.has(tabId)) {
      throw new Error(`Tab ${tabId} does not exist`);
    }
    this.currentTabId = tabId;
    // Switched to tab
  }

  /**
   * Get the recorder script to inject
   */
  private async getRecorderScript(): Promise<string> {
    const __dirname = dirname(fileURLToPath(import.meta.url));

    try {
      // Try compiled version first
      const recorderPath = join(__dirname, "../dist/record/recorder.js");
      const recorderBundle = readFileSync(recorderPath, "utf-8");

      // Wrap it in an IIFE to avoid polluting global scope
      return `
        (function() {
          ${recorderBundle}
          // Recorder script loaded in Studio mode
        })();
      `;
    } catch (error) {
      // Fallback to source if compiled doesn't exist
      try {
        const sourcePath = join(__dirname, "../record/recorder.js");
        const recorderBundle = readFileSync(sourcePath, "utf-8");
        return `
          (function() {
            ${recorderBundle}
            // Recorder script loaded from source in Studio mode
          })();
        `;
      } catch (err) {
        // If neither exists, return a stub
        console.warn("[BrowserDriver] Recorder script not found, using stub");
        return `
          window.__keystoneRecorder = {
            startRecording: () => {},
            stopRecording: () => ({ events: [] }),
            isRecording: false
          };
        `;
      }
    }
  }

  /**
   * Add human-like input capabilities to a page
   */
  enhancePageWithStealth(page: Page): void {
    if (!this.stealth.enabled) return;

    // Add humanType method
    (page as any).humanType = async (selector: string, text: string): Promise<void> => {
      const element = typeof selector === 'string' ? await page.$(selector) : selector;
      if (!element) throw new Error(`Element not found: ${selector}`);

      const delay = this.stealth!.humanDelayMs;
      for (const char of text) {
        await element.type(char, { delay: Math.max(50, delay * (0.7 + Math.random() * 0.6)) });
      }
    };

    // Add humanClick method with ghost-cursor
    (page as any).humanClick = async (selector: string): Promise<void> => {
      const element = typeof selector === 'string' ? await page.$(selector) : selector;
      if (!element) throw new Error(`Element not found: ${selector}`);

      try {
        // Lazy-load ghost-cursor to avoid import issues
        const ghostCursorModule = await import('ghost-cursor-playwright');
        const { createCursor } = ghostCursorModule;
        const cursor = await createCursor(page);

        if (typeof selector === 'string') {
          await cursor.actions.move({ targetElem: selector });
          await cursor.actions.click();
        } else {
          // For element handle, get bounding box
          const box = await element.boundingBox();
          if (box) {
            await cursor.actions.moveTo({
              destination: { x: box.x + box.width / 2, y: box.y + box.height / 2 }
            });
            await cursor.actions.click();
          }
        }
      } catch (error) {
        // Fallback to regular click with delay
        console.warn('[BrowserDriver] Ghost cursor failed, using fallback:', error);
        await page.waitForTimeout(Math.floor(Math.random() * 300) + 100);
        await element.click();
      }
    };
  }
}
