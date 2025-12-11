import type { Page } from "playwright";
import type { ElementCache } from "./elementCache.js";
import type { StepRepo } from "./stepRepo.js";
import type { IElementCache } from "./cacheFactory.js";
import type { IStepRepo } from "./stepRepoFactory.js";
import { waitForDomSettle } from "./domSettle.js";
import type { ObserveOptions } from "../observe/observeHandler.js";
import type { Recorder } from "../record/recorder.js";
import type { RrwebRecorder } from "./rrwebRecorder.js";
import type { ConsoleCollector } from "./consoleCollector.js";
import type { NetworkCollector } from "./networkCollector.js";
import type { StealthConfig } from "./config.js";

export interface Logger {
  info(message: string, data?: unknown): void;
  warn(message: string, data?: unknown): void;
  error(message: string, data?: unknown): void;
  debug(message: string, data?: unknown): void;
}

export interface StepTiming {
  start: number;
  end?: number;
  duration?: number;
  rrTime?: number; // Time relative to recording start
}

export interface RunnerContext {
  page: Page;
  logger: Logger;
  runId: string;
  stepRepo: StepRepo | IStepRepo;
  elementCache: ElementCache | IElementCache;
  store: Map<string, string>;
  organizationId: string | null; // Organization ID for multi-tenant operations
  locateElement: (description: string, options?: ObserveOptions) => Promise<string>;
  waitDomSettle: () => Promise<void>;
  interpolateString: (template: string, variables: Record<string, unknown>) => string;
  stealth: StealthConfig; // Stealth configuration for this run
  executionMode: 'studio' | 'background'; // Execution mode to control delays
  registry?: any; // Optional registry for handlers that need to dispatch other commands
  browserDriver?: any; // Optional browser driver for multi-tab support
  recorder?: Recorder; // Optional recorder for recording browser events
  rrwebRecorder?: RrwebRecorder; // Optional rrweb recorder for DOM mutations
  consoleCollector?: ConsoleCollector; // Optional console log collector
  networkCollector?: NetworkCollector; // Optional network HAR collector
  stepTimings: Map<string, StepTiming>; // Track step execution timings
  recordingStartTime: number; // When rrweb recording started
}

/**
 * Create a context object for handler execution
 */
