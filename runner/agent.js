import WebSocket from 'ws';
import puppeteer from 'puppeteer-core';
import fetch from 'node-fetch';
import fs from 'fs';
import path from 'path';
import { runSession } from './index.js';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { initSentry, captureRunnerError } from './sentry.js';

// Debug flag for rrweb logging
const RRWEB_DEBUG = process.env.RRWEB_DEBUG === 'true';

/* ───────────────────────────── env */
const {
  CONTROL_WS,
  // START_URL,
  BASE_URL,
  HOST_OVERRIDE = 'localhost',
  HEADLESS_MODE = 'false',
  DEBUG = 'false',
  // S3_BUCKET = 'keystone-runs-dev',
  // AWS_REGION = 'us-west-1'
} = process.env;
const START_URL = process.env.START_URL || process.env.BASE_URL;
// const START_URL = 'https://www.google.com';
const AWS_REGION = 'us-west-1';
const S3_BUCKET = 'keystone-runs-prod';

// SESSION_ID needs to be mutable for warm pool runners
let SESSION_ID = process.env.SESSION_ID;

// if (!SESSION_ID) throw new Error('SESSION_ID required');
if (HEADLESS_MODE !== 'true' && !CONTROL_WS)
  throw new Error('CONTROL_WS required when not headless');

/* util */
const log = (cat, msg, extra) => console.log(
  `[${new Date().toISOString()}] [${cat}] session: ${SESSION_ID} ${msg}`,
  extra ?? ''
);

// Helper for async sleep/delay
const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Connect to CONTROL_WS with retry (exponential back-off up to 30 s).
 * Resolves with an **open** WebSocket instance.
 */
async function connectControlWs(url) {
  let attempt = 0;
  const maxAttempts = 30; // Try for ~5 minutes with increasing delays

  while (attempt < maxAttempts) {
    attempt += 1;
    try {
      log('WS', `Connection attempt ${attempt} to ${url}`);
      const ws = new WebSocket(url);

      await new Promise((resolve, reject) => {
        const onOpen = () => {
          ws.removeEventListener('error', onError);
          resolve();
        };

        const onError = (err) => {
          ws.removeEventListener('open', onOpen);
          reject(err);
        };

        ws.addEventListener('open', onOpen);
        ws.addEventListener('error', onError);
      });

      log('WS', `Control channel connected after ${attempt} attempt(s)`);
      return ws;
    } catch (err) {
      const delay = Math.min(30_000, 1000 * Math.pow(1.5, attempt));
      log('WS', `Connect attempt ${attempt}/${maxAttempts} failed → retrying in ${delay}ms`, err.message || err);

      if (attempt === 5) {
        // After a few attempts, log network connectivity info to help debug
        log('WS', `Network connectivity check for ${new URL(url).hostname}`);
      }

      await sleep(delay);
    }
  }

  log('WS', `Failed to connect after ${maxAttempts} attempts, giving up.`);
  throw new Error(`Failed to connect to control WebSocket after ${maxAttempts} attempts`);
}

