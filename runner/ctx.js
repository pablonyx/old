// runner/ctx.js
import puppeteer from 'puppeteer-core';
import fetch     from 'node-fetch';
import { captureRunnerError } from './sentry.js';

// Debug flag for rrweb logging
const RRWEB_DEBUG = process.env.RRWEB_DEBUG === 'true';

// choose rrweb script – CDN is always https so no mixed-content problem
const RRWEB_SRC =
  process.env.RRWEB_SRC ||
  'https://cdn.jsdelivr.net/npm/rrweb@2.0.0-alpha.11/dist/rrweb.min.js';

export async function buildContext(browserWSEndpoint, wsSend) {
  // Keep Chrome's real 1440×900 buffer – avoid the implicit 800×600 clamp.
  const browser = await puppeteer.connect({
    browserWSEndpoint,
    defaultViewport: null,   // ← critical for correct size
    protocolTimeout: 180000  // ← ADD THIS: Increase timeout to 3 minutes (default is 30s)
  });
  const [page]  = await browser.pages();
  const cdp     = await page.target().createCDPSession();

  // Enable network domain to capture response bodies
  await cdp.send('Network.enable', {
    maxResourceBufferSize: 10 * 1024 * 1024, // 10MB buffer for response bodies
    maxTotalBufferSize: 50 * 1024 * 1024     // 50MB total buffer
  });

  // Store response bodies and request data by CDP requestId
  const networkDataMap = new Map(); // requestId -> { request, response, body }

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

  // Sync viewport & emulation with the window started in start.sh
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

  // Apply browser settings for bot detection prevention
  const customUserAgent = process.env.CUSTOM_USER_AGENT;
  if (customUserAgent) {
    await page.setUserAgent(customUserAgent);
    log('info', `Applied custom User-Agent: ${customUserAgent}`);
  }

  const customHeaders = process.env.CUSTOM_HTTP_HEADERS;
  if (customHeaders) {
    try {
      const headers = JSON.parse(customHeaders);
      await page.setExtraHTTPHeaders(headers);
      log('info', `Applied ${Object.keys(headers).length} custom HTTP headers`);
    } catch (err) {
      log('error', `Failed to parse CUSTOM_HTTP_HEADERS: ${err.message}`);
    }
  }

  // Disable Content-Security-Policy for injected scripts like rrweb
  await page.setBypassCSP(true);
  if (RRWEB_DEBUG) {
    console.log('[RRWEB] CSP bypass enabled');
  }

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

  // Smart wait state tracking
  const smartWaitState = {
    pendingRequests: new Set(),
    lastNetworkActivity: Date.now(),
    lastDOMChange: Date.now(),
    enabled: process.env.SMART_WAIT_ENABLED !== 'false'
  };

  // Listen for CDP network events
  cdp.on('Network.requestWillBeSent', (params) => {
    // Track for smart wait
    smartWaitState.pendingRequests.add(params.requestId);
    smartWaitState.lastNetworkActivity = Date.now();

    // Store request data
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
    // Track for smart wait
    smartWaitState.pendingRequests.delete(params.requestId);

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
            // Decode if base64 encoded
            const decodedBody = bodyData.base64Encoded ?
              Buffer.from(bodyData.body, 'base64').toString() :
              bodyData.body;

            // Store the body
            data.responseBody = decodedBody;

            // Limit size to prevent memory issues
            if (decodedBody.length > 1024 * 1024) { // 1MB limit
              data.responseBody = decodedBody.substring(0, 1024 * 1024) + '... [truncated]';
            }
          }
        } catch (err) {
          // This is normal for some responses (e.g., from cache, redirects)
          // Don't log unless it's an actual error
        }
      }

      // Clean up old entries to prevent memory leak
      if (networkDataMap.size > 200) {
        const firstKey = networkDataMap.keys().next().value;
        networkDataMap.delete(firstKey);
      }
    } catch (err) {
      log('error', `Failed to process network loading finished: ${err.message}`);
    }
  });

  cdp.on('Network.loadingFailed', (params) => {
    // Track for smart wait
    smartWaitState.pendingRequests.delete(params.requestId);

    const data = networkDataMap.get(params.requestId);
    if (data) {
      data.failed = true;
      data.errorText = params.errorText;
    }
  });

  // Create ring buffers for logs and network events
  const logsArr = [];
  const netArr = [];
  const screenshotsMap = new Map(); // stepId -> {before: base64, after: base64}
  const stepTimings = new Map();    // stepId -> {start, end, duration}

  // NEW: Frame capture system
  const frameCapture = {
    frames: [],
    frameInterval: null,
    startTime: null,
    currentStepId: null,
    isScreencastActive: false, // Track if screencast is running

    // Remove the interval-based capture
    startCapture() {
      this.startTime = Date.now();
    },

    stopCapture() {
      // No interval to clear anymore
    },

    // Add frame from screencast
    addFrame(data, metadata) {
      const timestamp = Date.now();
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
    },

    setCurrentStep(stepId) {
      this.currentStepId = stepId;
    },

    getFrameManifest() {
      return {
        frameRate: 10, // Approximate frame rate for screencast events (typically 5-10 fps)
        totalFrames: this.frames.length,
        duration: this.frames.length > 0
          ? Math.floor(this.frames[this.frames.length - 1].timestamp - this.frames[0].timestamp)
          : 0,
        startTime: this.startTime || Date.now()
      };
    }
  };

  const push = (bucket, obj) => {
    bucket.push(obj);
    if (bucket.length > 5000) bucket.shift();
  };

  const log = (level, msg, data) => {
    const rec = { ts: new Date().toISOString(), level, message: msg, data };
    // Store in ring buffer
    push(logsArr, rec);
    // Send to WebSocket
    wsSend(JSON.stringify({ event: 'log', ...rec }));
  };

  // Enhanced error handling utilities
  const createErrorResponse = (cmd, errorType, message, context = {}) => {
    const errorId = Math.random().toString(36).substr(2, 9);

    // Capture error to Sentry for monitoring
    captureRunnerError(new Error(message), {
      errorType,
      commandId: cmd.id,
      commandType: cmd.type,
      sessionId: process.env.SESSION_ID,
      ...context
    });

    const errorResponse = {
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

    // Log the detailed error
    log('error', `Step failed: ${errorType}`, {
      errorId,
      step: cmd.type,
      message,
      context
    });

    return errorResponse;
  };

  const createFailureResponse = (cmd, expectedValue, actualValue, context = {}) => {
    const errorId = Math.random().toString(36).substr(2, 9);
    const errorResponse = {
      id: cmd.id,
      actionId: cmd.id,
      status: 'failed',
      error: `Expected: ${expectedValue}, Got: ${actualValue}`,
      errorDetails: {
        type: 'assertion_failure',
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

    // Log the detailed failure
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
  const captureErrorScreenshot = async (cmd, error) => {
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
    } catch (err) {
      log('error', `Failed to capture error screenshot: ${err.message}`);
      return null;
    }
  };

  // Enhanced network tracking
  const trackRequest = req => {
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

  const trackResponse = async res => {
    const req = res.request();
    const url = req.url();
    const method = req.method();

    // Try to find matching CDP data by URL and method
    let responseBody = null;
    let responseSize = 0;
    let cdpRequestId = null;

    // Find the best matching request from CDP data
    for (const [requestId, data] of networkDataMap) {
      if (data.request &&
          data.request.url === url &&
          data.request.method === method &&
          data.response &&
          data.response.status === res.status()) {

        // Found a match!
        responseBody = data.responseBody || null;
        responseSize = responseBody ? responseBody.length : 0;
        cdpRequestId = requestId;

        // Remove from map after use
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
  page.on('requestfailed', req => {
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

  // Instead, just initialize the start time
  frameCapture.startTime = Date.now();

  // Recording state - CRITICAL: Use module-level scope
  let isRecording = false;
  const recordedEvents = [];
  let lastNavigationUrl = null;
  let lastNavigationTime = 0;

  // rrweb recording state
  const rrwebEvents = [];
  const rrwebStepMarkers = [];

  // Helper to generate selectors
  function generateSelector(tagName, attributes, text) {
    if (attributes?.id) {
      return `#${attributes.id}`;
    }
    if (attributes?.['data-testid']) {
      return `[data-testid="${attributes['data-testid']}"]`;
    }
    if (attributes?.['aria-label']) {
      return `[aria-label="${attributes['aria-label']}"]`;
    }
    if (text && ['button', 'a'].includes(tagName.toLowerCase())) {
      return `${tagName}:has-text("${text.substring(0, 30)}")`;
    }
    if (attributes?.class) {
      const mainClass = attributes.class.split(' ')[0];
      return `${tagName}.${mainClass}`;
    }
    return tagName;
  }

  // Recording function that uses context
  const recordEvent = (event) => {
    if (RRWEB_DEBUG) {
      console.log('[Context] recordEvent called, isRecording:', isRecording, 'event:', event);
    }
    if (isRecording) {
      // Handle rrweb chunks specially
      if (event.type === 'rrweb_chunk') {
        // Store rrweb events separately
        if (event.data && Array.isArray(event.data)) {
          const chunkSize = event.data.length;
          rrwebEvents.push(...event.data);
          if (RRWEB_DEBUG) {
            console.log('[Context] rrweb chunk added, total rrweb events:', rrwebEvents.length);
            console.log('[Context] rrweb chunk size:', chunkSize);
            console.log('[Context] rrweb chunk event types:', event.data.map(e => e.type).join(','));
          }
        } else {
          console.log('[Context] WARNING: rrweb_chunk event has no data array!', event);
        }

        // Still stream to frontend for live preview
        try {
          wsSend(JSON.stringify({
            event: 'recording_event',
            data: event
          }));
          if (RRWEB_DEBUG) {
            console.log('[Context] Streamed rrweb chunk to Studio');
          }
        } catch (err) {
          console.log('[Context] Failed to stream rrweb chunk:', err.message);
        }
        return;
      }

      // Deduplicate navigation events
      if (event.type === 'navigate' && event.data?.url) {
        const now = Date.now();
        // Skip if same URL recorded within 200ms
        if (lastNavigationUrl === event.data.url && (now - lastNavigationTime) < 200) {
          console.log('[Context] Skipping duplicate navigation event');
          return;
        }
        lastNavigationUrl = event.data.url;
        lastNavigationTime = now;
      }

      recordedEvents.push(event);
      if (RRWEB_DEBUG) {
        console.log('[Context] Event added to buffer, total events:', recordedEvents.length);
      }

      // Stream event to Studio in real-time
      try {
        wsSend(JSON.stringify({
          event: 'recording_event',
          data: event
        }));
        if (RRWEB_DEBUG) {
          console.log('[Context] Streamed event to Studio');
        }
      } catch (err) {
        console.log('[Context] Failed to stream event:', err.message);
      }
    } else if (RRWEB_DEBUG) {
      console.log('[Context] WARNING: recordEvent called but isRecording=false, event type:', event.type || 'unknown');
    }
  };

  // Inject recording script
  const attachRecordingListeners = async () => {
    if (RRWEB_DEBUG) {
      console.log('[Context] Attaching recording listeners to page');
      console.log('[Context] Current isRecording state:', isRecording);
      console.log('[Context] Page URL:', page.url());
    }

    /* -------------------------------------------------------------------
     * Ensure rrweb is present on the very first page load (evaluateOnNewDocument
     * only affects future navigations).  If window.rrweb is missing we inject
     * the local script and start recording immediately.
     * ------------------------------------------------------------------- */
    await page.evaluate((rrwebSrc, rrwebDebug) => {
      window.RRWEB_DEBUG = rrwebDebug;
      if (window.RRWEB_DEBUG) {
        console.log('[RRWEB] Checking for rrweb on current page:', window.location.href);
      }
      if (!window.rrweb) {
        if (window.RRWEB_DEBUG) {
          console.log('[RRWEB] Injecting script on existing document');
        }

        // Ensure document.head exists for initial page
        if (!document.head && document.documentElement) {
          const head = document.createElement('head');
          document.documentElement.insertBefore(head, document.documentElement.firstChild);
          if (window.RRWEB_DEBUG) {
            console.log('[RRWEB] Created missing document.head for initial page');
          }
        }

        const s = document.createElement('script');
        s.src = rrwebSrc;
        s.onload = () => {
          if (window.RRWEB_DEBUG) {
            console.log('[RRWEB] Script loaded on existing document');
          }
          window.__rrwebStop = window.rrweb.record({
            emit: e => {
              window.__rrwebMaster = window.__rrwebMaster || [];
              window.__rrwebMaster.push(e);
              if (window.RRWEB_DEBUG) {
                console.log('[RRWEB] Initial page event:', e.type, 'Total:', window.__rrwebMaster.length);
              }
              window.__rrwebBatch = window.__rrwebBatch || [];
              window.__rrwebBatch.push(e);

              // Flush more aggressively on initial page
              const shouldFlush = window.__rrwebBatch.length >= 20 || e.type === 2; // Lower threshold for initial page

              if (shouldFlush && window.__keystoneRecordEvent) {
                if (window.RRWEB_DEBUG) {
                  console.log('[RRWEB] Initial page batch flushing', window.__rrwebBatch.length, 'events');
                }
                window.__keystoneRecordEvent({ type: 'rrweb_chunk', data: [...window.__rrwebBatch] });
                window.__rrwebBatch = [];
              }
            },
            maskAllInputs: false,
            recordCanvas: true,
            inlineStylesheet: true
          });
          if (window.RRWEB_DEBUG) {
            console.log('[RRWEB] Recording started on initial page');
          }
        };
        s.onerror = () => console.error('[RRWEB] Failed to load rrweb script for initial page');

        // Safe append for initial page
        try {
          (document.head || document.documentElement || document).appendChild(s);
          if (window.RRWEB_DEBUG) {
            console.log('[RRWEB] Initial page script tag appended');
          }
        } catch (err) {
          console.error('[RRWEB] Failed to append script on initial page:', err);
        }
      } else {
        if (window.RRWEB_DEBUG) {
          console.log('[RRWEB] Already loaded on current page');
        }
      }
    }, RRWEB_SRC, RRWEB_DEBUG);

    try {
      // First expose the function with closure over context
      try {
        await page.exposeFunction('__keystoneRecordEvent', (event) => {
          try {
            if (RRWEB_DEBUG) {
              console.log('[Context] Browser event received:', event);
              console.log('[Context] Current isRecording value:', isRecording);
              console.log('[Context] Event type:', event.type);
            }

            // Use the closure variable directly
            if (isRecording) {
              if (RRWEB_DEBUG) {
                console.log('[Context] Recording is active, processing event');
                if (event.type === 'rrweb_chunk') {
                  console.log('[Context] Processing rrweb_chunk with', event.data?.length || 0, 'events');
                }
              }
              if (event.target) {
                event.target.selector = generateSelector(
                  event.target.tagName,
                  event.target.attributes,
                  event.target.text
                );
              }
              recordEvent({
                timestamp: Date.now(),
                ...event
              });
            } else if (RRWEB_DEBUG) {
              console.log('[Context] Recording not active, ignoring event');
              console.log('[Context] To enable recording, isRecording must be true');
            }
          } catch (err) {
            // Swallow errors from stale contexts
            if (RRWEB_DEBUG) {
              console.log('[Context] Error in exposed function (likely stale context):', err.message);
            }
          }
        });
        console.log('[Context] Successfully exposed __keystoneRecordEvent function');
      } catch (err) {
        console.log('[Context] Function already exposed:', err.message);
      }

      // Skip rrweb injection here - it's now handled by addInitScript

      // Inject the recording script and initialize rrweb
      await page.evaluate(`
        console.log('[Browser] Recording script injected into current page');
        window.__recordEvent = function(event) {
          if (window.__keystoneRecordEvent) {
            window.__keystoneRecordEvent(event);
          }
        };

        // Helper function to find sibling label text
        function findSiblingLabelText(element) {
          // Check if element is inside a label
          var parent = element.parentElement;
          while (parent) {
            if (parent.tagName === 'LABEL') {
              var text = parent.textContent || '';
              // Remove the element's own text from parent's text
              var elementText = element.textContent || '';
              if (elementText && text.indexOf(elementText) !== -1) {
                text = text.replace(elementText, '').trim();
              }
              return text.substring(0, 50);
            }
            parent = parent.parentElement;
          }

          // Check for adjacent label elements
          var sibling = element.nextElementSibling;
          while (sibling) {
            if (sibling.tagName === 'LABEL' || sibling.textContent && sibling.textContent.trim().length > 2) {
              return sibling.textContent.trim().substring(0, 50);
            }
            sibling = sibling.nextElementSibling;
          }

          // Check previous siblings
          sibling = element.previousElementSibling;
          while (sibling) {
            if (sibling.tagName === 'LABEL' || sibling.textContent && sibling.textContent.trim().length > 2) {
              return sibling.textContent.trim().substring(0, 50);
            }
            sibling = sibling.previousElementSibling;
          }

          return null;
        }

        // Helper function to find nearby text
        function findNearbyText(element, maxDistance) {
          maxDistance = maxDistance || 3;
          var current = element;
          var distance = 0;

          while (current && distance < maxDistance) {
            if (current.parentElement) {
              var siblings = Array.from(current.parentElement.children);
              for (var i = 0; i < siblings.length; i++) {
                var sibling = siblings[i];
                if (sibling !== current && sibling.textContent) {
                  var text = sibling.textContent.trim();
                  if (text.length > 2 && text.length < 50) {
                    return text;
                  }
                }
              }
            }

            current = current.parentElement;
            distance++;
          }

          return null;
        }

        // Helper function to get position among similar elements
        function getPositionAmongSimilar(element) {
          var selector = element.tagName.toLowerCase();

          // Add common identifying attributes
          if (element.type) selector += '[type="' + element.type + '"]';
          if (element.getAttribute('role')) selector += '[role="' + element.getAttribute('role') + '"]';

          try {
            var similar = document.querySelectorAll(selector);
            for (var i = 0; i < similar.length; i++) {
              if (similar[i] === element) {
                return {
                  index: i,
                  total: similar.length,
                  selector: selector
                };
              }
            }
          } catch (e) {
            console.log('[Recording] Error finding position:', e);
          }

          return null;
        }

        // Helper function to test selector uniqueness
        function testSelectorUniqueness(selector, targetElement) {
          try {
            var matches = document.querySelectorAll(selector);
            return matches.length === 1 && matches[0] === targetElement;
          } catch (e) {
            return false;
          }
        }

        // Generate a basic selector for an element
        function generateBasicSelector(element) {
          console.log('[SmartSelector] Generating basic selector for:', element.tagName, element);

          // Priority 1: ID
          if (element.id) {
            console.log('[SmartSelector] Found ID:', element.id);
            return '#' + element.id;
          }

          // Priority 2: data-testid
          if (element.getAttribute('data-testid')) {
            console.log('[SmartSelector] Found data-testid:', element.getAttribute('data-testid'));
            return '[data-testid="' + element.getAttribute('data-testid') + '"]';
          }

          // Priority 3: aria-label
          if (element.getAttribute('aria-label')) {
            console.log('[SmartSelector] Found aria-label:', element.getAttribute('aria-label'));
            return '[aria-label="' + element.getAttribute('aria-label') + '"]';
          }

          // Priority 4: name attribute
          if (element.name) {
            console.log('[SmartSelector] Found name:', element.name);
            return '[name="' + element.name + '"]';
          }

          // Priority 5: role + type combination
          var selector = element.tagName.toLowerCase();
          if (element.getAttribute('role')) {
            selector += '[role="' + element.getAttribute('role') + '"]';
          }
          if (element.type) {
            selector += '[type="' + element.type + '"]';
          }

          console.log('[SmartSelector] Generated basic selector:', selector);
          return selector;
        }

        // Generate a smart selector that ensures uniqueness
        function generateSmartSelector(element) {
          console.log('[SmartSelector] Starting smart selector generation for:', element);

          // Step 1: Generate basic selector
          var selector = generateBasicSelector(element);

          // Step 2: Test uniqueness
          var matches;
          try {
            matches = document.querySelectorAll(selector);
            console.log('[SmartSelector] Selector "' + selector + '" matches ' + matches.length + ' elements');
          } catch (e) {
            console.log('[SmartSelector] Invalid selector:', selector, 'Error:', e.message);
            return selector;
          }

          if (matches.length === 1) {
            console.log('[SmartSelector] ✓ Selector is already unique:', selector);
            return selector; // Already unique!
          }

          // Step 3: Refine if multiple matches
          if (matches.length > 1) {
            console.log('[SmartSelector] ⚠️ Selector matches multiple elements, trying refinement strategies...');

            // Strategy 1: Add parent context if parent has ID
            if (element.parentElement && element.parentElement.id) {
              var refined = '#' + element.parentElement.id + ' ' + selector;
              console.log('[SmartSelector] Strategy 1 - Trying parent ID selector:', refined);
              if (testSelectorUniqueness(refined, element)) {
                console.log('[SmartSelector] ✓ Success with parent ID:', refined);
                return refined;
              }
              console.log('[SmartSelector] ✗ Parent ID strategy failed');
            }

            // Strategy 2: Use nearby text with :nearest (if our custom selector is supported)
            var nearbyText = findSiblingLabelText(element) || findNearbyText(element);
            console.log('[SmartSelector] Strategy 2 - Found nearby text:', nearbyText);
            if (nearbyText) {
              var refined = selector + ':nearest("' + nearbyText.replace(/"/g, '\\"') + '")';
              // Note: This will be validated in the runner
              console.log('[SmartSelector] ✓ Using nearby text selector:', refined);
              return refined;
            }

            // Strategy 3: Add position
            var position = Array.from(matches).indexOf(element);
            console.log('[SmartSelector] Strategy 3 - Element position:', position, 'of', matches.length);
            if (position !== -1) {
              var refined = selector + ':nth-of-type(' + (position + 1) + ')';
              console.log('[SmartSelector] Trying position selector:', refined);
              if (testSelectorUniqueness(refined, element)) {
                console.log('[SmartSelector] ✓ Success with position:', refined);
                return refined;
              }
              console.log('[SmartSelector] ✗ Position strategy failed');
            }

            // Strategy 4: Combine with unique ancestor
            console.log('[SmartSelector] Strategy 4 - Looking for unique ancestor...');
            var ancestor = element.parentElement;
            var ancestorLevel = 1;
            while (ancestor && ancestorLevel <= 5) {
              var ancestorSelector = generateBasicSelector(ancestor);
              if (ancestorSelector !== ancestor.tagName.toLowerCase()) {
                var refined = ancestorSelector + ' ' + selector;
                console.log('[SmartSelector] Trying ancestor selector (level ' + ancestorLevel + '):', refined);
                if (testSelectorUniqueness(refined, element)) {
                  console.log('[SmartSelector] ✓ Success with ancestor:', refined);
                  return refined;
                }
              }
              ancestor = ancestor.parentElement;
              ancestorLevel++;
            }
          }

          console.log('[SmartSelector] ⚠️ Could not create unique selector, using basic:', selector);
          return selector;
        }

        function captureElementInfo(element) {
          var rect = element.getBoundingClientRect();
          var attributes = {};
          for (var i = 0; i < element.attributes.length; i++) {
            var attr = element.attributes[i];
            attributes[attr.name] = attr.value;
          }

          // Capture context information
          var context = {
            parent: null,
            siblingText: findSiblingLabelText(element),
            nearbyText: findNearbyText(element),
            positionAmongSimilar: getPositionAmongSimilar(element)
          };

          if (element.parentElement) {
            context.parent = {
              tagName: element.parentElement.tagName.toLowerCase(),
              id: element.parentElement.id || null,
              className: element.parentElement.className || null,
              text: element.parentElement.textContent ? element.parentElement.textContent.trim().substring(0, 50) : ''
            };
          }

          return {
            tagName: element.tagName.toLowerCase(),
            text: element.textContent ? element.textContent.trim().substring(0, 100) : '',
            attributes: attributes,
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
            context: context,
            selector: generateSmartSelector(element) // Generate smart selector
          };
        }

        // Helper for debouncing
        function debounce(func, wait) {
          var timeout;
          return function() {
            var context = this, args = arguments;
            clearTimeout(timeout);
            timeout = setTimeout(function() {
              func.apply(context, args);
            }, wait);
          };
        }

        // Remove any existing listeners
        if (window.__recordingHandlers) {
          Object.keys(window.__recordingHandlers).forEach(function(event) {
            if (event === 'beforeunload') {
              window.removeEventListener(event, window.__recordingHandlers[event], true);
            } else if (event === 'popstate' || event === 'hashchange') {
              window.removeEventListener(event, window.__recordingHandlers[event], true);
            } else {
              document.removeEventListener(event, window.__recordingHandlers[event], true);
            }
          });
        }

        // Restore original History API methods if they were overridden
        if (window.__originalPushState) {
          history.pushState = window.__originalPushState;
        }
        if (window.__originalReplaceState) {
          history.replaceState = window.__originalReplaceState;
        }

        window.__recordingHandlers = {};

        // Click events
        window.__recordingHandlers.click = function(e) {
          console.log('[Browser] Click detected on:', e.target);
          var target = e.target;
          if (target) {
            // Skip click events on input/textarea elements that will be typing
            // These will be handled by the input event handler
            if ((target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') &&
                target.type !== 'checkbox' &&
                target.type !== 'radio' &&
                target.type !== 'button' &&
                target.type !== 'submit') {
              console.log('[Browser] Skipping click on text input - will be handled by type event');
              return;
            }

            // Also skip clicks on contenteditable elements
            if (target.contentEditable === 'true' || target.getAttribute('contenteditable') === 'true') {
              console.log('[Browser] Skipping click on contenteditable element - will be handled by type event');
              return;
            }

            // Skip clicks on elements with textbox role (custom inputs)
            if (target.getAttribute('role') === 'textbox' || target.getAttribute('role') === 'combobox') {
              console.log('[Browser] Skipping click on textbox/combobox role element - will be handled by type event');
              return;
            }

            // Check parent elements for contenteditable (sometimes the click target is a child)
            var parent = target.parentElement;
            var depth = 0;
            while (parent && depth < 3) {
              if (parent.contentEditable === 'true' || parent.getAttribute('contenteditable') === 'true') {
                console.log('[Browser] Skipping click on child of contenteditable element');
                return;
              }
              parent = parent.parentElement;
              depth++;
            }

            // Check if this is a link click that will cause navigation
            var linkElement = target;
            while (linkElement && linkElement.tagName !== 'A') {
              linkElement = linkElement.parentElement;
            }

            if (linkElement && linkElement.href) {
              // This is a link click - record both the click and potential navigation
              var eventData = {
                type: 'click',
                target: captureElementInfo(target),
                data: { x: e.clientX, y: e.clientY }
              };
              console.log('[Browser] Sending click event:', eventData);
              window.__recordEvent(eventData);

              // If it's a link to a different page (not just hash change), record navigation
              var currentUrl = window.location.href.split('#')[0];
              var targetUrl = linkElement.href.split('#')[0];

              if (targetUrl !== currentUrl && (!linkElement.target || linkElement.target === '_self')) {
                // Delay slightly to ensure click is recorded first
                setTimeout(function() {
                  console.log('[Browser] Link click will navigate to:', linkElement.href);
                  window.__recordEvent({
                    type: 'navigate',
                    data: { url: linkElement.href }
                  });
                }, 50);
              }
            } else {
              // Regular click event
              var eventData = {
                type: 'click',
                target: captureElementInfo(target),
                data: { x: e.clientX, y: e.clientY }
              };
              console.log('[Browser] Sending click event:', eventData);
              window.__recordEvent(eventData);
            }
          }
        };

        // Track last typed element and time for Enter key correlation
        window.__lastTypedElement = null;
        window.__lastTypeTime = 0;

        // Create a wrapper for input handler to track typing immediately
        window.__recordingHandlers.inputWrapper = function(e) {
          var target = e.target;
          // Track typing immediately for Enter key detection
          if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
                       target.contentEditable === 'true' ||
                       target.getAttribute('contenteditable') === 'true' ||
                       target.getAttribute('role') === 'textbox')) {
            window.__lastTypedElement = target;
            window.__lastTypeTime = Date.now();
            console.log('[Browser] IMMEDIATE typing tracked:', {
              element: target.tagName,
              selector: target.id || target.className,
              time: window.__lastTypeTime,
              value: target.value || target.textContent
            });
          }
          // Call the debounced handler
          window.__recordingHandlers.input(e);
        };

        // Input events (for text fields) - debounced
        window.__recordingHandlers.input = debounce(function(e) {
          var target = e.target;
          if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
            console.log('[Browser] Input detected:', target.value);

            var eventData = {
              type: 'type',
              target: captureElementInfo(target),
              data: { value: target.value }
            };
            window.__recordEvent(eventData);
          } else if (target && (target.contentEditable === 'true' ||
                              target.getAttribute('contenteditable') === 'true' ||
                              target.getAttribute('role') === 'textbox')) {
            // Handle contenteditable and custom textbox elements
            console.log('[Browser] ContentEditable/textbox input detected:', target.textContent);

            var eventData = {
              type: 'type',
              target: captureElementInfo(target),
              data: { value: target.textContent || target.innerText || '' }
            };
            window.__recordEvent(eventData);
          }
        }, 500);

        // Change events (for selects)
        window.__recordingHandlers.change = function(e) {
          var target = e.target;
          if (target && target.tagName === 'SELECT') {
            console.log('[Browser] Select change detected:', target.value);
            var selectedOption = target.options[target.selectedIndex];
            var eventData = {
              type: 'select',
              target: captureElementInfo(target),
              data: {
                value: target.value,
                text: selectedOption ? selectedOption.text : ''
              }
            };
            window.__recordEvent(eventData);
          }
        };

        // Copy events
        window.__recordingHandlers.copy = function(e) {
          console.log('[Browser] Copy event detected');
          var selection = window.getSelection();
          var target = e.target;

          // If there's a selection, record as selection copy
          if (selection && selection.toString()) {
            var eventData = {
              type: 'copy',
              copyMethod: 'selection',
              data: {
                text: selection.toString(),
                selectionLength: selection.toString().length
              }
            };
            window.__recordEvent(eventData);
          } else if (target) {
            // Otherwise record as element copy
            var eventData = {
              type: 'copy',
              copyMethod: 'element',
              target: captureElementInfo(target),
              data: {}
            };
            window.__recordEvent(eventData);
          }
        };

        // Paste events
        window.__recordingHandlers.paste = function(e) {
          var target = e.target;
          if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.contentEditable === 'true')) {
            console.log('[Browser] Paste event detected on:', target);
            var eventData = {
              type: 'paste',
              target: captureElementInfo(target),
              data: {}
            };
            window.__recordEvent(eventData);
          }
        };

        // Keyboard shortcuts for copy/paste and Enter key detection
        window.__recordingHandlers.keydown = function(e) {
          var isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
          var modifier = isMac ? e.metaKey : e.ctrlKey;

          // Check for Enter key press
          if (e.key === 'Enter' && !modifier) {
            console.log('[Browser] Enter key detected', {
              target: e.target,
              targetTag: e.target.tagName,
              targetId: e.target.id,
              lastTypedElement: window.__lastTypedElement,
              lastTypeTime: window.__lastTypeTime,
              currentTime: Date.now()
            });

            // Check if this Enter press is related to recent typing
            var timeSinceLastType = Date.now() - window.__lastTypeTime;
            var isInTypedElement = window.__lastTypedElement &&
                                   (e.target === window.__lastTypedElement ||
                                    window.__lastTypedElement.contains(e.target));

            console.log('[Browser] Enter key check:', {
              timeSinceLastType: timeSinceLastType,
              isInTypedElement: isInTypedElement,
              willRecord: isInTypedElement && timeSinceLastType < 2000
            });

            // If Enter was pressed within 2 seconds of typing in the same element
            if (isInTypedElement && timeSinceLastType < 2000) {
              console.log('[Browser] RECORDING Enter pressed after typing in same element');
              var eventData = {
                type: 'keypress',
                target: captureElementInfo(window.__lastTypedElement),
                data: {
                  key: 'Enter',
                  afterTyping: true,
                  timeSinceType: timeSinceLastType
                }
              };
              console.log('[Browser] Enter event data:', eventData);
              window.__recordEvent(eventData);
            } else {
              console.log('[Browser] NOT RECORDING Enter - conditions not met');
            }
          }

          if (modifier) {
            if (e.key === 'c' || e.key === 'C') {
              // Copy shortcut detected - let the copy event handler deal with it
              console.log('[Browser] Copy shortcut detected (Ctrl/Cmd+C)');
            } else if (e.key === 'v' || e.key === 'V') {
              // Paste shortcut detected - let the paste event handler deal with it
              console.log('[Browser] Paste shortcut detected (Ctrl/Cmd+V)');
            } else if (e.key === 'a' || e.key === 'A') {
              // Select all detected
              console.log('[Browser] Select all detected (Ctrl/Cmd+A)');
              var eventData = {
                type: 'copy',
                copyMethod: 'all',
                data: {}
              };
              window.__recordEvent(eventData);
            }
          }
        };

        // Throttle helper for scroll events
        function throttle(func, wait) {
          var timeout;
          var lastCall = 0;
          return function() {
            var now = Date.now();
            var remaining = wait - (now - lastCall);
            var context = this, args = arguments;

            if (remaining <= 0) {
              clearTimeout(timeout);
              timeout = null;
              lastCall = now;
              func.apply(context, args);
            } else if (!timeout) {
              timeout = setTimeout(function() {
                lastCall = Date.now();
                timeout = null;
                func.apply(context, args);
              }, remaining);
            }
          };
        }

        // Scroll event handler - throttled to avoid spam
        window.__recordingHandlers.wheel = throttle(function(e) {
          console.log('[Browser] Scroll event detected');

          // Skip zoom gestures
          if (e.ctrlKey || e.metaKey) {
            console.log('[Browser] Skipping zoom gesture');
            return;
          }

          var target = e.target;
          var scrollElement = target;

          // Find the actual scrollable element
          while (scrollElement && scrollElement !== document.body) {
            var style = window.getComputedStyle(scrollElement);
            var overflow = style.overflow + style.overflowY + style.overflowX;
            if (overflow.includes('auto') || overflow.includes('scroll')) {
              break;
            }
            scrollElement = scrollElement.parentElement;
          }

          // Determine if we're scrolling the window or an element
          var isWindowScroll = !scrollElement || scrollElement === document.body ||
                               scrollElement === document.documentElement;

          var eventData = {
            type: 'scroll',
            data: {
              deltaX: e.deltaX,
              deltaY: e.deltaY,
              // Capture current scroll position
              scrollTop: isWindowScroll ? window.pageYOffset : scrollElement.scrollTop,
              scrollLeft: isWindowScroll ? window.pageXOffset : scrollElement.scrollLeft,
              // Capture scroll boundaries for smart detection
              scrollHeight: isWindowScroll ? document.documentElement.scrollHeight : scrollElement.scrollHeight,
              scrollWidth: isWindowScroll ? document.documentElement.scrollWidth : scrollElement.scrollWidth,
              clientHeight: isWindowScroll ? window.innerHeight : scrollElement.clientHeight,
              clientWidth: isWindowScroll ? window.innerWidth : scrollElement.clientWidth,
              isWindowScroll: isWindowScroll
            }
          };

          // Add target info if scrolling within an element
          if (!isWindowScroll && scrollElement) {
            eventData.target = captureElementInfo(scrollElement);
          }

          window.__recordEvent(eventData);
        }, 500); // Throttle to max 2 events per second (reduced from 4)

        // Navigation event handlers
        window.__recordingHandlers.beforeunload = function(e) {
          // Record navigation away from current page
          console.log('[Browser] Navigation detected (beforeunload)');
        };

        // Detect History API navigation
        window.__originalPushState = window.__originalPushState || history.pushState;
        window.__originalReplaceState = window.__originalReplaceState || history.replaceState;

        history.pushState = function() {
          window.__originalPushState.apply(history, arguments);
          var newUrl = arguments[2] ? new URL(arguments[2], window.location.href).href : window.location.href;
          console.log('[Browser] Navigation detected (pushState):', newUrl);
          // Small delay to let the URL update
          setTimeout(function() {
            window.__recordEvent({
              type: 'navigate',
              data: { url: window.location.href }
            });
          }, 10);
        };

        history.replaceState = function() {
          window.__originalReplaceState.apply(history, arguments);
          var newUrl = arguments[2] ? new URL(arguments[2], window.location.href).href : window.location.href;
          console.log('[Browser] Navigation detected (replaceState):', newUrl);
          // Small delay to let the URL update
          setTimeout(function() {
            window.__recordEvent({
              type: 'navigate',
              data: { url: window.location.href }
            });
          }, 10);
        };

        // Detect back/forward navigation
        window.__recordingHandlers.popstate = function(e) {
          console.log('[Browser] Navigation detected (popstate):', window.location.href);
          // Small delay to dedupe with framenavigated
          setTimeout(function() {
            window.__recordEvent({
              type: 'navigate',
              data: { url: window.location.href }
            });
          }, 100);
        };

        // Detect hash changes
        window.__recordingHandlers.hashchange = function(e) {
          console.log('[Browser] Navigation detected (hashchange):', window.location.href);
          window.__recordEvent({
            type: 'navigate',
            data: { url: window.location.href }
          });
        };

        // Attach all listeners
        Object.keys(window.__recordingHandlers).forEach(function(event) {
          // Skip the wrapper function
          if (event === 'inputWrapper') return;

          // Special handling for input event to use the wrapper
          if (event === 'input') {
            document.addEventListener(event, window.__recordingHandlers.inputWrapper, true);
          } else if (event === 'beforeunload') {
            window.addEventListener(event, window.__recordingHandlers[event], true);
          } else {
            document.addEventListener(event, window.__recordingHandlers[event], true);
          }
        });

        // Attach window-level listeners
        window.addEventListener('popstate', window.__recordingHandlers.popstate, true);
        window.addEventListener('hashchange', window.__recordingHandlers.hashchange, true);

        console.log('[Browser] Recording listeners attached');

        // rrweb recording is now handled by addInitScript
      `);
    } catch (err) {
      console.log('[Context] Failed to attach recording listeners:', err.message);
    }
  };

  // Smart wait function
  const smartWait = async (options = {}) => {
    // Skip smart wait if disabled globally or for this specific command
    if (!smartWaitState.enabled || options.skipSmartWait) {
      if (options.skipSmartWait) {
        log('debug', 'Smart wait skipped for single step execution');
      }
      return;
    }

    const {
      networkIdleTime = 500,
      maxWaitTime = 3000,
      checkInterval = 100
    } = options;

    const startTime = Date.now();

    log('debug', 'Smart wait started', {
      pendingRequests: smartWaitState.pendingRequests.size,
      options
    });

    while (Date.now() - startTime < maxWaitTime) {
      const now = Date.now();
      const networkIdle = smartWaitState.pendingRequests.size === 0 &&
                         (now - smartWaitState.lastNetworkActivity) > networkIdleTime;

      if (networkIdle) {
        // Network is quiet, we're good to go
        log('debug', 'Smart wait completed - network idle', {
          duration: now - startTime,
          pendingRequests: smartWaitState.pendingRequests.size
        });
        return;
      }

      await new Promise(resolve => setTimeout(resolve, checkInterval));
    }

    // Timeout reached, log but continue
    log('warn', 'Smart wait timeout', {
      pendingRequests: smartWaitState.pendingRequests.size,
      timeSinceLastActivity: Date.now() - smartWaitState.lastNetworkActivity,
      timeout: maxWaitTime
    });
  };

  const initialUrl = page.url();   // remember for RESET_SESSION

  // Set up persistent rrweb recording that survives navigations
  await page.evaluateOnNewDocument(() => {
    // Initialize master array in window that persists across navigations
    window.__rrwebMaster = window.__rrwebMaster || [];
  });

  log('info', '[RRWEB] Injecting rrweb script via evaluateOnNewDocument');

  // Inject rrweb script on every page load
  await page.evaluateOnNewDocument((rrwebSrc, rrwebDebug) => {
    window.RRWEB_DEBUG = rrwebDebug;
    if (window.RRWEB_DEBUG) {
      console.log('[RRWEB] evaluateOnNewDocument running, window location:', window.location.href);
    }
    if (window.__rrwebReady) {
      if (window.RRWEB_DEBUG) {
        console.log('[RRWEB] Already initialized, skipping');
      }
      return;   // guard against re-initialization
    }
    window.__rrwebReady = true;

    // Function to inject rrweb when DOM is ready
    const injectRrweb = () => {
      if (window.RRWEB_DEBUG) {
        console.log('[RRWEB] Attempting to inject rrweb script');
      }

      // Ensure document.head exists
      if (!document.head) {
        if (document.documentElement) {
          const head = document.createElement('head');
          document.documentElement.insertBefore(head, document.documentElement.firstChild);
          if (window.RRWEB_DEBUG) {
            console.log('[RRWEB] Created missing document.head');
          }
        } else {
          if (window.RRWEB_DEBUG) {
            console.log('[RRWEB] No documentElement yet, will retry');
          }
          return false; // Retry later
        }
      }

      const s = document.createElement('script');
      s.src = rrwebSrc;
      s.onload = () => {
        if (window.RRWEB_DEBUG) {
          console.log('[RRWEB] Script loaded successfully');
        }
        // Initialize rrweb recording
        const stopObservers = window.rrweb.record({
          emit: e => {
            // Store in persistent master array
            window.__rrwebMaster.push(e);
            if (window.RRWEB_DEBUG) {
              console.log('[RRWEB] Event emitted:', e.type, 'Total in master:', window.__rrwebMaster.length);
            }

            // Also batch for streaming to runner
            window.__rrwebBatch = window.__rrwebBatch || [];
            window.__rrwebBatch.push(e);

            // Stream batches when they get large enough OR on navigation events
            const shouldFlush = window.__rrwebBatch.length >= 50 ||
                              e.type === 1 || // DomContentLoaded
                              e.type === 2;   // Full snapshot

            if (shouldFlush && window.__keystoneRecordEvent) {
              if (window.RRWEB_DEBUG) {
                console.log('[RRWEB] Flushing batch with', window.__rrwebBatch.length, 'events to runner');
              }
              try {
                window.__keystoneRecordEvent({
                  type: 'rrweb_chunk',
                  data: [...window.__rrwebBatch]
                });
              } catch (err) {
                // Swallow errors from stale contexts
                if (window.RRWEB_DEBUG) {
                  console.error('[RRWEB] Failed to send batch (likely stale context):', err);
                }
              }
              window.__rrwebBatch = [];
            } else if (window.RRWEB_DEBUG && window.__rrwebBatch.length > 0 && window.__rrwebBatch.length < 50) {
              console.log('[RRWEB] Batch has', window.__rrwebBatch.length, 'events, waiting for 50 or navigation');
            }
          },
          maskAllInputs: false,
          recordCanvas: true,
          inlineStylesheet: true,
        });

        /* --- expose cleanup so the runner can call it before nav --- */
        window.__keystoneCleanup = () => {
          try { stopObservers?.(); } catch (_) {}
          delete window.__keystoneCleanup;
        };
        if (window.RRWEB_DEBUG) {
          console.log('[RRWEB] Recording initialized with persistent storage', {
            maskAllInputs: false,
            recordCanvas: true,
            inlineStylesheet: true
          });
        }
      };
      s.onerror = () => {
        console.error('[RRWEB] Failed to load rrweb script from CDN');
      };

      // Safe append - use documentElement if head is still null
      try {
        (document.head || document.documentElement).appendChild(s);
        if (window.RRWEB_DEBUG) {
          console.log('[RRWEB] Script tag appended successfully');
        }
        return true;
      } catch (err) {
        console.error('[RRWEB] Failed to append script:', err);
        return false;
      }
    };

    // Try to inject immediately
    if (!injectRrweb()) {
      // If it fails, wait for DOM to be ready
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', injectRrweb);
        if (window.RRWEB_DEBUG) {
          console.log('[RRWEB] Waiting for DOMContentLoaded to inject script');
        }
      } else {
        // Try on next tick
        setTimeout(injectRrweb, 0);
        if (window.RRWEB_DEBUG) {
          console.log('[RRWEB] Scheduling injection for next tick');
        }
      }
    }
  }, RRWEB_SRC, RRWEB_DEBUG);

  // Attach listeners on page load if not blank
  if (page.url() !== 'about:blank') {
    attachRecordingListeners().catch(console.error);
  }

  // Re-attach on navigation and record navigate events
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      // --- NEW: stop rrweb observers in the *old* document ---
      page.evaluate(() => {
        try { window.__keystoneCleanup?.(); } catch (_) {}
      }).catch(() => {/* context might already be gone – ignore */});

      console.log('[Context] Frame navigated to:', frame.url());
      console.log('[Context] Recording state:', isRecording, 'ctx.isRecording:', ctx.isRecording);

      // CRITICAL: Flush any remaining rrweb events before navigation completes
      if (isRecording) {
        page.evaluate(() => {
          if (window.__rrwebBatch && window.__rrwebBatch.length > 0 && window.__keystoneRecordEvent) {
            console.log('[RRWEB] Navigation detected, flushing', window.__rrwebBatch.length, 'events');
            window.__keystoneRecordEvent({
              type: 'rrweb_chunk',
              data: [...window.__rrwebBatch]
            });
            window.__rrwebBatch = [];
          }
        }).catch(err => console.log('[Context] Failed to flush rrweb batch on navigation:', err.message));

        recordEvent({
          timestamp: Date.now(),
          type: 'navigate',
          data: { url: frame.url() }
        });
        console.log('[Context] Recorded navigation event for:', frame.url());
      }
      attachRecordingListeners().catch(console.error);
    }
  });

  // Initialize variables with system variables
  const systemVariables = {
    BASE_URL: process.env.BASE_URL || '',
    CURRENT_URL: page.url(),
    ENV_NAME: process.env.ENV_NAME || 'development'
  };

  const variables = { ...systemVariables };
  const variableMetadata = {};

  // Add system variable metadata
  Object.keys(systemVariables).forEach(name => {
    variableMetadata[name] = {
      type: typeof systemVariables[name],
      source: 'system',
      timestamp: Date.now(),
      reserved: true
    };
  });

  // Initialize organization variables from environment
  Object.keys(process.env).forEach(key => {
    if (key.startsWith('ORG_')) {
      const varName = key.substring(4); // Remove ORG_ prefix
      variables[varName] = process.env[key];
      variableMetadata[varName] = {
        type: typeof process.env[key],
        source: 'organization',
        timestamp: Date.now(),
        reserved: true // Organization variables are also reserved
      };
      console.log(`[Context] Initialized organization variable: ${varName}`);
    }
  });

  // Initialize scenario variables from environment
  Object.keys(process.env).forEach(key => {
    if (key.startsWith('SCENARIO_')) {
      const varName = key.substring(9); // Remove SCENARIO_ prefix
      variables[varName] = process.env[key];

      // Try to detect the actual type of the value
      let varType = 'string';
      const value = process.env[key];
      if (value === 'true' || value === 'false') {
        varType = 'boolean';
      } else if (!isNaN(value) && value !== '') {
        varType = 'number';
      }

      variableMetadata[varName] = {
        type: varType,
        source: 'scenario',
        timestamp: Date.now(),
        reserved: true // Scenario variables are reserved during test execution
      };
      console.log(`[Context] Initialized scenario variable: ${varName} = ${value} (type: ${varType})`);
    }
  });

  // Initialize suite variables from environment
  const suiteRunId = process.env.SUITE_RUN_ID || null;
  Object.keys(process.env).forEach(key => {
    if (key.startsWith('SUITE_')) {
      const varName = key.substring(6); // Remove SUITE_ prefix
      if (varName !== 'RUN_ID') { // Skip SUITE_RUN_ID itself
        variables[varName] = process.env[key];
        variableMetadata[varName] = {
          type: typeof process.env[key],
          source: 'suite',
          timestamp: Date.now(),
          reserved: false // Suite variables can be updated
        };
        console.log(`[Context] Initialized suite variable: ${varName}`);
      }
    }
  });

  // Variable management methods
  const setVariable = (name, value, source = 'user') => {
    const reservedNames = ['BASE_URL', 'CURRENT_URL', 'ENV_NAME'];

    // Check if it's a reserved system variable
    if (reservedNames.includes(name) && source !== 'system') {
      throw new Error(`Variable '${name}' is reserved and cannot be overridden`);
    }

    // Check if it's an organization variable (which are also reserved)
    // if (variableMetadata[name]?.source === 'organization' && source !== 'organization') {
    //   throw new Error(`Variable '${name}' is an organization variable and cannot be overridden`);
    // }

    // Check if it's a scenario variable (which are also reserved during test execution)
    if (variableMetadata[name]?.source === 'scenario' && source !== 'scenario') {
      throw new Error(`Variable '${name}' is a scenario variable and cannot be overridden during test execution`);
    }

    // Log variable updates from specific steps with more detail
    const stepSources = {
      'store_step': 'STORE',
      'email_create_inbox_step': 'EMAIL_CREATE_INBOX',
      'wait_for_email_step': 'WAIT_FOR_EMAIL',
      'email_extract_step': 'EMAIL_EXTRACT'
    };

    if (stepSources[source]) {
      const stepType = stepSources[source];
      console.log(`\n[VARIABLE UPDATE] ========== ${stepType} STEP ==========`);
      console.log(`[VARIABLE UPDATE] Variable Name: ${name}`);

      // Special handling for email data objects
      if (source === 'wait_for_email_step' && typeof value === 'object' && value.subject) {
        console.log(`[VARIABLE UPDATE] Variable Value: Email from ${value.from} - "${value.subject}"`);
        console.log(`[VARIABLE UPDATE] Email Fields: id, subject, from, to, text, html, headers, received_at`);
      } else {
        console.log(`[VARIABLE UPDATE] Variable Value: ${String(value).substring(0, 100)}${String(value).length > 100 ? '...' : ''}`);
      }

      console.log(`[VARIABLE UPDATE] Type: ${typeof value}`);
      console.log(`[VARIABLE UPDATE] Step Type: ${stepType}`);

      if (suiteRunId) {
        console.log(`[VARIABLE UPDATE] Suite Run ID: ${suiteRunId}`);
        console.log(`[VARIABLE UPDATE] ✅ This variable will be available to all subsequent tests in this suite`);
      }
      console.log(`[VARIABLE UPDATE] ====================================\n`);
    }

    variables[name] = value;
    variableMetadata[name] = {
      type: typeof value,
      source,
      timestamp: Date.now(),
      reserved: reservedNames.includes(name) || source === 'organization'
    };

    // Emit WebSocket event for UI updates
    if (wsSend) {
      try {
        wsSend(JSON.stringify({
          event: 'variable_update',
          data: {
            name,
            value,
            type: typeof value,
            source,
            timestamp: Date.now()
          }
        }));
      } catch (err) {
        log('warn', 'Failed to emit variable update event', err.message);
      }
    }

    // If in suite context and not a suite variable being loaded, store for other tests
    if (suiteRunId && source !== 'suite') {
      if (wsSend) {
        try {
          wsSend(JSON.stringify({
            event: 'suite_variable_store',
            data: {
              suite_run_id: suiteRunId,
              name,
              value: String(value) // Redis stores strings
            }
          }));
          console.log(`[Context] ✅ Emitted suite variable store event:`);
          console.log(`[Context]   Variable: ${name} = "${String(value).substring(0, 50)}${String(value).length > 50 ? '...' : ''}"`);
          console.log(`[Context]   Suite ID: ${suiteRunId}`);
          console.log(`[Context]   Source: ${source}`);
          console.log(`[Context]   This variable will be available to all subsequent tests in this suite`);
        } catch (err) {
          log('warn', 'Failed to emit suite variable store event', err.message);
        }
      } else {
        console.log(`[Context] ⚠️ Cannot store suite variable ${name} - no WebSocket connection`);
      }
    }
  };

  const getVariable = (name) => {
    return variables[name];
  };

  const getAllVariables = () => {
    return { ...variables };
  };

  const getVariableMetadata = (name) => {
    return variableMetadata[name];
  };

  const generateRandomString = (length = 10) => {
    const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    return Array.from({length}, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  };

  const interpolateString = (str) => {
    if (typeof str !== 'string') return str;

    // Debug logging
    if (str.includes('{{')) {
      log('debug', `Interpolating string: "${str}"`);
      log('debug', `Available variables: ${Object.keys(variables).join(', ')}`);
    }

    // First pass: Handle RANDOM_STRING function
    let result = str.replace(/\{\{RANDOM_STRING\((\d+)\)\}\}/g, (match, length) => {
      const len = parseInt(length, 10);
      if (isNaN(len) || len <= 0 || len > 100) {
        log('warning', `Invalid length for RANDOM_STRING: ${length}. Using default 10.`);
        return generateRandomString(10);
      }
      const value = generateRandomString(len);
      log('debug', `Generated {{RANDOM_STRING(${len})}} → "${value}"`);
      return value;
    });

    // Handle RANDOM_STRING without parameters
    result = result.replace(/\{\{RANDOM_STRING\(\)\}\}/g, (match) => {
      const value = generateRandomString(10);
      log('debug', `Generated {{RANDOM_STRING()}} → "${value}"`);
      return value;
    });

    // Second pass: Support {{VAR_NAME}} format (standard) - including numbers
    result = result.replace(/\{\{([A-Z_0-9]+)\}\}/g, (match, varName) => {
      if (variables.hasOwnProperty(varName)) {
        const value = String(variables[varName]);
        log('debug', `Replaced {{${varName}}} with "${value}"`);
        return value;
      }
      // Log warning but don't throw error to avoid breaking tests
      log('warning', `Variable '${varName}' not found. Available variables: ${Object.keys(variables).join(', ')}`);
      return match; // Return unchanged if variable not found
    });

    if (str !== result) {
      log('debug', `Interpolation result: "${result}"`);
    }

    return result;
  };

  // Update CURRENT_URL when page navigates
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      setVariable('CURRENT_URL', frame.url(), 'system');
    }
  });

  // Send initial variables to frontend
  const sendInitialVariables = () => {
    console.log('[Context] Sending initial variables to frontend');
    console.log('[Context] Total variables:', Object.keys(variables).length);
    console.log('[Context] Variable names:', Object.keys(variables));

    if (wsSend) {
      Object.keys(variables).forEach(name => {
        const metadata = variableMetadata[name];
        try {
          const varData = {
            event: 'variable_update',
            data: {
              name,
              value: variables[name],
              type: metadata?.type || typeof variables[name],
              source: metadata?.source || 'user',
              timestamp: metadata?.timestamp || Date.now(),
              reserved: metadata?.reserved || false
            }
          };
          console.log(`[Context] Sending variable ${name} with source ${varData.data.source}`);
          wsSend(JSON.stringify(varData));
        } catch (err) {
          log('warn', `Failed to send initial variable ${name}:`, err.message);
        }
      });
    } else {
      console.log('[Context] wsSend not available yet, variables not sent');
    }
  };

  // Send initial variables with retry mechanism to ensure WebSocket is ready
  let variablesSent = false;
  const attemptSendVariables = (attemptNum = 1) => {
    if (variablesSent) return;

    console.log(`[Context] Attempting to send variables (attempt ${attemptNum})`);

    if (wsSend) {
      sendInitialVariables();
      variablesSent = true;
    } else if (attemptNum < 10) {
      // Retry up to 10 times with exponential backoff
      const delay = Math.min(100 * Math.pow(1.5, attemptNum - 1), 2000);
      console.log(`[Context] wsSend not ready, retrying in ${delay}ms`);
      setTimeout(() => attemptSendVariables(attemptNum + 1), delay);
    } else {
      console.error('[Context] Failed to send variables after 10 attempts');
    }
  };

  // Start attempting after initial delay
  setTimeout(attemptSendVariables, 100);

  return {
    browser,
    page,
    cdp,
    log,
    vars: variables, // Legacy compatibility
    variables, // New enhanced variables object
    variableMetadata,
    setVariable,
    getVariable,
    getAllVariables,
    getVariableMetadata,
    interpolateString,
    initialUrl,
    baseUrl: process.env.BASE_URL || '',  // Add base URL from environment
    organizationId: process.env.ORGANIZATION_ID || process.env.ORG_ID || null,  // Add organization ID from environment
    suite_run_id: suiteRunId,  // Add suite run ID for suite variable storage
    frameCapture,
    wsSend,
    smartWait,  // Add smart wait to context

    // Enhanced error handling
    createErrorResponse,
    createFailureResponse,
    captureErrorScreenshot,

    // Recording state and functions
    get isRecording() { return isRecording; },
    set isRecording(val) {
      console.log('[Context] Setting isRecording to:', val);
      isRecording = val;
    },
    recordedEvents,
    recordEvent,
    attachRecordingListeners,

    // Stream AI substeps to frontend
    async streamSubstep(substep) {
      const stepId = substep.stepId || 'unknown';
      log('info', `Streaming AI substep for step ${stepId}: ${substep.content}`);

      // Send substep via WebSocket
      wsSend(JSON.stringify({
        type: 'ai_substep',
        stepId: stepId,
        substep: substep,
        timestamp: new Date().toISOString()
      }));
    },

    // Browser configuration update method for warm pool reuse
    async updateBrowserConfig(config) {
      if (!config) return;

      // Update User-Agent
      if (config.userAgent) {
        await page.setUserAgent(config.userAgent);
        process.env.CUSTOM_USER_AGENT = config.userAgent;
        log('info', `Updated User-Agent: ${config.userAgent}`);
      }

      // Update HTTP headers
      if (config.httpHeaders) {
        // First interpolate any variables in the headers
        const interpolatedHeaders = {};
        for (const [key, value] of Object.entries(config.httpHeaders)) {
          interpolatedHeaders[key] = interpolateString(value);
        }

        await page.setExtraHTTPHeaders(interpolatedHeaders);
        process.env.CUSTOM_HTTP_HEADERS = JSON.stringify(config.httpHeaders);
        log('info', `Updated ${Object.keys(interpolatedHeaders).length} HTTP headers`);
      }

      // Note: Chrome flags can't be updated after browser launch,
      // they must be set at startup via start.sh
    },

    /* ------------------------------------------------- *
     * Lightweight backend helper – used by AI_ASSERTION
     * ------------------------------------------------- */
    backend: {
      /**
       * Generic request method for backend API calls.
       * Used by various handlers for making authenticated requests.
       */
      async request({ method = 'GET', path, body, headers = {} }) {
        const base = process.env.BACKEND_URL == 'http://localhost:8000' ? 'http://host.docker.internal:8000' : process.env.BACKEND_URL;
        const apiKey = process.env.RUNNER_API_KEY;

        // Build full URL
        const url = `${base}${path}`;

        // Build headers
        const requestHeaders = {
          'accept': 'application/json',
          ...headers
        };

        // Add content-type for JSON body
        if (body && typeof body === 'object') {
          requestHeaders['content-type'] = 'application/json';
        }

        // Add API key authentication if available
        if (apiKey) {
          requestHeaders['X-Runner-API-Key'] = apiKey;
        } else {
          log('warn', 'No RUNNER_API_KEY configured - making unauthenticated request');
        }

        // Build request options
        const options = {
          method,
          headers: requestHeaders
        };

        // Add body if provided
        if (body) {
          options.body = typeof body === 'object' ? JSON.stringify(body) : body;
        }
        console.log(`SENDING REQUEST PIZZA ${path}`)
        console.log(url)
        console.log(JSON.stringify(options))

        // Make request
        const res = await fetch(url, options);

        // Log request details
        log('debug', `Backend request: ${method} ${path}`, {
          status: res.status,
          hasApiKey: !!apiKey
        });

        if (!res.ok) {
          const text = await res.text();
          const errorMsg = `Backend request failed: ${method} ${path} - HTTP ${res.status}: ${text}`;
          log('error', errorMsg, {
            status: res.status,
            statusText: res.statusText,
            responseText: text.substring(0, 500)
          });
          throw new Error(errorMsg);
        }

        // Parse JSON response
        const result = await res.json();
        return result;
      },

      /**
       * Simple POST call method for backwards compatibility.
       * Used by AI_NL handler.
       */
      async call(path, body) {
        return this.request({
          method: 'POST',
          path,
          body
        });
      },

      /**
       * Enhanced AI assertion call supporting multimodal validation.
       * Throws on non-2xx so caller can mark the step "error".
       */
      async aiAssert({ html, screenshot, assertion, viewport, highlightSelector }) {
        const base = process.env.BACKEND_URL == 'http://localhost:8000' ? 'http://host.docker.internal:8000' : process.env.BACKEND_URL;

        const apiKey = process.env.RUNNER_API_KEY;

        // Prepare request body
        const requestBody = {
          html,
          assertion,
          viewport: viewport || undefined,
          highlightSelector: highlightSelector || undefined
        };

        // Only include screenshot if provided (for multimodal)
        if (screenshot) {
          requestBody.screenshot = screenshot;
        }

        // Build headers
        const headers = {
          'content-type': 'application/json',
          'accept': 'application/json'
        };

        // Add API key authentication if available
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

      /**
       * Enhanced AI extraction call for variable storage.
       * Extracts data from page content using natural language prompts.
       */
      async aiExtract({ html, screenshot, prompt, url }) {
        const base = process.env.BACKEND_URL == 'http://localhost:8000' ? 'http://host.docker.internal:8000' : process.env.BACKEND_URL;

        const apiKey = process.env.RUNNER_API_KEY;

        // Prepare request body
        const requestBody = {
          html,
          prompt,
          url: url || undefined
        };

        // Only include screenshot if provided (for multimodal)
        if (screenshot) {
          requestBody.screenshot = screenshot;
        }

        // Build headers
        const headers = {
          'content-type': 'application/json',
          'accept': 'application/json'
        };

        // Add API key authentication if available
        if (apiKey) {
          headers['X-Runner-API-Key'] = apiKey;
        } else {
          log('warn', 'No RUNNER_API_KEY configured - making unauthenticated request');
        }

        const res = await fetch(`${base}/api/v1/ai/extract`, {
          method: 'POST',
          headers,
          body: JSON.stringify(requestBody)
        });

        if (!res.ok) {
          const text = await res.text();
          const errorMsg = `aiExtract HTTP ${res.status}: ${text}`;
          log('error', 'AI extraction API call failed', {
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

    /* ------------------------------------------------- *
     * Email testing helper - used for email verification
     * ------------------------------------------------- */
    email: {
      /**
       * Fetch the latest email from a test inbox.
       * Used in test steps to verify emails were sent and received.
       */
      async fetchLatest({ inbox, timeout = 10000, filter }) {
        const base = process.env.BACKEND_URL == 'http://localhost:8000' ? 'http://host.docker.internal:8000' : process.env.BACKEND_URL;

        const apiKey = process.env.RUNNER_API_KEY;
        const orgId = this.organizationId;

        // Build headers
        const headers = {
          'content-type': 'application/json',
          'accept': 'application/json'
        };

        // Add API key authentication if available
        if (apiKey) {
          headers['X-Runner-API-Key'] = apiKey;
        } else {
          log('warn', 'No RUNNER_API_KEY configured for email fetch - making unauthenticated request');
        }

        // Build URL with optional org_id parameter
        let url = `${base}/api/v1/test-emails/${inbox}/latest`;
        if (orgId) {
          url += `?org_id=${orgId}`;
        }

        // Retry logic for email polling
        const startTime = Date.now();
        const pollInterval = 1000; // Poll every 1 second

        while (Date.now() - startTime < timeout) {
          try {
            const res = await fetch(url, {
              method: 'GET',
              headers
            });

            if (res.ok) {
              const email = await res.json();

              // Apply filter if provided
              if (filter && !filter(email)) {
                log('debug', `Email found but filtered out`, {
                  inbox: inbox,
                  subject: email.subject,
                  from: email.from_address
                });
                // Continue polling for a matching email
                await new Promise(resolve => setTimeout(resolve, pollInterval));
                continue;
              }

              log('info', `Email found in inbox ${inbox}`, {
                subject: email.subject,
                from: email.from_address,
                receivedAt: email.received_at
              });
              return email;
            } else if (res.status === 404) {
              // No email found yet, continue polling
              log('debug', `No email found in inbox ${inbox}, polling...`);
            } else {
              const text = await res.text();
              log('error', `Email fetch error: HTTP ${res.status}: ${text}`);
              throw new Error(`Email fetch failed: HTTP ${res.status}: ${text}`);
            }
          } catch (error) {
            log('error', `Error fetching email from inbox ${inbox}`, { error: error.message });
            throw error;
          }

          // Wait before next poll
          await new Promise(resolve => setTimeout(resolve, pollInterval));
        }

        throw new Error(`No email received in inbox '${inbox}' within ${timeout}ms timeout`);
      },

      /**
       * Fetch all emails from a test inbox.
       */
      async fetchAll({ inbox, limit = 10, afterDate }) {
        const base = process.env.BACKEND_URL == 'http://localhost:8000' ? 'http://host.docker.internal:8000' : process.env.BACKEND_URL;

        const apiKey = process.env.RUNNER_API_KEY;
        const orgId = this.organizationId;

        // Build query parameters
        const params = new URLSearchParams({ limit: limit.toString() });
        if (afterDate) {
          params.set('after_date', afterDate.toISOString());
        }
        if (orgId) {
          params.set('org_id', orgId);
        }

        // Build headers
        const headers = {
          'content-type': 'application/json',
          'accept': 'application/json'
        };

        // Add API key authentication if available
        if (apiKey) {
          headers['X-Runner-API-Key'] = apiKey;
        } else {
          log('warn', 'No RUNNER_API_KEY configured for email fetch - making unauthenticated request');
        }

        const res = await fetch(`${base}/api/v1/test-emails/${inbox}/messages?${params}`, {
          method: 'GET',
          headers
        });

        if (!res.ok) {
          const text = await res.text();
          const errorMsg = `Email fetch HTTP ${res.status}: ${text}`;
          log('error', 'Email fetch API call failed', {
            status: res.status,
            statusText: res.statusText,
            responseText: text.substring(0, 500),
            hasApiKey: !!apiKey
          });
          throw new Error(errorMsg);
        }

        const emails = await res.json();
        log('info', `Fetched ${emails.length} emails from inbox ${inbox}`);
        return emails;
      }
    },

    // Recording functionality
    recording: {
      screenshots: screenshotsMap,
      timings: stepTimings,
      screenshotInProgress: false, // Add mutex

      async captureScreenshot(stepId, timing = 'after') {
        // Prevent concurrent screenshots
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
          screenshotsMap.get(stepId)[timing] = screenshot;

          return screenshot;
        } catch (err) {
          log('error', `Failed to capture screenshot: ${err.message}`);
          return null;
        } finally {
          this.screenshotInProgress = false;
        }
      },


      recordStepStart(stepId) {
        const timestamp = Date.now();
        stepTimings.set(stepId, { start: timestamp });
        frameCapture.setCurrentStep(stepId); // NEW: track current step for frames

        // Emit rrweb custom event for step start
        page.evaluate((stepId) => {
          if (window.rrweb?.addCustomEvent) {
            window.rrweb.addCustomEvent('keystone-step', {
              phase: 'start',
              id: stepId
            });
            console.log('[RRWEB] addCustomEvent keystone-step', { phase: 'start', id: stepId });
          }
        }, stepId).catch(err => {
          log('error', `[RRWEB] Failed to add step start event: ${err.message}`);
        });

        // Still keep local markers for backward compatibility
        rrwebStepMarkers.push({
          type: 'step_start',
          timestamp,
          data: { stepId }
        });
      },

      recordStepEnd(stepId, status) {
        const timestamp = Date.now();
        const timing = stepTimings.get(stepId);
        if (timing) {
          timing.end = timestamp;
          timing.duration = timing.end - timing.start;
          timing.status = status;
        }
        frameCapture.setCurrentStep(null); // NEW: clear current step

        // Emit rrweb custom event for step end
        page.evaluate((stepId, status) => {
          if (window.rrweb?.addCustomEvent) {
            window.rrweb.addCustomEvent('keystone-step', {
              phase: 'end',
              id: stepId,
              status: status
            });
            console.log('[RRWEB] addCustomEvent keystone-step', { phase: 'end', id: stepId, status: status });
          }
        }, stepId, status).catch(err => {
          log('error', `[RRWEB] Failed to add step end event: ${err.message}`);
        });

        // Still keep local markers for backward compatibility
        rrwebStepMarkers.push({
          type: 'step_end',
          timestamp,
          data: { stepId, status }
        });
      }
    },

    // Enhanced artefact collections
    artefacts: {
      logs: logsArr,
      network: netArr,
      screenshots: screenshotsMap,
      timings: stepTimings,
      frames: frameCapture.frames, // NEW: expose frames

      getLogsNdjson: () => logsArr.map(JSON.stringify).join('\n'),
      getNetworkNdjson: () => netArr.map(JSON.stringify).join('\n'),
      getFrameManifest: () => frameCapture.getFrameManifest(), // NEW: frame manifest

      // rrweb data accessors
      getRrwebEvents: async () => {
        console.log('[Context] getRrwebEvents called');
        console.log('[Context] Local rrwebEvents array has:', rrwebEvents.length, 'events');

        // First, flush any pending events from the current page
        try {
          const pendingBatch = await page.evaluate(() => {
            if (window.__rrwebBatch && window.__rrwebBatch.length > 0) {
              console.log('[RRWEB] Flushing final batch of', window.__rrwebBatch.length, 'events');
              const batch = [...window.__rrwebBatch];
              window.__rrwebBatch = [];
              return batch;
            }
            return [];
          });

          if (pendingBatch.length > 0) {
            rrwebEvents.push(...pendingBatch);
            console.log('[Context] Flushed', pendingBatch.length, 'pending events from batch');
          }
        } catch (err) {
          console.log('[Context] Failed to flush pending batch:', err.message);
        }

        // Then get any events still in the master array (shouldn't be many if batching worked)
        try {
          // Get all events from the persistent master array
          const masterEvents = await page.evaluate(() => window.__rrwebMaster ?? []);
          console.log('[Context] Retrieved', masterEvents.length, 'events from __rrwebMaster');

          if (masterEvents.length > 0) {
            console.log('[Context] First master event:', masterEvents[0]);
            console.log('[Context] Master event types:', masterEvents.map(e => e.type).slice(0, 10).join(','));

            // Add master events to our collection (don't replace!)
            const masterEventIds = new Set(masterEvents.map(e => `${e.timestamp}-${e.type}`));
            const existingEventIds = new Set(rrwebEvents.map(e => `${e.timestamp}-${e.type}`));

            let newEventsCount = 0;
            for (const event of masterEvents) {
              const eventId = `${event.timestamp}-${event.type}`;
              if (!existingEventIds.has(eventId)) {
                rrwebEvents.push(event);
                newEventsCount++;
              }
            }

            console.log('[Context] Added', newEventsCount, 'new events from master array');
          } else {
            console.log('[Context] WARNING: __rrwebMaster is empty!');
          }
        } catch (err) {
          console.log('[Context] Failed to get master events:', err.message);
        }

        // Deduplicate and sort
        const seen = new Set();
        const uniqueEvents = [];

        for (const event of rrwebEvents) {
          // Improve deduplication key to handle events with same timestamp and type
          const dataTag = event.data?.tag || '';
          const dataId = event.data?.id || '';
          const dataText = event.data?.text || '';
          const key = `${event.timestamp}-${event.type}-${dataTag}-${dataId}-${dataText}`;
          if (!seen.has(key)) {
            seen.add(key);
            uniqueEvents.push(event);
          }
        }

        console.log('[RRWEB] Final collection:', {
          totalEvents: rrwebEvents.length,
          uniqueEvents: uniqueEvents.length,
          duplicatesRemoved: rrwebEvents.length - uniqueEvents.length,
          eventTypes: uniqueEvents.reduce((acc, e) => {
            acc[e.type] = (acc[e.type] || 0) + 1;
            return acc;
          }, {})
        });

        return uniqueEvents.sort((a, b) => a.timestamp - b.timestamp);
      },

      getRrwebNdjson: async function() {
        const events = await this.getRrwebEvents();   // ensure flushed
        return events.map(JSON.stringify).join('\n');
      },

      getRrwebStepMarkers: () => rrwebStepMarkers,

      // NEW: Create timeline sync data
      getTimelineData() {
        const entries = [];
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

        // Sort by timestamp
        entries.sort((a, b) => a.timestamp - b.timestamp);

        return entries;
      },

      // Generate HAR file format
      getHarData() {
        const entries = [];
        const requestMap = new Map();

        // Process network events into HAR entries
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
            entry.time = new Date(event.ts) - new Date(entry.startedDateTime);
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
            // Ensure request headers are preserved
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

      // Get all screenshots as a plain object
      getScreenshots() {
        return Object.fromEntries(screenshotsMap);
      },

      // Generate manifest for S3
      getManifest(runId) {
        return {
          runId,
          version: "1.0",
          recordedAt: new Date().toISOString(),
          stepsCount: screenshotsMap.size,
          hasLogs: logsArr.length > 0,
          hasNetwork: netArr.length > 0,
          hasScreenshots: screenshotsMap.size > 0,
          hasFrames: frameCapture.frames.length > 0, // NEW
          frameCount: frameCapture.frames.length, // NEW
          hasRrweb: rrwebEvents.length > 0,
          rrwebEventCount: rrwebEvents.length
        };
      }

    },

    // Job-specific rrweb recording management
    rrwebJobs: {},

    async injectRrwebScript() {
      // Check if already injected
      const isInjected = await page.evaluate(() => !!window.rrweb);
      if (isInjected) {
        console.log('[Context] rrweb already injected');
        return;
      }

      console.log('[Context] Injecting rrweb script');
      // Re-inject the rrweb script using the same approach as initial load
      await page.evaluate((rrwebSrc, rrwebDebug) => {
        window.RRWEB_DEBUG = rrwebDebug;
        const s = document.createElement('script');
        s.src = rrwebSrc;
        s.onload = () => {
          console.log('[RRWEB] Script loaded for AI recording');
          // Initialize recording to ensure __rrwebMaster is populated
          if (!window.__rrwebStop) {
            window.__rrwebStop = window.rrweb.record({
              emit: e => {
                window.__rrwebMaster = window.__rrwebMaster || [];
                window.__rrwebMaster.push(e);
              },
              maskAllInputs: false,
              recordCanvas: true,
              inlineStylesheet: true
            });
          }
        };
        s.onerror = () => console.error('[RRWEB] Failed to load rrweb script');
        (document.head || document.documentElement || document).appendChild(s);
      }, RRWEB_SRC, RRWEB_DEBUG);
    },

    async uploadRrwebRecording(jobId, events) {
      if (!events || events.length === 0) {
        throw new Error('No events to upload');
      }

      // Convert to NDJSON format
      const ndjson = events
        .map(event => JSON.stringify(event))
        .join('\n');

      // Gzip the data
      const { gzipSync } = require('zlib');
      const gzipped = gzipSync(Buffer.from(ndjson, 'utf8'));

      // Upload to S3 with job-specific path
      const key = `ai-recordings/${jobId}/rrweb.ndjson.gz`;

      // Import S3 client utilities
      const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');

      // Create S3 client
      const s3Client = new S3Client({
        region: process.env.AWS_REGION || 'us-east-1',
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
          sessionToken: process.env.AWS_SESSION_TOKEN
        }
      });

      const bucketName = process.env.S3_BUCKET || 'keystone-runs-dev-west1';

      await s3Client.send(new PutObjectCommand({
        Bucket: bucketName,
        Key: key,
        Body: gzipped,
        ContentType: 'application/x-ndjson',
        ContentEncoding: 'gzip',
        Metadata: {
          'job-id': jobId,
          'event-count': String(events.length),
          'recording-type': 'ai-generation'
        }
      }));

      return {
        url: `s3://${bucketName}/${key}`,
        key,
        eventCount: events.length
      };
    }
  };
}

export { buildContext as createContext };
