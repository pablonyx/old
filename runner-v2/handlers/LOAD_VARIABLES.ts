import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { RunnerErrorCode } from "../core/protocol.js";

export const verb = "LOAD_VARIABLES";

/**
 * Handle LOAD_VARIABLES command - dynamically load variables into the runner store
 * This is used when reusing warm pool runners to provide the correct variables
 * for the test being executed.
 */
export async function execute(
  cmd: CommandPayload,
  ctx: RunnerContext,
): Promise<RunResult> {
  const startTime = Date.now();
  const args = cmd.args || {};
  const variables = args['variables'] || {};
  const clearExisting = args['clearExisting'] ?? false;

  try {
    ctx.logger.info("[LOAD_VARIABLES] Starting variable loading", {
      id: cmd.id,
      variableCount: Object.keys(variables).length,
      clearExisting,
      currentStoreSize: ctx.store.size,
    });

    let clearedCount = 0;
    if (clearExisting) {
      // Clear existing variables but preserve system variables
      const systemVars = ['BASE_URL', 'CURRENT_URL', 'ENV_NAME'];
      const preservedVars: Record<string, string> = {};

      // Save system variables
      for (const sysVar of systemVars) {
        if (ctx.store.has(sysVar)) {
          preservedVars[sysVar] = ctx.store.get(sysVar) as string;
        }
      }

      clearedCount = ctx.store.size;
      ctx.store.clear();

      // Restore system variables
      for (const [key, value] of Object.entries(preservedVars)) {
        ctx.store.set(key, value);
      }

      ctx.logger.info(`[LOAD_VARIABLES] Cleared ${clearedCount} variables (preserved system vars)`);
    }

    // Load new variables with prefix stripping
    let loadedCount = 0;
    for (const [key, value] of Object.entries(variables)) {
      let varName = key;

      // Strip prefixes as done in start.ts
      if (key.startsWith('ORG_')) {
        varName = key.substring(4); // Remove ORG_ prefix
        ctx.logger.debug(`[LOAD_VARIABLES] Organization variable: ${varName} = ${value}`);
      } else if (key.startsWith('SUITE_')) {
        varName = key.substring(6); // Remove SUITE_ prefix
        ctx.logger.debug(`[LOAD_VARIABLES] Suite variable: ${varName} = ${value}`);
      } else if (key.startsWith('SCENARIO_')) {
        varName = key.substring(9); // Remove SCENARIO_ prefix
        ctx.logger.debug(`[LOAD_VARIABLES] Scenario variable: ${varName} = ${value}`);
      } else {
        ctx.logger.debug(`[LOAD_VARIABLES] Direct variable: ${varName} = ${value}`);
      }

      ctx.store.set(varName, String(value));
      loadedCount++;

      // Special handling for organization ID
      if (key === 'ORGANIZATION_ID' || key === 'ORG_ID') {
        ctx.organizationId = String(value);
        ctx.logger.info(`[LOAD_VARIABLES] Updated ctx.organizationId to: ${value}`);
      }
    }

    const duration = Date.now() - startTime;
    ctx.logger.info(`[LOAD_VARIABLES] Variable loading completed in ${duration}ms`, {
      loadedCount,
      clearedCount,
      finalStoreSize: ctx.store.size,
      duration
    });

    // Log final store contents for debugging
    ctx.logger.debug("[LOAD_VARIABLES] Final store contents:");
    const storeEntries = Array.from(ctx.store.entries()).sort(([a], [b]) => a.localeCompare(b));
    for (const [key, value] of storeEntries) {
      ctx.logger.debug(`  ${key} = ${value}`);
    }

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        loadedCount,
        clearedCount,
        finalStoreSize: ctx.store.size,
        loadDuration: duration,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("[LOAD_VARIABLES] Variable loading failed", {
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
