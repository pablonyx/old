import type { Page } from "playwright";
import type { RunnerContext } from "../core/context.js";

export interface RecordedEvent {
  eventType: "click" | "type" | "navigate" | "scroll" | "hover" | "select" | "keypress";
  timestamp: number;
  target?: {
    selector?: string;
    tagName?: string;
    className?: string;
    id?: string;
    textContent?: string;
    text?: string;
    attributes?: Record<string, string>;
  };
  data?: {
    x?: number;
    y?: number;
    value?: string;
    text?: string;
    url?: string;
    scrollTop?: number;
    scrollLeft?: number;
    deltaY?: number;
    deltaX?: number;
    isWindowScroll?: boolean;
    scrollHeight?: number;
    clientHeight?: number;
    key?: string;
    afterTyping?: boolean;
    timeSinceType?: number;
  };
}

export class Recorder {
  private page: Page;
  private ctx: RunnerContext;
  private isRecording = false;
  private events: RecordedEvent[] = [];
  public eventCallback?: (event: RecordedEvent) => void;
  private exposedFunction = false;

  constructor(page: Page, ctx: RunnerContext) {
    this.page = page;
    this.ctx = ctx;
  }

  // Set a callback to be called when events are recorded
  onEvent(callback: (event: RecordedEvent) => void): void {
    this.eventCallback = callback;
  }

  async start(): Promise<void> {
    if (this.isRecording) {
      throw new Error("Recording already in progress");
    }

    this.isRecording = true;
    this.events = [];

    // Listen for recorded events - only expose once
    if (!this.exposedFunction) {
      await this.page.exposeFunction('handleRecordedEvent', (event: RecordedEvent) => {
        this.events.push(event);
        this.ctx.logger.debug('Recorded event', event);

        // Call the event callback if set (for WebSocket forwarding)
        if (this.eventCallback) {
          this.eventCallback(event);
        }
      });
      this.exposedFunction = true;
    }

    // Inject the recording script
    await this.injectScript();

    this.ctx.logger.info('Recording started');
  }

  async stop(): Promise<RecordedEvent[]> {
    if (!this.isRecording) {
      throw new Error("Recording not in progress");
    }

    this.isRecording = false;

    // Clean up injected listeners
    await this.page.evaluate(() => {
      if ((window as any).__stopRecording) {
        (window as any).__stopRecording();
      }
    });

    this.ctx.logger.info('Recording stopped', { eventCount: this.events.length });

    return [...this.events];
  }

  getEvents(): RecordedEvent[] {
    return [...this.events];
  }

  isActive(): boolean {
    return this.isRecording;
  }

  async reinjectScript(): Promise<void> {
    if (!this.isRecording) {
      return;
    }

    this.ctx.logger.info('[Recorder] Re-injecting recording script after navigation');

    // Clean up any existing listeners first
    await this.page.evaluate(() => {
      if ((window as any).__stopRecording) {
        (window as any).__stopRecording();
      }
    });

    // Re-inject the recording script
    await this.injectScript();

    this.ctx.logger.info('[Recorder] Recording script re-injected successfully');
  }

