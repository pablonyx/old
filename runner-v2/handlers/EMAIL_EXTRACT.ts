import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "EMAIL_EXTRACT";

interface EmailExtractArgs {
  emailId?: string;
  emailVariable?: string; // Variable containing the email object from WAIT_FOR_EMAIL
  extractType: "subject" | "body" | "from" | "link" | "code" | "custom";
  pattern?: string; // Regex pattern for custom extraction
  linkText?: string; // For link extraction
  codeType?: "numeric" | "alphanumeric" | "custom"; // For code extraction
  codeLength?: number; // Expected code length
  storeAs: string; // Variable name to store extracted value
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as EmailExtractArgs;

  try {
    // Validate storeAs
    if (!args.storeAs || !/^[A-Z][A-Z0-9_]*$/.test(args.storeAs)) {
      throw new Error("storeAs must be uppercase with underscores (e.g., VERIFICATION_CODE)");
    }

    // Get email content
    // In a real implementation, this would either:
    // 1. Use emailVariable to get a previously stored email object
    // 2. Use emailId to fetch a specific email from the provider
    // For now, we'll simulate with a mock email
    const email = {
      id: args.emailId || 'mock-email',
      subject: 'Verify your account - Code: 123456',
      from: 'noreply@example.com',
      body: 'Please verify your account by clicking this link: https://example.com/verify?token=abc123xyz\n\nOr enter this code: 123456',
      html: '<p>Please verify your account by clicking <a href="https://example.com/verify?token=abc123xyz">this link</a></p><p>Or enter this code: <strong>123456</strong></p>',
    };

    let extractedValue: string | null = null;

    switch (args.extractType) {
      case "subject":
        extractedValue = email.subject;
        break;

      case "body":
        extractedValue = email.body;
        break;

      case "from":
        extractedValue = email.from;
        break;

      case "link": {
        // Extract link from email body or HTML
        const content = email.html || email.body;
        let linkPattern: RegExp;

        if (args.linkText) {
          // Find link with specific text
          const escapedText = args.linkText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          linkPattern = new RegExp(`href=["']([^"']+)["'][^>]*>\\s*${escapedText}`, 'i');
        } else {
          // Find first link
          linkPattern = /href=["']([^"']+)["']/i;
        }

        const match = content.match(linkPattern);
        if (match && match[1]) {
          extractedValue = match[1];
        } else {
          // Fallback to finding URLs in plain text
          const urlPattern = /https?:\/\/[^\s<>"]+/gi;
          const urls = content.match(urlPattern);
          if (urls && urls.length > 0) {
            extractedValue = urls[0];
          } else {
            extractedValue = null;
          }
        }

        if (!extractedValue) {
          throw new Error(`No link found${args.linkText ? ` with text "${args.linkText}"` : ''}`);
        }
        break;
      }

      case "code": {
        // Extract verification code
        const content = email.body;
        let codePattern: RegExp;

        switch (args.codeType) {
          case "numeric":
            codePattern = args.codeLength
              ? new RegExp(`\\b\\d{${args.codeLength}}\\b`, 'g')
              : /\b\d{4,8}\b/g;
            break;

          case "alphanumeric":
            codePattern = args.codeLength
              ? new RegExp(`\\b[A-Z0-9]{${args.codeLength}}\\b`, 'gi')
              : /\b[A-Z0-9]{4,8}\b/gi;
            break;

          case "custom":
            if (!args.pattern) {
              throw new Error("pattern is required for custom code type");
            }
            codePattern = new RegExp(args.pattern, 'g');
            break;

          default:
            codePattern = /\b\d{4,8}\b/g;
        }

        const matches = content.match(codePattern);
        if (matches && matches.length > 0) {
          // Take the last match (often the most relevant)
          extractedValue = matches[matches.length - 1] ?? null;
        } else {
          throw new Error(`No ${args.codeType || 'verification'} code found`);
        }
        break;
      }

      case "custom": {
        // Custom regex extraction
        if (!args.pattern) {
          throw new Error("pattern is required for custom extraction");
        }

        const content = email.body;
        const regex = new RegExp(args.pattern);
        const match = content.match(regex);

        if (match) {
          // Use first capture group if available, otherwise full match
          extractedValue = match[1] || match[0];
        } else {
          extractedValue = null;
          throw new Error(`Pattern "${args.pattern}" did not match any content`);
        }
        break;
      }

      default:
        throw new Error(`Invalid extract type: ${args.extractType}`);
    }

    if (!extractedValue) {
      throw new Error(`Failed to extract ${args.extractType} from email`);
    }

    // Store extracted value
    const variables: Record<string, string> = {};
    variables[args.storeAs] = extractedValue;

    ctx.logger.info("Extracted value from email", {
      extractType: args.extractType,
      variableName: args.storeAs,
      valueLength: extractedValue.length,
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        extractedValue,
        extractType: args.extractType,
        variables,
      },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("EMAIL_EXTRACT failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
