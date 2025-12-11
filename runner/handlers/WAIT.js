export const command = 'WAIT';

export async function handler(cmd, ctx) {
  try {
    // Get duration with default fallback
    const duration = cmd.duration || 1000;

    // Validate duration is a positive number
    if (typeof duration !== 'number' || duration <= 0) {
      ctx.log('error', 'Invalid wait duration', { duration, type: typeof duration });
      return ctx.createErrorResponse(cmd, 'invalid_duration',
        'Wait duration must be a positive number in milliseconds');
    }

    // Check if AI wait is requested (for future implementation)
    if (cmd.useAi) {
      ctx.log('warn', 'AI wait feature not yet implemented, falling back to time-based wait');
    }

    // Log the wait action
    ctx.log('info', `Waiting for ${duration}ms`);

    // Perform the wait
    await ctx.page.waitForTimeout(duration);

    // Return success
    return {
      id: cmd.id,
      actionId: cmd.id,
      status: 'passed',
      duration: duration
    };

  } catch (err) {
    ctx.log('error', 'WAIT failed', err);
    return ctx.createErrorResponse(cmd, 'wait_error',
      `Wait operation failed: ${err.message}`);
  }
}
