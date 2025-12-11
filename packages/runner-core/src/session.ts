import fs from 'fs/promises';
import path from 'path';
import { buildContext } from './context';
import { SessionOptions, Handler, Command, CommandResponse, Context } from './types';

// Load verb aliases
import verbAlias from './verbAlias.json';

const handlers = new Map<string, Handler>();

async function loadHandlers() {
  // Try multiple handler locations
  const possibleDirs = [
    path.join(__dirname, 'handlers'),
    path.join(__dirname, '..', 'src', 'handlers'),
    path.join(process.cwd(), 'runner', 'handlers'),
    '/Users/pablo/platform/runner/handlers'
  ];

  let handlersDir: string | null = null;
  for (const dir of possibleDirs) {
    try {
      await fs.access(dir);
      handlersDir = dir;
      console.log(`[runner] Found handlers directory at: ${dir}`);
      break;
    } catch {
      // Continue to next directory
    }
  }

  if (!handlersDir) {
    console.error('[runner] Could not find handlers directory in any of:', possibleDirs);
    return;
  }

  try {
    const files = (await fs.readdir(handlersDir).catch(() => []))
      .filter(f => f.endsWith('.js') && !f.endsWith('.d.ts') && !f.endsWith('.map'));

    console.log(`[runner] Loading ${files.length} handlers from ${handlersDir}`);

    for (const f of files) {
      const mod = await import(path.join(handlersDir, f));
      const verb = (mod.command || path.basename(f, path.extname(f))).toUpperCase();

      if (typeof mod.handler !== 'function') {
        console.warn(`[runner] ${f} exports no handler fn`);
        continue;
      }

      handlers.set(verb, mod.handler);
    }
  } catch (error) {
    console.warn(`[runner] Failed to load handlers:`, error);
  }
}

