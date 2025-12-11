import { RunnerErrorCode, type RunnerError } from "./protocol.js";
import { captureRunnerError } from "../utils/sentry.js";

/**
 * Map common error patterns to standardized error codes
 */
export function mapErrorToRunnerError(
  error: unknown,
  context?: {
    selector?: string;
    url?: string;
    verb?: string;
    [key: string]: unknown;
  }
): RunnerError {
  const message = error instanceof Error ? error.message : String(error);
  const lowerMessage = message.toLowerCase();

  // Element not found
  if (
    lowerMessage.includes("element not found") ||
    lowerMessage.includes("no element matches selector") ||
    lowerMessage.includes("waiting for selector") ||
    lowerMessage.includes("no node found")
  ) {
    return {
      code: RunnerErrorCode.ELEMENT_NOT_FOUND,
      message,
      details: {
        ...(context?.selector && { selector: context.selector }),
        suggestion: "Check if the element exists and the selector is correct",
      },
    };
  }

  // Element not visible
  if (
    lowerMessage.includes("element is not visible") ||
    lowerMessage.includes("element is hidden") ||
    lowerMessage.includes("element is outside of the viewport")
  ) {
    return {
      code: RunnerErrorCode.ELEMENT_NOT_VISIBLE,
      message,
      details: {
        ...(context?.selector && { selector: context.selector }),
        suggestion: "Wait for the element to become visible or use force: true",
      },
    };
  }

  // Element not enabled
  if (
    lowerMessage.includes("element is not enabled") ||
    lowerMessage.includes("element is disabled")
  ) {
    return {
      code: RunnerErrorCode.ELEMENT_NOT_ENABLED,
      message,
      details: {
        ...(context?.selector && { selector: context.selector }),
        suggestion: "Wait for the element to become enabled or check the page state",
      },
    };
  }

  // Invalid selector
  if (
    lowerMessage.includes("invalid selector") ||
    lowerMessage.includes("failed to find element matching selector") ||
    lowerMessage.includes("queryselector") ||
    lowerMessage.includes("syntax error")
  ) {
    return {
      code: RunnerErrorCode.SELECTOR_INVALID,
      message,
      details: {
        ...(context?.selector && { selector: context.selector }),
        suggestion: "Check the selector syntax",
      },
    };
  }

  // Navigation blocked
  if (
    lowerMessage.includes("navigation") &&
    (lowerMessage.includes("blocked") || lowerMessage.includes("failed")) ||
    lowerMessage.includes("file://") ||
    lowerMessage.includes("security") ||
    lowerMessage.includes("not allowed")
  ) {
    return {
      code: RunnerErrorCode.NAVIGATION_BLOCKED,
      message,
      details: {
        ...(context?.url && { url: context.url }),
        suggestion: "Check URL format and security restrictions",
      },
    };
  }

  // Timeout
  if (
    lowerMessage.includes("timeout") ||
    lowerMessage.includes("timed out") ||
    lowerMessage.includes("exceeded") && lowerMessage.includes("ms")
  ) {
    return {
      code: RunnerErrorCode.TIMEOUT,
      message,
      details: {
        ...(context?.selector && { selector: context.selector }),
        ...(context?.url && { url: context.url }),
        suggestion: "Increase timeout or check if the page is loading correctly",
      },
    };
  }

  // Browser errors
  if (
    lowerMessage.includes("browser") ||
    lowerMessage.includes("page crash") ||
    lowerMessage.includes("target closed") ||
    lowerMessage.includes("execution context") ||
    lowerMessage.includes("session closed")
  ) {
    return {
      code: RunnerErrorCode.BROWSER_ERROR,
      message,
      details: {
        suggestion: "The browser may have crashed or been closed unexpectedly",
      },
    };
  }

  // Network errors
  if (
    lowerMessage.includes("net::") ||
    lowerMessage.includes("network") ||
    lowerMessage.includes("connection") ||
    lowerMessage.includes("dns") ||
    lowerMessage.includes("refused") ||
    lowerMessage.includes("aborted")
  ) {
    return {
      code: RunnerErrorCode.NETWORK_ERROR,
      message,
      details: {
        ...(context?.url && { url: context.url }),
        suggestion: "Check network connectivity and URL accessibility",
      },
    };
  }

  // Script errors
  if (
    lowerMessage.includes("evaluation failed") ||
    lowerMessage.includes("javascript") ||
    lowerMessage.includes("script") ||
    lowerMessage.includes("reference error") ||
    lowerMessage.includes("type error")
  ) {
    return {
      code: RunnerErrorCode.SCRIPT_ERROR,
      message,
      details: {
        suggestion: "Check the JavaScript code for errors",
      },
    };
  }

  // Invalid arguments
  if (
    lowerMessage.includes("required") ||
    lowerMessage.includes("missing") ||
    lowerMessage.includes("invalid") && lowerMessage.includes("argument") ||
    lowerMessage.includes("must be")
  ) {
    return {
      code: RunnerErrorCode.INVALID_ARGUMENT,
      message,
      details: {
        verb: context?.verb,
        suggestion: "Check the command arguments",
      },
    };
  }

  // Default to unknown
  const runnerError = {
    code: RunnerErrorCode.UNKNOWN,
    message,
    ...(context && Object.keys(context).length > 0 && { details: context }),
  };

  // Capture unknown errors to Sentry for analysis
  if (error instanceof Error) {
    captureRunnerError(error, {
      ...context,
      errorCode: RunnerErrorCode.UNKNOWN,
      sessionId: process.env['SESSION_ID'],
    });
  }

  return runnerError;
}

/**
 * Format a RunnerError for display
 */
export function formatRunnerError(error: RunnerError): string {
  let formatted = `[${error.code}] ${error.message}`;

  if (error.details?.suggestion) {
    formatted += `\n💡 ${error.details.suggestion}`;
  }

  return formatted;
}
