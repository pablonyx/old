/**
 * Handler for executing compiled Natural Language steps
 * This handler transforms the compiled step into its target type
 */
export const command = 'NATURAL_LANGUAGE_EXECUTE';

export async function handler(cmd, ctx) {
  // If step is already compiled, execute the compiled version
  if (cmd.isCompiled && cmd.compiledType && cmd.compiledPayload) {
    try {
      const compiledPayload = JSON.parse(cmd.compiledPayload);
      const compiledCmd = {
        ...cmd,
        type: cmd.compiledType.toLowerCase(),
        ...compiledPayload
      };

      // Get the handler for the compiled step type
      const compiledHandler = ctx.getHandler?.(cmd.compiledType);
      if (compiledHandler) {
        ctx.log('info', `Executing compiled natural language step: ${cmd.description} → ${cmd.compiledType}`);
        return await compiledHandler(compiledCmd, ctx);
      }
    } catch (err) {
      ctx.log('error', 'Failed to execute compiled natural language step', err.message);
      return { id: cmd.id, actionId: cmd.id, status: 'error', error: 'compilation_execution_failed' };
    }
  }

  // If not compiled, this should not happen in production runs
  ctx.log('error', 'Natural language step not compiled', cmd.description);
  return {
    id: cmd.id,
    actionId: cmd.id,
    status: 'error',
    error: 'natural_language_step_not_compiled',
    message: 'Natural language steps must be compiled in Studio mode before execution'
  };
}
