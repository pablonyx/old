export const command = 'NL_AGENT_VERDICT';

/**
 * NL_AGENT_VERDICT - Synthetic step for natural language test execution results
 * This is a pass-through step that doesn't perform any browser actions
 */
export async function handler(cmd, ctx) {
  // This is a synthetic step for natural language test execution results
  // It doesn't perform any browser actions, just records the verdict

  const verdict = cmd.verdict || '';
  const description = cmd.description || '';

  ctx.log(`NL_AGENT_VERDICT: ${verdict}${description ? ' - ' + description : ''}`);

  // Store the verdict information
  if (verdict) {
    ctx.store.set('verdict', verdict);
  }
  if (description) {
    ctx.store.set('verdict_description', description);
  }

  // This step always passes as it's just recording information
  return {
    id: cmd.id,
    actionId: cmd.id,
    status: 'passed',
    data: {
      verdict,
      description
    }
  };
}
