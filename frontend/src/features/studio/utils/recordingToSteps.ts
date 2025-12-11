import { v4 as uuid } from 'uuid';
import type { StepDraft } from '@/generated';
import { generateAlternativeSelectors } from '@/shared/utils/generateAlternativeSelectors';

interface RecordedEvent {
  timestamp: number;
  eventType: 'click' | 'type' | 'navigate' | 'select' | 'mousedown' | 'mouseup' | 'mousemove' | 'keydown' | 'keyup' | 'keypress' | 'scroll' | 'copy' | 'paste';
  copyMethod?: 'element' | 'selection' | 'all';
  target?: {
    selector: string;
    tagName: string;
    text?: string;
    attributes?: Record<string, string>;
    context?: {
      parent?: {
        tagName: string;
        id: string | null;
        className: string | null;
        text: string;
      } | null;
      siblingText?: string | null;
      nearbyText?: string | null;
      positionAmongSimilar?: {
        index: number;
        total: number;
        selector: string;
      } | null;
    };
  };
  data?: {
    x?: number;
    y?: number;
    key?: string;
    value?: string;
    url?: string;
    button?: string;
    deltaX?: number;
    deltaY?: number;
    scrollTop?: number;
    scrollLeft?: number;
    scrollHeight?: number;
    scrollWidth?: number;
    clientHeight?: number;
    clientWidth?: number;
    isWindowScroll?: boolean;
    text?: string;
    selectionLength?: number;
    afterTyping?: boolean;
    timeSinceType?: number;
    pressEnter?: boolean;
  };
  screenshot?: string;
}

interface StepConversionResult {
  steps: StepDraft[];
  skippedEvents: RecordedEvent[];
}

// Helper to create a base step
function createBaseStep(type: string, title: string): StepDraft {
  return {
    type: type as any,
    payload: {
      id: uuid(),
      title,
      order: 0, // Will be set by the consumer
      cache: {}, // Initialize cache as object for element metadata storage
    },
    timestamp: new Date(),
  };
}

// Helper to merge consecutive type events on the same element
function mergeTypeEvents(events: RecordedEvent[]): RecordedEvent[] {
  const merged: RecordedEvent[] = [];
  let currentTypeSequence: RecordedEvent | null = null;

  for (const event of events) {
    if (event.eventType === 'type' && event.target) {
      if (currentTypeSequence &&
          currentTypeSequence.target?.selector === event.target.selector) {
        // Merge with current sequence - use the latest value
        currentTypeSequence.data = {
          ...currentTypeSequence.data,
          value: event.data?.value || ''
        };
      } else {
        // Start new sequence
        if (currentTypeSequence) {
          merged.push(currentTypeSequence);
        }
        currentTypeSequence = { ...event };
      }
    } else {
      // Not a type event - flush current sequence
      if (currentTypeSequence) {
        merged.push(currentTypeSequence);
        currentTypeSequence = null;
      }
      merged.push(event);
    }
  }

  // Don't forget the last sequence
  if (currentTypeSequence) {
    merged.push(currentTypeSequence);
  }

  return merged;
}

// Helper to check if an element is an input field
function isInputElement(tagName: string): boolean {
  return ['input', 'textarea'].includes(tagName.toLowerCase());
}

// Helper to merge click+type sequences on input elements
function mergeClickTypeSequences(events: RecordedEvent[]): RecordedEvent[] {
  const merged: RecordedEvent[] = [];

  for (let i = 0; i < events.length; i++) {
    const currentEvent = events[i];
    const nextEvent = events[i + 1];

    // Check if this is a click followed by a type event on the same element
    if (currentEvent.eventType === 'click' && nextEvent?.eventType === 'type' && currentEvent.target && nextEvent.target) {
      // Check if they target the same element (by selector or position)
      const sameSelector = nextEvent.target.selector === currentEvent.target.selector;
      const closeInTime = nextEvent.timestamp - currentEvent.timestamp < 1000; // Within 1 second

      // Also check if the click position is within the bounds of a typing target
      const clickX = (currentEvent as any).data?.x;
      const clickY = (currentEvent as any).data?.y;
      const typeX = (nextEvent as any).data?.x;
      const typeY = (nextEvent as any).data?.y;
      const closeInSpace = !clickX || !typeX || (Math.abs(clickX - typeX) < 50 && Math.abs(clickY - typeY) < 50);

      if ((sameSelector || closeInSpace) && closeInTime) {
        // Check if the target is an input-like element
        const isInput = isInputElement(currentEvent.target.tagName) ||
                       currentEvent.target.attributes?.contenteditable === 'true' ||
                       currentEvent.target.attributes?.role === 'textbox' ||
                       currentEvent.target.attributes?.role === 'combobox';

        if (isInput) {
          // Skip the click event - the type event will handle the interaction
          continue;
        }
      }
    }

    merged.push(currentEvent);
  }

  return merged;
}

