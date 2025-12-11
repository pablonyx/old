import type { RunnerContext } from "./context.js";

/**
 * Send a variable update notification to the frontend via WebSocket
 * @param ctx - Runner context
 * @param name - Variable name
 * @param value - Variable value
 * @param source - Source of the variable (e.g., 'store', 'copy', 'cookie', 'email_create_inbox')
 */
export function notifyVariableUpdate(
  ctx: RunnerContext,
  name: string,
  value: string | number | boolean,
  source: string = 'user'
): void {
  // Store in context
  ctx.store.set(name, String(value));

  // Send to frontend via WebSocket if available
  if ((ctx as any).ws && (ctx as any).ws.readyState === 1) { // WebSocket.OPEN
    const variableUpdate = {
      event: 'variable_update',
      data: {
        name,
        value: String(value),
        type: typeof value,
        source,
        timestamp: Date.now(),
        reserved: ['BASE_URL', 'CURRENT_URL', 'ENV_NAME'].includes(name)
      }
    };
    (ctx as any).ws.send(JSON.stringify(variableUpdate));
    ctx.logger.debug("Sent variable update to frontend", {
      variable: name,
      value: String(value),
      source
    });
  }

  // Also trigger generic notification (for backwards compatibility)
  if ((ctx as any).notifyVariablesChanged) {
    (ctx as any).notifyVariablesChanged();
  }
}

/**
 * Send multiple variable updates at once
 */
export function notifyVariableUpdates(
  ctx: RunnerContext,
  variables: Record<string, string | number | boolean>,
  source: string = 'user'
): void {
  for (const [name, value] of Object.entries(variables)) {
    notifyVariableUpdate(ctx, name, value, source);
  }
}
