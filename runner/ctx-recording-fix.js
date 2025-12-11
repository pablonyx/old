// This is the fixed recording implementation for ctx.js
// Replace the recording-related code in ctx.js with this

  // Recording state
  let isRecording = false;
  const recordedEvents = [];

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

  // Create the context object first
  const ctx = {
    browser,
    page,
    cdp,
    log,
    vars: {},
    initialUrl,
    baseUrl: process.env.BASE_URL || '',
    frameCapture,
    wsSend,
    smartWait,

    // Enhanced error handling
    createErrorResponse,
    createFailureResponse,
    captureErrorScreenshot,

    // Recording functionality
    get isRecording() { return isRecording; },
    set isRecording(val) {
      console.log('[Context] Setting isRecording to:', val);
      isRecording = val;
    },
    recordedEvents,
    recordEvent: null, // Will be defined below

    // ... rest of the context properties
  };

  // Recording function that uses context
  const recordEvent = (event) => {
    console.log('[Context] recordEvent called, isRecording:', isRecording, 'event:', event);
    if (isRecording) {
      recordedEvents.push(event);
      console.log('[Context] Event added to buffer, total events:', recordedEvents.length);

      // Stream event to Studio in real-time
      try {
        wsSend(JSON.stringify({
          event: 'recording_event',
          data: event
        }));
        console.log('[Context] Streamed event to Studio');
      } catch (err) {
        console.log('[Context] Failed to stream event:', err.message);
      }
    }
  };

  // Assign the function to context
  ctx.recordEvent = recordEvent;

  // Inject recording script
  const attachRecordingListeners = async () => {
    console.log('[Context] Attaching recording listeners to page');
    console.log('[Context] Current isRecording state:', isRecording);
    console.log('[Context] Page URL:', page.url());

    try {
      // First expose the function with closure over context
      try {
        await page.exposeFunction('__keystoneRecordEvent', (event) => {
          console.log('[Context] Browser event received:', event);
          console.log('[Context] Current isRecording value:', isRecording);

          // Use the closure variable directly
          if (isRecording) {
            console.log('[Context] Recording is active, processing event');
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
          } else {
            console.log('[Context] Recording not active, ignoring event');
          }
        });
        console.log('[Context] Successfully exposed __keystoneRecordEvent function');
      } catch (err) {
        console.log('[Context] Function already exposed:', err.message);
      }

      // Inject the recording script
      await page.evaluate(`
        console.log('[Browser] Recording script injected into current page');
        window.__recordEvent = function(event) {
          if (window.__keystoneRecordEvent) {
            window.__keystoneRecordEvent(event);
          }
        };

        function captureElementInfo(element) {
          var rect = element.getBoundingClientRect();
          var attributes = {};
          for (var i = 0; i < element.attributes.length; i++) {
            var attr = element.attributes[i];
            attributes[attr.name] = attr.value;
          }
          return {
            tagName: element.tagName.toLowerCase(),
            text: element.textContent ? element.textContent.trim().substring(0, 100) : '',
            attributes: attributes,
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2
          };
        }

        // Remove any existing listeners
        if (window.__recordingClickHandler) {
          document.removeEventListener('click', window.__recordingClickHandler, true);
        }

        // Click events
        window.__recordingClickHandler = function(e) {
          console.log('[Browser] Click detected on:', e.target);
          var target = e.target;
          if (target) {
            var eventData = {
              type: 'click',
              target: captureElementInfo(target),
              data: { x: e.clientX, y: e.clientY }
            };
            console.log('[Browser] Sending click event:', eventData);
            window.__recordEvent(eventData);
          }
        };
        document.addEventListener('click', window.__recordingClickHandler, true);

        console.log('[Browser] Recording listeners attached');
      `);
    } catch (err) {
      console.log('[Context] Failed to attach recording listeners:', err.message);
    }
  };

  // Attach listeners on page load
  if (page.url() !== 'about:blank') {
    attachRecordingListeners().catch(console.error);
  }

  // Re-attach on navigation
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      if (isRecording) {
        recordEvent({
          timestamp: Date.now(),
          type: 'navigate',
          data: { url: frame.url() }
        });
      }
      attachRecordingListeners().catch(console.error);
    }
  });

  return ctx;