// Helper to merge consecutive scroll events on the same element
function mergeScrollEvents(events: RecordedEvent[]): RecordedEvent[] {
  const merged: RecordedEvent[] = [];
  let currentScrollSequence: RecordedEvent[] = [];

  for (const event of events) {
    if (event.eventType === 'scroll' && event.data) {
      const lastScroll = currentScrollSequence[currentScrollSequence.length - 1];

      // Check if this is part of a scroll sequence
      // More aggressive merging: within 5 seconds and same target
      if (lastScroll &&
          event.timestamp - lastScroll.timestamp < 5000 && // Within 5 seconds (was 2)
          event.target?.selector === lastScroll.target?.selector && // Same target
          event.data.isWindowScroll === lastScroll.data?.isWindowScroll) { // Same scroll type
        // Always accumulate scrolls on the same element within the time window
        currentScrollSequence.push(event);
      } else {
        // Flush previous sequence
        if (currentScrollSequence.length > 0) {
          const combined = combineScrollEvents(currentScrollSequence);
          // Only add if the combined scroll is significant (raised threshold)
          if (Math.abs(combined.data?.deltaY || 0) > 50 ||
              Math.abs(combined.data?.deltaX || 0) > 50) {
            merged.push(combined);
          }
        }
        currentScrollSequence = [event];
      }
    } else {
      // Not a scroll event - flush current sequence
      if (currentScrollSequence.length > 0) {
        const combined = combineScrollEvents(currentScrollSequence);
        if (Math.abs(combined.data?.deltaY || 0) > 50 ||
            Math.abs(combined.data?.deltaX || 0) > 50) {
          merged.push(combined);
        }
        currentScrollSequence = [];
      }
      merged.push(event);
    }
  }

  // Don't forget the last sequence
  if (currentScrollSequence.length > 0) {
    const combined = combineScrollEvents(currentScrollSequence);
    if (Math.abs(combined.data?.deltaY || 0) > 50 ||
        Math.abs(combined.data?.deltaX || 0) > 50) {
      merged.push(combined);
    }
  }

  return merged;
}

// Combine multiple scroll events into one
function combineScrollEvents(scrolls: RecordedEvent[]): RecordedEvent {
  if (scrolls.length === 1) return scrolls[0];

  const first = scrolls[0];
  const last = scrolls[scrolls.length - 1];

  // Use the last event's position data (most recent state)
  // but accumulate the deltas
  const totalDeltaY = scrolls.reduce((sum, s) => sum + (s.data?.deltaY || 0), 0);
  const totalDeltaX = scrolls.reduce((sum, s) => sum + (s.data?.deltaX || 0), 0);

  return {
    ...first,
    timestamp: last.timestamp,
    data: {
      ...last.data,
      deltaY: totalDeltaY,
      deltaX: totalDeltaX,
    }
  };
}

// Helper to merge Enter keypress events with TYPE events
function mergeEnterKeyWithTypeEvents(events: RecordedEvent[]): RecordedEvent[] {
  const merged: RecordedEvent[] = [];
  const enterKeyEvents: RecordedEvent[] = [];

  // First pass: collect Enter key events that happened after typing
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (event.eventType === 'keypress' &&
        event.data?.key === 'Enter' &&
        event.data?.afterTyping) {
      enterKeyEvents.push(event);
    }
  }

  // Second pass: merge Enter events with their corresponding TYPE events
  for (let i = 0; i < events.length; i++) {
    const event = events[i];

    if (event.eventType === 'type') {
      // Check if there's an Enter key event for this element
      const enterEvent = enterKeyEvents.find(e =>
        e.target?.selector === event.target?.selector &&
        e.timestamp > event.timestamp &&
        e.timestamp - event.timestamp < 2000 // Within 2 seconds
      );

      if (enterEvent) {
        // Create a new TYPE event with pressEnter flag
        const mergedEvent = {
          ...event,
          data: {
            ...event.data,
            pressEnter: true
          }
        };
        merged.push(mergedEvent);
      } else {
        merged.push(event);
      }
    } else if (event.eventType !== 'keypress' || event.data?.key !== 'Enter') {
      // Skip Enter keypress events as they're merged, but keep other events
      merged.push(event);
    }
  }

  return merged;
}

