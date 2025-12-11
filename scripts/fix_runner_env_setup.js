// Add this to runner/index.js after the SESSION_ID handler (around line 164)

// Handle ENV_SETUP command to configure environment dynamically
if (cmd.type === 'ENV_SETUP') {
  const { env, baseUrl } = cmd;

  // Update context with new environment variables
  if (env) {
    Object.assign(ctx.env, env);
    // Update BASE_URL in stored vars
    if (env.BASE_URL) {
      ctx.storedVars.BASE_URL = env.BASE_URL;
      ctx.baseUrl = env.BASE_URL;
    }
  }

  if (baseUrl) {
    ctx.baseUrl = baseUrl;
    ctx.storedVars.BASE_URL = baseUrl;
  }

  console.log(`[runner] Environment updated with ${Object.keys(env || {}).length} variables`);

  // Send success response
  ws.send(JSON.stringify({
    event: 'command_status',
    status: 'success',
    type: 'env_setup'
  }));

  return;
}