export function createContext(
  page: Page,
  logger: Logger,
  runId: string,
  stepRepo: StepRepo | IStepRepo,
  elementCache: ElementCache | IElementCache,
  observeHandler: (description: string, ctx: RunnerContext, options?: ObserveOptions) => Promise<string[]>,
  stealth: StealthConfig,
  executionMode: 'studio' | 'background' = 'background',
): RunnerContext {
  const store = new Map<string, string>();
  const stepTimings = new Map<string, StepTiming>();
  const recordingStartTime = 0; // Will be set when rrweb actually starts

  // Log organization ID detection
  const organizationId = process.env['ORGANIZATION_ID'] || process.env['ORG_ID'] || null;
  logger.info(`[Context] Initializing organizationId: ${organizationId} (ORGANIZATION_ID=${process.env['ORGANIZATION_ID']}, ORG_ID=${process.env['ORG_ID']})`);

  const ctx: RunnerContext = {
    page,
    logger,
    runId,
    stepRepo,
    elementCache,
    store,
    organizationId,
    stealth,
    executionMode,
    stepTimings,
    recordingStartTime,

    /**
     * Locate an element using cache-first strategy with enhanced options
     */
    async locateElement(description: string, options?: ObserveOptions): Promise<string> {
      const cacheKey = `${page.url()}:${description}`;

      // Check if element is in negative cache
      if ('isNotFound' in elementCache && elementCache.isNotFound(cacheKey)) {
        logger.debug("Element in negative cache", { description });
        return "NOT_FOUND";
      }

      const cached = await Promise.resolve(elementCache.get(cacheKey));

      // Try cached selector first
      if (cached && cached.selector !== "NOT_FOUND") {
        const isValid = await Promise.resolve(elementCache.validate(page, cached));
        if (isValid) {
          logger.debug("Using cached selector", { description, selector: cached.selector });
          return cached.selector;
        }
        logger.debug("Cached selector invalid, rediscovering", { description });
      }

      // Fall back to AI-powered discovery with options
      logger.info("Discovering element", { description, options });

      try {
        const candidates = await observeHandler(description, ctx, options);

        if (candidates.length === 0) {
          // Add to negative cache
          if ('setNotFound' in elementCache) {
            elementCache.setNotFound(cacheKey);
          }
          logger.debug("Added to negative cache", { description });
          return "NOT_FOUND";
        }

      // Use the first candidate
      const selector = candidates[0];
      if (!selector) {
        throw new Error(`Invalid selector returned for: ${description}`);
      }

      // Extract element properties for caching
      const element = await page.$(selector);
      if (!element) {
        throw new Error(`Element not found after discovery: ${selector}`);
      }

      const elementProps = await element.evaluate((el) => ({
        tagName: el.tagName.toLowerCase(),
        textContent: el.textContent?.trim() || "",
        isVisible: true, // We found it, so it's visible
        href: el.getAttribute("href") || "",
        value: (el as HTMLInputElement).value || "",
        placeholder: el.getAttribute("placeholder") || "",
        ariaLabel: el.getAttribute("aria-label") || "",
      }));

      await Promise.resolve(elementCache.set(cacheKey, selector, elementProps));
      logger.debug("Cached new selector", { description, selector, elementProps });

      return selector;
      } catch (error) {
        // Add to negative cache on error
        if ('setNotFound' in elementCache) {
          elementCache.setNotFound(cacheKey);
        }
        logger.debug("Added to negative cache after error", { description, error });
        return "NOT_FOUND";
      }
    },

    /**
     * Wait for DOM to settle after actions
     */
    async waitDomSettle(): Promise<void> {
      await waitForDomSettle(page, {
        timeout: 5000,
        idleTime: 500,
      });
    },

    /**
     * Interpolate variables in a string template
     */
    interpolateString(template: string, variables: Record<string, unknown>): string {
      logger.debug(`Interpolating string: "${template}"`);
      logger.debug(`Store has ${store.size} variables`);

      // Helper function to generate random strings
      const generateRandomString = (length = 10): string => {
        const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
        return Array.from({length}, () => chars[Math.floor(Math.random() * chars.length)]).join('');
      };

      // First pass: Handle RANDOM_STRING function
      let result = template.replace(/\{\{RANDOM_STRING\((\d+)\)\}\}/g, (_match, length) => {
        const len = parseInt(length, 10);
        if (isNaN(len) || len <= 0 || len > 100) {
          logger.warn(`Invalid length for RANDOM_STRING: ${length}. Using default 10.`);
          return generateRandomString(10);
        }
        const value = generateRandomString(len);
        logger.debug(`Generated {{RANDOM_STRING(${len})}} → "${value}"`);
        return value;
      });

      // Handle RANDOM_STRING without parameters
      result = result.replace(/\{\{RANDOM_STRING\(\)\}\}/g, (_match) => {
        const value = generateRandomString(10);
        logger.debug(`Generated {{RANDOM_STRING()}} → "${value}"`);
        return value;
      });

      // Second pass: Replace ${VAR} style with values from store
      result = result.replace(/\$\{(\w+)\}/g, (match, key) => {
        const storeValue = store.get(key);
        if (storeValue !== undefined) {
          logger.debug(`Replaced ${match} with "${storeValue}" from store`);
          return storeValue;
        }
        if (key in variables) {
          const value = String(variables[key as keyof typeof variables]);
          logger.debug(`Replaced ${match} with "${value}" from variables`);
          return value;
        }
        logger.warn(`Variable not found: ${key} (keeping ${match})`);
        logger.debug(`Available in store: ${Array.from(store.keys()).join(', ')}`);
        return match;
      });

      // Third pass: Replace {{VAR}} style (for backwards compatibility)
      result = result.replace(/\{\{(\w+)\}\}/g, (match, key) => {
        const storeValue = store.get(key);
        if (storeValue !== undefined) {
          logger.debug(`Replaced ${match} with "${storeValue}" from store`);
          return storeValue;
        }
        if (key in variables) {
          const value = String(variables[key as keyof typeof variables]);
          logger.debug(`Replaced ${match} with "${value}" from variables`);
          return value;
        }
        logger.warn(`Variable not found: ${key} (keeping ${match})`);
        logger.debug(`Available in store: ${Array.from(store.keys()).join(', ')}`);
        return match;
      });

      if (result !== template) {
        logger.debug(`Interpolation result: "${result}"`);
      }

      return result;
    },
  };

  return ctx;
}

/**
 * Create a simple console logger
 */
export function createConsoleLogger(prefix: string = ""): Logger {
  return {
    info: (message: string, data?: unknown): void => {
      console.log(`${prefix}[INFO] ${message}`, data || "");
    },
    warn: (message: string, data?: unknown): void => {
      console.warn(`${prefix}[WARN] ${message}`, data || "");
    },
    error: (message: string, data?: unknown): void => {
      console.error(`${prefix}[ERROR] ${message}`, data || "");
    },
    debug: (message: string, data?: unknown): void => {
      if (process.env['DEBUG']) {
        console.log(`${prefix}[DEBUG] ${message}`, data || "");
      }
    },
  };
}