/* ───────────────────────────── bootstrap */
(async () => {
  // Initialize Sentry before anything else
  initSentry();
  // Declare ctx early to avoid reference errors
  let ctx = null;

  // Declare ws early since it's used in the frame handler
  let ws;

  /* 1.  Connect to Chrome */
  log('BOOT', 'Connecting to Chrome DevTools...');
  const dev = await fetch('http://127.0.0.1:9222/json/version').then(r => r.json());
  const browser = await puppeteer.connect({
    browserWSEndpoint: dev.webSocketDebuggerUrl,
    defaultViewport: null,
    protocolTimeout: 120000 // Increase timeout to 2 minutes (default is 30s)
  });
  const allPages = await browser.pages();
  // Puppeteer can occasionally return an empty array when Chrome starts with
  // certain flags (especially in headless-chrome mode).  Create a fresh page
  // to avoid undefined errors.
  let page = allPages[0];
  if (!page) {
    page = await browser.newPage();
  }

  // Close any extra tabs that might be open (keep only the chosen page)
  for (const p of allPages) {
    if (p !== page) {
      try {
        await p.close();
      } catch (_) { /* ignore */ }
    }
  }

  await page.setViewport({
    width: 1440,
    height: 900,
    deviceScaleFactor: 1
  });

  const cdp = await page.target().createCDPSession();

  // Set up frame capture handler (works for both headless and non-headless)
  // ENABLE_FRAME_CAPTURE is ON unless someone sets it to "false"
  // (this way local / warm-pool runners stream frames out-of-the-box)
  const enableFrameCapture = process.env.ENABLE_FRAME_CAPTURE !== 'false';
  log('RRWEB', `Frame capture enabled: ${enableFrameCapture}`);

  // Buffer for frames captured before WebSocket is available
  const frameBuffer = [];
  let flushFrameBuffer = null;

  if (enableFrameCapture) {
    cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
      // Store frame for recording (ctx will be initialized later)
      if (ctx && ctx.frameCapture) {
        ctx.frameCapture.addFrame(data, metadata);
      }

      const frameData = {
        event: 'frame',
        data, // base64 WebP
        metadata: {
          width: metadata.deviceWidth,
          height: metadata.deviceHeight,
          scale: metadata.pageScaleFactor
        },
        timestamp: Date.now()
      };

      // Send to frontend for live preview if WebSocket is available
      if (ws) {
        ws.send(JSON.stringify(frameData));
      } else {
        // Buffer frames until WebSocket connects (keep last 3 frames)
        frameBuffer.push(frameData);
        if (frameBuffer.length > 3) {
          frameBuffer.shift();
        }
      }

      await cdp.send('Page.screencastFrameAck', { sessionId });
    });

    // Function to flush buffered frames when WebSocket becomes available
    flushFrameBuffer = () => {
      if (frameBuffer.length > 0 && ws) {
        log('SCREEN', `Sending ${frameBuffer.length} buffered frames to frontend`);
        frameBuffer.forEach(frame => {
          ws.send(JSON.stringify(frame));
        });
        frameBuffer.length = 0; // Clear buffer
      }
    };

    // Start screencast immediately for frame capture (both headless and non-headless)
    try {
      await cdp.send('Page.startScreencast', {
        format: 'webp',
        quality: 80,
        maxWidth: 1440,
        maxHeight: 900,
        captureBeyondViewport: true
      });
      log('SCREEN', 'Initial screencast started for frame capture');
    } catch (err) {
      log('SCREEN', `Failed to start initial screencast: ${err.message}`);
    }
  } else {
    log('SCREEN', 'Frame capture disabled (ENABLE_FRAME_CAPTURE = false)');
  }

  // Apply auth context if provided
  const authContext = process.env.AUTH_CONTEXT;
  if (authContext) {
    try {
      const context = JSON.parse(authContext);
      log('AUTH', 'Applying saved auth context');

      // Apply cookies
      if (context.cookies && context.cookies.length > 0) {
        await page.setCookie(...context.cookies);
        log('AUTH', `Applied ${context.cookies.length} cookies`);
      }

      // Apply localStorage
      if (context.localStorage) {
        await page.evaluateOnNewDocument((localStorage) => {
          Object.entries(localStorage).forEach(([key, value]) => {
            window.localStorage.setItem(key, value);
          });
        }, context.localStorage);
        log('AUTH', 'Applied localStorage data');
      }

      // Apply sessionStorage
      if (context.sessionStorage) {
        await page.evaluateOnNewDocument((sessionStorage) => {
          Object.entries(sessionStorage).forEach(([key, value]) => {
            window.sessionStorage.setItem(key, value);
          });
        }, context.sessionStorage);
        log('AUTH', 'Applied sessionStorage data');
      }
    } catch (err) {
      log('AUTH', `Failed to apply auth context: ${err.message}`);
    }
  }

  const targetUrl = START_URL || 'https://google.com';

  log('INIT', `Navigating to: ${targetUrl} (BASE_URL: ${process.env.BASE_URL || 'not set'}, START_URL: ${START_URL || 'not set'})`);
  log('INIT', `HEADLESS_MODE environment variable: "${HEADLESS_MODE}" (type: ${typeof HEADLESS_MODE})`);
  log('INIT', `Will auto-start recording: ${HEADLESS_MODE === 'true'}`);
  log('INIT', `Initial environment check - BASE_URL: ${BASE_URL || 'not set'}, START_URL from env: ${process.env.START_URL || 'not set'}`);

  await page.goto(targetUrl);
  log('INIT', `Browser ready @ ${page.url()}`);

  // Check if auth context exists
  if (process.env.AUTH_CONTEXT) {
    log('AUTH', `AUTH_CONTEXT environment variable is set`);
    log('AUTH', `EXPECTED_REDIRECT_URL: ${process.env.EXPECTED_REDIRECT_URL || 'NOT SET'}`);
  } else {
    log('AUTH', `No AUTH_CONTEXT environment variable found`);
  }

  // Validate auth context if applied
  if (process.env.AUTH_CONTEXT && process.env.EXPECTED_REDIRECT_URL) {
    log('AUTH', `Validating auth context redirect...`);

    // Wait a bit for redirects to settle
    await page.waitForTimeout(2000);

    const currentUrl = page.url();
    const expectedUrl = process.env.EXPECTED_REDIRECT_URL;
    const authValid = currentUrl.includes(expectedUrl);

    log('AUTH', `Current URL: ${currentUrl}`);
    log('AUTH', `Expected URL pattern: ${expectedUrl}`);
    log('AUTH', `Validation result: ${authValid ? 'VALID' : 'INVALID'}`);

    // Send validation result to Studio
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        event: 'auth_validation',
        valid: authValid,
        currentUrl: currentUrl,
        expectedUrl: expectedUrl,
        timestamp: Date.now()
      }));
    }

    // If validation failed, clear the auth context flag
    if (!authValid) {
      process.env.AUTH_VALIDATION_FAILED = 'true';
    }
  } else if (process.env.AUTH_CONTEXT && !process.env.EXPECTED_REDIRECT_URL) {
    log('AUTH', `Warning: AUTH_CONTEXT is set but EXPECTED_REDIRECT_URL is not set - skipping validation`);
  }

  const dimensions = await page.evaluate(() => {
    console.log('In-page size:', window.innerWidth, window.innerHeight);
    return { width: window.innerWidth, height: window.innerHeight };
  });
  log('VIEWPORT', `In-page dimensions: ${dimensions.width}x${dimensions.height}`);

  // Check for pre-provisioned files (Docker mode)
  const testFilesDir = process.env.TEST_FILES_DIR;
  const testFilesMetadata = process.env.TEST_FILES;
  log('FILES', `Checking for pre-provisioned files: TEST_FILES_DIR=${testFilesDir || 'not set'}`);
  if (testFilesDir && testFilesMetadata) {
    try {
      const files = JSON.parse(testFilesMetadata);
      log('FILES', `Found ${files.length} pre-provisioned files in ${testFilesDir}`);

      // Verify files exist
      let foundFiles = 0;
      for (const file of files) {
        const filePath = path.join(testFilesDir, file.filename);
        if (fs.existsSync(filePath)) {
          foundFiles++;
          log('FILES', `Verified: ${file.filename}`);
        } else {
          log('FILES', `Missing: ${file.filename}`);
        }
      }
      log('FILES', `${foundFiles}/${files.length} files verified and ready`);
    } catch (error) {
      log('FILES', `Error checking pre-provisioned files: ${error.message}`);
    }
  } else {
    log('FILES', 'No pre-provisioned files found (Docker mode)');
  }

  /* 2.  Screencast stream for Studio (only when we have a WS) */
  if (HEADLESS_MODE !== 'true') {
    try {
      log('WS', `Connecting to control channel: ${CONTROL_WS}`);
      ws = await connectControlWs(CONTROL_WS);
      log('WS', 'Control channel established successfully');

      // Flush any buffered frames now that WebSocket is connected
      if (flushFrameBuffer) {
        flushFrameBuffer();
      }

      // Restart screencast to ensure we're capturing current page content
      if (enableFrameCapture) {
        try {
          // Stop existing screencast
          await cdp.send('Page.stopScreencast');
          // Small delay to ensure clean restart
          await new Promise(resolve => setTimeout(resolve, 100));
          // Start fresh screencast
          await cdp.send('Page.startScreencast', {
            format: 'webp',
            quality: 80,
            maxWidth: 1440,
            maxHeight: 900,
            captureBeyondViewport: true
          });
          log('SCREEN', 'Screencast restarted after WebSocket connection to capture current page');
        } catch (err) {
          log('SCREEN', `Failed to restart screencast: ${err.message}`);
        }
      }
      ws.addEventListener('message', async evt => {
        const m = JSON.parse(evt.data);

        if (m.type != 'ping') {
          // Log all control channel messages
          log('CONTROL', `====== MESSAGE RECEIVED ======`);
          log('CONTROL', `Message type: ${m.type}`);
          log('CONTROL', `Has ID: ${!!m.id}`);
          log('CONTROL', `Message keys: ${Object.keys(m).join(', ')}`);
          if (m.type !== 'start_screencast' && m.type !== 'stop_screencast' && m.type !== 'provision_files') {
            // Log full message for non-routine messages
            log('CONTROL', `Full message: ${JSON.stringify(m).substring(0, 500)}`);
          }
          log('CONTROL', `==============================`);
        }

        if (m.type === 'start_screencast') {
          if (enableFrameCapture) {
            try { await cdp.send('Page.stopScreencast'); } catch (_) { }
            await cdp.send('Page.startScreencast', {
              format: 'webp', quality: 80,
              maxWidth: 1440, maxHeight: 900,
              captureBeyondViewport: true
            });
            log('SCREEN', 'Screencast (re)started');
          } else {
            log('SCREEN', 'Screencast request ignored (frame capture disabled)');
          }
        }
        if (m.type === 'stop_screencast') {
          try { await cdp.send('Page.stopScreencast'); } catch (_) { }
          log('SCREEN', 'Screencast stopped (no viewers)');
        }
        if (m.type === 'provision_files') {
          console.log("SHOUDL PROVIDSION FILES RIGHT NOW")
          log('FILES', `Provisioning ${m.files.length} files`);
          console.log('PROVISIONING FILES START', m.files.length);
          try {
            // Create test-files directory
            const testFilesDir = '/test-files';
            console.log('CREATING TEST FILES DIR');
            console.log('TEST FILES DIR PATH:', testFilesDir);
            if (!fs.existsSync(testFilesDir)) {
              console.log('DIRECTORY DOES NOT EXIST, CREATING NOW');
              fs.mkdirSync(testFilesDir, { recursive: true });
              console.log('DIRECTORY CREATION COMPLETE');
              log('FILES', `Created directory: ${testFilesDir}`);
            } else {
              console.log('DIRECTORY ALREADY EXISTS');
            }

            // Write each file
            console.log('STARTING TO WRITE FILES');
            for (const file of m.files) {
              console.log('PROCESSING FILE:', file.filename);
              const filePath = path.join(testFilesDir, file.filename);
              console.log('FILE PATH:', filePath);
              console.log('FILE SIZE:', file.size);
              console.log('DECODING BASE64 DATA');
              const fileData = Buffer.from(file.data, 'base64');
              console.log('WRITING FILE TO DISK');
              fs.writeFileSync(filePath, fileData);
              console.log('FILE WRITE COMPLETE:', file.filename);
              log('FILES', `Wrote ${file.filename} (${file.size} bytes) to ${filePath}`);
            }
            console.log('ALL FILES WRITTEN SUCCESSFULLY');

            // Set environment variables for FILE_UPLOAD handler
            console.log('SETTING ENVIRONMENT VARIABLES');
            process.env.TEST_FILES_DIR = testFilesDir;
            console.log('ENV VAR SET: TEST_FILES_DIR =', testFilesDir);

            const filesMetadata = m.files.map(f => ({
              id: f.id,
              filename: f.filename,
              size: f.size,
              content_type: f.content_type
            }));
            console.log('FILES METADATA PREPARED:', JSON.stringify(filesMetadata));
            process.env.TEST_FILES = JSON.stringify(filesMetadata);
            console.log('ENV VAR SET: TEST_FILES');

            console.log('FILE PROVISIONING COMPLETE');
            log('FILES', `File provisioning complete, ${m.files.length} files available`);
          } catch (error) {
            console.log('ERROR DURING FILE PROVISIONING:', error);
            console.log('ERROR MESSAGE:', error.message);
            console.log('ERROR STACK:', error.stack);
            log('FILES', `Error provisioning files: ${error.message}`);
          }
        }
        if (m.type === 'set_env') {
          log('ENV', `Setting ${Object.keys(m.env || {}).length} environment variables`);
          log('ENV', `Environment variables received: ${JSON.stringify(Object.keys(m.env || {}))}`);

          try {
            // Set all provided environment variables
            if (m.env && typeof m.env === 'object') {
              for (const [key, value] of Object.entries(m.env)) {
                process.env[key] = value;
                log('ENV', `Set ${key}=${key.includes('SECRET') || key.includes('PASSWORD') ? '***' : value}`);
              }

              // Send ENV_SETUP to the runner context to update variables
              if (ws && ws._emit) {
                log('ENV', 'Sending ENV_SETUP to runner context');
                ws._emit(JSON.stringify({
                  type: 'ENV_SETUP',
                  env: m.env
                }));
              }
            }
            log('ENV', 'Environment variables updated successfully');

            // Auto-navigate to START_URL or BASE_URL if set and page is available
            const targetUrl = m.env.START_URL || m.env.BASE_URL;
            log('ENV', `Checking for auto-navigation: START_URL=${m.env.START_URL ? 'present' : 'not present'}, BASE_URL=${m.env.BASE_URL ? 'present' : 'not present'}, page=${page ? 'available' : 'not available'}`);

            if (targetUrl && page) {
              try {
                const currentUrl = page.url();
                log('ENV', `Current page URL before navigation: ${currentUrl}`);
                log('ENV', `Auto-navigating to URL: ${targetUrl} (from ${m.env.START_URL ? 'START_URL' : 'BASE_URL'})`);

                const navigationStart = Date.now();
                await page.goto(targetUrl, {
                  waitUntil: 'domcontentloaded',
                  timeout: 30000
                });
                const navigationTime = Date.now() - navigationStart;

                const newUrl = page.url();
                log('ENV', `Navigation completed in ${navigationTime}ms`);
                log('ENV', `Successfully navigated to: ${newUrl}`);
                log('ENV', `Navigation result: ${currentUrl} → ${newUrl}`);

                // Send navigation event to frontend
                if (ws && ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({
                    event: 'auto_navigation',
                    from: currentUrl,
                    to: newUrl,
                    timestamp: Date.now()
                  }));
                }
              } catch (navError) {
                log('ENV', `Failed to navigate to URL: ${navError.message}`);
                log('ENV', `Navigation error details: ${JSON.stringify({
                  name: navError.name,
                  message: navError.message,
                  stack: navError.stack?.split('\n').slice(0, 3).join(' | ')
                })}`);
              }
            } else {
              if (!targetUrl) {
                log('ENV', 'No START_URL or BASE_URL provided in environment variables, skipping auto-navigation');
              }
              if (!page) {
                log('ENV', 'Page object not available, cannot perform auto-navigation');
              }
            }
          } catch (error) {
            log('ENV', `Error setting environment variables: ${error.message}`);
            log('ENV', `Error stack: ${error.stack?.split('\n').slice(0, 3).join(' | ')}`);
          }
        }
        if (m.type === 'reset') {
          log('RESET', 'Received reset command, clearing browser state');
          try {
            // Navigate to a clean page
            await page.goto('about:blank');

            // Clear all storage
            await page.evaluate(() => {
              // Clear localStorage
              if (typeof localStorage !== 'undefined') {
                localStorage.clear();
              }
              // Clear sessionStorage
              if (typeof sessionStorage !== 'undefined') {
                sessionStorage.clear();
              }
            });

            // Clear cookies
            const client = await page.target().createCDPSession();
            await client.send('Network.clearBrowserCookies');
            await client.send('Network.clearBrowserCache');

            // Clear any test files (but keep the directory structure)
            const testFilesDir = '/test-files';
            if (fs.existsSync(testFilesDir)) {
              const files = fs.readdirSync(testFilesDir);
              for (const file of files) {
                const filePath = path.join(testFilesDir, file);
                if (fs.statSync(filePath).isFile()) {
                  fs.unlinkSync(filePath);
                }
              }
              log('RESET', `Cleared ${files.length} test files`);
            }

            // Clear environment variables
            delete process.env.TEST_FILES_DIR;
            delete process.env.TEST_FILES;
            delete process.env.START_URL;
            delete process.env.BASE_URL;
            delete process.env.AUTH_CONTEXT;
            delete process.env.EXPECTED_REDIRECT_URL;

            // Clear organization variables (prefixed with ORG_)
            for (const key of Object.keys(process.env)) {
              if (key.startsWith('ORG_')) {
                delete process.env[key];
              }
            }

            log('RESET', 'Browser state reset complete');
          } catch (error) {
            log('RESET', `Error during reset: ${error.message}`);
          }
        }
      });
      log('WS', 'NEW handler added successfully');

      ws.send(JSON.stringify({
        event: 'agent_connected',
        sessionId: SESSION_ID,
        timestamp: Date.now()
      }));

      await cdp.send('Emulation.setDeviceMetricsOverride', {
        mobile: false,
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        screenWidth: 1440,
        screenHeight: 900,
        screenOrientation: { type: 'landscapePrimary', angle: 0 }
      });

      await cdp.send('Emulation.setVisibleSize', { width: 1440, height: 900 });

      // Screencast already started earlier, just log that Studio connection is ready
      log('SCREEN', 'Studio connection established, frames will be streamed');
    }
    catch (err) {
      log('WS', `Failed to establish control channel: ${err.message || err}`);
      // Continue without WebSocket - will fall back to headless mode
    }
  }

  // Helper to save browser context for auth modules
  const saveBrowserContext = async () => {
    if (process.env.IS_AUTH_MODULE === 'true') {
      try {
        log('AUTH', 'Saving browser context for auth module');

        // Get cookies
        const cookies = await page.cookies();

        // Get localStorage and sessionStorage
        const storageData = await page.evaluate(() => {
          const localStorage = {};
          const sessionStorage = {};

          // Save localStorage
          for (let i = 0; i < window.localStorage.length; i++) {
            const key = window.localStorage.key(i);
            localStorage[key] = window.localStorage.getItem(key);
          }

          // Save sessionStorage
          for (let i = 0; i < window.sessionStorage.length; i++) {
            const key = window.sessionStorage.key(i);
            sessionStorage[key] = window.sessionStorage.getItem(key);
          }

          return { localStorage, sessionStorage };
        });

        const context = {
          cookies,
          localStorage: storageData.localStorage,
          sessionStorage: storageData.sessionStorage,
          savedAt: new Date().toISOString()
        };

        // Send context to backend
        const contextEvent = {
          event: 'browser_context',
          context,
          timestamp: Date.now()
        };

        if (ws) {
          ws.send(JSON.stringify(contextEvent));
        } else if (localWs) {
          localWs.send(JSON.stringify(contextEvent));
        }

        log('AUTH', 'Browser context saved successfully');
      } catch (err) {
        log('AUTH', `Failed to save browser context: ${err.message}`);
      }
    }
  };

  /* 3.  Hand control to runSession (it mounts its own ws.on("message")) */
  let localWs;
  if (ws === undefined) {
    log('WS', 'No control channel available - using headless mode fallback');
    const listeners = [];
    localWs = {
      // In headless mode we rely on NDJSON over STDOUT.
      // One line = one JSON event expected by runner/launcher.py
      send: data => {
        if (data) {
          // Write raw (already-stringified) data with trailing newline
          process.stdout.write(`${data}\n`);
        }
      },
      on: (ev, fn) => { if (ev === 'message') listeners.push(fn); },
      addEventListener: (ev, fn) => { if (ev === 'message') listeners.push(fn); },
      removeEventListener: () => { /* no-op for shim */ },
      _emit: data => { for (const fn of listeners) fn(data); }
    };
  }

  ctx = await runSession({
    browserWSEndpoint: dev.webSocketDebuggerUrl,
    ws: ws ?? localWs,
    onSessionComplete: saveBrowserContext,  // Save context when auth module completes
    onSessionIdUpdate: (newSessionId) => {
      // Update the global SESSION_ID when warm pool runner receives new session ID
      if (newSessionId && SESSION_ID !== newSessionId) {
        log('SESSION', `Updating SESSION_ID from ${SESSION_ID} to ${newSessionId}`);
        SESSION_ID = newSessionId;
      }
    }
  });

  log('RRWEB', `Context created, checking recording state`);
  log('RRWEB', `HEADLESS_MODE === 'true': ${HEADLESS_MODE === 'true'}`);
  log('RRWEB', `typeof HEADLESS_MODE: ${typeof HEADLESS_MODE}`);
  log('RRWEB', `HEADLESS_MODE value: "${HEADLESS_MODE}"`);

  if (HEADLESS_MODE === 'true') {
    log('RRWEB', `Setting isRecording to true for headless mode`);
    ctx.isRecording = true;
    ctx.recordedEvents.length = 0;
    log('RRWEB', 'Headless mode → auto-start recording');
    log('RRWEB', `isRecording set to: ${ctx.isRecording}`);
    log('RRWEB', `HEADLESS_MODE env var: ${HEADLESS_MODE}`);

    // Verify recording was actually enabled
    setTimeout(() => {
      log('RRWEB', `Verification after 100ms - isRecording: ${ctx.isRecording}`);
    }, 100);
  } else {
    log('RRWEB', `NOT in headless mode - HEADLESS_MODE=${HEADLESS_MODE}, isRecording=${ctx.isRecording}`);
  }

  /* 4.  Headless mode: read commands from stdin & route to local WS */
  if (HEADLESS_MODE === 'true' && localWs) {
    const readline = await import('node:readline');

    // one line = one JSON message (NDJSON)
    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

    rl.on('line', line => {
      const cmd = line.trim();
      if (cmd) localWs._emit(cmd);     // triggers runSession's ws.on('message')
    });

    // Listen for SESSION_END completion in headless mode
    const originalSend = localWs.send;
    localWs.send = (data) => {
      // Call original send first
      originalSend.call(localWs, data);

      // Check if this is a SESSION_END completion
      try {
        const parsed = JSON.parse(data);
        if (parsed.event === 'command_status' &&
          parsed.actionId &&
          parsed.actionId.includes('session-end') &&
          parsed.status === 'completed') {
          log('SESSION', 'Session completed, uploading artifacts');
          // Upload artifacts after a short delay to ensure the response is sent
          setTimeout(() => {
            if (ctx.finish) {
              ctx.finish();
            }
          }, 100);
        }
      } catch (e) {
        // Ignore JSON parsing errors
      }
    };
  }

  /* 5.  Upload artefacts when the control channel ends */
  const finish = async (shouldExit = true) => {
    try {
      log('SHUTDOWN', 'Runner is shutting down, uploading artifacts');

      // AWS credentials should be provided via environment variables or IAM roles
      // process.env.AWS_DEFAULT_REGION is set in the task definition

      // Debug AWS credentials and environment
      log('AWS_DEBUG', `S3_BUCKET: ${S3_BUCKET}`);
      log('AWS_DEBUG', `AWS_REGION: ${AWS_REGION}`);
      log('AWS_DEBUG', `AWS_ACCESS_KEY_ID: ${process.env.AWS_ACCESS_KEY_ID ? 'SET' : 'NOT SET'}`);
      log('AWS_DEBUG', `AWS_SECRET_ACCESS_KEY: ${process.env.AWS_SECRET_ACCESS_KEY ? 'SET' : 'NOT SET'}`);
      log('AWS_DEBUG', `AWS_SESSION_TOKEN: ${process.env.AWS_SESSION_TOKEN ? 'SET' : 'NOT SET'}`);
      log('AWS_DEBUG', `AWS_PROFILE: ${process.env.AWS_PROFILE || 'NOT SET'}`);
      log('AWS_DEBUG', `AWS_DEFAULT_REGION: ${process.env.AWS_DEFAULT_REGION || 'NOT SET'}`);

      const s3 = new S3Client({ region: AWS_REGION });

      // Create the run folder structure
      const runPrefix = `runs/${SESSION_ID}`;

      // Helper function to gzip data
      const gzipData = async (data) => {
        const zlib = await import('zlib');
        return new Promise((resolve, reject) => {
          zlib.gzip(Buffer.from(data), (err, result) => {
            if (err) reject(err);
            else resolve(result);
          });
        });
      };

      // Stop frame capture before uploading
      if (ctx.frameCapture) {
        ctx.frameCapture.stopCapture();
      }

      // 1. Upload manifest
      const manifest = ctx.artefacts.getManifest(SESSION_ID);
      await s3.send(new PutObjectCommand({
        Bucket: S3_BUCKET,
        Key: `${runPrefix}/manifest.json`,
        Body: JSON.stringify(manifest),
        ContentType: 'application/json'
      }));

      // 2. Upload logs (gzipped)
      const logsData = ctx.artefacts.getLogsNdjson();
      if (logsData) {
        const gzippedLogs = await gzipData(logsData);
        await s3.send(new PutObjectCommand({
          Bucket: S3_BUCKET,
          Key: `${runPrefix}/console.ndjson.gz`,
          Body: gzippedLogs,
          ContentType: 'application/x-ndjson',
          ContentEncoding: 'gzip'
        }));
      }

      // 3. Upload HAR file (gzipped)
      const harData = ctx.artefacts.getHarData();
      const gzippedHar = await gzipData(JSON.stringify(harData));
      await s3.send(new PutObjectCommand({
        Bucket: S3_BUCKET,
        Key: `${runPrefix}/network.har.gz`,
        Body: gzippedHar,
        ContentType: 'application/json',
        ContentEncoding: 'gzip'
      }));

      // 4. Upload screenshots
      const screenshots = ctx.artefacts.getScreenshots();
      log('ARTIFACTS', `[S3_DEBUG] Screenshot upload starting...`);
      log('ARTIFACTS', `[S3_DEBUG] SESSION_ID: ${SESSION_ID}`);
      log('ARTIFACTS', `[S3_DEBUG] S3_BUCKET: ${S3_BUCKET}`);
      log('ARTIFACTS', `[S3_DEBUG] runPrefix: ${runPrefix}`);
      log('ARTIFACTS', `[S3_DEBUG] Total screenshot pairs to upload: ${Object.keys(screenshots).length}`);
      log('ARTIFACTS', `[S3_DEBUG] Step IDs: ${Object.keys(screenshots).join(', ')}`);

      for (const [stepId, images] of Object.entries(screenshots)) {
        log('ARTIFACTS', `[S3_DEBUG] Processing screenshots for stepId: ${stepId}`);

        if (images.before) {
          const beforeKey = `${runPrefix}/screenshots/${stepId}-before.png`;
          log('ARTIFACTS', `[S3_DEBUG] Uploading before screenshot: ${beforeKey}`);
          log('ARTIFACTS', `[S3_DEBUG] Image size (base64): ${images.before.length} chars`);

          try {
            await s3.send(new PutObjectCommand({
              Bucket: S3_BUCKET,
              Key: beforeKey,
              Body: Buffer.from(images.before, 'base64'),
              ContentType: 'image/png'
            }));
            log('ARTIFACTS', `[S3_DEBUG] ✓ Successfully uploaded: ${beforeKey}`);
          } catch (uploadErr) {
            log('ARTIFACTS', `[S3_DEBUG] ✗ Failed to upload ${beforeKey}: ${uploadErr.message}`);
          }
        }
        if (images.after) {
          const afterKey = `${runPrefix}/screenshots/${stepId}-after.png`;
          log('ARTIFACTS', `[S3_DEBUG] Uploading after screenshot: ${afterKey}`);
          log('ARTIFACTS', `[S3_DEBUG] Image size (base64): ${images.after.length} chars`);

          try {
            await s3.send(new PutObjectCommand({
              Bucket: S3_BUCKET,
              Key: afterKey,
              Body: Buffer.from(images.after, 'base64'),
              ContentType: 'image/png'
            }));
            log('ARTIFACTS', `[S3_DEBUG] ✓ Successfully uploaded: ${afterKey}`);
          } catch (uploadErr) {
            log('ARTIFACTS', `[S3_DEBUG] ✗ Failed to upload ${afterKey}: ${uploadErr.message}`);
          }
        }
      }

      // 5. NEW: Upload frames
      const frames = ctx.artefacts.frames || [];
      if (frames.length > 0) {
        log('ARTIFACTS', `Uploading ${frames.length} frames...`);

        // Upload frame manifest
        const frameManifest = ctx.artefacts.getFrameManifest();
        await s3.send(new PutObjectCommand({
          Bucket: S3_BUCKET,
          Key: `${runPrefix}/frames/manifest.json`,
          Body: JSON.stringify(frameManifest),
          ContentType: 'application/json'
        }));

        // Upload individual frames
        for (let i = 0; i < frames.length; i++) {
          const frame = frames[i];
          await s3.send(new PutObjectCommand({
            Bucket: S3_BUCKET,
            Key: `${runPrefix}/frames/frame_${String(i).padStart(6, '0')}.webp`,
            Body: Buffer.from(frame.data, 'base64'),
            ContentType: 'image/webp',
            CacheControl: 'public, max-age=31536000, immutable'
          }));

          // Log progress every 50 frames
          if (i % 50 === 0) {
            log('ARTIFACTS', `Uploaded ${i + 1}/${frames.length} frames`);
          }
        }

        log('ARTIFACTS', `All ${frames.length} frames uploaded successfully`);
      }

      // 6. NEW: Upload timeline data
      const timelineData = ctx.artefacts.getTimelineData();

      // Get rrweb events and extract custom step markers
      const rrwebEvents = await ctx.artefacts.getRrwebEvents();
      log('RRWEB', `Collected ${rrwebEvents.length} rrweb events`, {
        first: rrwebEvents[0]?.timestamp,
        last: rrwebEvents[rrwebEvents.length - 1]?.timestamp,
        types: rrwebEvents.slice(0, 10).map(e => ({ type: e.type, timestamp: e.timestamp }))
      });

      /* ---------------------- NEW ---------------------- */
      // Offset-0 reference: timestamp of the first rrweb event
      const originTs = rrwebEvents[0]?.timestamp ?? 0;
      /* ------------------------------------------------- */

      const rrwebStepMarkers = [];

      for (const event of rrwebEvents) {
        if (event.type === 6) {
          const isKeystoneStep =
            (event.data?.tag === 'keystone-step') ||
            (typeof event.data === 'string' && event.data === 'keystone-step') ||
            (event.data?.phase && event.data?.id);

          if (isKeystoneStep) {
            const payload = event.data?.payload || event.data;

            if (payload?.phase && payload?.id) {
              rrwebStepMarkers.push({
                type: payload.phase === 'start' ? 'step_start' : 'step_end',
                timestamp: event.timestamp,
                rrTime: event.timestamp - originTs,      // ← important
                data: {
                  stepId: payload.id,
                  status: payload.status
                }
              });
              log('RRWEB_TIMELINE', 'marker', {
                phase: payload.phase,
                stepId: payload.id,
                rrTime: event.timestamp - originTs
              });
            }
          }
        }
      }

      log('RRWEB_TIMELINE', `Scanned ${rrwebEvents.length} events, found ${rrwebStepMarkers.length} step markers`);

      // Combine timeline data with rrweb step markers
      const enhancedTimeline = [...timelineData, ...rrwebStepMarkers];

      await s3.send(new PutObjectCommand({
        Bucket: S3_BUCKET,
        Key: `${runPrefix}/timeline.json`,
        Body: JSON.stringify({
          runId: SESSION_ID,
          entries: enhancedTimeline.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0)),
          frameManifest: ctx.artefacts.getFrameManifest()
        }),
        ContentType: 'application/json'
      }));

      // 7. Upload step execution data
      const stepData = Array.from(ctx.recording.timings.entries()).map(([id, timing]) => ({
        stepId: id,
        ...timing,
        screenshotBefore: screenshots[id]?.before ? `${runPrefix}/screenshots/${id}-before.png` : null,
        screenshotAfter: screenshots[id]?.after ? `${runPrefix}/screenshots/${id}-after.png` : null
      }));

      if (stepData.length > 0) {
        const gzippedSteps = await gzipData(stepData.map(JSON.stringify).join('\n'));
        await s3.send(new PutObjectCommand({
          Bucket: S3_BUCKET,
          Key: `${runPrefix}/steps.ndjson.gz`,
          Body: gzippedSteps,
          ContentType: 'application/x-ndjson',
          ContentEncoding: 'gzip'
        }));
      }

      // 8. Upload rrweb recording data
      try {
        // Collect rrweb events with debugging info
        const rrwebEvents = await ctx.artefacts.getRrwebEvents();
        log('RRWEB', `Collected ${rrwebEvents.length} rrweb events`, {
          first: rrwebEvents[0]?.timestamp,
          last: rrwebEvents[rrwebEvents.length - 1]?.timestamp,
          types: rrwebEvents.slice(0, 10).map(e => ({ type: e.type, timestamp: e.timestamp }))
        });

        // Log event type breakdown
        const eventTypeCount = rrwebEvents.reduce((acc, e) => {
          acc[e.type] = (acc[e.type] || 0) + 1;
          return acc;
        }, {});
        log('RRWEB', `Event type breakdown:`, eventTypeCount);

        // Log isRecording state at upload time
        log('RRWEB', `isRecording state at upload: ${ctx.isRecording}`);

        const rrwebData = await ctx.artefacts.getRrwebNdjson();
        if (rrwebData && rrwebData.length > 0) {
          log('RRWEB_UPLOAD', `Uploading rrweb recording data...`);
          log('RRWEB_UPLOAD', `NDJSON data length: ${rrwebData.length} chars`);
          log('RRWEB_UPLOAD', `NDJSON line count: ${rrwebData.split('\n').length}`);
          const gzippedRrweb = await gzipData(rrwebData);
          log('RRWEB_UPLOAD', `Uploading rrweb.ndjson.gz size=${gzippedRrweb.length} bytes`);

          await s3.send(new PutObjectCommand({
            Bucket: S3_BUCKET,
            Key: `${runPrefix}/rrweb.ndjson.gz`,
            Body: gzippedRrweb,
            ContentType: 'application/x-ndjson',
            ContentEncoding: 'gzip'
          }));
          log('RRWEB_UPLOAD', 'Upload complete', { key: `${runPrefix}/rrweb.ndjson.gz` });
        } else {
          log('RRWEB_UPLOAD', 'No rrweb recording data to upload (empty NDJSON)');
        }
      } catch (rrwebErr) {
        log('RRWEB_UPLOAD_ERR', `Failed to upload rrweb data: ${rrwebErr.message}`, {
          stack: rrwebErr.stack
        });
      }

      log('ARTIFACTS', `Uploaded all artifacts to s3://${S3_BUCKET}/${runPrefix}/`);
    } catch (err) {
      log('ARTIFACTS', 'upload_ERR', err);
    }

    // Only exit if shouldExit is true (default behavior for WebSocket close/signals)
    if (shouldExit) {
      process.exit(0);
    }
  };

  // Set up finish triggers
  if (ws) ws.on('close', () => finish(true));
  process.on('SIGINT', () => finish(true));
  process.on('SIGTERM', () => finish(true));

  // Also trigger finish when session ends normally
  ctx.finish = finish;
})();
