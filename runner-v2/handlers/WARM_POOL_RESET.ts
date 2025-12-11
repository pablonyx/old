import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { RunnerErrorCode } from "../core/protocol.js";

export const verb = "WARM_POOL_RESET";

/**
 * Handle WARM_POOL_RESET command - comprehensive state cleanup for warm pool runners
 */
export async function execute(
  cmd: CommandPayload,
  ctx: RunnerContext,
): Promise<RunResult> {
  const startTime = Date.now();

  try {
    ctx.logger.info("[WARM_POOL_RESET] Starting comprehensive state cleanup", {
      id: cmd.id,
      runId: ctx.runId,
      currentStoreSize: ctx.store.size,
    });

    // 1. Clear all stored variables
    const varCount = ctx.store.size;
    ctx.store.clear();
    ctx.logger.info(`[WARM_POOL_RESET] Cleared ${varCount} stored variables`);

    // 2. Clear browser state comprehensively
    try {
      // Clear all cookies
      await ctx.page.context().clearCookies();
      ctx.logger.info("[WARM_POOL_RESET] Cookies cleared");
    } catch (e) {
      ctx.logger.warn("[WARM_POOL_RESET] Error clearing cookies", {
        error: e instanceof Error ? e.message : String(e)
      });
    }

    // 3. Navigate to about:blank to ensure clean state
    await ctx.page.goto('about:blank');
    ctx.logger.info("[WARM_POOL_RESET] Navigated to about:blank");

    // 4. Clear all browser storage
    await ctx.page.evaluate(() => {
      // Clear localStorage
      try {
        window.localStorage.clear();
      } catch (e) {
        console.error('Failed to clear localStorage:', e);
      }

      // Clear sessionStorage
      try {
        window.sessionStorage.clear();
      } catch (e) {
        console.error('Failed to clear sessionStorage:', e);
      }

      // Clear IndexedDB
      if (window.indexedDB && window.indexedDB.databases) {
        window.indexedDB.databases().then(databases => {
          databases.forEach(db => {
            if (db.name) window.indexedDB.deleteDatabase(db.name);
          });
        }).catch(() => {});
      }
    });
    ctx.logger.info("[WARM_POOL_RESET] Browser storage cleared");

    // 5. Clear service workers
    await ctx.page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        const promises = registrations.map(registration => registration.unregister());
        await Promise.all(promises);
      }
    });
    ctx.logger.info("[WARM_POOL_RESET] Service workers cleared");

    // 6. Clear element cache if available
    if (ctx.elementCache) {
      await ctx.elementCache.clear();
      ctx.logger.info("[WARM_POOL_RESET] Element cache cleared");
    }

    // 7. Clear permissions
    await ctx.page.context().clearPermissions();
    ctx.logger.info("[WARM_POOL_RESET] Permissions cleared");

    // 8. Reset auth context if present
    // Note: authContext is not currently part of RunnerContext type
    // Skipping auth context reset for now

    // 9. Clear any console/network collectors
    if (ctx.consoleCollector) {
      ctx.consoleCollector.clear();
      ctx.logger.info("[WARM_POOL_RESET] Console collector cleared");
    }

    if (ctx.networkCollector) {
      ctx.networkCollector.clear();
      ctx.logger.info("[WARM_POOL_RESET] Network collector cleared");
    }

    // 10. Stop any ongoing recordings
    if (ctx.rrwebRecorder) {
      await ctx.rrwebRecorder.stopRecording();
      ctx.logger.info("[WARM_POOL_RESET] RRWeb recording stopped");
    }

    const duration = Date.now() - startTime;
    ctx.logger.info(`[WARM_POOL_RESET] Reset completed in ${duration}ms`, {
      variablesCleared: varCount,
      duration
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        resetDuration: duration,
        variablesCleared: varCount,
        resetTime: new Date().toISOString()
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("[WARM_POOL_RESET] Reset failed", {
      error: errorMessage,
      stack: error instanceof Error ? error.stack : undefined
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
      errorDetails: {
        code: RunnerErrorCode.UNKNOWN,
        message: errorMessage,
        details: {
          stack: error instanceof Error ? error.stack : undefined,
        }
      },
    };
  }
}