export async function runSession(options: SessionOptions): Promise<Context> {
  const { browserWSEndpoint, ws, config = { mode: 'cloud' }, onSessionComplete, onSessionIdUpdate } = options;

  await loadHandlers();

  const ctx = await buildContext(browserWSEndpoint, (data: string) => ws.send(data), config);

  // Add getHandler method to context for NATURAL_LANGUAGE_EXECUTE
  ctx.getHandler = (handlerName: string) => {
    const normalizedName = handlerName.toUpperCase();
    return handlers.get(normalizedName);
  };

  console.log('[runner] handlers →', [...handlers.keys()]);
  console.log(verbAlias);

  // Helper to resolve verb aliases
  const mapVerb = (t: string) => (verbAlias[t.toUpperCase() as keyof typeof verbAlias] ?? t.toUpperCase());

  // Simple FIFO - only one command in flight
  let current = Promise.resolve();

  ws.on('message', (raw: any) => {
    current = current.then(async () => {
      let cmd: Command;

      try {
        cmd = JSON.parse(raw);
      } catch (e) {
        return ws.send(JSON.stringify({
          event: 'command_status',
          status: 'error',
          error: 'Invalid JSON'
        }));
      }

      console.log('cmd', cmd);

      // Handle screencast control commands specially
      if (cmd.type === 'start_screencast') {
        console.log('[Session] Received start_screencast command');
        try {
          await ctx.cdp.send('Page.stopScreencast');
          console.log('[Session] Stopped any existing screencast');
        } catch (e) {
          console.log('[Session] No existing screencast to stop');
        }

        await ctx.cdp.send('Page.startScreencast', {
          format: 'webp',
          quality: 80,
          maxWidth: 1440,
          maxHeight: 900,
          captureBeyondViewport: true
        });
        console.log('[Session] Started new screencast with CDP');

        // Send success response
        const response = {
          event: 'command_status',
          actionId: cmd.id || 'start_screencast',
          status: 'success',
          type: 'screencast_started'
        };
        ws.send(JSON.stringify(response));
        console.log('[Session] Sent screencast_started response');
        return;
      }

      if (cmd.type === 'stop_screencast') {
        try { await ctx.cdp.send('Page.stopScreencast'); } catch (_) { }
        console.log('info', 'Screencast stopped via command');

        // Send success response
        const response = {
          event: 'command_status',
          actionId: cmd.id || 'stop_screencast',
          status: 'success',
          type: 'screencast_stopped'
        };
        ws.send(JSON.stringify(response));
        return;
      }

      // Handle ping command
      if (cmd.type === 'ping') {
        const response = {
          event: 'command_status',
          actionId: cmd.id,
          status: 'success',
          type: 'pong'
        };
        ws.send(JSON.stringify(response));
        return;
      }

      // Handle other control commands
      if (cmd.type === 'reset') {
        return;
      }

      // Handle SESSION_ID command
      if (cmd.type === 'SESSION_ID') {
        const newSessionId = cmd.sessionId;
        if (newSessionId) {
          console.log(`[runner] Updating session ID to ${newSessionId}`);
          if (onSessionIdUpdate) {
            onSessionIdUpdate(newSessionId);
          }
        }
        return;
      }

      const dslVerb = mapVerb(cmd.type.toUpperCase());
      console.log('dslVerb', dslVerb);
      console.log('handlers', handlers);
      const handler = handlers.get(dslVerb);

      if (!handler) {
        console.log('unknown_command', cmd);
        const errorPayload = {
          event: 'command_status',
          actionId: cmd.id,
          status: 'unknown_command' as const
        };
        console.log(`[runner] Sending error response: ${JSON.stringify(errorPayload)}`);
        return ws.send(JSON.stringify(errorPayload));
      }

      try {
        // Record step start
        ctx.recording.recordStepStart(cmd.id);

        // Take "before" screenshot for all steps
        await ctx.recording.captureScreenshot(cmd.id, 'before');

        // Execute the handler
        const res = await handler(cmd, ctx);

        // Take "after" screenshot for all steps
        await ctx.recording.captureScreenshot(cmd.id, 'after');

        // Record step end
        ctx.recording.recordStepEnd(cmd.id, res.status);

        // If step failed or errored, capture error screenshot
        if (res.status === 'failed' || res.status === 'error') {
          await ctx.captureErrorScreenshot(cmd, res.error || 'Unknown error');

          // Enhance error response with additional context
          const enhancedRes: CommandResponse = {
            ...res,
            errorDetails: {
              type: res.errorDetails?.type || 'error',
              message: res.errorDetails?.message || res.error || 'Unknown error',
              context: res.errorDetails?.context,
              expected: res.errorDetails?.expected,
              actual: res.errorDetails?.actual,
              errorId: res.errorDetails?.errorId,
              url: ctx.page.url(),
              timestamp: new Date().toISOString(),
              step: {
                id: cmd.id,
                type: cmd.type,
                description: cmd.description || ''
              }
            }
          };

          const payload = {
            event: 'command_status',
            ...enhancedRes,
            actionId: enhancedRes?.actionId ?? cmd.id,
            stored_vars: ctx.vars,
            timing: ctx.recording.timings.get(cmd.id)
          };
          ws.send(JSON.stringify(payload));
        } else {
          // Success case - send normal response
          const payload = {
            event: 'command_status',
            ...res,
            actionId: res?.actionId ?? cmd.id,
            stored_vars: ctx.vars,
            timing: ctx.recording.timings.get(cmd.id)
          };
          ws.send(JSON.stringify(payload));
        }
      } catch (err: any) {
        // Capture error screenshot for unexpected exceptions
        await ctx.captureErrorScreenshot(cmd, err);

        ctx.recording.recordStepEnd(cmd.id, 'error');

        const errorResponse = {
          event: 'command_status',
          actionId: cmd.id,
          status: 'error' as const,
          error: err.message,
          errorDetails: {
            type: 'unexpected_error',
            message: err.message,
            stack: err.stack,
            timestamp: new Date().toISOString(),
            url: ctx.page.url(),
            step: {
              id: cmd.id,
              type: cmd.type,
              description: cmd.description || ''
            }
          }
        };

        ws.send(JSON.stringify(errorResponse));
      }
    });
  });

  // Add built-in handlers
  handlers.set('RESET_SESSION', async (cmd: Command, ctx: Context): Promise<CommandResponse> => {
    await ctx.page.goto(ctx.initialUrl, { waitUntil: 'domcontentloaded' });
    ctx.vars = {};
    return { id: cmd.id, actionId: cmd.id, status: 'passed' };
  });

  handlers.set('SESSION_END', async (cmd: Command, ctx: Context): Promise<CommandResponse> => {
    // Save browser context for auth modules before uploading artifacts
    if (onSessionComplete) {
      try {
        await onSessionComplete();
        console.log('[SESSION_END] Session complete callback executed');
      } catch (error) {
        console.log('[SESSION_END] Error in session complete callback:', error);
      }
    }

    // Upload artifacts without exiting (in cloud mode)
    if (ctx.finish && config?.mode === 'cloud') {
      try {
        await ctx.finish(false);  // Pass false to prevent immediate exit
        console.log('[SESSION_END] Artifacts uploaded successfully');
      } catch (error) {
        console.log('[SESSION_END] Error uploading artifacts:', error);
      }
    }

    // Schedule exit after a short delay (cloud mode only)
    if (config?.mode === 'cloud') {
      setTimeout(() => {
        console.log('[SESSION_END] Exiting runner after response sent');
        process.exit(0);
      }, 100);
    }

    return { id: cmd.id, actionId: cmd.id, status: 'completed' };
  });

  return ctx;
}
