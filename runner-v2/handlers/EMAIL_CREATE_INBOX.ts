import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { createBackendClient } from "../utils/backendClient.js";

export const verb = "EMAIL_CREATE_INBOX";

interface EmailCreateInboxArgs {
  inboxName: string;
  storeAs: string; // Variable name to store the email address
  email?: string; // Custom email address (optional)
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as EmailCreateInboxArgs;

  try {
    // Interpolate inboxName to support variables and RANDOM_STRING
    const storeVars = Object.fromEntries(ctx.store.entries());
    const inboxName = ctx.interpolateString(args.inboxName, storeVars);
    const storeAs = args.storeAs;

    ctx.logger.info(`Setting up email inbox: ${inboxName}, storing as: ${storeAs}`);

    if (!inboxName) {
      throw new Error("Inbox name is required");
    }

    if (!storeAs) {
      throw new Error("Variable name is required to store the email address");
    }

    // Get organization ID from context
    if (!ctx.organizationId) {
      throw new Error("Organization ID is required. Set ORGANIZATION_ID or ORG_ID environment variable.");
    }

    // Call backend to create or get inbox
    ctx.logger.info(`Making request to set up inbox for org: ${ctx.organizationId}`);
    const backendClient = createBackendClient(ctx.logger);

    const requestBody: { inbox_name: string; organization_id: number; custom_email?: string } = {
      inbox_name: inboxName,
      organization_id: parseInt(ctx.organizationId)
    };

    // Add custom email if provided
    if (args.email) {
      const customEmail = ctx.interpolateString(args.email, storeVars);
      requestBody.custom_email = customEmail;
      ctx.logger.info(`Using custom email address: ${customEmail}`);
    }

    const response = await backendClient.createEmailInbox(requestBody);

    // Response contains full_address
    const emailAddress = response.full_address;
    ctx.logger.info(`Inbox ready: ${emailAddress}`);

    // Store email address in variable
    ctx.logger.info(`[EMAIL_CREATE_INBOX STEP] Setting variable '${storeAs}' = '${emailAddress}'`);

    if (!/^[A-Z][A-Z0-9_]*$/.test(storeAs)) {
      throw new Error("storeAs must be uppercase with underscores (e.g., MY_EMAIL)");
    }

    // Store in context for runner to use
    ctx.store.set(storeAs, emailAddress);

    // Send variable update event to frontend
    if ((ctx as any).ws && (ctx as any).ws.readyState === 1) { // WebSocket.OPEN
      const variableUpdate = {
        event: 'variable_update',
        data: {
          name: storeAs,
          value: emailAddress,
          type: 'string',
          source: 'email_create_inbox_step',
          timestamp: Date.now(),
          reserved: false
        }
      };
      (ctx as any).ws.send(JSON.stringify(variableUpdate));
      ctx.logger.debug("Sent variable update to frontend", { variable: storeAs, email: emailAddress });
    }

    // Also trigger generic notification (for backwards compatibility)
    if ((ctx as any).notifyVariablesChanged) {
      (ctx as any).notifyVariablesChanged();
    }

    ctx.logger.info(`✅ Stored email address in variable: ${storeAs} = ${emailAddress}`);
    ctx.logger.info(`SUCCESS: Email inbox ready - inbox: ${inboxName}, address: ${emailAddress}, variable: ${storeAs} (idempotent - safe to re-run)`);

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        inboxName: inboxName,
        fullAddress: emailAddress,
        variable: storeAs,
        message: `Email inbox ready: ${emailAddress}`
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error(`FAILURE: Error setting up inbox: ${errorMessage}`);
    ctx.logger.error(`Error details - inbox: ${args.inboxName}, error: ${error instanceof Error ? error.stack : errorMessage}`);

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage
    };
  }
}
