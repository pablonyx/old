import puppeteer from 'puppeteer-core';
import fetch from 'node-fetch';
import { Context, RunnerConfig, Command, CommandResponse } from './types';

export async function buildContext(
  browserWSEndpoint: string,
  wsSend: (data: string) => void,
  config: RunnerConfig = { mode: 'cloud' }
): Promise<Context> {
  // Keep Chrome's real 1440×900 buffer
  const browser = await puppeteer.connect({
    browserWSEndpoint,
    defaultViewport: null,
    protocolTimeout: 180000  // 3 minutes
  });
  const [page] = await browser.pages();
  const cdp = await page.target().createCDPSession();

  // Enable network domain to capture response bodies
  await cdp.send('Network.enable', {
    maxResourceBufferSize: 10 * 1024 * 1024, // 10MB buffer
    maxTotalBufferSize: 50 * 1024 * 1024     // 50MB total buffer
  });

  // Store response bodies and request data by CDP requestId
  const networkDataMap = new Map();

  // Track URL changes and send to frontend
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) {
      wsSend(JSON.stringify({
        event: 'url',
        href: frame.url()
      }));
    }
  });

  // Send initial URL immediately
  wsSend(JSON.stringify({
    event: 'url',
    href: page.url()
  }));

  // Sync viewport & emulation with the window
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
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

  // Listen for CDP network events
  cdp.on('Network.requestWillBeSent', (params) => {
    networkDataMap.set(params.requestId, {
      request: {
        url: params.request.url,
        method: params.request.method,
        headers: params.request.headers,
        postData: params.request.postData
      },
      timestamp: params.timestamp,
      cdpRequestId: params.requestId
    });
  });

  cdp.on('Network.responseReceived', (params) => {
    const data = networkDataMap.get(params.requestId);
    if (data) {
      data.response = {
        url: params.response.url,
        status: params.response.status,
        statusText: params.response.statusText,
        headers: params.response.headers,
        mimeType: params.response.mimeType
      };
    }
  });

  // Capture response body when loading is finished
  cdp.on('Network.loadingFinished', async (params) => {
    try {
      const data = networkDataMap.get(params.requestId);
      if (!data || !data.response) {
        return;
      }

      const contentType = data.response.headers['content-type'] || data.response.headers['Content-Type'] || '';

      // Only capture text-based responses
      if (contentType.includes('json') ||
          contentType.includes('text') ||
          contentType.includes('xml') ||
          contentType.includes('html') ||
          contentType.includes('javascript') ||
          contentType.includes('css')) {

        try {
          const bodyData = await cdp.send('Network.getResponseBody', { requestId: params.requestId });
          if (bodyData.body) {
            const decodedBody = bodyData.base64Encoded ?
              Buffer.from(bodyData.body, 'base64').toString() :
              bodyData.body;

            data.responseBody = decodedBody;

            // Limit size to prevent memory issues
            if (decodedBody.length > 1024 * 1024) { // 1MB limit
              data.responseBody = decodedBody.substring(0, 1024 * 1024) + '... [truncated]';
            }
          }
        } catch (err) {
          // This is normal for some responses
        }
      }

      // Clean up old entries to prevent memory leak
      if (networkDataMap.size > 200) {
        const firstKey = networkDataMap.keys().next().value;
        networkDataMap.delete(firstKey);
      }
    } catch (err: any) {
      log('error', `Failed to process network loading finished: ${err.message}`);
    }
  });

  cdp.on('Network.loadingFailed', (params) => {
    const data = networkDataMap.get(params.requestId);
    if (data) {
      data.failed = true;
      data.errorText = params.errorText;
    }
  });

  // Create ring buffers for logs and network events
  const logsArr: any[] = [];
  const netArr: any[] = [];
  const screenshotsMap = new Map<string, any>();
  const stepTimings = new Map<string, any>();

  // Frame capture system
  const frameCapture = {
    frames: [] as any[],
    frameInterval: null as any,
    startTime: null as number | null,
    currentStepId: null as string | null,
    isScreencastActive: false,

    startCapture() {
      this.startTime = Date.now();
    },

    stopCapture() {
      // No interval to clear anymore
    },

    addFrame(data: string, metadata?: any) {
      const timestamp = Date.now();
      console.log(`[FrameCapture] Adding frame ${this.frames.length}, data length: ${data.length}`);
      this.frames.push({
        timestamp,
        frameNumber: this.frames.length,
        data,
        stepId: this.currentStepId,
        relativeTime: timestamp - (this.startTime || timestamp),
        metadata
      });

      // Clean up old frames if we get too many (keep last 1000)
      if (this.frames.length > 1000) {
        this.frames.shift();
      }

      // For local mode, stream frames back to Studio
      if (config.mode === 'local' && config.onFrameCapture) {
        console.log('[FrameCapture] Calling onFrameCapture callback with metadata');
        config.onFrameCapture(Buffer.from(data, 'base64'), metadata);
      } else {
        console.log(`[FrameCapture] Not calling onFrameCapture - mode: ${config.mode}, has callback: ${!!config.onFrameCapture}`);
      }
    },

    setCurrentStep(stepId: string | null) {
      this.currentStepId = stepId;
    },

    getFrameManifest() {
      return {
        frameRate: 10,
        totalFrames: this.frames.length,
        duration: this.frames.length > 0
          ? Math.floor(this.frames[this.frames.length - 1].timestamp - this.frames[0].timestamp)
          : 0,
        startTime: this.startTime || Date.now()
      };
    }
  };

  const push = (bucket: any[], obj: any) => {
    bucket.push(obj);
    if (bucket.length > 5000) bucket.shift();
  };

  const log = (level: string, msg: string, data?: any) => {
    const rec = { ts: new Date().toISOString(), level, message: msg, data };
    push(logsArr, rec);
    wsSend(JSON.stringify({ event: 'log', ...rec }));
  };

  // Enhanced error handling utilities
  const createErrorResponse = (cmd: Command, errorType: string, message: string, context: any = {}): CommandResponse => {
    const errorId = Math.random().toString(36).substr(2, 9);
    const errorResponse: CommandResponse = {
      id: cmd.id,
      actionId: cmd.id,
      status: 'error',
      error: message,
      errorDetails: {
        type: errorType,
        message,
        context,
        timestamp: new Date().toISOString(),
        url: page.url(),
        step: {
          id: cmd.id,
          type: cmd.type,
          description: cmd.description || ''
        },
        errorId
      }
    };

    log('error', `Step failed: ${errorType}`, {
      errorId,
      step: cmd.type,
      message,
      context
    });

    return errorResponse;
  };

  const createFailureResponse = (cmd: Command, expectedValue: any, actualValue: any, context: any = {}): CommandResponse => {
    const errorId = Math.random().toString(36).substr(2, 9);
    const errorResponse: CommandResponse = {
      id: cmd.id,
      actionId: cmd.id,
      status: 'failed',
      error: `Expected: ${expectedValue}, Got: ${actualValue}`,
      errorDetails: {
        type: 'assertion_failure',
        message: `Expected: ${expectedValue}, Got: ${actualValue}`,
        expected: expectedValue,
        actual: actualValue,
        context,
        timestamp: new Date().toISOString(),
        url: page.url(),
        step: {
          id: cmd.id,
          type: cmd.type,
          description: cmd.description || ''
        },
        errorId
      }
    };

    log('error', `Assertion failed`, {
      errorId,
      step: cmd.type,
      expected: expectedValue,
      actual: actualValue,
      context
    });

    return errorResponse;
  };

  // Enhanced screenshot capture with error context
  const captureErrorScreenshot = async (cmd: Command, error: any): Promise<string | null> => {
    try {
      const screenshot = await page.screenshot({
        encoding: 'base64',
        fullPage: false,
        type: 'png'
      });

      const errorId = Math.random().toString(36).substr(2, 9);
      screenshotsMap.set(`error-${cmd.id}-${errorId}`, {
        error: screenshot,
        context: {
          error: error.message || error,
          url: page.url(),
          timestamp: new Date().toISOString()
        }
      });

      return screenshot;
    } catch (err: any) {
      log('error', `Failed to capture error screenshot: ${err.message}`);
      return null;
    }
  };

  // Enhanced network tracking
  const trackRequest = (req: any) => {
    const rec = {
      ts: new Date().toISOString(),
      phase: 'request',
      url: req.url(),
      method: req.method(),
      headers: req.headers(),
      postData: req.postData() || null,
      size: req.postData() ? Buffer.byteLength(req.postData()) : 0,
      requestId: Math.random().toString(36).substr(2, 9)
    };

    push(netArr, rec);
    wsSend(JSON.stringify({ event: 'network', ...rec }));
  };

  const trackResponse = async (res: any) => {
    const req = res.request();
    const url = req.url();
    const method = req.method();

    let responseBody = null;
    let responseSize = 0;
    let cdpRequestId = null;

    // Find the best matching request from CDP data
    for (const [requestId, data] of networkDataMap as any) {
      if (data.request &&
          data.request.url === url &&
          data.request.method === method &&
          data.response &&
          data.response.status === res.status()) {

        responseBody = data.responseBody || null;
        responseSize = responseBody ? responseBody.length : 0;
        cdpRequestId = requestId;

        networkDataMap.delete(requestId);
        break;
      }
    }

    const rec = {
      ts: new Date().toISOString(),
      phase: 'response',
      url: url,
      method: method,
      status: res.status(),
      statusText: res.statusText(),
      headers: res.headers(),
      requestHeaders: req.headers(),
      contentType: res.headers()['content-type'] || '',
      size: responseSize || parseInt(res.headers()['content-length'] || '0', 10),
      responseBody,
      requestId: cdpRequestId || Math.random().toString(36).substr(2, 9)
    };

    push(netArr, rec);
    wsSend(JSON.stringify({ event: 'network', ...rec }));
  };

  page.on('request', trackRequest);
  page.on('response', trackResponse);
  page.on('requestfailed', (req: any) => {
    const rec = {
      ts: new Date().toISOString(),
      phase: 'failed',
      url: req.url(),
      method: req.method(),
      error: req.failure().errorText,
      requestId: Math.random().toString(36).substr(2, 9)
    };
    push(netArr, rec);
    wsSend(JSON.stringify({ event: 'network', ...rec }));
  });

  frameCapture.startTime = Date.now();

  const initialUrl = page.url();

  // Create context object
  const ctx: Context = {
    browser,
    page,
    cdp,
    log,
    vars: {},
    initialUrl,
    baseUrl: process.env.BASE_URL || '',
    frameCapture,
    wsSend,

    createErrorResponse,
    createFailureResponse,
    captureErrorScreenshot,

    backend: {
      async aiAssert({ html, screenshot, assertion, viewport, highlightSelector }: any) {
        const base = config.backendUrl || process.env.BACKEND_URL || 'http://localhost:8000';
        const apiKey = config.authKey || process.env.RUNNER_API_KEY;

        const requestBody: any = {
          html,
          assertion,
          viewport: viewport || undefined,
          highlightSelector: highlightSelector || undefined
        };

        if (screenshot) {
          requestBody.screenshot = screenshot;
        }

        const headers: any = {
          'content-type': 'application/json',
          'accept': 'application/json'
        };

        if (apiKey) {
          headers['X-Runner-API-Key'] = apiKey;
        } else {
          log('warn', 'No RUNNER_API_KEY configured - making unauthenticated request');
        }

        const res = await fetch(`${base}/api/v1/ai/assert`, {
          method: 'POST',
          headers,
          body: JSON.stringify(requestBody)
        });

        if (!res.ok) {
          const text = await res.text();
          const errorMsg = `aiAssert HTTP ${res.status}: ${text}`;
          log('error', 'AI assertion API call failed', {
            status: res.status,
            statusText: res.statusText,
            responseText: text.substring(0, 500),
            hasApiKey: !!apiKey
          });
          throw new Error(errorMsg);
        }

        const result = await res.json();
        return result;
      },
    },

    recording: {
      screenshots: screenshotsMap,
      timings: stepTimings,
      screenshotInProgress: false,

      async captureScreenshot(stepId: string, timing: string = 'after') {
        if (this.screenshotInProgress) {
          log('warn', 'Screenshot already in progress, skipping');
          return null;
        }

        this.screenshotInProgress = true;
        try {
          const screenshot = await page.screenshot({
            encoding: 'base64',
            fullPage: false,
            type: 'png'
          });

          if (!screenshotsMap.has(stepId)) {
            screenshotsMap.set(stepId, {});
          }
          (screenshotsMap.get(stepId) as any)[timing] = screenshot;

          return screenshot;
        } catch (err: any) {
          log('error', `Failed to capture screenshot: ${err.message}`);
          return null;
        } finally {
          this.screenshotInProgress = false;
        }
      },

      recordStepStart(stepId: string) {
        stepTimings.set(stepId, { start: Date.now() });
        frameCapture.setCurrentStep(stepId);
      },

      recordStepEnd(stepId: string, status: string) {
        const timing = stepTimings.get(stepId);
        if (timing) {
          timing.end = Date.now();
          timing.duration = timing.end - timing.start;
          timing.status = status;
        }
        frameCapture.setCurrentStep(null);
      }
    },

    artefacts: {
      logs: logsArr,
      network: netArr,
      screenshots: screenshotsMap,
      timings: stepTimings,
      frames: frameCapture.frames,

      getLogsNdjson: () => logsArr.map(log => JSON.stringify(log)).join('\n'),
      getNetworkNdjson: () => netArr.map(event => JSON.stringify(event)).join('\n'),
      getFrameManifest: () => frameCapture.getFrameManifest(),

      getTimelineData() {
        const entries: any[] = [];
        const startTime = frameCapture.startTime || Date.now();

        // Add step events
        stepTimings.forEach((timing, stepId) => {
          entries.push({
            timestamp: timing.start - startTime,
            frameNumber: frameCapture.frames.findIndex(f => f.timestamp >= timing.start),
            type: 'step_start',
            data: { stepId, status: timing.status }
          });

          if (timing.end) {
            entries.push({
              timestamp: timing.end - startTime,
              frameNumber: frameCapture.frames.findIndex(f => f.timestamp >= timing.end),
              type: 'step_end',
              data: { stepId, status: timing.status }
            });
          }
        });

        // Add network events
        netArr.forEach(event => {
          const timestamp = new Date(event.ts).getTime() - startTime;
          const frameNumber = frameCapture.frames.findIndex(f => f.timestamp >= new Date(event.ts).getTime());

          entries.push({
            timestamp,
            frameNumber: Math.max(0, frameNumber),
            type: 'network',
            data: event
          });
        });

        // Add console events
        logsArr.forEach(log => {
          const timestamp = new Date(log.ts).getTime() - startTime;
          const frameNumber = frameCapture.frames.findIndex(f => f.timestamp >= new Date(log.ts).getTime());

          entries.push({
            timestamp,
            frameNumber: Math.max(0, frameNumber),
            type: 'console',
            data: log
          });
        });

        entries.sort((a, b) => a.timestamp - b.timestamp);
        return entries;
      },

      getHarData() {
        const entries: any[] = [];
        const requestMap = new Map();

        netArr.forEach(event => {
          if (event.phase === 'request') {
            requestMap.set(event.requestId, {
              startedDateTime: event.ts,
              time: 0,
              request: {
                method: event.method,
                url: event.url,
                httpVersion: 'HTTP/1.1',
                headers: Object.entries(event.headers || {}).map(([name, value]) => ({ name, value })),
                queryString: new URL(event.url).searchParams.toString() ?
                  Array.from(new URL(event.url).searchParams.entries()).map(([name, value]) => ({ name, value })) : [],
                postData: event.postData ? {
                  mimeType: event.headers['content-type'] || 'application/octet-stream',
                  text: event.postData
                } : undefined,
                bodySize: event.size || -1
              },
              response: {
                status: 0,
                statusText: '',
                httpVersion: 'HTTP/1.1',
                headers: [],
                content: { size: 0, mimeType: '' },
                bodySize: -1
              },
              cache: {},
              timings: { send: 0, wait: 0, receive: 0 }
            });
          } else if (event.phase === 'response' && requestMap.has(event.requestId)) {
            const entry = requestMap.get(event.requestId);
            entry.time = new Date(event.ts).getTime() - new Date(entry.startedDateTime).getTime();
            entry.response = {
              status: event.status,
              statusText: event.statusText || '',
              httpVersion: 'HTTP/1.1',
              headers: Object.entries(event.headers || {}).map(([name, value]) => ({ name, value })),
              content: {
                size: event.size || 0,
                mimeType: event.contentType || 'application/octet-stream',
                text: event.responseBody
              },
              bodySize: event.size || -1
            };
            if (event.requestHeaders) {
              entry.request.headers = Object.entries(event.requestHeaders).map(([name, value]) => ({ name, value }));
            }
            entries.push(entry);
          }
        });

        return {
          log: {
            version: "1.2",
            creator: { name: "Keystone", version: "1.0" },
            entries: entries
          }
        };
      },

      getScreenshots() {
        return Object.fromEntries(screenshotsMap);
      },

      getManifest(runId: string) {
        return {
          runId,
          version: "1.0",
          recordedAt: new Date().toISOString(),
          stepsCount: screenshotsMap.size,
          hasLogs: logsArr.length > 0,
          hasNetwork: netArr.length > 0,
          hasScreenshots: screenshotsMap.size > 0,
          hasFrames: frameCapture.frames.length > 0,
          frameCount: frameCapture.frames.length
        };
      }
    }
  };

  // Listen for screencast frames if in local mode
  if (config.mode === 'local' && config.onFrameCapture) {
    console.log('[Context] Setting up screencast frame listener for local mode');
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }: any) => {
      console.log('[Context] Received screencast frame');
      frameCapture.addFrame(data, metadata);
      // Acknowledge frame
      cdp.send('Page.screencastFrameAck', { sessionId }).catch((err: any) => {
        console.error('[Context] Failed to acknowledge frame:', err);
      });
    });
  } else {
    console.log(`[Context] Not setting up screencast listener - mode: ${config.mode}, has onFrameCapture: ${!!config.onFrameCapture}`);
  }

  return ctx;
}
