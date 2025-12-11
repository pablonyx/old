import { createServer } from "http";
import { BrowserDriver } from "./core/browserDriver.js";
import { createElementCache } from "./core/cacheFactory.js";
import { createStepRepo } from "./core/stepRepoFactory.js";
import { createContext, createConsoleLogger } from "./core/context.js";
import type { RunnerContext } from "./core/context.js";
import { HandlerRegistry } from "./core/dispatcher.js";
import { RunnerWebSocketServer } from "./ws/server.js";
import { observe } from "./observe/observeHandler.js";
import { connectControlChannel } from "./core/controlClient.js";
import { Recorder } from "./record/recorder.js";
import { initArtifactCollector } from "./core/artifactCollector.js";
import { RrwebRecorder } from "./core/rrwebRecorder.js";
import { ConsoleCollector } from "./core/consoleCollector.js";
import { NetworkCollector } from "./core/networkCollector.js";
import { StealthConfig, type SuiteConfig } from "./core/config.js";
import { readFileSync, existsSync } from "fs";
import * as dotenv from "dotenv";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { initSentry } from "./utils/sentry.js";

async function main(): Promise<void> {
  // Initialize Sentry before anything else
  initSentry();

  const sessionId = process.env['SESSION_ID'] || 'unknown';
  const logger = createConsoleLogger(`[Runner v2][${sessionId}] `);

  logger.info("Starting Runner v2...", {
    sessionId,
    persistBrowser: process.env['PERSIST_BROWSER'] === 'true',
    controlWs: process.env['CONTROL_WS'] || 'none',
    isWarmRunner: sessionId.startsWith('warm-')
  });

  // Load suite configuration if provided
  const suiteConfig = loadSuiteConfiguration(logger);

  // Create stealth config instance for this run
  const stealth = new StealthConfig(process.env, suiteConfig);

  // Initialize core components
  // Default to headless in containers (no DISPLAY) or when HEADLESS is not explicitly "false"
  const isInContainer = !process.env['DISPLAY'] && process.env['CONTAINER'] !== 'false';
  const headlessDefault = isInContainer || process.env['HEADLESS'] !== "false";

  const browserOptions = {
    headless: headlessDefault,
    viewport: {
      width: Number(process.env['VIEWPORT_WIDTH']) || 1280,
      height: Number(process.env['VIEWPORT_HEIGHT']) || 720,
    },
    recordVideo: process.env['RECORD_VIDEO'] === "true",
    stealth: stealth, // Pass stealth config to browser driver
    // Add User-Agent to match your browser
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
    // Add extra headers that Cloudflare might check
    extraHTTPHeaders: {
      'sec-ch-ua': '"Not)A;Brand";v="8", "Chromium";v="138", "Google Chrome";v="138"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"macOS"',
      'accept-language': 'en-US,en;q=0.9,es;q=0.8',
    }
  };

  logger.info("Browser options configured", { browserOptions });

  // Use shared instance in persistent mode
  const browserDriver = process.env['PERSIST_BROWSER'] === 'true'
    ? BrowserDriver.getSharedInstance(browserOptions)
    : new BrowserDriver(browserOptions);

  logger.info("Browser driver initialized", {
    isSharedInstance: process.env['PERSIST_BROWSER'] === 'true'
  });

  // Create caches with Redis support if available
  const runId = process.env['RUN_ID'] || "local";
  const redisUrl = process.env['REDIS_URL'];

  logger.info("Initializing caches", { runId, hasRedis: !!redisUrl });

  const elementCache = await createElementCache({
    redisUrl: redisUrl || '',
    logger,
    keyPrefix: `runner:element:${runId}:`,
  });

  logger.info("Element cache created");

  const stepRepo = await createStepRepo({
    redisUrl: redisUrl || '',
    runId,
    logger,
    keyPrefix: `runner:steps:`,
  });

  logger.info("Step repository created");

  const registry = new HandlerRegistry();
  logger.info("Handler registry created");

  try {
    // Launch browser
    logger.info("Launching browser...");
    const page = await browserDriver.launch();
    logger.info("Browser launched", { url: page.url() });

    // Manual cookies are now loaded from environment variables (ENV_COOKIE_* or AUTH_CONTEXT)
    // See documentation for how to pass authentication cookies

    // Apply auth context if provided
    const authContext = process.env['AUTH_CONTEXT'];
    if (authContext) {
      logger.info(`[AUTH CONTEXT] Found AUTH_CONTEXT environment variable, size: ${authContext.length} bytes`);
      try {
        const context = JSON.parse(authContext);
        logger.info("[AUTH CONTEXT] Applying saved auth context", {
          cookieCount: context.cookies?.length || 0,
          localStorageKeys: Object.keys(context.localStorage || {}).length,
          sessionStorageKeys: Object.keys(context.sessionStorage || {}).length,
          savedAt: context.savedAt
        });

        // Apply cookies
        if (context.cookies && context.cookies.length > 0) {
          // Log cookie domains for debugging
          const cookieDomains = new Set<string>();
          context.cookies.forEach((cookie: any) => {
            if (cookie.domain) cookieDomains.add(cookie.domain);
          });

          logger.info(`[AUTH CONTEXT] Applying ${context.cookies.length} cookies from domains: ${Array.from(cookieDomains).join(', ')}`);
          await page.context().addCookies(context.cookies);
          logger.info(`[AUTH CONTEXT] Successfully applied ${context.cookies.length} cookies`);
        } else {
          logger.info("[AUTH CONTEXT] No cookies to apply");
        }

        // Apply localStorage and sessionStorage
        if (context.localStorage || context.sessionStorage) {
          const localStorageCount = Object.keys(context.localStorage || {}).length;
          const sessionStorageCount = Object.keys(context.sessionStorage || {}).length;

          logger.info(`[AUTH CONTEXT] Applying ${localStorageCount} localStorage and ${sessionStorageCount} sessionStorage items`);

          const localStorage = context.localStorage;

          if (localStorage.length > 0) {
            logger.info("[AUTH CONTEXT] Applying localStorage", { localStorage });
          }
          await page.addInitScript((storage) => {
            // Apply localStorage
            if (storage.localStorage) {
              for (const [key, value] of Object.entries(storage.localStorage)) {
                try {
                  window.localStorage.setItem(key, value as string);
                } catch (e) {
                  console.error('Failed to set localStorage item:', key, e);
                }
              }
            }

            // Apply sessionStorage
            if (storage.sessionStorage) {
              for (const [key, value] of Object.entries(storage.sessionStorage)) {
                try {
                  window.sessionStorage.setItem(key, value as string);
                } catch (e) {
                  console.error('Failed to set sessionStorage item:', key, e);
                }
              }
            }
          }, { localStorage: context.localStorage, sessionStorage: context.sessionStorage });
          logger.info("[AUTH CONTEXT] Successfully applied localStorage and sessionStorage");
        } else {
          logger.info("[AUTH CONTEXT] No localStorage or sessionStorage to apply");
        }

        logger.info("[AUTH CONTEXT] Auth context application completed successfully");
      } catch (error) {
        logger.error("[AUTH CONTEXT] Failed to apply auth context", {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    } else {
      logger.info("[AUTH CONTEXT] No AUTH_CONTEXT environment variable found");
    }

    // Apply cookies from individual environment variables
    try {
      interface CookieParams {
        name: string;
        value: string;
        domain?: string;
        path?: string;
        expires?: number;
        httpOnly?: boolean;
        secure?: boolean;
        sameSite?: 'Strict' | 'Lax' | 'None';
      }

      const envCookies: CookieParams[] = [];

      // Look for ENV_COOKIE_* variables
      for (const [key, value] of Object.entries(process.env)) {
        if (key.startsWith('ENV_COOKIE_') && value) {
          const cookieName = key.substring('ENV_COOKIE_'.length);

          try {
            // First try to parse as JSON (for complex cookie objects)
            const cookieObj = JSON.parse(value);
            if (typeof cookieObj === 'object' && cookieObj.name && cookieObj.value) {
              envCookies.push(cookieObj);
            } else {
              logger.warn(`Invalid cookie JSON format for ${key}`, { value });
            }
          } catch {
            // If not JSON, treat as simple key=value
            // Parse domain from ENV_COOKIE_DOMAIN or use a default
            const domain = process.env['ENV_COOKIE_DOMAIN'];
            const path = process.env['ENV_COOKIE_PATH'] || '/';
            const secure = process.env['ENV_COOKIE_SECURE'] === 'true';
            const httpOnly = process.env['ENV_COOKIE_HTTPONLY'] === 'true';
            const sameSite = (process.env['ENV_COOKIE_SAMESITE'] as 'Strict' | 'Lax' | 'None') || 'Lax';

            const cookie: CookieParams = {
              name: cookieName,
              value: value,
              path,
              secure,
              httpOnly,
              sameSite
            };

            // Only add domain if it's defined
            if (domain) {
              cookie.domain = domain;
            }

            envCookies.push(cookie);
          }
        }
      }

      // Also support a single ENV_COOKIES variable with JSON array
      if (process.env['ENV_COOKIES']) {
        try {
          const parsedCookies = JSON.parse(process.env['ENV_COOKIES']);
          if (Array.isArray(parsedCookies)) {
            envCookies.push(...parsedCookies);
          }
        } catch (error) {
          logger.error("Failed to parse ENV_COOKIES", {
            error: error instanceof Error ? error.message : String(error)
          });
        }
      }

      if (envCookies.length > 0) {
        logger.info("Applying cookies from environment variables", {
          cookieCount: envCookies.length,
          cookieNames: envCookies.map(c => c.name)
        });

        await page.context().addCookies(envCookies);
        logger.info(`Applied ${envCookies.length} cookies from environment variables`);
      }
    } catch (error) {
      logger.error("Failed to apply cookies from environment variables", {
        error: error instanceof Error ? error.message : String(error)
      });
    }
    logger.info("Cookies segment done")

    // Handle initial navigation based on auth context and URLs
    const loginStartUrl = process.env['LOGIN_START_URL'];
    const baseUrl = process.env['BASE_URL'] || process.env['SITE_URL'];
    const isAuthModule = process.env['IS_AUTH_MODULE'] === 'true';
    const expectedRedirectUrl = process.env['EXPECTED_REDIRECT_URL'];

    // Auth strategy environment variables
    const authStrategyShouldValidate = process.env['AUTH_STRATEGY_SHOULD_VALIDATE'] === 'true';
    const authStrategyShouldRunAuth = process.env['AUTH_STRATEGY_SHOULD_RUN_AUTH'] === 'true';
    const authStrategyInitialUrl = process.env['AUTH_STRATEGY_INITIAL_URL'];
    const authStrategyExpectedRedirect = process.env['AUTH_STRATEGY_EXPECTED_REDIRECT'];
    const authStrategySkipSteps = process.env['AUTH_STRATEGY_SKIP_STEPS'];

    // Log auth strategy
    if (authStrategyInitialUrl) {
      logger.info("[AUTH STRATEGY] Using auth strategy for navigation", {
        shouldValidate: authStrategyShouldValidate,
        shouldRunAuth: authStrategyShouldRunAuth,
        initialUrl: authStrategyInitialUrl,
        expectedRedirect: authStrategyExpectedRedirect,
        skipSteps: authStrategySkipSteps
      });
    }

    // Determine initial navigation URL
    let initialUrl: string | undefined;

    // Use auth strategy if available
    if (authStrategyInitialUrl) {
      initialUrl = authStrategyInitialUrl;
      logger.info("[AUTH STRATEGY] Using strategy-determined initial URL", { initialUrl });
    } else if (isAuthModule) {
      // Fallback: Special handling for auth modules
      if (loginStartUrl) {
        // If auth module has login_start_url configured, use it
        initialUrl = loginStartUrl;
        logger.info("Auth module: navigating to configured login URL", { loginStartUrl });
      } else if (baseUrl && baseUrl !== 'about:blank') {
        // Otherwise navigate to base URL and wait for redirect
        initialUrl = baseUrl;
        logger.info("Auth module: no login URL configured, navigating to base URL and waiting for redirect", { baseUrl });
      }
    } else if (authContext && loginStartUrl) {
      // Fallback: If we have auth context and login start URL, navigate there first for validation
      initialUrl = loginStartUrl;
      logger.info("Auth context found, will navigate to login start URL for validation", { loginStartUrl });
    } else if (baseUrl && baseUrl !== 'about:blank') {
      // Fallback: Otherwise use base URL
      initialUrl = baseUrl;
      logger.info("No auth context or login URL, will navigate to base URL", { baseUrl });
    }

    // Perform initial navigation
    if (initialUrl) {
      try {
        await page.goto(initialUrl, {
          waitUntil: 'domcontentloaded',
          timeout: 30000
        });
        logger.info("Successfully navigated to initial URL", {
          url: initialUrl,
          currentUrl: page.url()
        });

        // Auth validation if strategy says we should validate
        if (authStrategyShouldValidate && authStrategyExpectedRedirect) {
          // Wait a bit for any redirects
          await page.waitForTimeout(500);

          const currentUrl = page.url();
          logger.info("[AUTH STRATEGY] Validating auth context", {
            currentUrl,
            expectedRedirect: authStrategyExpectedRedirect
          });

          // Check if we're at the expected redirect URL
          if (currentUrl.includes(authStrategyExpectedRedirect)) {
            logger.info("[AUTH STRATEGY] ✓ Auth validation successful - already at expected URL", {
              currentUrl,
              expectedRedirect: authStrategyExpectedRedirect
            });

            // Store validation result for later use by control client
            if (authStrategySkipSteps) {
              try {
                const skipSteps = JSON.parse(authStrategySkipSteps);
                logger.info("[AUTH STRATEGY] Auth steps will be skipped", { skipSteps });
                // Store in process env for now, will be moved to context after it's created
                process.env['AUTH_VALIDATION_PASSED'] = 'true';
                process.env['AUTH_STEPS_TO_SKIP'] = authStrategySkipSteps;
              } catch (e) {
                logger.error("[AUTH STRATEGY] Failed to parse skip steps", { error: e });
              }
            }
          } else {
            logger.info("[AUTH STRATEGY] ✗ Auth validation failed - not at expected URL", {
              currentUrl,
              expectedRedirect: authStrategyExpectedRedirect
            });
            // Auth module will need to run
            process.env['AUTH_VALIDATION_PASSED'] = 'false';
          }
        } else if (isAuthModule && !loginStartUrl && baseUrl) {
          // Fallback: Special handling for auth modules without login_start_url
          // Wait 500ms for any redirects
          logger.info("Auth module: waiting 500ms for potential redirect...");
          await page.waitForTimeout(500);

          const currentUrl = page.url();
          logger.info("Auth module: after wait, current URL is", { currentUrl });

          // Check if we were redirected to the expected redirect URL (meaning we're already logged in)
          if (expectedRedirectUrl && currentUrl.includes(expectedRedirectUrl)) {
            logger.warn("Auth module: already logged in (redirected to expected URL), auth steps may be skipped", {
              currentUrl,
              expectedRedirectUrl
            });
          }
        }
      } catch (error) {
        logger.warn("Failed to navigate to initial URL", {
          url: initialUrl,
          error: error instanceof Error ? error.message : String(error)
        });
        // Continue anyway - the test may navigate elsewhere
      }
    } else {
      logger.info("No initial URL to navigate to, starting with about:blank");
    }

    // Load handlers
    logger.info("Loading handlers...");
    await registry.loadHandlers();
    logger.info("Handlers loaded", { verbs: registry.getVerbs() });

    // Detect execution mode based on environment
    const executionModeEnv = process.env['EXECUTION_MODE'];
    const hasControlWs = !!process.env['CONTROL_WS'];
    const executionMode: 'studio' | 'background' =
      executionModeEnv === 'studio' ? 'studio' :
      executionModeEnv === 'background' ? 'background' :
      hasControlWs ? 'studio' : 'background'; // Default to studio if CONTROL_WS is set

    logger.info("Detected execution mode", { executionMode, hasControlWs, executionModeEnv });

    // Create context
    logger.info("Creating context...");
    const ctx = createContext(page, logger, runId, stepRepo, elementCache, observe, stealth, executionMode);

    // Initialize artifact collector
    initArtifactCollector(runId);
    logger.info("Artifact collector initialized");

    // Initialize variables from environment
    initializeVariables(ctx, logger);

    // Add browserDriver to context for controlClient to use
    (ctx as any).browserDriver = browserDriver;
    logger.info("Context created and browser driver attached");

    // Create and attach recorder for recording functionality
    const recorder = new Recorder(page, ctx);
    (ctx as any).recorder = recorder;
    logger.info("Recorder initialized and attached to context");

    // Initialize rrweb recorder (but don't start recording yet)
    const rrwebRecorder = new RrwebRecorder(page, logger);
    (ctx as any).rrwebRecorder = rrwebRecorder;
    logger.info("Rrweb recorder initialized (not recording yet)");

    // Initialize console collector
    const consoleCollector = new ConsoleCollector(logger);
    consoleCollector.setupListeners(page);
    (ctx as any).consoleCollector = consoleCollector;
    logger.info("Console collector initialized");

    // Initialize network collector
    const networkCollector = new NetworkCollector(logger);
    networkCollector.setupListeners(page);
    (ctx as any).networkCollector = networkCollector;
    logger.info("Network collector initialized");

    // Re-inject rrweb on page navigation
    page.on('framenavigated', async (frame) => {
      if (frame === page.mainFrame()) {
        logger.info("[Navigation] Main frame navigated to:", frame.url());

        // Update CURRENT_URL variable
        ctx.store.set('CURRENT_URL', frame.url());

        // Re-inject recording script if recording is active
        const recorder = (ctx as any).recorder;
        if (recorder && recorder.isActive()) {
          try {
            logger.info("[Navigation] Re-injecting recording script after navigation");
            // Wait for page to be ready
            await page.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => {});
            // Re-inject the recording script
            await recorder.reinjectScript();
          } catch (error) {
            logger.error("[Navigation] Failed to re-inject recording script", { error });
          }
        }

        // Re-inject rrweb on the new page if recording is active
        if (rrwebRecorder.isActive()) {
          try {
            // Wait for new page to be ready
            await page.waitForLoadState('domcontentloaded', { timeout: 5000 }).catch(() => {});

            // Re-inject rrweb script on new page
            await rrwebRecorder.inject();

            // Re-start recording (events are already being collected periodically)
            await page.evaluate(() => {
              const win = window as any;

              // Don't clear events array - preserve existing events
              if (!win.__rrwebEvents) {
                win.__rrwebEvents = [];
              }

              // Stop existing recording if any
              if (win.__rrwebStop && typeof win.__rrwebStop === 'function') {
                win.__rrwebStop();
              }

              // Start recording with forced checkout
              win.__rrwebStop = win.rrweb.record({
                emit: (event: any) => {
                  win.__rrwebEvents.push(event);
                },
                checkoutEveryNms: 10 * 1000, // Take a full snapshot every 10 seconds
                checkoutEveryNth: 200, // Take a full snapshot every 200 events
                checkout: true, // Force a full snapshot immediately
                maskAllInputs: false,
                recordCanvas: true,
                inlineStylesheet: true,
                blockClass: 'rr-block',
                blockSelector: null,
                ignoreClass: 'rr-ignore',
                maskTextClass: 'rr-mask',
                maskTextSelector: null,
                maskAllText: false,
                maskInputOptions: { password: true },
                slimDOMOptions: {},
                sampling: {
                  mousemove: false,
                  mouseInteraction: true,
                  scroll: 150,
                  media: 800,
                  input: 'last'
                },
                recordCrossOriginIframes: false,
                recordAfter: 'DOMContentLoaded',
                packFn: undefined,
                mousemoveWait: 50,
                hooks: {}
              });

              // Re-started recording after navigation
            });

            logger.info("[Navigation] Re-injected rrweb after navigation");
          } catch (error) {
            logger.error("[Navigation] Failed to re-inject rrweb after navigation", { error });
          }
        }
      }
    });

    // Check if we should run in client mode
    const controlWs = process.env['CONTROL_WS'];
    if (controlWs) {
      // Client mode - connect to backend WebSocket
      logger.info("Running in client mode, connecting to control WebSocket", { url: controlWs });

      try {
        await connectControlChannel(ctx, registry, {
          controlWs,
          onClose: async (hasExecutedSessionEnd?: boolean) => {
            logger.warn("Control channel closed", { hasExecutedSessionEnd });

            // If we haven't executed SESSION_END yet, do it now
            if (!hasExecutedSessionEnd) {
              try {
                const { getArtifactCollector } = await import("./core/artifactCollector.js");
                const artifactCollector = getArtifactCollector();

                if (artifactCollector) {
                  logger.info("Executing emergency SESSION_END cleanup before shutdown");
                  const { execute } = await import("./handlers/SESSION_END.js");
                  await execute(
                    {
                      id: "emergency-session-end",
                      verb: "SESSION_END",
                      args: {},
                      targetTab: 0
                    },
                    ctx
                  );
                }
              } catch (error) {
                logger.error("Failed to execute emergency SESSION_END", { error });
              }
            }

            logger.info("Shutting down runner...");
            process.exit(1);
          }
        });
        logger.info("Control client connected successfully");

        // Set up graceful shutdown
        const shutdown = async () => {
          logger.info("Shutting down runner...");
          try {
            await browserDriver.close();
          } catch (error) {
            logger.error("Error closing browser:", { error });
          }
          process.exit(0);
        };

        process.on("SIGINT", shutdown);
        process.on("SIGTERM", shutdown);

        // Keep the process alive
        process.stdin.resume();
      } catch (error) {
        logger.error("Failed to connect to control channel", { error });
        // Clean up browser before exiting
        try {
          await browserDriver.close();
        } catch (e) {
          logger.error("Error closing browser after connection failure:", { error: e });
        }
        process.exit(1);
      }

      return; // Exit main() but keep process running
    }

    // Server mode - create HTTP server for health checks
    logger.info("Running in server mode");
    const httpPort = Number(process.env['HTTP_PORT'] || '8080');
    const httpServer = createServer((req, res) => {
      // Simple health check endpoint
      if (req.url === '/health' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          status: 'healthy',
          timestamp: new Date().toISOString(),
          browser: browserDriver ? 'ready' : 'not_ready',
          ws_port: process.env['WS_PORT'] || 9222,
          session_id: process.env['SESSION_ID'] || 'unknown'
        }));
      } else {
        res.writeHead(404);
        res.end('Not Found');
      }
    }).listen(httpPort);

    logger.info("HTTP server created with /health endpoint", { port: httpPort });

    // Start WebSocket server
    logger.info("Starting WebSocket server...");
    const wsServer = new RunnerWebSocketServer(ctx, browserDriver, registry, httpServer);

    logger.info("WebSocket server started", {
      wsPort: process.env['WS_PORT'] || 9222,
      httpPort: process.env['HTTP_PORT'],
    });

    // Handle shutdown
    const shutdown = async (signal: string): Promise<void> => {
      logger.info(`Received ${signal}, shutting down...`);

      try {
        logger.info("Closing WebSocket server...");
        await wsServer.close();
        logger.info("WebSocket server closed");

        logger.info("Closing browser driver...");
        await browserDriver.close();
        logger.info("Browser driver closed");

        logger.info("Closing HTTP server...");
        httpServer.close();
        logger.info("HTTP server closed");

        logger.info("Shutdown complete");
        process.exit(0);
      } catch (error) {
        logger.error("Error during shutdown", { error });
        process.exit(1);
      }
    };

    process.on("SIGINT", () => void shutdown("SIGINT"));
    process.on("SIGTERM", () => void shutdown("SIGTERM"));

    // Keep the process alive
    logger.info("Runner v2 is ready (server mode)");
  } catch (error) {
    logger.error("Failed to start", { error });
    logger.info("Closing browser driver due to startup failure...");
    try {
      await browserDriver.close();
    } catch (closeError) {
      logger.error("Error closing browser driver:", { error: closeError });
    }
    process.exit(1);
  }
}

