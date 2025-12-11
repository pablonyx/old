export const command = 'JS_ASSERT';

/**
 * Prepare user code for execution.
 * Supports both arrow functions and direct expressions:
 *   • "() => document.title === 'Home'"
 *   • "document.title === 'Home'"
 *   • "async () => { const data = await fetch(...); return data.success; }"
 */
function prepareCode(code) {
  const trimmed = code ? code.trim() : '';

  // If it looks like a function (has => or starts with function/async), use as-is
  if (trimmed.includes('=>') ||
      trimmed.startsWith('function') ||
      trimmed.startsWith('async')) {
    return trimmed;
  }

  // Otherwise wrap as an arrow function for consistent execution
  return `() => { return (${trimmed}); }`;
}

/**
 * Execute user-defined JavaScript code and return both the result and pass/fail status.
 *
 * Enhanced functionality:
 * - Returns actual computed values in addition to pass/fail status
 * - Supports flexible pass/fail semantics (truthy values, not just strict true)
 * - Better error reporting with code context
 * - Access to page context when inBrowser=true
 *
 * @param {Object} cmd - Command object with code, inBrowser flag
 * @param {Object} ctx - Execution context with page, logging, etc.
 */
export async function handler(cmd, ctx) {
  const { id, inBrowser = true } = cmd;

  // Interpolate variables in JavaScript code
  let code;
  try {
    code = ctx.interpolateString(cmd.code);
  } catch (err) {
    return {
      id,
      actionId: id,
      status: 'error',
      error: `Failed to process JavaScript template: ${err.message}`,
      result: null,
    };
  }

  if (!code || !code.trim()) {
    return {
      id,
      actionId: id,
      status: 'error',
      error: 'No JavaScript code provided',
      result: null,
    };
  }

  try {
    let result;
    const preparedCode = prepareCode(code);

    if (inBrowser) {
      // Execute in browser context with access to DOM, window, etc.
      result = await ctx.page.evaluate(async (codeToExecute) => {
        try {
          /* eslint-disable no-new-func */
          const fn = new Function('return ' + codeToExecute)();

          // Handle both sync and async functions
          const executeResult = typeof fn === 'function' ? await fn() : fn;

          return {
            success: true,
            result: executeResult,
            type: typeof executeResult,
          };
        } catch (err) {
          return {
            success: false,
            error: err.message,
            stack: err.stack,
          };
        }
      }, preparedCode);

      if (!result.success) {
        throw new Error(`Browser execution failed: ${result.error}`);
      }

      result = result.result;
    } else {
      // Execute in Node.js context - useful for API calls, math, etc.
      try {
        /* eslint-disable no-eval */
        const fn = eval(`(${preparedCode})`);
        result = typeof fn === 'function' ? await fn() : fn;
      } catch (evalError) {
        throw new Error(`Node execution failed: ${evalError.message}`);
      }
    }

    // Enhanced pass/fail semantics
    let passed, message;

    if (result && typeof result === 'object' && 'passed' in result) {
      // Explicit result object: { passed: boolean, message?: string, data?: any }
      passed = !!result.passed;
      message = result.message;
      result = result.data !== undefined ? result.data : result;
    } else if (result && typeof result === 'object' && 'passed' in result) {
      // Alternative format: { success: boolean, message?: string, data?: any }
      passed = !!result.success;
      message = result.message;
      result = result.data !== undefined ? result.data : result;
    } else {
      // Direct result - use truthy evaluation for more flexible assertions
      passed = !!result;

      // Provide helpful message for common cases
      if (result === false) {
        message = 'Assertion returned false';
      } else if (result === null) {
        message = 'Assertion returned null';
      } else if (result === undefined) {
        message = 'Assertion returned undefined';
      } else if (result === 0) {
        message = 'Assertion returned 0';
      } else if (result === '') {
        message = 'Assertion returned empty string';
      }
    }

    // Build comprehensive response
    const response = {
      id,
      actionId: id,
      status: passed ? 'passed' : 'failed',
      result: result,
      resultType: typeof result,
    };

    // Only include error field if failed
    if (!passed) {
      response.error = message || `Assertion failed. Expected truthy value, got: ${JSON.stringify(result)}`;
    }

    return response;

  } catch (e) {
    return {
      id,
      actionId: id,
      status: 'error',
      error: `JavaScript execution error: ${e.message}`,
      result: null,
      codeExecuted: code,
      executionContext: inBrowser ? 'browser' : 'node',
      stack: e.stack,
    };
  }
}
