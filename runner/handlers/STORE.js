export const command = 'store';

export async function handler(cmd, ctx) {
  const { variableName, extractionMethod = 'javascript', javascriptCode, aiPrompt, transformation = 'none', fallbackValue } = cmd;

  try {
    // Validate variable name - must be uppercase with underscores
    if (!variableName || !/^[A-Z][A-Z0-9_]*$/.test(variableName)) {
      return ctx.createErrorResponse(cmd, 'invalid_variable_name', 'Variable name must start with uppercase letter and contain only uppercase letters, numbers, and underscores');
    }

    // Check for reserved variable names
    const reservedNames = ['BASE_URL', 'CURRENT_URL', 'ENV_NAME'];
    if (reservedNames.includes(variableName)) {
      return ctx.createErrorResponse(cmd, 'reserved_variable_name', `Variable name '${variableName}' is reserved and cannot be overridden`);
    }

    let extractedValue;

    // Handle extraction based on method
    if (extractionMethod === 'javascript') {
      if (!javascriptCode) {
        return ctx.createErrorResponse(cmd, 'missing_javascript_code', 'JavaScript code is required when using javascript extraction method');
      }

      // Interpolate variables in JavaScript code
      let interpolatedCode;
      try {
        interpolatedCode = ctx.interpolateString(javascriptCode);
      } catch (err) {
        return ctx.createErrorResponse(cmd, 'javascript_template_error',
          `Failed to process JavaScript template: ${err.message}`);
      }

      try {
        // Execute the JavaScript code in the browser context
        extractedValue = await ctx.page.evaluate(interpolatedCode);
      } catch (err) {
        ctx.log('error', 'JavaScript execution failed', {
          code: javascriptCode,
          error: err.message
        });
        if (fallbackValue !== undefined) {
          extractedValue = fallbackValue;
          ctx.log('info', `Using fallback value for ${variableName}`, fallbackValue);
        } else {
          return ctx.createErrorResponse(cmd, 'javascript_execution_failed', `JavaScript execution failed: ${err.message}`, {
            suggestion: 'Check your JavaScript syntax and ensure the code can run in a browser context'
          });
        }
      }
    } else if (extractionMethod === 'ai') {
      if (!aiPrompt) {
        return ctx.createErrorResponse(cmd, 'missing_ai_prompt', 'AI prompt is required when using ai extraction method');
      }

      // Interpolate variables in AI prompt
      let interpolatedPrompt;
      try {
        interpolatedPrompt = ctx.interpolateString(aiPrompt);
      } catch (err) {
        return ctx.createErrorResponse(cmd, 'ai_prompt_template_error',
          `Failed to process AI prompt template: ${err.message}`);
      }

      try {
        // Get current page screenshot and HTML for AI analysis
        const screenshot = await ctx.page.screenshot({ encoding: 'base64' });
        const html = await ctx.page.content();
        const url = ctx.page.url();

        // Call AI service to extract value using existing aiAssert method as template
        // We'll enhance this to call a new aiExtract endpoint
        const aiResponse = await ctx.backend.aiExtract({
          html,
          screenshot,
          prompt: interpolatedPrompt,
          url
        });

        if (aiResponse && aiResponse.extractedValue !== undefined) {
          extractedValue = aiResponse.extractedValue;
        } else {
          throw new Error('AI extraction returned no value');
        }
      } catch (err) {
        ctx.log('error', 'AI extraction failed', {
          prompt: aiPrompt,
          error: err.message
        });
        if (fallbackValue !== undefined) {
          extractedValue = fallbackValue;
          ctx.log('info', `Using fallback value for ${variableName}`, fallbackValue);
        } else {
          return ctx.createErrorResponse(cmd, 'ai_extraction_failed', `AI extraction failed: ${err.message}`, {
            suggestion: 'Try simplifying your prompt or ensure the content you\'re looking for exists on the page'
          });
        }
      }
    } else {
      return ctx.createErrorResponse(cmd, 'invalid_extraction_method', `Invalid extraction method: ${extractionMethod}. Must be 'javascript' or 'ai'`);
    }

    // Apply transformation if specified
    let transformedValue = extractedValue;
    if (transformation && transformation !== 'none') {
      switch (transformation) {
        case 'uppercase':
          transformedValue = String(extractedValue).toUpperCase();
          break;
        case 'lowercase':
          transformedValue = String(extractedValue).toLowerCase();
          break;
        case 'number':
          const numVal = Number(extractedValue);
          if (isNaN(numVal)) {
            ctx.log('warn', `Value transformation to number failed for '${variableName}', keeping original value`, extractedValue);
            transformedValue = extractedValue;
          } else {
            transformedValue = numVal;
          }
          break;
        case 'trim':
          transformedValue = String(extractedValue).trim();
          break;
        default:
          ctx.log('warn', 'Unknown transformation type', transformation);
          transformedValue = extractedValue;
      }
    }

    // Store the variable using enhanced variable management
    ctx.log('info', `[STORE STEP] Setting variable '${variableName}' = '${String(transformedValue).substring(0, 100)}${String(transformedValue).length > 100 ? '...' : ''}'`);

    if (ctx.setVariable) {
      ctx.setVariable(variableName, transformedValue, 'store_step');
    } else {
      // Fallback for older context implementations
      if (!ctx.variables) {
        ctx.variables = {};
      }
      ctx.variables[variableName] = transformedValue;

      if (!ctx.vars) {
        ctx.vars = {};
      }
      ctx.vars[variableName] = transformedValue;

      // Emit WebSocket event for real-time UI updates
      if (ctx.wsSend) {
        try {
          ctx.wsSend(JSON.stringify({
            event: 'variable_update',
            data: {
              name: variableName,
              value: transformedValue,
              type: typeof transformedValue,
              source: extractionMethod,
              timestamp: Date.now()
            }
          }));
        } catch (err) {
          ctx.log('warn', 'Failed to emit variable update event', err.message);
        }
      }
    }

    // ctx.log('info', `Stored variable '${variableName}'`, {
    //   value: transformedValue,
    //   type: typeof transformedValue,
    //   source: extractionMethod
    // });

    return {
      status: 'passed',
      message: `Variable '${variableName}' stored successfully`,
      variableName,
      value: transformedValue,
      type: typeof transformedValue,
      extractionMethod,
      transformation
    };
  } catch (e) {
    ctx.log('error', 'STORE handler error', { error: e.message, stack: e.stack });
    return ctx.createErrorResponse(cmd, 'store_handler_error', `Unexpected error: ${e.message}`);
  }
}