/**
 * Initialize variables from environment into the context store
 */
function initializeVariables(ctx: RunnerContext, logger: ReturnType<typeof createConsoleLogger>): void {
  logger.info("Initializing variables from environment");

  // Log all environment variables for debugging
  logger.info("=== ALL ENVIRONMENT VARIABLES ===");
  const allEnvVars = Object.entries(process.env).sort(([a], [b]) => a.localeCompare(b));
  for (const [key, value] of allEnvVars) {
    // Mask sensitive values
    const maskedValue = key.includes('SECRET') || key.includes('PASSWORD') || key.includes('KEY') || key.includes('TOKEN')
      ? '***MASKED***'
      : value;
    logger.info(`ENV: ${key} = ${maskedValue}`);
  }
  logger.info("=== END ENVIRONMENT VARIABLES ===");

  // System variables
  const systemVars: Record<string, string> = {
    BASE_URL: process.env['BASE_URL'] || '',
    CURRENT_URL: ctx.page.url(),
    ENV_NAME: process.env['ENV_NAME'] || 'development'
  };

  // Store system variables
  logger.info("=== SYSTEM VARIABLES ===");
  for (const [key, value] of Object.entries(systemVars)) {
    ctx.store.set(key, value);
    logger.info(`System variable: ${key} = ${value}`);
  }

  // Transfer auth validation results from env to context
  if (process.env['AUTH_VALIDATION_PASSED']) {
    ctx.store.set('AUTH_VALIDATION_PASSED', process.env['AUTH_VALIDATION_PASSED']);
    logger.info(`[AUTH STRATEGY] Transferred AUTH_VALIDATION_PASSED = ${process.env['AUTH_VALIDATION_PASSED']}`);
  }
  if (process.env['AUTH_STEPS_TO_SKIP']) {
    ctx.store.set('AUTH_STEPS_TO_SKIP', process.env['AUTH_STEPS_TO_SKIP']);
    logger.info(`[AUTH STRATEGY] Transferred AUTH_STEPS_TO_SKIP = ${process.env['AUTH_STEPS_TO_SKIP']}`);
  }

  // Initialize organization variables (ORG_* prefix)
  logger.info("=== ORGANIZATION VARIABLES (ORG_*) ===");
  let orgVarCount = 0;
  const orgVars: Record<string, string> = {};

  // First, try to load from environment variables
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith('ORG_') && value) {
      const varName = key.substring(4); // Remove ORG_ prefix
      ctx.store.set(varName, value);
      orgVars[varName] = value;
      logger.info(`Organization variable: ${varName} = ${value}`);
      orgVarCount++;
    }
  }

  // If no org variables found, load defaults from file
  if (orgVarCount === 0) {
    logger.info("No organization variables found in environment, loading defaults...");
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = dirname(__filename);
    const defaultVarsPath = join(__dirname, '..', 'config', 'default-vars.env');

    if (existsSync(defaultVarsPath)) {
      logger.info(`Loading default variables from: ${defaultVarsPath}`);

      // Load the default vars file
      const defaultVars = dotenv.parse(readFileSync(defaultVarsPath, 'utf8'));

      // Add them to the store (these act as organization variables)
      for (const [key, value] of Object.entries(defaultVars)) {
        ctx.store.set(key, value);
        orgVars[key] = value;
        logger.info(`Default organization variable: ${key} = ${value}`);
        orgVarCount++;
      }

      logger.info(`Loaded ${orgVarCount} default organization variables`);
    } else {
      logger.info("No default variables file found");
    }
  } else {
    logger.info(`Total organization variables loaded: ${orgVarCount}`);
  }

  // Initialize scenario variables (SCENARIO_* prefix)
  logger.info("=== SCENARIO VARIABLES (SCENARIO_*) ===");
  let scenarioVarCount = 0;
  const scenarioVars: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith('SCENARIO_') && value) {
      const varName = key.substring(9); // Remove SCENARIO_ prefix
      ctx.store.set(varName, value);
      scenarioVars[varName] = value;
      logger.info(`Scenario variable: ${varName} = ${value}`);
      scenarioVarCount++;
    }
  }
  if (scenarioVarCount > 0) {
    logger.info(`Total scenario variables loaded: ${scenarioVarCount}`);
  } else {
    logger.info("No scenario variables found");
  }

  // Initialize suite variables (SUITE_* prefix)
  logger.info("=== SUITE VARIABLES (SUITE_*) ===");
  let suiteVarCount = 0;
  const suiteVars: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith('SUITE_') && value) {
      const varName = key.substring(6); // Remove SUITE_ prefix
      ctx.store.set(varName, value);
      suiteVars[varName] = value;
      logger.info(`Suite variable: ${varName} = ${value}`);
      suiteVarCount++;
    }
  }
  if (suiteVarCount > 0) {
    logger.info(`Total suite variables loaded: ${suiteVarCount}`);
  } else {
    logger.info("No suite variables found");
  }

  // Update CURRENT_URL when page navigates
  ctx.page.on('framenavigated', (frame) => {
    if (frame === ctx.page.mainFrame()) {
      const newUrl = frame.url();
      ctx.store.set('CURRENT_URL', newUrl);
      logger.debug(`Updated CURRENT_URL to: ${newUrl}`);
    }
  });

  logger.info("=== VARIABLE INITIALIZATION SUMMARY ===");
  logger.info(`Total variables in store: ${ctx.store.size}`);
  logger.info(`- System variables: ${Object.keys(systemVars).length}`);
  logger.info(`- Organization variables: ${orgVarCount}`);
  logger.info(`- Scenario variables: ${scenarioVarCount}`);
  logger.info(`- Suite variables: ${suiteVarCount}`);

  // Log final store contents
  logger.info("=== FINAL STORE CONTENTS ===");
  const storeEntries = Array.from(ctx.store.entries()).sort(([a], [b]) => a.localeCompare(b));
  for (const [key, value] of storeEntries) {
    logger.info(`Store variable: ${key} = ${value}`);
  }
  logger.info("=== END VARIABLE INITIALIZATION ===");
}