// Convert recorded events to test steps
export function convertRecordedEventsToSteps(events: RecordedEvent[]): StepConversionResult {
  const steps: StepDraft[] = [];
  const skippedEvents: RecordedEvent[] = [];

  // Pre-process: merge Enter key events with TYPE events
  let processedEvents = mergeEnterKeyWithTypeEvents(events);

  // Pre-process: merge consecutive type events and remove redundant clicks
  processedEvents = mergeTypeEvents(processedEvents);

  processedEvents = mergeClickTypeSequences(processedEvents);

  processedEvents = mergeScrollEvents(processedEvents);

  // Convert each event to a step
  for (let i = 0; i < processedEvents.length; i++) {
    const event = processedEvents[i];
    switch (event.eventType) {
      case 'navigate': {
        if (event.data?.url) {
          const step = createBaseStep('NAVIGATE', `Navigate to ${new URL(event.data.url).hostname}`);
          step.payload.href = event.data.url;
          steps.push(step);
        }
        break;
      }

      case 'click': {
        if (event.target) {
          // Use smart selector if available, fall back to generated selector
          const smartSelector = event.target.selector || event.target.attributes?.selector;

          const elementText = event.target.text?.substring(0, 30) ||
                            event.target.context?.siblingText?.substring(0, 30);

          const title = elementText
            ? `Click "${elementText}"`
            : `Click ${event.target.tagName}`;

          const step = createBaseStep('CLICK', title);
          step.payload.targetDescription = smartSelector;

          // Add playwright locator for better compatibility
          step.payload.playwright = {
            locator: smartSelector
          };

          // Populate cache with element metadata from recording
          step.payload.cache = {
            selector: smartSelector,
            alternativeSelectors: generateAlternativeSelectors(
              event.target.attributes || {},
              event.target.tagName,
              event.target.text || ''
            ),
            tagName: event.target.tagName,
            text: event.target.text || '',
            attributes: event.target.attributes || {},
            boundingBox: [event.data?.x || 0, event.data?.y || 0, 0, 0],
            visible: true,  // Must be visible to be clicked
            enabled: true,   // Must be enabled to interact
            context: event.target.context  // Store context for healing
          };

          steps.push(step);
        }
        break;
      }

      case 'type': {
        if (event.target && event.data?.value !== undefined) {
          // Use smart selector if available
          const smartSelector = event.target.selector || event.target.attributes?.selector;

          const placeholder = event.target.attributes?.placeholder;
          const label = event.target.attributes?.['aria-label'] ||
                       event.target.attributes?.name ||
                       placeholder ||
                       event.target.context?.siblingText;

          const title = label
            ? `Type "${event.data.value.substring(0, 20)}${event.data.value.length > 20 ? '...' : ''}" in ${label}`
            : `Type in ${event.target.tagName}`;

          const step = createBaseStep('TYPE', title);
          step.payload.targetDescription = smartSelector;
          step.payload.value = event.data.value;

          // Set replaceContent to true (modern way to clear existing value)
          step.payload.replaceContent = true;

          // Set pressEnter if Enter key was pressed after typing
          if (event.data?.pressEnter) {
            step.payload.pressEnter = true;
          } else {
            step.payload.pressEnter = false;
          }

          // Add playwright locator
          step.payload.playwright = {
            locator: smartSelector
          };

          // Populate cache with element metadata from recording
          step.payload.cache = {
            selector: smartSelector,
            alternativeSelectors: generateAlternativeSelectors(
              event.target.attributes || {},
              event.target.tagName,
              event.target.text || ''
            ),
            tagName: event.target.tagName,
            text: event.target.text || '',
            attributes: event.target.attributes || {},
            boundingBox: [event.data?.x || 0, event.data?.y || 0, 0, 0],
            visible: true,  // Must be visible to interact
            enabled: true,   // Must be enabled to type into
            context: event.target.context  // Store context for healing
          };

          steps.push(step);
        }
        break;
      }

      case 'select': {
        if (event.target && event.data?.value) {
          // Use smart selector if available
          const smartSelector = event.target.selector || event.target.attributes?.selector;
          const label = event.target.attributes?.['aria-label'] ||
                       event.target.attributes?.name ||
                       event.target.context?.siblingText ||
                       'dropdown';

          const step = createBaseStep('SELECT', `Select option in ${label}`);
          step.payload.targetDescription = smartSelector;
          step.payload.optionValue = event.data.value;
          step.payload.selectionMethod = 'value';

          // Add playwright locator
          step.payload.playwright = {
            locator: smartSelector
          };

          // Populate cache with element metadata from recording
          step.payload.cache = {
            selector: smartSelector,
            alternativeSelectors: generateAlternativeSelectors(
              event.target.attributes || {},
              event.target.tagName,
              event.target.text || ''
            ),
            tagName: event.target.tagName,
            text: event.target.text || '',
            attributes: event.target.attributes || {},
            boundingBox: [event.data?.x || 0, event.data?.y || 0, 0, 0],
            visible: true,  // Must be visible to interact
            enabled: true,   // Must be enabled to select from
            context: event.target.context  // Store context for healing
          };

          steps.push(step);
        }
        break;
      }

      case 'scroll': {
        if (!event.data) {
          skippedEvents.push(event);
          break;
        }

        const {
          deltaY = 0,
          deltaX = 0,
          scrollTop = 0,
          scrollHeight = 0,
          clientHeight = 0,
          isWindowScroll = true
        } = event.data;

        // Skip tiny scrolls (raised threshold from 5 to 50)
        if (Math.abs(deltaY) < 50 && Math.abs(deltaX) < 50) {
          skippedEvents.push(event);
          break;
        }

        // Determine scroll direction
        let direction: string = 'down'; // default
        let scrollBy: string = 'pixels';
        let amount: number = Math.abs(deltaY);

        // Smart detection of scroll type
        const isNearBottom = scrollTop + clientHeight >= scrollHeight - 100;
        const isAtTop = scrollTop < 50;

        // Check if we accumulated a significant scroll
        const totalScrollY = Math.abs(deltaY);
        const totalScrollX = Math.abs(deltaX);

        if (deltaY > 0) {
          // Scrolling down
          if (isNearBottom && totalScrollY > 100) {
            // Only create "scroll to bottom" if we scrolled a significant amount
            direction = 'bottom';
            scrollBy = 'end';
            amount = 0;
          } else if (totalScrollY > clientHeight * 0.6) {
            // Viewport-based scroll (lowered threshold for better UX)
            direction = 'down';
            scrollBy = 'viewport';
            // Calculate viewports scrolled, but cap at reasonable values
            amount = Math.min(Math.round(totalScrollY / clientHeight), 5);
          } else {
            direction = 'down';
            scrollBy = 'pixels';
            amount = Math.round(totalScrollY);
          }
        } else if (deltaY < 0) {
          // Scrolling up
          if (isAtTop && totalScrollY > 100) {
            direction = 'top';
            scrollBy = 'end';
            amount = 0;
          } else if (totalScrollY > clientHeight * 0.6) {
            direction = 'up';
            scrollBy = 'viewport';
            amount = Math.min(Math.round(totalScrollY / clientHeight), 5);
          } else {
            direction = 'up';
            scrollBy = 'pixels';
            amount = Math.round(totalScrollY);
          }
        } else if (deltaX !== 0) {
          // Horizontal scroll
          direction = deltaX > 0 ? 'right' : 'left';
          scrollBy = 'pixels';
          amount = Math.round(totalScrollX);
        }

        // Create more descriptive titles
        let title = 'Scroll';
        if (scrollBy === 'end') {
          title = direction === 'bottom' ? 'Scroll to bottom' : 'Scroll to top';
        } else if (scrollBy === 'viewport') {
          if (amount === 0 || amount === 1) {
            title = `Scroll ${direction} one page`;
          } else {
            title = `Scroll ${direction} ${amount} pages`;
          }
        } else {
          title = `Scroll ${direction}`;
        }

        // Create the step
        const step = createBaseStep('SCROLL', title);
        step.payload.direction = direction;
        step.payload.scrollBy = scrollBy;

        // Only include amount for appropriate scroll types
        if (scrollBy === 'pixels') {
          step.payload.amount = amount;
        } else if (scrollBy === 'viewport' && amount > 1) {
          step.payload.amount = amount;
        }

        // Add target selector if scrolling within an element
        if (!isWindowScroll && event.target) {
          step.payload.targetDescription = event.target.selector;
          step.payload.title = `${title} in ${event.target.tagName}`;
        }

        steps.push(step);
        break;
      }

      case 'copy': {
        let title = 'Copy';
        const step = createBaseStep('COPY', title);

        if (event.copyMethod === 'selection') {
          step.payload.copyMethod = 'selection';
          title = event.data?.text
            ? `Copy "${event.data.text.substring(0, 20)}${event.data.text.length > 20 ? '...' : ''}"`
            : 'Copy selection';
        } else if (event.copyMethod === 'all') {
          step.payload.copyMethod = 'all';
          title = 'Copy all (Ctrl/Cmd+A)';
        } else if (event.target) {
          step.payload.copyMethod = 'element';
          step.payload.targetDescription = event.target.selector;

          const elementText = event.target.text?.substring(0, 20);
          title = elementText ? `Copy from "${elementText}..."` : `Copy from ${event.target.tagName}`;

          // Add playwright locator
          step.payload.playwright = {
            locator: event.target.selector
          };

          // Populate cache with element metadata from recording
          step.payload.cache = {
            selector: event.target.selector,
            alternativeSelectors: [],
            tagName: event.target.tagName,
            text: event.target.text || '',
            attributes: event.target.attributes || {},
            boundingBox: [0, 0, 0, 0],
            visible: true,
            enabled: true
          };
        }

        step.payload.title = title;
        steps.push(step);
        break;
      }

      case 'paste': {
        if (event.target) {
          const placeholder = event.target.attributes?.placeholder;
          const label = event.target.attributes?.['aria-label'] ||
                       event.target.attributes?.name ||
                       placeholder;

          const title = label
            ? `Paste into ${label}`
            : `Paste into ${event.target.tagName}`;

          const step = createBaseStep('PASTE', title);
          step.payload.targetDescription = event.target.selector;
          step.payload.pasteMethod = 'keyboard'; // Default to keyboard method

          // Add playwright locator
          step.payload.playwright = {
            locator: event.target.selector
          };

          // Populate cache with element metadata from recording
          step.payload.cache = {
            selector: event.target.selector,
            alternativeSelectors: [],
            tagName: event.target.tagName,
            text: event.target.text || '',
            attributes: event.target.attributes || {},
            boundingBox: [0, 0, 0, 0],
            visible: true,
            enabled: true
          };

          steps.push(step);
        }
        break;
      }

      case 'keypress': {
        // Keypress events are handled during preprocessing (merged with TYPE events)
        // So we skip them here
        skippedEvents.push(event);
        break;
      }

      default:
        // Skip mouse movement, individual key events, etc.
        skippedEvents.push(event);
    }
  }

  // Set proper order for all steps
  steps.forEach((step, index) => {
    step.payload.order = index;
  });

  return {
    steps,
    skippedEvents
  };
}

// Analyze recorded events to provide insights
export function analyzeRecordedEvents(events: RecordedEvent[]): {
  totalEvents: number;
  eventTypes: Record<string, number>;
  estimatedSteps: number;
  duration: number;
} {
  const eventTypes: Record<string, number> = {};

  events.forEach(event => {
    eventTypes[event.eventType] = (eventTypes[event.eventType] || 0) + 1;
  });

  const duration = events.length > 1
    ? events[events.length - 1].timestamp - events[0].timestamp
    : 0;

  // Estimate steps by counting meaningful events
  const meaningfulEvents = events.filter(e =>
    ['navigate', 'click', 'type', 'select', 'scroll'].includes(e.eventType)
  );

  // Merge consecutive type events for accurate count
  const mergedEvents = mergeTypeEvents(meaningfulEvents);

  return {
    totalEvents: events.length,
    eventTypes,
    estimatedSteps: mergedEvents.length,
    duration
  };
}
