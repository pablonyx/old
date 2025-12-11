import WebSocket from 'ws';
import { HandlerRegistry, dispatch } from './dispatcher.js';
import type { RunnerContext } from './context.js';
import type { CommandPayload, FrameEvent } from './protocol.js';
import { WebSocketEventEmitter } from './eventEmitter.js';

interface ConnectOptions {
  controlWs: string;
  onClose?: () => void;
}

async function connectWithRetry(
  url: string,
  maxAttempts: number = 5,
  delayMs: number = 1000
): Promise<WebSocket> {
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await new Promise<WebSocket>((resolve, reject) => {
        const ws = new WebSocket(url);
        const timeout = setTimeout(() => {
          ws.terminate();
          reject(new Error('Connection timeout'));
        }, 10000); // 10 second timeout

        ws.once('open', () => {
          clearTimeout(timeout);
          resolve(ws);
        });

        ws.once('error', (error) => {
          clearTimeout(timeout);
          reject(error);
        });
      });
    } catch (error) {
      lastError = error as Error;
      // Connection attempt failed

      if (attempt < maxAttempts) {
        const delay = delayMs * Math.pow(2, attempt - 1); // Exponential backoff
        // Retrying connection
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError || new Error('Failed to connect after ' + maxAttempts + ' attempts');
}

export async function connectControlChannel(
  ctx: RunnerContext,
  dispatcher: HandlerRegistry,
  options: ConnectOptions
): Promise<void> {
  const { controlWs, onClose } = options;
  const logger = ctx.logger;

  // Extract session ID from WebSocket URL if present
  // URL format: ws://host/api/v1/ws/control/{session_id}
  const urlMatch = controlWs.match(/\/ws\/control\/([^/?]+)/);
  if (urlMatch && urlMatch[1]) {
    const extractedSessionId = urlMatch[1];
    logger.info('[Control] Extracted session ID from URL', {
      oldSessionId: ctx.runId,
      newSessionId: extractedSessionId
    });
    ctx.runId = extractedSessionId;
  }

  logger.info('[Control] Connecting to control channel', { url: controlWs, sessionId: ctx.runId });

  let ws: WebSocket;
  try {
    ws = await connectWithRetry(controlWs);
  } catch (error) {
    logger.error('[Control] Failed to connect after retries', { error });
    throw error;
  }

  // Create event emitter for collectors
  const eventEmitter = new WebSocketEventEmitter(ws, logger);

  // Inject event emitter into collectors if they exist
  if ((ctx as any).networkCollector) {
    (ctx as any).networkCollector.setEventEmitter(eventEmitter);
    logger.info('[Control] Event emitter injected into network collector');
  }
  if ((ctx as any).consoleCollector) {
    (ctx as any).consoleCollector.setEventEmitter(eventEmitter);
    logger.info('[Control] Event emitter injected into console collector');
  }

  // Track SESSION_END processing
  let sessionEndPromise: Promise<any> | null = null;
  let isProcessingSessionEnd = false;

  // Track all pending commands
  const pendingCommands = new Map<string, Promise<any>>();
  const commandMetadata = new Map<string, { verb: string, startTime: number }>();
  let hasReceivedSessionEnd = false;
  let hasExecutedSessionEnd = false;

  // Command queue to ensure serial execution
  let commandQueue: Promise<void> = Promise.resolve();
  let currentExecutingCommand: string | null = null;

  // Commands that can run in parallel (don't change page state)
  // IMPORTANT: AI_NL must be in this list to prevent deadlocks!
  // AI_NL uses TestGeneratorAgent which sends its own commands (NAVIGATE, CLICK, etc).
  // If AI_NL is treated as a serial command, those nested commands get queued behind it,
  // creating a deadlock where AI_NL waits for responses that can't be processed.
  const parallelCommands = new Set([
    'MOUSEMOVE',
    'HIGHLIGHT',
    'GET_PAGE_INFO',
    'FIND_ELEMENTS',
    'GET_CLICKABLE_ELEMENTS',
    'GET_PAGE_TEXT',
    'SCREENSHOT',
    'validateSelector',
    'domSnapshot',
    'AI_NL'  // AI_NL doesn't directly change page state - it sends other commands that do
  ]);

  return new Promise((resolve,) => {
    // WebSocket is already open when we get here
    logger.info('[Control] Connected to control channel');

    // Add WebSocket to context for handlers to use
    (ctx as any).ws = ws;

    // Add simple notification function for variable changes
    let variablesChangedTimeout: NodeJS.Timeout | null = null;
    (ctx as any).notifyVariablesChanged = () => {
      // Debounce notifications to avoid flooding
      if (variablesChangedTimeout) {
        clearTimeout(variablesChangedTimeout);
      }
      variablesChangedTimeout = setTimeout(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            event: 'variables_changed',
            timestamp: Date.now()
          }));
          logger.debug('[Control] Sent variables_changed notification');
        }
      }, 100); // 100ms debounce
    };

    // Send URL updates when navigation happens
    ctx.page.on('framenavigated', (frame) => {
      if (frame === ctx.page.mainFrame()) {
        const newUrl = frame.url();
        logger.debug('[Control] Page navigated, sending URL update', { url: newUrl });
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            event: 'url',
            href: newUrl,
            timestamp: Date.now()
          }));
        }
      }
    });

    // Send auth validation status to frontend
    const authValidationPassed = process.env['AUTH_VALIDATION_PASSED'];
    const authStrategy = {
      validate: process.env['AUTH_VALIDATE'] === 'true',
      runAuth: process.env['AUTH_RUN_AUTH'] === 'true'
    };

    logger.info('[Control] Auth environment variables:', {
      AUTH_VALIDATION_PASSED: authValidationPassed,
      AUTH_VALIDATE: process.env['AUTH_VALIDATE'],
      AUTH_RUN_AUTH: process.env['AUTH_RUN_AUTH'],
      authStrategy
    });

    if (authValidationPassed) {
      // Send auth validation status after a minimal delay to ensure frontend is connected to steps channel
      setTimeout(() => {
        const authStatusMessage = {
          event: 'auth_validation_status',
          authValid: authValidationPassed === 'true',
          timestamp: Date.now()
        };
        logger.info('[Control] Sending auth validation status to frontend', authStatusMessage);
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(authStatusMessage));
        } else {
          logger.warn('[Control] WebSocket not open when trying to send auth validation status');
        }
      }, 1000); // Minimal 100ms delay to avoid race condition
    } else {
      logger.info('[Control] No AUTH_VALIDATION_PASSED env var, not sending auth validation status');
    }

    // Don't start frame streaming automatically - wait for start_screencast command
    logger.info('[Control] Waiting for start_screencast command from backend');

    // Auto-start screencast after timeout in container mode
    let screencastStarted = false;
    const autoStartTimeout = setTimeout(() => {
      if (!screencastStarted && process.env['CONTAINER'] === 'true') {
        logger.warn('[Control] No start_screencast received after 5s, auto-starting in container mode');

        // Start frame streaming
        ctx.browserDriver.startFrameStream((frame: FrameEvent) => {
          if (ws.readyState === WebSocket.OPEN) {
            // Convert FrameEvent to Studio v1 format
            const studioFrame = {
              event: 'frame',
              data: frame.data,
              timestamp: frame.timestamp,
              width: frame.width,
              height: frame.height
            };
            ws.send(JSON.stringify(studioFrame));
          }
        });

        // Send initial frame
        sendInitialFrame();
        screencastStarted = true;
        logger.info('[Control] Frame streaming auto-started');
      }
    }, 5000);

    // Function to send initial frame
    const sendInitialFrame = async () => {
      try {
        const screenshot = await ctx.page.screenshot({
          type: 'jpeg',
          quality: 85
        });

        // Get viewport dimensions
        const viewport = ctx.page.viewportSize() || { width: 1280, height: 720 };

        const frame = {
          event: 'frame',
          data: screenshot.toString('base64'),
          timestamp: Date.now(),
          width: viewport.width,
          height: viewport.height
        };
        ws.send(JSON.stringify(frame));
        logger.info('[Control] Sent initial frame to Studio');
      } catch (error) {
        logger.error('[Control] Failed to send initial frame', { error });
      }
    };

    // Resolve immediately since connection is already established
    resolve();

    ws.on('error', (error) => {
      logger.error('[Control] WebSocket error', { error: error.message });
      // Don't reject here since we're already connected
      // The close handler will handle disconnections
    });

    ws.on('close', async () => {
      logger.info('[Control] Control channel disconnected');

      // Wait for all pending commands to complete
      if (pendingCommands.size > 0) {
        logger.info('[Control] Waiting for %d pending commands to complete...', pendingCommands.size);
        const pendingList = Array.from(pendingCommands.entries());

        try {
          // Wait for all pending commands with a timeout
          await Promise.race([
            Promise.all(pendingList.map(([, promise]) => promise)),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout waiting for commands')), 30000))
          ]);
          logger.info('[Control] All pending commands completed');
        } catch (error) {
          logger.error('[Control] Error waiting for pending commands', {
            error: error instanceof Error ? error.message : String(error),
            pendingCommands: pendingList.map(([id]) => id)
          });
        }
      }

      // If SESSION_END is being processed, wait for it specifically
      if (isProcessingSessionEnd && sessionEndPromise) {
        logger.info('[Control] Waiting for SESSION_END to complete before shutdown...');
        try {
          await sessionEndPromise;
          logger.info('[Control] SESSION_END completed successfully');
        } catch (error) {
          logger.error('[Control] SESSION_END failed during shutdown', { error });
        }
      }

      // Check if we never received SESSION_END
      if (!hasReceivedSessionEnd) {
        logger.warn('[Control] WebSocket closed without receiving SESSION_END command');
      }

      // Pass execution status to close handler
      if (typeof onClose === 'function') {
        (onClose as any)(hasExecutedSessionEnd);
      }
    });

    ws.on('message', (data) => {
      (async () => {
        try {
          const message = JSON.parse(data.toString());

          // Log raw message reception
          logger.debug('[Control] Raw WebSocket message received', {
            type: message.type,
            verb: message.cmd?.verb || message.payload?.verb,
            id: message.cmd?.id || message.payload?.id || message.id,
            timestamp: new Date().toISOString()
          });

          // Handle control messages
          if (message.cmd) {
            // Wrapped command format from backend
            const command = message.cmd as CommandPayload;
            logger.info('[Control] Received command', {
              verb: command.verb,
              id: command.id,
              isWaitCommand: (command.verb as string) === 'WAIT',
              hasArgs: !!command.args,
              argsKeys: command.args ? Object.keys(command.args) : [],
              timestamp: new Date().toISOString()
            });

            // Check if command needs queueing
            const needsQueue = !parallelCommands.has(command.verb);

            if (needsQueue) {
              // Queue the command execution
              commandQueue = commandQueue.then(async () => {
                currentExecutingCommand = command.id;
                logger.debug('[Control] Starting queued command execution', {
                  verb: command.verb,
                  id: command.id,
                  queuedBehind: currentExecutingCommand
                });

                try {
                  // Check if we should skip auth module steps based on auth strategy
                  const authValidationPassed = ctx.store.get('AUTH_VALIDATION_PASSED');
                  const authStepsToSkip = ctx.store.get('AUTH_STEPS_TO_SKIP');
                  const isAuthStep = command.id && command.id.includes('auth-step-');

                  logger.info('[AUTH STRATEGY] Checking if should skip step', {
                    authValidationPassed,
                    authStepsToSkip,
                    isAuthStep,
                    commandId: command.id,
                    verb: command.verb
                  });

                  if (authValidationPassed === 'true' && authStepsToSkip && isAuthStep) {
                    try {
                      const skipSteps = JSON.parse(authStepsToSkip);

                      // Check if we should skip all auth steps or specific ones
                      if (skipSteps.includes('all') || skipSteps.includes(command.id)) {
                        logger.info('[AUTH STRATEGY] Skipping auth step - validation passed', {
                          id: command.id,
                          verb: command.verb,
                          currentUrl: ctx.page.url(),
                          skipSteps
                        });

                        // Send success response without executing
                        const skipResponse = {
                          event: 'command_status',
                          id: command.id,
                          actionId: command.id,
                          verb: command.verb,
                          status: 'passed',
                          store: {},
                          message: 'Auth step skipped - auth validation passed',
                          cmd: command
                        };

                        ws.send(JSON.stringify(skipResponse));
                        return;
                      }
                    } catch (e) {
                      logger.error('[AUTH STRATEGY] Failed to parse auth steps to skip', { error: e });
                    }
                  }

                  // Fallback: Old auth context check (for backward compatibility)
                  const authContext = process.env['AUTH_CONTEXT'];
                  const expectedRedirectUrl = process.env['EXPECTED_REDIRECT_URL'];
                  const currentUrl = ctx.page.url();

                  if (authContext && expectedRedirectUrl && isAuthStep) {
                    // Check if we're already at the expected URL
                    if (currentUrl.includes(expectedRedirectUrl)) {
                      logger.info('[Control] Skipping auth step - already authenticated (legacy check)', {
                        id: command.id,
                        verb: command.verb,
                        currentUrl,
                        expectedRedirectUrl
                      });

                      // Send success response without executing
                      const skipResponse = {
                        event: 'command_status',
                        id: command.id,
                        actionId: command.id,
                        verb: command.verb,
                        status: 'passed',
                        store: {},
                        message: 'Auth step skipped - already authenticated',
                        cmd: command
                      };

                      ws.send(JSON.stringify(skipResponse));
                      return;
                    }
                  }

                  // Track SESSION_END
                  if (command.verb === 'SESSION_END') {
                    hasReceivedSessionEnd = true;
                    isProcessingSessionEnd = true;
                    logger.info('[Control] Starting SESSION_END processing');
                    commandMetadata.set(command.id, { verb: command.verb, startTime: Date.now() });
                    sessionEndPromise = dispatch(command, ctx, dispatcher);
                    pendingCommands.set(command.id, sessionEndPromise);

                    const result = await sessionEndPromise;

                    pendingCommands.delete(command.id);
                    commandMetadata.delete(command.id);
                    isProcessingSessionEnd = false;
                    sessionEndPromise = null;
                    hasExecutedSessionEnd = true;
                    logger.info('[Control] SESSION_END processing complete');

                    // Send result back
                    const response = {
                      event: 'command_status',
                      ...result,
                      id: command.id,  // Include id for backend compatibility
                      actionId: command.id,
                      verb: command.verb,  // Include verb at top level for launcher
                      cmd: command
                    };

                    logger.info('[Control] Sending command_status for command', {
                      commandId: command.id,
                      verb: command.verb,
                      resultId: result.id,
                      status: result.status,
                      isWaitCommand: (command.verb as string) === 'WAIT',
                      hasError: !!result.error,
                      executionTime: commandMetadata.has(command.id) ? Date.now() - commandMetadata.get(command.id)!.startTime : 0,
                      pendingCommands: Array.from(commandMetadata.keys()),
                      hasStore: !!result.store,
                      storeKeys: result.store ? Object.keys(result.store) : [],
                      hasTimingData: !!(result.store && result.store['__timing']),
                      timingData: result.store && result.store['__timing'] ? result.store['__timing'] : null
                    });

                    logger.info(`[PERF_TIMING] session_id=${ctx.runId} step=runner_command_completed verb=${command.verb} time=${Date.now()} elapsed=0`);
                    ws.send(JSON.stringify(response));

                    // Close WebSocket after SESSION_END to trigger clean shutdown
                    logger.info('[Control] Closing WebSocket connection after SESSION_END');
                    setTimeout(() => {
                      ws.close();
                    }, 100); // Small delay to ensure response is sent
                  } else {
                    // Check if a WAIT command is currently being processed
                    const activeWaitCommands = Array.from(commandMetadata.entries())
                      .filter(([_id, meta]) => meta.verb === 'WAIT');

                    if (activeWaitCommands.length > 0 && command.verb !== 'WAIT') {
                      logger.warn('[Control] Command received while WAIT is active', {
                        newCommand: { verb: command.verb, id: command.id },
                        activeWaits: activeWaitCommands.map(([id, meta]) => ({ id, ...meta })),
                        pendingCount: pendingCommands.size
                      });
                    }

                    // Track pending command
                    commandMetadata.set(command.id, { verb: command.verb, startTime: Date.now() });
                    const commandPromise = dispatch(command, ctx, dispatcher);
                    pendingCommands.set(command.id, commandPromise);

                    const result = await commandPromise;

                    // Remove from pending
                    pendingCommands.delete(command.id);
                    commandMetadata.delete(command.id);

                    // Send result back
                    const response = {
                      event: 'command_status',
                      ...result,
                      id: command.id,  // Include id for backend compatibility
                      actionId: command.id,
                      verb: command.verb,  // Include verb at top level for launcher
                      cmd: command
                    };

                    logger.info('[Control] Sending command_status for command', {
                      commandId: command.id,
                      verb: command.verb,
                      resultId: result.id,
                      status: result.status,
                      isWaitCommand: (command.verb as string) === 'WAIT',
                      hasError: !!result.error,
                      executionTime: commandMetadata.has(command.id) ? Date.now() - commandMetadata.get(command.id)!.startTime : 0,
                      pendingCommands: Array.from(commandMetadata.keys()),
                      hasStore: !!result.store,
                      storeKeys: result.store ? Object.keys(result.store) : [],
                      hasTimingData: !!(result.store && result.store['__timing']),
                      timingData: result.store && result.store['__timing'] ? result.store['__timing'] : null
                    });

                    logger.info(`[PERF_TIMING] session_id=${ctx.runId} step=runner_command_completed verb=${command.verb} time=${Date.now()} elapsed=0`);
                    ws.send(JSON.stringify(response));

                    // For AI_NL commands, also send substeps
                    if (command.verb === 'AI_NL' && result.store?.['substeps']) {
                      const substeps = result.store['substeps'] as any[];
                      logger.info('[Control] Sending AI_NL substeps', {
                        count: substeps.length,
                        commandId: command.id,
                        substeps: substeps.map((s: any) => ({
                          id: s.id,
                          type: s.type,
                          content: s.content,
                          status: s.status
                        }))
                      });

                      for (const substep of substeps) {
                        const substepMessage = {
                          type: 'ai_substep',
                          stepId: command.id,
                          substep: substep
                        };
                        logger.debug('[Control] Sending AI_NL substep message', substepMessage);
                        ws.send(JSON.stringify(substepMessage));
                      }

                      logger.info('[Control] Finished sending AI_NL substeps');
                    } else if (command.verb === 'AI_NL') {
                      logger.warn('[Control] AI_NL command completed but no substeps found', {
                        commandId: command.id,
                        hasStore: !!result.store,
                        storeKeys: result.store ? Object.keys(result.store) : []
                      });
                    }
                  }
                } catch (error) {
                  logger.error('[Control] Command execution failed - cleaning up', {
                    verb: command.verb,
                    id: command.id,
                    hadMetadata: commandMetadata.has(command.id),
                    error: error instanceof Error ? error.message : String(error)
                  });

                  // Clean up pending command on error
                  pendingCommands.delete(command.id);
                  commandMetadata.delete(command.id);
                  if (command.verb === 'SESSION_END') {
                    isProcessingSessionEnd = false;
                    sessionEndPromise = null;
                  }

                  logger.error('[Control] Command execution failed', {
                    verb: command.verb,
                    error: error instanceof Error ? error.message : String(error)
                  });

                  // Send error response
                  const errorResponse = {
                    event: 'command_status',
                    id: command.id,  // Include id for backend compatibility
                    actionId: command.id,
                    cmd: command,
                    status: 'error',
                    error: error instanceof Error ? error.message : String(error)
                  };

                  ws.send(JSON.stringify(errorResponse));
                } finally {
                  currentExecutingCommand = null;

                  // Add delay between commands (configurable via env var)
                  const commandDelay = 1000;
                  //  parseInt(process.env.RUNNER_COMMAND_DELAY || '500', 10);
                  if (commandDelay > 0 && command.verb !== 'SESSION_END') {
                    logger.debug('[Control] Waiting before next command', {
                      delayMs: commandDelay,
                      justCompleted: command.verb
                    });
                    await new Promise(resolve => setTimeout(resolve, commandDelay));
                  }
                }
              }).catch(error => {
                logger.error('[Control] Command queue error', {
                  error: error instanceof Error ? error.message : String(error),
                  command: command.id,
                  verb: command.verb
                });
                currentExecutingCommand = null;
              });
            } else {
              // Execute parallel commands immediately
              logger.debug('[Control] Executing parallel command immediately', {
                verb: command.verb,
                id: command.id,
                currentlyExecuting: currentExecutingCommand
              });

              (async () => {
                try {
                  // Track the command
                  commandMetadata.set(command.id, { verb: command.verb, startTime: Date.now() });
                  const commandPromise = dispatch(command, ctx, dispatcher);
                  pendingCommands.set(command.id, commandPromise);

                  const result = await commandPromise;

                  // Get execution time before cleanup
                  const metadata = commandMetadata.get(command.id);
                  const executionTime = metadata ? Date.now() - metadata.startTime : 0;

                  // Remove from pending
                  pendingCommands.delete(command.id);
                  commandMetadata.delete(command.id);

                  // Send result back
                  const response = {
                    event: 'command_status',
                    ...result,
                    id: command.id,
                    actionId: command.id,
                    cmd: command
                  };

                  logger.info('[Control] Sending command_status for parallel command', {
                    commandId: command.id,
                    verb: command.verb,
                    resultId: result.id,
                    status: result.status,
                    executionTime
                  });

                  logger.info(`[PERF_TIMING] session_id=${ctx.runId} step=runner_command_completed verb=${command.verb} time=${Date.now()} elapsed=0`);
                  ws.send(JSON.stringify(response));
                } catch (error) {
                  logger.error('[Control] Parallel command execution failed', {
                    verb: command.verb,
                    id: command.id,
                    error: error instanceof Error ? error.message : String(error)
                  });

                  // Clean up
                  pendingCommands.delete(command.id);
                  commandMetadata.delete(command.id);

                  // Send error response
                  const errorResponse = {
                    event: 'command_status',
                    id: command.id,
                    actionId: command.id,
                    cmd: command,
                    status: 'error',
                    error: error instanceof Error ? error.message : String(error)
                  };

                  ws.send(JSON.stringify(errorResponse));
                }
              })();
            }

          } else if (message.type === 'execute') {
            // Direct execute format - handle both payload and top-level command data
            let command: CommandPayload;

            if (message.payload) {
              // Standard format with payload
              command = message.payload as CommandPayload;
              logger.info('[Control] Received execute command (with payload)', {
                verb: command.verb,
                id: command.id,
                isWaitCommand: (command.verb as string) === 'WAIT',
                hasArgs: !!command.args,
                argsKeys: command.args ? Object.keys(command.args) : [],
                timestamp: new Date().toISOString()
              });
            } else if (message.verb && message.id) {
              // Alternative format where command data is at top level
              logger.warn('[Control] Received execute command with top-level data (non-standard format)', {
                verb: message.verb,
                id: message.id,
                messageKeys: Object.keys(message),
                fullMessage: message
              });

              // Construct command from top-level properties
              command = {
                id: message.id,
                verb: message.verb,
                args: message.args || {},
                targetTab: message.targetTab || 0
              } as CommandPayload;

              logger.info('[Control] Constructed command from top-level data', {
                verb: command.verb,
                id: command.id,
                isWaitCommand: (command.verb as string) === 'WAIT',
                hasArgs: !!command.args,
                argsKeys: command.args ? Object.keys(command.args) : [],
                timestamp: new Date().toISOString()
              });
            } else {
              logger.error('[Control] Invalid execute message format', {
                type: message.type,
                hasPayload: !!message.payload,
                hasVerb: !!message.verb,
                hasId: !!message.id,
                messageKeys: Object.keys(message),
                fullMessage: JSON.stringify(message)
              });
              return; // Skip processing this message
            }

            logger.info(`[PERF_TIMING] session_id=${ctx.runId} step=runner_command_received verb=${command.verb} time=${Date.now()} elapsed=0`);

            // Check if command needs queueing
            const needsQueue = !parallelCommands.has(command.verb);

            if (needsQueue) {
              // Queue the command execution
              commandQueue = commandQueue.then(async () => {
                currentExecutingCommand = command.id;
                logger.debug('[Control] Starting queued execute command', {
                  verb: command.verb,
                  id: command.id
                });

                try {
                  // Check if we should skip auth module steps based on auth strategy
                  const authValidationPassed = ctx.store.get('AUTH_VALIDATION_PASSED');
                  const authStepsToSkip = ctx.store.get('AUTH_STEPS_TO_SKIP');
                  const isAuthStep = command.id && command.id.includes('auth-step-');

                  logger.info('[AUTH STRATEGY] Checking if should skip step', {
                    authValidationPassed,
                    authStepsToSkip,
                    isAuthStep,
                    commandId: command.id,
                    verb: command.verb
                  });

                  if (authValidationPassed === 'true' && authStepsToSkip && isAuthStep) {
                    try {
                      const skipSteps = JSON.parse(authStepsToSkip);

                      // Check if we should skip all auth steps or specific ones
                      if (skipSteps.includes('all') || skipSteps.includes(command.id)) {
                        logger.info('[AUTH STRATEGY] Skipping auth step - validation passed', {
                          id: command.id,
                          verb: command.verb,
                          currentUrl: ctx.page.url(),
                          skipSteps
                        });

                        // Send success response without executing
                        const skipResponse = {
                          event: 'command_status',
                          id: command.id,
                          actionId: command.id,
                          verb: command.verb,
                          status: 'passed',
                          store: {},
                          message: 'Auth step skipped - auth validation passed',
                          cmd: command
                        };

                        ws.send(JSON.stringify(skipResponse));
                        return;
                      }
                    } catch (e) {
                      logger.error('[AUTH STRATEGY] Failed to parse auth steps to skip', { error: e });
                    }
                  }

                  // Fallback: Old auth context check (for backward compatibility)
                  const authContext = process.env['AUTH_CONTEXT'];
                  const expectedRedirectUrl = process.env['EXPECTED_REDIRECT_URL'];
                  const currentUrl = ctx.page.url();

                  if (authContext && expectedRedirectUrl && isAuthStep) {
                    // Check if we're already at the expected URL
                    if (currentUrl.includes(expectedRedirectUrl)) {
                      logger.info('[Control] Skipping auth step - already authenticated (legacy check)', {
                        id: command.id,
                        verb: command.verb,
                        currentUrl,
                        expectedRedirectUrl
                      });

                      // Send success response without executing
                      const skipResponse = {
                        event: 'command_status',
                        id: command.id,
                        actionId: command.id,
                        verb: command.verb,
                        status: 'passed',
                        store: {},
                        message: 'Auth step skipped - already authenticated',
                        cmd: command
                      };

                      ws.send(JSON.stringify(skipResponse));
                      return;
                    }
                  }

                  // Track SESSION_END
                  if (command.verb === 'SESSION_END') {
                    hasReceivedSessionEnd = true;
                    isProcessingSessionEnd = true;
                    logger.info('[Control] Starting SESSION_END processing');
                    commandMetadata.set(command.id, { verb: command.verb, startTime: Date.now() });
                    sessionEndPromise = dispatch(command, ctx, dispatcher);
                    pendingCommands.set(command.id, sessionEndPromise);

                    const result = await sessionEndPromise;

                    pendingCommands.delete(command.id);
                    commandMetadata.delete(command.id);
                    isProcessingSessionEnd = false;
                    sessionEndPromise = null;
                    hasExecutedSessionEnd = true;
                    logger.info('[Control] SESSION_END processing complete');

                    // Send result back
                    const response = {
                      event: 'command_status',
                      ...result,
                      id: command.id,  // Include id for backend compatibility
                      actionId: command.id,
                      verb: command.verb,  // Include verb at top level for launcher
                      cmd: command
                    };

                    logger.info('[Control] Sending command_status for command', {
                      commandId: command.id,
                      verb: command.verb,
                      resultId: result.id,
                      status: result.status,
                      isWaitCommand: (command.verb as string) === 'WAIT',
                      hasError: !!result.error,
                      executionTime: commandMetadata.has(command.id) ? Date.now() - commandMetadata.get(command.id)!.startTime : 0,
                      pendingCommands: Array.from(commandMetadata.keys()),
                      hasStore: !!result.store,
                      storeKeys: result.store ? Object.keys(result.store) : [],
                      hasTimingData: !!(result.store && result.store['__timing']),
                      timingData: result.store && result.store['__timing'] ? result.store['__timing'] : null
                    });

                    logger.info(`[PERF_TIMING] session_id=${ctx.runId} step=runner_command_completed verb=${command.verb} time=${Date.now()} elapsed=0`);
                    ws.send(JSON.stringify(response));

                    // Close WebSocket after SESSION_END to trigger clean shutdown
                    logger.info('[Control] Closing WebSocket connection after SESSION_END');
                    setTimeout(() => {
                      ws.close();
                    }, 100); // Small delay to ensure response is sent
                  } else {
                    // Check if a WAIT command is currently being processed
                    const activeWaitCommands = Array.from(commandMetadata.entries())
                      .filter(([_id, meta]) => meta.verb === 'WAIT');

                    if (activeWaitCommands.length > 0 && command.verb !== 'WAIT') {
                      logger.warn('[Control] Command received while WAIT is active', {
                        newCommand: { verb: command.verb, id: command.id },
                        activeWaits: activeWaitCommands.map(([id, meta]) => ({ id, ...meta })),
                        pendingCount: pendingCommands.size
                      });
                    }

                    // Track pending command
                    commandMetadata.set(command.id, { verb: command.verb, startTime: Date.now() });
                    const commandPromise = dispatch(command, ctx, dispatcher);
                    pendingCommands.set(command.id, commandPromise);

                    const result = await commandPromise;

                    // Remove from pending
                    pendingCommands.delete(command.id);
                    commandMetadata.delete(command.id);

                    // Send result back
                    const response = {
                      event: 'command_status',
                      ...result,
                      id: command.id,  // Include id for backend compatibility
                      actionId: command.id,
                      verb: command.verb,  // Include verb at top level for launcher
                      cmd: command
                    };

                    logger.info('[Control] Sending command_status for command', {
                      commandId: command.id,
                      verb: command.verb,
                      resultId: result.id,
                      status: result.status,
                      isWaitCommand: (command.verb as string) === 'WAIT',
                      hasError: !!result.error,
                      executionTime: commandMetadata.has(command.id) ? Date.now() - commandMetadata.get(command.id)!.startTime : 0,
                      pendingCommands: Array.from(commandMetadata.keys()),
                      hasStore: !!result.store,
                      storeKeys: result.store ? Object.keys(result.store) : [],
                      hasTimingData: !!(result.store && result.store['__timing']),
                      timingData: result.store && result.store['__timing'] ? result.store['__timing'] : null
                    });

                    logger.info(`[PERF_TIMING] session_id=${ctx.runId} step=runner_command_completed verb=${command.verb} time=${Date.now()} elapsed=0`);
                    ws.send(JSON.stringify(response));

                    // For AI_NL commands, also send substeps
                    if (command.verb === 'AI_NL' && result.store?.['substeps']) {
                      const substeps = result.store['substeps'] as any[];
                      logger.info('[Control] Sending AI_NL substeps', {
                        count: substeps.length,
                        commandId: command.id,
                        substeps: substeps.map((s: any) => ({
                          id: s.id,
                          type: s.type,
                          content: s.content,
                          status: s.status
                        }))
                      });

                      for (const substep of substeps) {
                        const substepMessage = {
                          type: 'ai_substep',
                          stepId: command.id,
                          substep: substep
                        };
                        logger.debug('[Control] Sending AI_NL substep message', substepMessage);
                        ws.send(JSON.stringify(substepMessage));
                      }

                      logger.info('[Control] Finished sending AI_NL substeps');
                    } else if (command.verb === 'AI_NL') {
                      logger.warn('[Control] AI_NL command completed but no substeps found', {
                        commandId: command.id,
                        hasStore: !!result.store,
                        storeKeys: result.store ? Object.keys(result.store) : []
                      });
                    }
                  }
                } catch (error) {
                  logger.error('[Control] Execute command failed', {
                    verb: command.verb,
                    error: error instanceof Error ? error.message : String(error)
                  });

                  // Send error response
                  const errorResponse = {
                    event: 'command_status',
                    id: command.id,  // Include id for backend compatibility
                    actionId: command.id,
                    cmd: command,
                    status: 'error',
                    error: error instanceof Error ? error.message : String(error)
                  };

                  ws.send(JSON.stringify(errorResponse));
                } finally {
                  currentExecutingCommand = null;
                }
              }).catch(error => {
                logger.error('[Control] Execute command queue error', {
                  error: error instanceof Error ? error.message : String(error),
                  command: command.id,
                  verb: command.verb
                });
                currentExecutingCommand = null;
              });
            } else {
              // Execute parallel commands immediately
              logger.debug('[Control] Executing parallel execute command immediately', {
                verb: command.verb,
                id: command.id,
                currentlyExecuting: currentExecutingCommand
              });

              (async () => {
                try {
                  // Track the command
                  commandMetadata.set(command.id, { verb: command.verb, startTime: Date.now() });
                  const commandPromise = dispatch(command, ctx, dispatcher);
                  pendingCommands.set(command.id, commandPromise);

                  const result = await commandPromise;

                  // Get execution time before cleanup
                  const metadata = commandMetadata.get(command.id);
                  const executionTime = metadata ? Date.now() - metadata.startTime : 0;

                  // Remove from pending
                  pendingCommands.delete(command.id);
                  commandMetadata.delete(command.id);

                  // Send result back
                  const response = {
                    event: 'command_status',
                    ...result,
                    id: command.id,
                    actionId: command.id,
                    cmd: command
                  };

                  logger.info('[Control] Sending command_status for parallel execute command', {
                    commandId: command.id,
                    verb: command.verb,
                    resultId: result.id,
                    status: result.status,
                    executionTime
                  });

                  logger.info(`[PERF_TIMING] session_id=${ctx.runId} step=runner_command_completed verb=${command.verb} time=${Date.now()} elapsed=0`);
                  ws.send(JSON.stringify(response));
                } catch (error) {
                  logger.error('[Control] Parallel execute command failed', {
                    verb: command.verb,
                    id: command.id,
                    error: error instanceof Error ? error.message : String(error)
                  });

                  // Clean up
                  pendingCommands.delete(command.id);
                  commandMetadata.delete(command.id);

                  // Send error response
                  const errorResponse = {
                    event: 'command_status',
                    id: command.id,
                    actionId: command.id,
                    cmd: command,
                    status: 'error',
                    error: error instanceof Error ? error.message : String(error)
                  };

                  ws.send(JSON.stringify(errorResponse));
                }
              })();
            }

          } else if (message.type === 'start_screencast') {
            // Handle start screencast command
            logger.info('[Control] Start screencast command received');
            logger.info(`[PERF_TIMING] session_id=${ctx.runId} step=runner_screencast_received time=${Date.now()} elapsed=0`);

            // Clear auto-start timeout and mark as started
            clearTimeout(autoStartTimeout);
            screencastStarted = true;

            // Send initial frame FIRST before starting stream
            // This ensures the frontend gets a frame as quickly as possible
            await sendInitialFrame();
            logger.info(`[PERF_TIMING] session_id=${ctx.runId} step=runner_initial_frame_sent time=${Date.now()} elapsed=0`);

            // Start frame streaming
            ctx.browserDriver.startFrameStream((frame: FrameEvent) => {
              if (ws.readyState === WebSocket.OPEN) {
                // Convert FrameEvent to Studio v1 format
                const studioFrame = {
                  event: 'frame',
                  data: frame.data,
                  timestamp: frame.timestamp,
                  width: frame.width,
                  height: frame.height
                };
                ws.send(JSON.stringify(studioFrame));
              }
            });

            logger.info('[Control] Frame streaming started');
          } else if (message.type === 'stop_screencast') {
            // Handle stop screencast command
            logger.info('[Control] Stop screencast command received');

            // Stop frame streaming
            ctx.browserDriver.stopFrameStream();

            logger.info('[Control] Frame streaming stopped');
          } else if (message.type === 'get_initial_state') {
            // Handle request for initial state
            logger.info('[Control] Get initial state command received');

            // Send initial frame
            await sendInitialFrame();

            // Send DOM snapshot
            try {
              const html = await ctx.page.evaluate(() => {
                function enrich(node: Element) {
                  if (node.nodeType !== 1) return;

                  try {
                    const rect = node.getBoundingClientRect();
                    if (rect) {
                      node.setAttribute('data-bbox', `${rect.left},${rect.top},${rect.width},${rect.height}`);

                      const style = window.getComputedStyle(node);
                      node.setAttribute('data-states', JSON.stringify({
                        visible: rect.width > 0 && rect.height > 0 &&
                          style.visibility !== 'hidden' && style.display !== 'none',
                        enabled: !(node as HTMLInputElement).disabled,
                        editable: /^(input|textarea|select)$/i.test(node.tagName) && !(node as HTMLInputElement).readOnly
                      }));
                    }
                  } catch (e) {
                    console.warn('Error enriching element:', e);
                  }

                  if (node.children) {
                    for (let i = 0; i < node.children.length; i++) {
                      const child = node.children[i];
                      if (child) {
                        enrich(child);
                      }
                    }
                  }
                }
                enrich(document.documentElement);
                return document.documentElement.outerHTML;
              });

              ws.send(JSON.stringify({
                event: 'domSnapshot',
                html: html,
                url: ctx.page.url(),
                timestamp: Date.now()
              }));

              logger.info('[Control] Sent initial DOM snapshot');
            } catch (error) {
              logger.error('[Control] Failed to send initial DOM snapshot', { error });
            }
          } else if (message.type === 'ping') {
            // Respond to heartbeat pings
            ws.send(JSON.stringify({ type: 'pong' }));
          } else if (message.type === 'heartbeat') {
            // Respond to heartbeat messages from backend
            logger.debug('[Control] Received heartbeat, updating timestamp');
            // Update heartbeat in Redis by sending back a heartbeat response
            ws.send(JSON.stringify({
              event: 'heartbeat_response',
              timestamp: Date.now(),
              sessionId: ctx.runId
            }));
          } else if (message.type === 'reset_session') {
            // Handle session reset for orphaned runners being recovered
            logger.info('[Control] Received reset_session command', {
              sessionId: ctx.runId,
              reason: message.reason || 'unknown'
            });

            try {
              // Navigate all pages to about:blank
              const pages = await ctx.browserDriver.browser?.pages() || [];
              for (const page of pages) {
                try {
                  await page.goto('about:blank', { waitUntil: 'domcontentloaded', timeout: 5000 });
                } catch (e) {
                  logger.warn('[Control] Failed to navigate page to about:blank', { error: e });
                }
              }

              // Clear the store (variables)
              ctx.store.clear();

              // Clear console logs if tracked
              if ((ctx as any).consoleLogs) {
                (ctx as any).consoleLogs = [];
              }

              // Send confirmation
              ws.send(JSON.stringify({
                event: 'session_reset',
                sessionId: ctx.runId,
                timestamp: Date.now()
              }));

              logger.info('[Control] Session reset completed successfully');
            } catch (error) {
              logger.error('[Control] Failed to reset session', { error });
              ws.send(JSON.stringify({
                event: 'session_reset_failed',
                sessionId: ctx.runId,
                error: String(error)
              }));
            }
          } else if (message.type === 'provision_files') {
            // Handle file provisioning for warm pool runners
            logger.info('[Control] Received provision_files command', {
              sessionId: ctx.runId,
              fileCount: message.files?.length || 0
            });

            try {
              // Import fs and path modules
              const fs = await import('fs');
              const path = await import('path');

              // Create test-files directory if it doesn't exist
              const testFilesDir = '/test-files';
              if (!fs.existsSync(testFilesDir)) {
                fs.mkdirSync(testFilesDir, { recursive: true });
                logger.info('[Control] Created test-files directory');
              }

              // Write each file
              const writtenFiles: string[] = [];
              for (const file of message.files || []) {
                try {
                  // Decode base64 content
                  const content = Buffer.from(file.content, 'base64');

                  // Write file to disk
                  const filePath = path.join(testFilesDir, file.filename);
                  fs.writeFileSync(filePath, content);

                  writtenFiles.push(file.filename);
                  logger.info('[Control] Wrote file', {
                    filename: file.filename,
                    size: file.size || content.length,
                    path: filePath
                  });
                } catch (fileError) {
                  logger.error('[Control] Failed to write file', {
                    filename: file.filename,
                    error: String(fileError)
                  });
                }
              }

              // Send confirmation
              ws.send(JSON.stringify({
                event: 'files_provisioned',
                sessionId: ctx.runId,
                filesWritten: writtenFiles.length,
                files: writtenFiles,
                timestamp: Date.now()
              }));

              logger.info('[Control] File provisioning completed', {
                writtenCount: writtenFiles.length,
                requestedCount: message.files?.length || 0
              });
            } catch (error) {
              logger.error('[Control] Failed to provision files', { error });
              ws.send(JSON.stringify({
                event: 'provision_files_failed',
                sessionId: ctx.runId,
                error: String(error),
                timestamp: Date.now()
              }));
            }
          } else if (message.type === 'SESSION_ID') {
            // Handle session ID switch for warm pool runners
            const newSessionId = message.sessionId;
            if (newSessionId) {
              logger.info('[Control] Received SESSION_ID switch command', {
                oldSessionId: ctx.runId,
                newSessionId: newSessionId
              });

              // Update the session ID in the context
              ctx.runId = newSessionId;

              // If we have a recorder, update its session ID as well
              if ((ctx as any).recorder) {
                (ctx as any).recorder.sessionId = newSessionId;
              }

              // Reset stealth configuration for the new session
              // This prevents configuration bleed-over between runs
              if (ctx.stealth) {
                logger.info('[Control] Resetting stealth configuration for new session');
                // Create a fresh stealth config with only environment variables
                // This ensures suite-specific configs don't bleed into the next run
                const { StealthConfig } = await import('./config.js');
                const newStealth = new StealthConfig(process.env);
                ctx.stealth = newStealth;

                // Update browser driver with new stealth config
                if (ctx.browserDriver && typeof ctx.browserDriver.updateStealthConfig === 'function') {
                  ctx.browserDriver.updateStealthConfig(newStealth);
                  logger.info('[Control] Updated browser driver with new stealth configuration');
                }
              }

              // Clear the variable store to prevent data bleed-over
              ctx.store.clear();
              logger.info('[Control] Cleared variable store for new session');

              // Re-initialize system variables
              ctx.store.set('BASE_URL', process.env['BASE_URL'] || '');
              ctx.store.set('CURRENT_URL', ctx.page.url());
              ctx.store.set('ENV_NAME', process.env['ENV_NAME'] || 'development');

              // Navigate to about:blank to clear any page state
              try {
                await ctx.page.goto('about:blank', { timeout: 5000 });
                logger.info('[Control] Navigated to about:blank to clear page state');
              } catch (error) {
                logger.warn('[Control] Failed to navigate to about:blank', {
                  error: error instanceof Error ? error.message : String(error)
                });
              }

              // Clear any cookies that might have been set during the previous run
              // (Only if not in persistent auth mode)
              if (!process.env['AUTH_CONTEXT']) {
                try {
                  await ctx.page.context().clearCookies();
                  logger.info('[Control] Cleared cookies for fresh session');
                } catch (error) {
                  logger.warn('[Control] Failed to clear cookies', {
                    error: error instanceof Error ? error.message : String(error)
                  });
                }
              }

              // CRITICAL: Reset all artifact collectors for the new session
              // This prevents rrweb recordings and other artifacts from being saved to the wrong S3 path

              // 1. Clear and reinitialize the artifact collector with new runId
              const { clearArtifactCollector, initArtifactCollector } = await import('./artifactCollector.js');
              clearArtifactCollector();
              initArtifactCollector(newSessionId);
              logger.info('[Control] Reset artifact collector for new session');

              // 2. Clear rrweb events if recorder exists
              if (ctx.rrwebRecorder) {
                ctx.rrwebRecorder.clearEvents();
                logger.info('[Control] Cleared rrweb events for new session');
              }

              // 3. Clear console logs if collector exists
              if (ctx.consoleCollector) {
                ctx.consoleCollector.clear();
                logger.info('[Control] Cleared console logs for new session');
              }

              // 4. Clear network logs if collector exists
              if (ctx.networkCollector) {
                ctx.networkCollector.clear();
                logger.info('[Control] Cleared network logs for new session');
              }

              // 5. Clear step repository for new session
              if (ctx.stepRepo) {
                // StepRepo doesn't have a clear method, but we can create a new instance
                // This is handled by the context, so we just log it
                logger.info('[Control] Step repository will be reset for new session');
              }

              logger.info('[Control] Session ID switched successfully', {
                sessionId: newSessionId
              });
            }
          } else if (message.type === 'recording_event') {
            // Forward recording events to the frontend
            ws.send(JSON.stringify({
              event: 'recording_event',
              data: message.data,
              timestamp: Date.now()
            }));
          } else if (message.type === 'start_recording') {
            // Handle start recording command
            logger.info('[Control] Start recording command received');

            // Start recording if recorder is available
            if ((ctx as any).recorder) {
              try {
                // Set up event forwarding to WebSocket
                (ctx as any).recorder.onEvent((event: any) => {
                  logger.debug('[Control] Forwarding recording event', { eventType: event.eventType });
                  // Send as process_recording_event for backend processing
                  ws.send(JSON.stringify({
                    type: 'process_recording_event',
                    id: `rec-${Date.now()}`,
                    event: event
                  }));
                });

                await (ctx as any).recorder.start();
                logger.info('[Control] Recording started successfully');

                ws.send(JSON.stringify({
                  event: 'recording_status',
                  type: 'recording_started',
                  id: message.id
                }));
              } catch (error) {
                logger.error('[Control] Failed to start recording', {
                  error: error instanceof Error ? error.message : String(error)
                });

                ws.send(JSON.stringify({
                  event: 'recording_status',
                  type: 'recording_error',
                  id: message.id,
                  error: error instanceof Error ? error.message : String(error)
                }));
              }
            } else {
              logger.warn('[Control] Recorder not available in context');
              ws.send(JSON.stringify({
                event: 'recording_status',
                type: 'recording_started',
                id: message.id
              }));
            }
          } else if (message.type === 'stop_recording') {
            // Handle stop recording command
            logger.info('[Control] Stop recording command received');

            // Stop recording if recorder is available
            if ((ctx as any).recorder) {
              try {
                const events = await (ctx as any).recorder.stop();
                logger.info('[Control] Recording stopped successfully', { eventCount: events.length });

                // Process any remaining events that weren't sent in real-time
                for (const event of events) {
                  // Check if this event was already sent (by checking timestamp)
                  // Events are sent in real-time, so we might have duplicates
                  ws.send(JSON.stringify({
                    type: 'process_recording_event',
                    id: `rec-${event.timestamp || Date.now()}`,
                    event: event
                  }));
                }

                // Send recording stopped status
                ws.send(JSON.stringify({
                  event: 'recording_status',
                  type: 'recording_stopped',
                  id: message.id,
                  eventCount: events.length
                }));
              } catch (error) {
                logger.error('[Control] Failed to stop recording', {
                  error: error instanceof Error ? error.message : String(error)
                });

                ws.send(JSON.stringify({
                  event: 'recording_status',
                  type: 'recording_error',
                  id: message.id,
                  error: error instanceof Error ? error.message : String(error)
                }));
              }
            } else {
              logger.warn('[Control] Recorder not available in context');
              ws.send(JSON.stringify({
                event: 'recording_status',
                type: 'recording_stopped',
                id: message.id,
                events: []
              }));
            }
          } else if (message.type === 'process_recording_event') {
            // Handle recording event processing from frontend
            logger.debug('[Control] Processing recording event', { event: message.event });
            // Forward to backend for processing
            ws.send(JSON.stringify({
              type: 'process_recording_event',
              id: message.id,
              event: message.event
            }));
          } else if (message.type === 'domSnapshot') {
            // Handle DOM snapshot request from frontend
            logger.info('[Control] DOM snapshot requested', { id: message.id });

            try {
              // Get the current page HTML with bounding box enrichment
              const html = await ctx.page.evaluate(() => {
                function enrich(node: Element) {
                  // Skip text nodes and comments
                  if (node.nodeType !== 1) return;

                  try {
                    const rect = node.getBoundingClientRect();
                    // Add bbox even for zero-sized elements (they might still be clickable)
                    if (rect) {
                      node.setAttribute('data-bbox', `${rect.left},${rect.top},${rect.width},${rect.height}`);

                      // visible / enabled / editable flags
                      const style = window.getComputedStyle(node);
                      node.setAttribute('data-states', JSON.stringify({
                        visible: rect.width > 0 && rect.height > 0 &&
                          style.visibility !== 'hidden' && style.display !== 'none',
                        enabled: !(node as HTMLInputElement).disabled,
                        editable: /^(input|textarea|select)$/i.test(node.tagName) && !(node as HTMLInputElement).readOnly
                      }));
                    }
                  } catch (e) {
                    // Skip elements that throw errors
                    console.warn('Error enriching element:', e);
                  }

                  // Process children
                  if (node.children) {
                    for (let i = 0; i < node.children.length; i++) {
                      const child = node.children[i];
                      if (child) {
                        enrich(child);
                      }
                    }
                  }
                }
                enrich(document.documentElement);
                return document.documentElement.outerHTML;
              });

              // Send snapshot back to frontend
              ws.send(JSON.stringify({
                event: 'domSnapshot',
                id: message.id,
                html: html,
                timestamp: Date.now()
              }));

              logger.info('[Control] DOM snapshot sent', {
                id: message.id,
                htmlLength: html.length
              });
            } catch (error) {
              logger.error('[Control] Failed to capture DOM snapshot', {
                error: error instanceof Error ? error.message : String(error)
              });

              // Send error response
              ws.send(JSON.stringify({
                event: 'domSnapshot',
                id: message.id,
                error: 'Failed to capture DOM',
                timestamp: Date.now()
              }));
            }
          } else if (message.type === 'validateSelector') {
            // Handle selector validation request
            logger.info('[Control] Selector validation requested', {
              id: message.id,
              selector: message.selector
            });

            try {
              const selector = message.selector?.trim();
              if (!selector) {
                throw new Error('No selector provided');
              }

              // Check if element exists and get metadata
              const element = await ctx.page.locator(selector).first();
              const exists = await element.isVisible({ timeout: 1000 }).catch(() => false);

              let metadata = {};
              if (exists) {
                // Get element metadata
                metadata = await element.evaluate((el) => {
                  const rect = el.getBoundingClientRect();
                  return {
                    tagName: el.tagName.toLowerCase(),
                    text: el.textContent?.trim() || '',
                    attributes: Object.fromEntries(
                      Array.from(el.attributes as any).map((attr: any) => [attr.name, attr.value])
                    ),
                    boundingBox: [rect.left, rect.top, rect.width, rect.height],
                    visible: true,
                    enabled: !(el as HTMLButtonElement).disabled
                  };
                }).catch(() => ({}));
              }

              // Send validation response
              ws.send(JSON.stringify({
                event: 'selectorValidation',
                actionId: message.id,
                exists,
                metadata
              }));

              logger.info('[Control] Selector validation complete', {
                id: message.id,
                exists
              });
            } catch (error) {
              logger.error('[Control] Selector validation failed', {
                error: error instanceof Error ? error.message : String(error)
              });

              ws.send(JSON.stringify({
                event: 'selectorValidation',
                actionId: message.id,
                exists: false,
                error: error instanceof Error ? error.message : String(error)
              }));
            }
          } else if (message.type === 'highlight') {
            // Handle element highlight request
            logger.info('[Control] Highlight requested', {
              id: message.id,
              selector: message.selector
            });

            try {
              const selector = message.selector?.trim();
              if (!selector) {
                throw new Error('No selector provided');
              }

              // Inject highlight script
              await ctx.page.evaluate((sel) => {
                // Remove any existing highlights
                document.querySelectorAll('.keystone-highlight').forEach((el: Element) => {
                  el.classList.remove('keystone-highlight');
                });

                // Add CSS if not already present
                if (!document.querySelector('#keystone-highlight-style')) {
                  const style = document.createElement('style');
                  style.id = 'keystone-highlight-style';
                  style.textContent = `
                  .keystone-highlight {
                    outline: 3px solid #FF6B6B !important;
                    outline-offset: 2px !important;
                    background-color: rgba(255, 107, 107, 0.1) !important;
                    animation: keystone-pulse 1s ease-in-out infinite !important;
                  }
                  @keyframes keystone-pulse {
                    0% { outline-color: #FF6B6B; }
                    50% { outline-color: #FFA07A; }
                    100% { outline-color: #FF6B6B; }
                  }
                `;
                  document.head.appendChild(style);
                }

                // Find and highlight element
                const element = document.querySelector(sel);
                if (element) {
                  element.classList.add('keystone-highlight');
                  element.scrollIntoView({ behavior: 'smooth', block: 'center' });

                  // Auto-remove highlight after 3 seconds
                  setTimeout(() => {
                    element.classList.remove('keystone-highlight');
                  }, 3000);
                }
              }, selector);

              logger.info('[Control] Element highlighted', { id: message.id });
            } catch (error) {
              logger.error('[Control] Highlight failed', {
                error: error instanceof Error ? error.message : String(error)
              });
            }
          } else if (message.type === 'scroll') {
            // Handle scroll request from Studio
            logger.info('[Control] Scroll requested', {
              id: message.id,
              deltaX: message.deltaX,
              deltaY: message.deltaY,
              direction: message.direction,
              amount: message.amount
            });

            try {
              // Determine direction from delta values if provided
              let direction = 'down';
              let amount = 1;

              if (message.deltaY !== undefined) {
                // Convert deltaY to direction
                if (message.deltaY < 0) {
                  direction = 'up';
                  amount = Math.abs(message.deltaY);
                } else if (message.deltaY > 0) {
                  direction = 'down';
                  amount = Math.abs(message.deltaY);
                }
              } else if (message.deltaX !== undefined && message.deltaX !== 0) {
                // Handle horizontal scrolling
                if (message.deltaX < 0) {
                  direction = 'left';
                  amount = Math.abs(message.deltaX);
                } else {
                  direction = 'right';
                  amount = Math.abs(message.deltaX);
                }
              } else {
                // Fall back to provided direction/amount
                direction = message.direction || 'down';
                amount = message.amount || 1;
              }

              // Create a SCROLL command
              const scrollCommand: CommandPayload = {
                id: message.id || `scroll-${Date.now()}`,
                verb: 'SCROLL',
                args: {
                  direction: direction,
                  amount: amount,
                  unit: 'pixels',  // Use pixels since we're getting pixel delta values
                  behavior: 'smooth'
                },
                targetTab: 0
              };

              // Execute the scroll command
              const result = await dispatch(scrollCommand, ctx, dispatcher);

              // Send result back
              ws.send(JSON.stringify({
                event: 'command_status',
                ...result,
                id: scrollCommand.id,  // Include id for backend compatibility
                actionId: scrollCommand.id,
                cmd: scrollCommand
              }));

              logger.info('[Control] Scroll completed', {
                id: message.id,
                status: result.status
              });
            } catch (error) {
              logger.error('[Control] Scroll failed', {
                error: error instanceof Error ? error.message : String(error)
              });

              ws.send(JSON.stringify({
                event: 'command_status',
                id: message.id,  // Include id for backend compatibility
                actionId: message.id,
                status: 'error',
                error: error instanceof Error ? error.message : String(error)
                              }));
              }
            } else if (message.type === 'setScenarioVariables') {
              // Handle scenario variables setting
              logger.info('[Control] Setting scenario variables', {
                variableCount: Object.keys(message.variables || {}).length,
                variableKeys: Object.keys(message.variables || {})
              });

              if (message.variables) {
                // Set scenario variables on the context
                for (const [name, value] of Object.entries(message.variables)) {
                  // The variables already come with SCENARIO_ prefix from the frontend
                  const variableName = name.replace('SCENARIO_', '');
                  ctx.store.set(variableName, String(value));
                  logger.info(`[Control] Set scenario variable: ${variableName} = ${value} (original name: ${name})`);
                }

                // Log all current variables for debugging
                logger.info('[Control] All variables after setting scenarios:', {
                  variableCount: ctx.store.size,
                  variables: Array.from(ctx.store.entries()).map(([k, v]) => `${k}=${v}`)
                });

                // Send variable update events to frontend
                for (const [name, value] of Object.entries(message.variables)) {
                  const variableName = name.replace('SCENARIO_', '');
                  ws.send(JSON.stringify({
                    event: 'variable_update',
                    data: {
                      name: variableName,
                      value: String(value),
                      type: typeof value,
                      source: 'scenario',
                      timestamp: Date.now(),
                      reserved: false
                    }
                  }));
                }
              }

              // Send success response
              ws.send(JSON.stringify({
                event: 'command_status',
                actionId: message.id || `scenario-vars-${Date.now()}`,
                status: 'success',
                type: 'scenario_variables_set'
              }));
            } else if (message.type === 'getVariables') {
              // Handle request for variables
              logger.info('[Control] Get variables request received');
              const allVars: Record<string, string> = {};

              // Convert Map to object
              for (const [key, value] of ctx.store.entries()) {
                allVars[key] = value;
              }

              logger.info('[Control] Sending variables to frontend', { count: Object.keys(allVars).length });

              // Send each variable as a variable_update event
              for (const [name, value] of Object.entries(allVars)) {
                const varData = {
                  event: 'variable_update',
                  data: {
                    name,
                    value,
                    type: typeof value,
                    source: 'user', // Default source, could be enhanced
                    timestamp: Date.now(),
                    reserved: ['BASE_URL', 'CURRENT_URL', 'ENV_NAME'].includes(name)
                  }
                };
                ws.send(JSON.stringify(varData));
              }

              // Send success response
              ws.send(JSON.stringify({
                event: 'command_status',
                actionId: message.id || `get-vars-${Date.now()}`,
                status: 'success',
                type: 'variables_sent',
                count: Object.keys(allVars).length
              }));
            } else if (message.type === 'get_browser_context') {
              // Handle browser context request as a command
              logger.info('[Control] Get browser context request received', { id: message.id });

              // Create a command payload for GET_BROWSER_CONTEXT handler
              const command: CommandPayload = {
                id: message.id,
                verb: 'GET_BROWSER_CONTEXT',
                args: {},
                targetTab: 0  // Default tab
              };

              try {
                // Execute the handler using dispatch
                const result = await dispatch(command, ctx, dispatcher);

                // Send the response in the expected format
                if (result.status === 'passed' && result.store?.['browserContext']) {
                  ws.send(JSON.stringify({
                    event: 'browser_context_response',
                    id: message.id,
                    browserContext: result.store['browserContext']
                  }));
                  logger.info('[Control] Browser context response sent');
                } else {
                  throw new Error(result.error || 'Failed to capture browser context');
                }
              } catch (error) {
                logger.error('[Control] Failed to get browser context', {
                  error: error instanceof Error ? error.message : String(error)
                });

                // Send error response
                ws.send(JSON.stringify({
                  event: 'browser_context_response',
                  id: message.id,
                  error: error instanceof Error ? error.message : String(error)
                }));
              }
            } else {
              logger.debug('[Control] Unhandled message type', { type: message.type });
          }
        } catch (error) {
          logger.error('[Control] Failed to process message', {
            error: error instanceof Error ? error.message : String(error)
          });
        }
      })();
    });
  });
}