// Add global startScreencast function if not already there (move from wherever it is)
export async function startScreencast() {
  // Implementation to start sending frames
  // Screencast started
  // Your existing screencast logic
}

/**
 * Load suite configuration from environment or file
 */
function loadSuiteConfiguration(logger: ReturnType<typeof createConsoleLogger>): SuiteConfig {
  try {
    let config: SuiteConfig | null = null;

    // Try loading from SUITE_CONFIG environment variable (JSON)
    if (process.env['SUITE_CONFIG']) {
      try {
        config = JSON.parse(process.env['SUITE_CONFIG']);
        logger.info("[Config] Loaded suite configuration from SUITE_CONFIG env var", config);
      } catch (error) {
        logger.error("[Config] Failed to parse SUITE_CONFIG JSON", {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }

    // Try loading from file path
    if (!config && process.env['SUITE_CONFIG_PATH']) {
      try {
        const configContent = readFileSync(process.env['SUITE_CONFIG_PATH'], 'utf-8');
        config = JSON.parse(configContent);
        logger.info("[Config] Loaded suite configuration from file", {
          path: process.env['SUITE_CONFIG_PATH'],
          config
        });
      } catch (error) {
        logger.error("[Config] Failed to load suite configuration from file", {
          path: process.env['SUITE_CONFIG_PATH'],
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }

    // Log configuration if loaded
    if (config) {
      logger.info("[Config] Suite configuration loaded", {
        hasUserAgent: !!config.userAgent,
        extraHeaderCount: Object.keys(config.extraHeaders || {}).length,
        chromeFlagCount: (config.chromeFlags || []).length
      });
      return config;
    }

    return {}; // Return empty config if none loaded
  } catch (error) {
    logger.error("[Config] Unexpected error loading suite configuration", {
      error: error instanceof Error ? error.message : String(error)
    });
    return {};
  }
}

// Start the runner
main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