  private async injectScript(): Promise<void> {
    // Inject recording script into the page
    await this.page.evaluate(() => {
      // Track all event listeners for cleanup
      const listeners: Array<{ target: EventTarget; type: string; handler: EventListener }> = [];

      // Track last typed element and time for Enter key correlation
      let lastTypedElement: Element | null = null;
      let lastTypeTime = 0;

      // Helper to get a selector for an element
      const getSelector = (element: Element): string => {
        // Priority 1: ID
        if (element.id) {
          return `#${element.id}`;
        }

        // Priority 2: data-testid
        const testId = element.getAttribute('data-testid');
        if (testId) {
          return `[data-testid="${testId}"]`;
        }

        // Priority 3: aria-label
        const ariaLabel = element.getAttribute('aria-label');
        if (ariaLabel) {
          return `[aria-label="${ariaLabel}"]`;
        }

        // Priority 4: Clean className selector
        if (element.className && typeof element.className === 'string') {
          // Filter out invalid CSS selector characters and pseudo-classes
          const validClasses = element.className
            .trim()
            .split(/\s+/)
            .filter(cls => {
              // Remove classes with special characters that make invalid selectors
              return !cls.includes('[') &&
                     !cls.includes(']') &&
                     !cls.includes(':') &&
                     !cls.includes('!') &&
                     !cls.includes('&') &&
                     !cls.includes('@') &&
                     !cls.includes('(') &&
                     !cls.includes(')') &&
                     cls.length > 0;
            });

          if (validClasses.length > 0) {
            // Try with just the first few classes to make a unique selector
            for (let i = 1; i <= Math.min(3, validClasses.length); i++) {
              const classSelector = validClasses.slice(0, i).join('.');
              const selector = `${element.tagName.toLowerCase()}.${classSelector}`;
              try {
                const matches = document.querySelectorAll(selector);
                if (matches.length === 1) {
                  return selector;
                }
              } catch (e) {
                // Invalid selector, continue
              }
            }
          }
        }

        // Priority 5: Text content for buttons and links
        if ((element.tagName === 'BUTTON' || element.tagName === 'A') && element.textContent) {
          const text = element.textContent.trim();
          if (text && text.length < 50) {
            // Store text content for fallback, but don't use :contains as it's not standard CSS
            // The text will be available in the element info for better identification
          }
        }

        // Priority 6: Generate nth-of-type selector as fallback
        let path = [];
        let current = element;
        while (current && current.nodeType === Node.ELEMENT_NODE) {
          let selector = current.tagName.toLowerCase();
          if (current.parentElement) {
            const siblings = Array.from(current.parentElement.children).filter(
              (el) => el.tagName === current.tagName
            );
            if (siblings.length > 1) {
              const index = siblings.indexOf(current as Element) + 1;
              selector += `:nth-of-type(${index})`;
            }
          }
          path.unshift(selector);
          current = current.parentElement as Element;
        }
        return path.join(' > ');
      };

      // Helper to get element info
      const getElementInfo = (element: Element): any => {
        const attributes: Record<string, string> = {};

        // Include important attributes
        ['data-testid', 'aria-label', 'name', 'type', 'placeholder', 'value'].forEach(attr => {
          const value = element.getAttribute(attr);
          if (value) {
            attributes[attr] = value;
          }
        });

        return {
          tagName: element.tagName.toLowerCase(),
          className: element.className || undefined,
          id: element.id || undefined,
          textContent: element.textContent?.trim().substring(0, 100) || undefined,
          attributes
        };
      };

      // Type event timeout for debouncing
      let typeTimeout: NodeJS.Timeout;

      // Click handler
      const clickHandler = (e: MouseEvent) => {
        const target = e.target as Element;
        if (!target) return;

        const event = {
          eventType: 'click' as const,
          timestamp: Date.now(),
          target: {
            selector: getSelector(target),
            ...getElementInfo(target)
          },
          data: {
            x: e.clientX,
            y: e.clientY
          }
        };

        window.postMessage({
          type: 'recording_event',
          data: event
        }, '*');
      };

      // Type handler
      const inputHandler = (e: Event) => {
        const target = e.target as HTMLInputElement | HTMLTextAreaElement;
        if (!target || !('value' in target)) return;

        // Input event detected

        // Track this element as the last typed element
        lastTypedElement = target;
        lastTypeTime = Date.now();

        clearTimeout(typeTimeout);
        typeTimeout = setTimeout(() => {
          const event = {
            eventType: 'type' as const,
            timestamp: Date.now(),
            target: {
              selector: getSelector(target),
              ...getElementInfo(target)
            },
            data: {
              value: target.value
            }
          };

          window.postMessage({
            type: 'recording_event',
            data: event
          }, '*');

          // Type event sent
        }, 300);
      };

      // Track focused element for keyboard events
      let focusedElement: Element | null = null;
      let keyboardTypeTimeout: NodeJS.Timeout;
      let keyboardEventCount = 0;

      // Focus/blur handlers to track which element has focus
      const focusHandler = (e: FocusEvent) => {
        const target = e.target as Element;
        // Focus event detected
        if (target && (
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          (target as HTMLElement).contentEditable === 'true'
        )) {
          // Stop monitoring previous element
          if (focusedElement) {
            stopMonitoringValue();
          }

          focusedElement = target;
          // Focused element

          // Start monitoring new element for value changes
          if ('value' in target) {
            // Starting value monitoring
            startMonitoringValue(target as HTMLInputElement | HTMLTextAreaElement);
          }
        }
      };

      const blurHandler = (e: FocusEvent) => {
        if (e.target === focusedElement) {
          stopMonitoringValue();
          focusedElement = null;
          // Element lost focus
        }
      };

      // Keyboard event handler to capture programmatic keyboard events
      const keydownHandler = (e: KeyboardEvent) => {
        // Check for Enter key press
        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
          // Enter key detected

          // Check if this Enter press is related to recent typing
          const timeSinceLastType = Date.now() - lastTypeTime;
          const isInTypedElement = lastTypedElement &&
                                   (e.target === lastTypedElement ||
                                    lastTypedElement.contains(e.target as Element));

          // If Enter was pressed within 2 seconds of typing in the same element
          if (isInTypedElement && timeSinceLastType < 2000 && lastTypedElement) {
            // Enter pressed after typing
            const event = {
              eventType: 'keypress' as const,
              timestamp: Date.now(),
              target: {
                selector: getSelector(lastTypedElement),
                ...getElementInfo(lastTypedElement)
              },
              data: {
                key: 'Enter',
                afterTyping: true,
                timeSinceType: timeSinceLastType
              }
            };

            window.postMessage({
              type: 'recording_event',
              data: event
            }, '*');
          }
          return;
        }

        // Only record if we have a focused input element
        if (!focusedElement) return;

        // Skip modifier keys and special keys that aren't actual typing
        if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' ||
            e.key === 'Meta' || e.key === 'CapsLock' || e.key === 'Tab') {
          return;
        }

        const inputElement = focusedElement as HTMLInputElement | HTMLTextAreaElement;

        // For elements with a value property, we can track the value
        if ('value' in inputElement) {
          keyboardEventCount++;

          clearTimeout(keyboardTypeTimeout);
          keyboardTypeTimeout = setTimeout(() => {
            // Only send if we had keyboard events and the element still has focus
            if (keyboardEventCount > 0 && focusedElement === inputElement) {
              const event = {
                eventType: 'type' as const,
                timestamp: Date.now(),
                target: {
                  selector: getSelector(inputElement),
                  ...getElementInfo(inputElement)
                },
                data: {
                  value: inputElement.value
                }
              };

              window.postMessage({
                type: 'recording_event',
                data: event
              }, '*');

              // Keyboard type event captured
            }
            keyboardEventCount = 0;
          }, 500); // Slightly longer timeout for keyboard events
        }
      };

      // Monitor value changes for programmatic fills by polling
      let valueCheckInterval: NodeJS.Timeout | null = null;
      let lastKnownValue: string = '';

      const startMonitoringValue = (element: HTMLInputElement | HTMLTextAreaElement) => {
        if (!element || !('value' in element)) return;

        lastKnownValue = element.value;
        // Starting to monitor value

        // Check for value changes every 100ms while focused
        valueCheckInterval = setInterval(() => {
          if (focusedElement === element && element.value !== lastKnownValue) {
            // Value changed
            lastKnownValue = element.value;

            // Track this element as the last typed element (for programmatic fills)
            lastTypedElement = element;
            lastTypeTime = Date.now();

            // Trigger a type event for the value change
            clearTimeout(typeTimeout);
            typeTimeout = setTimeout(() => {
              const event = {
                eventType: 'type' as const,
                timestamp: Date.now(),
                target: {
                  selector: getSelector(element),
                  ...getElementInfo(element)
                },
                data: {
                  value: element.value
                }
              };

              window.postMessage({
                type: 'recording_event',
                data: event
              }, '*');

              // Programmatic value change detected
            }, 300);
          }
        }, 100);
      };

      const stopMonitoringValue = () => {
        if (valueCheckInterval) {
          clearInterval(valueCheckInterval);
          valueCheckInterval = null;
        }
      };

      // Select handler
      const selectHandler = (e: Event) => {
        const target = e.target as HTMLSelectElement;
        if (!target || target.tagName !== 'SELECT') return;

        const selectedOption = target.options[target.selectedIndex];
        const event = {
          eventType: 'select' as const,
          timestamp: Date.now(),
          target: {
            selector: getSelector(target),
            ...getElementInfo(target)
          },
          data: {
            value: target.value,
            text: selectedOption?.text
          }
        };

        window.postMessage({
          type: 'recording_event',
          data: event
        }, '*');
      };

      // Scroll handler (throttled)
      let scrollTimeout: NodeJS.Timeout;
      const scrollHandler = () => {
        clearTimeout(scrollTimeout);
        scrollTimeout = setTimeout(() => {
          const event = {
            eventType: 'scroll' as const,
            timestamp: Date.now(),
            data: {
              scrollTop: window.scrollY,
              scrollLeft: window.scrollX,
              deltaY: 0, // Would need to track previous position
              deltaX: 0,
              isWindowScroll: true,
              scrollHeight: document.documentElement.scrollHeight,
              clientHeight: window.innerHeight
            }
          };

          window.postMessage({
            type: 'recording_event',
            data: event
          }, '*');
        }, 200);
      };

      // Attach listeners
      document.addEventListener('click', clickHandler as EventListener, true);
      document.addEventListener('input', inputHandler as EventListener, true);
      document.addEventListener('change', selectHandler as EventListener, true);
      document.addEventListener('focus', focusHandler as EventListener, true);
      document.addEventListener('blur', blurHandler as EventListener, true);
      document.addEventListener('keydown', keydownHandler as EventListener, true);
      window.addEventListener('scroll', scrollHandler, true);

      // Store for cleanup
      listeners.push(
        { target: document, type: 'click', handler: clickHandler as EventListener },
        { target: document, type: 'input', handler: inputHandler as EventListener },
        { target: document, type: 'change', handler: selectHandler as EventListener },
        { target: document, type: 'focus', handler: focusHandler as EventListener },
        { target: document, type: 'blur', handler: blurHandler as EventListener },
        { target: document, type: 'keydown', handler: keydownHandler as EventListener },
        { target: window, type: 'scroll', handler: scrollHandler as EventListener }
      );

      // Store cleanup function on window
      (window as any).__stopRecording = () => {
        listeners.forEach(({ target, type, handler }) => {
          target.removeEventListener(type, handler, true);
        });
        stopMonitoringValue();

        // Also clean up message handler
        if ((window as any).__recordingMessageHandler) {
          window.removeEventListener('message', (window as any).__recordingMessageHandler);
          delete (window as any).__recordingMessageHandler;
        }

        delete (window as any).__stopRecording;
      };
    });

    // Route postMessage events to our handler
    await this.page.evaluate(() => {
      // Remove any existing message listener first
      if ((window as any).__recordingMessageHandler) {
        window.removeEventListener('message', (window as any).__recordingMessageHandler);
      }

      // Create and store the new handler
      (window as any).__recordingMessageHandler = ((e: MessageEvent) => {
        if (e.data && e.data.type === 'recording_event' && e.data.data) {
          (window as any).handleRecordedEvent(e.data.data);
        }
      }) as EventListener;

      // Add the new listener
      window.addEventListener('message', (window as any).__recordingMessageHandler);
    });
  }
}
