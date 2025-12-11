/**
 * AI Natural Language Step Handler
 * Executes natural language objectives using AI to determine actions
 */
export const command = 'AI_NL';

export async function handler(cmd, ctx) {
  const {
    objective,
    maxAttempts = 5,
    timeout = 30000,
    costLimit = 0.1,
    includeVisualContext = true,
    lockSuccessPath = false
  } = cmd;

  ctx.log('info', `AI_NL: Executing objective: "${objective}"`);

  try {
    // Validate objective
    if (!objective || typeof objective !== 'string' || objective.trim() === '') {
      return ctx.createErrorResponse(cmd, 'invalid_objective', 'Objective must be a non-empty string');
    }

    // Interpolate variables in the objective
    let interpolatedObjective;
    try {
      interpolatedObjective = ctx.interpolateString(objective);
    } catch (err) {
      ctx.log('error', 'Failed to interpolate objective variables', { error: err.message, objective });
      return ctx.createErrorResponse(cmd, 'objective_template_error', `Failed to process objective template: ${err.message}`);
    }

    // Gather page context
    const pageContext = await gatherPageContext(ctx, includeVisualContext);

    // Call AI execution endpoint
    const response = await ctx.backend.call('/api/v1/ai/execute-objective', {
      step_id: cmd.id,  // Pass the step ID for substep association
      objective: interpolatedObjective.trim(),
      current_url: pageContext.url,
      dom_snapshot: pageContext.dom,
      screenshot_base64: pageContext.screenshot,
      page_text: pageContext.text,
      include_visual_context: includeVisualContext,
      max_attempts: maxAttempts,
      timeout: timeout,
      cost_limit: costLimit,
      lock_success_path: lockSuccessPath
    });

    if (!response || response.error) {
      const errorMessage = response?.error || 'Unknown error from AI service';
      ctx.log('error', `AI execution failed: ${errorMessage}`);
      return ctx.createErrorResponse(cmd, 'ai_execution_failed', errorMessage);
    }

    // Log thinking process
    if (response.thinking_process && Array.isArray(response.thinking_process)) {
      response.thinking_process.forEach(thought => {
        ctx.log('info', `AI thinking: ${thought}`);
      });
    }

    // Stream substeps to UI
    if (response.substeps && Array.isArray(response.substeps)) {
      for (const substep of response.substeps) {
        await ctx.streamSubstep({
          stepId: cmd.id,  // Add the step ID
          id: substep.id,
          type: substep.type,
          content: substep.content,
          status: substep.status,
          timestamp: substep.timestamp,
          metadata: substep.metadata
        });
      }
    }

    // Execute the planned actions
    const results = [];
    if (response.actions && Array.isArray(response.actions)) {
      ctx.log('info', `AI planned ${response.actions.length} actions to complete objective`);

      for (let i = 0; i < response.actions.length; i++) {
        const action = response.actions[i];
        ctx.log('info', `Executing action ${i + 1}/${response.actions.length}: ${action.verb} - ${action.reasoning}`);

        // Create a command for the action
        const actionCmd = {
          id: `${cmd.id}_action_${i}`,
          type: action.verb,
          ...action.args
        };

        // Execute the action
        try {
          const handler = ctx.getHandler(action.verb);
          if (!handler) {
            ctx.log('error', `No handler found for verb: ${action.verb}`);
            results.push({ success: false, error: `Unknown action: ${action.verb}` });
            continue;
          }

          const result = await handler(actionCmd, ctx);
          results.push({
            success: result.status === 'passed',
            result: result,
            action: action
          });

          // If an action fails, decide whether to continue
          if (result.status !== 'passed' && action.confidence > 0.8) {
            ctx.log('warn', `High-confidence action failed, stopping execution`);
            break;
          }
        } catch (error) {
          ctx.log('error', `Action execution error: ${error.message}`);
          results.push({
            success: false,
            error: error.message,
            action: action
          });
        }

        // Small delay between actions
        await ctx.page.waitForTimeout(500);
      }
    }

    // Determine overall success
    const successCount = results.filter(r => r.success).length;
    const allSucceeded = successCount === results.length && results.length > 0;

    const finalStatus = response.success && allSucceeded ? 'passed' : 'failed';

    ctx.log('info', `AI_NL completed: ${successCount}/${results.length} actions succeeded. Overall: ${finalStatus}`);

    return {
      id: cmd.id,
      actionId: cmd.id,
      status: finalStatus,
      data: {
        objective: interpolatedObjective,
        success: response.success && allSucceeded,
        actions_executed: results.length,
        actions_succeeded: successCount,
        total_cost: response.total_cost,
        execution_summary: results.map(r => ({
          verb: r.action?.verb,
          success: r.success,
          error: r.error
        }))
      }
    };

  } catch (error) {
    ctx.log('error', `AI_NL handler error: ${error.message}`);
    return ctx.createErrorResponse(cmd, 'handler_error', error.message);
  }
}

async function gatherPageContext(ctx, includeVisual) {
  const context = {
    url: ctx.page.url(),
    dom: '',
    text: '',
    screenshot: null
  };

  try {
    // Get page text content
    context.text = await ctx.page.evaluate(() => {
      return document.body?.innerText || '';
    });

    // Get simplified DOM structure (limit size)
    context.dom = await ctx.page.evaluate(() => {
      const maxDepth = 5;
      const maxSiblings = 20;

      function simplifyNode(node, depth = 0) {
        if (!node || depth > maxDepth) return null;

        const simplified = {
          tag: node.tagName?.toLowerCase(),
          text: node.textContent?.trim().substring(0, 100)
        };

        // Include key attributes
        if (node.id) simplified.id = node.id;
        if (node.className) simplified.class = node.className;
        if (node.getAttribute?.('data-testid')) simplified.testid = node.getAttribute('data-testid');

        // Include important attributes for form elements
        if (['input', 'button', 'select', 'textarea'].includes(simplified.tag)) {
          ['type', 'name', 'placeholder', 'value'].forEach(attr => {
            const val = node.getAttribute?.(attr);
            if (val) simplified[attr] = val;
          });
        }

        // Add children (limited)
        if (node.children && node.children.length > 0) {
          simplified.children = Array.from(node.children)
            .slice(0, maxSiblings)
            .map(child => simplifyNode(child, depth + 1))
            .filter(Boolean);
        }

        return simplified;
      }

      return JSON.stringify(simplifyNode(document.body), null, 2);
    });

    // Take screenshot if requested
    if (includeVisual) {
      const screenshotBuffer = await ctx.page.screenshot({
        encoding: 'base64',
        fullPage: false
      });
      context.screenshot = screenshotBuffer;
    }

  } catch (error) {
    ctx.log('warn', `Error gathering page context: ${error.message}`);
  }

  return context;
}
