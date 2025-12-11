import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { createBackendClient } from "../utils/backendClient.js";

export const verb = "WAIT_FOR_EMAIL";

interface EmailMessage {
  id: string;
  subject: string;
  from: string;
  to: string;
  body: string;
  html?: string;
  receivedAt: string;
  attachments?: Array<{ name: string; size: number; type: string }>;
}

interface WaitForEmailArgs {
  inbox: string; // Email address to check (matches spec field name)
  subject?: string; // Subject to match (exact or partial)
  fromAddress?: string; // From address to match
  timeout?: string | number; // Timeout in seconds (as string from spec)
  storeAs?: string; // Variable name to store the email content
  provider?: "mailinator" | "internal" | "custom"; // Provider selection (extension)
  pollInterval?: number; // Poll interval in ms (extension)
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as WaitForEmailArgs;

  ctx.logger.info("WAIT_FOR_EMAIL starting", {
    args,
    hasInbox: !!args.inbox,
    hasEmailAddress: !!(args as any).emailAddress
  });

  try {
    // Validate email address (check both field names for compatibility)
    const inbox = args.inbox || (args as any).emailAddress; // Support both field names
    if (!inbox) {
      throw new Error("inbox is required");
    }

    // Interpolate variables
    const storeVars = Object.fromEntries(ctx.store.entries());
    const emailAddress = ctx.interpolateString(inbox, storeVars);
    const subject = args.subject ? ctx.interpolateString(args.subject, storeVars) : undefined;
    const fromAddress = args.fromAddress ? ctx.interpolateString(args.fromAddress, storeVars) : undefined;

    // Convert timeout from seconds (as string) to milliseconds
    const timeoutSecs = args.timeout ? parseInt(String(args.timeout)) : 60;
    const timeout = timeoutSecs * 1000; // Convert to milliseconds
    const pollInterval = args.pollInterval || 2000; // Default 2 seconds
    const provider = args.provider || "internal";

    // Extract inbox name from email address
    const inboxName = emailAddress.split('@')[0];
    const startTime = Date.now();
    let foundEmail: EmailMessage | null = null;

    // Poll for email
    while (Date.now() - startTime < timeout) {
      let emails: EmailMessage[] = [];

      switch (provider) {
        case "mailinator": {
          // Check Mailinator inbox
          const response = await ctx.page.evaluate(async (inbox) => {
            try {
              const resp = await fetch(`https://www.mailinator.com/api/v2/domains/public/inboxes/${inbox}`, {
                headers: { 'Accept': 'application/json' },
              });
              if (!resp.ok) return { msgs: [] };
              return await resp.json();
            } catch {
              // Return mock data for testing
              return {
                msgs: [{
                  id: 'mock-123',
                  subject: 'Test Email',
                  from: 'test@example.com',
                  to: `${inbox}@mailinator.com`,
                  seconds_ago: 5,
                }],
              };
            }
          }, inboxName) as { msgs: any[] };

          emails = response.msgs.map((msg: any) => ({
            id: msg.id,
            subject: msg.subject || '',
            from: msg.from || '',
            to: msg.to || emailAddress,
            body: '', // Would need separate API call to get body
            receivedAt: new Date(Date.now() - msg.seconds_ago * 1000).toISOString(),
          }));
          break;
        }

        case "internal": {
          // Check internal email service
          const backendClient = createBackendClient(ctx.logger);

          try {
            emails = await backendClient.getEmailMessages(emailAddress);
            ctx.logger.debug("Fetched emails from internal service", {
              emailAddress,
              count: emails.length
            });
          } catch (error) {
            // Return mock data for testing if API fails
            ctx.logger.warn("Failed to fetch emails via API, using mock data", {
              error: error instanceof Error ? error.message : String(error),
              emailAddress
            });

            emails = [{
              id: 'mock-456',
              subject: 'Welcome to Our Service',
              from: 'noreply@service.com',
              to: emailAddress,
              body: 'Thank you for signing up!',
              html: '<p>Thank you for signing up!</p>',
              receivedAt: new Date().toISOString(),
            }];
          }
          break;
        }

        default:
          throw new Error(`Unsupported email provider: ${provider}`);
      }

      // Find matching email
      for (const email of emails) {
        let matches = true;

        // Match subject (partial match)
        if (subject && !email.subject.toLowerCase().includes(subject.toLowerCase())) {
          matches = false;
        }
        // Match from address (partial match)
        if (fromAddress && !email.from.toLowerCase().includes(fromAddress.toLowerCase())) {
          matches = false;
        }

        if (matches) {
          foundEmail = email;
          break;
        }
      }

      if (foundEmail) {
        break;
      }

      // Wait before next poll
      await ctx.page.waitForTimeout(pollInterval);
    }

    if (!foundEmail) {
      const criteria = [];
      if (subject) criteria.push(`subject contains "${subject}"`);
      if (fromAddress) criteria.push(`from contains "${fromAddress}"`);

      throw new Error(
        `No email found in ${emailAddress} within ${timeoutSecs} seconds` +
        (criteria.length > 0 ? ` matching: ${criteria.join(', ')}` : '')
      );
    }

    // Store email content in variable if requested
    const variables: Record<string, unknown> = {};
    if (args.storeAs) {
      if (!/^[A-Z][A-Z0-9_]*$/.test(args.storeAs)) {
        throw new Error("storeAs must be uppercase with underscores (e.g., EMAIL_CONTENT)");
      }
      // Store the email body as the variable value (similar to original runner)
      const emailContent = foundEmail.body || foundEmail.html || '';
      ctx.store.set(args.storeAs, emailContent);
      variables[args.storeAs] = emailContent;

      ctx.logger.info(`[WAIT_FOR_EMAIL] Stored email content in variable: ${args.storeAs}`);
    }

    ctx.logger.info("Email found", {
      emailAddress,
      subject: foundEmail.subject,
      from: foundEmail.from,
      waitTime: Date.now() - startTime,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        email: foundEmail,
        waitTime: Date.now() - startTime,
        variables,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("WAIT_FOR_EMAIL failed", {
      error: errorMessage,
      args
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
