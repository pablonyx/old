import { useState, useCallback, useRef } from 'react';
import { useLocateElement } from '@/features/ai/hooks';

enum Mode {
  IDLE = 'idle',
  PICKING_TARGET = 'pickingTarget',
  PICKING_COORDINATE = 'pickingCoordinate',
  EDITING_FORM = 'editingForm',
}

interface PickingField {
  stepId: string;
  field: 'targetDescription';
  stepType?: string;
}

interface UseWebSocketHandlersProps {
  addWsDebug: (message: string) => void;
  applyLocatorPatch: (stepId: string, res: any, userDescription?: string) => void;
  wsRef: React.MutableRefObject<WebSocket | null>;
  onRecordingEvent?: (event: any) => void;
}

export function useWebSocketHandlers({
  addWsDebug,
  applyLocatorPatch,
  wsRef,
  onRecordingEvent
}: UseWebSocketHandlersProps) {
  const [mode, setMode] = useState<Mode>(Mode.IDLE);
  const [pickingForField, setPickingForField] = useState<PickingField | null>(null);
  const [lastSnapshotHtml, setLastSnapshotHtml] = useState<string>('');
  const [lastViewport, setLastViewport] = useState<{ width: number; height: number } | null>(null);
  const [currentBrowserUrl, setCurrentBrowserUrl] = useState<string>('');
  const [isLocatingElement, setIsLocatingElement] = useState<boolean>(false);
  const pendingClick = useRef<{ x: number; y: number } | null>(null);

  const locateElement = useLocateElement();

  // Handle WebSocket messages
  const handleWsMessage = useCallback(
    async (data: any) => {
      // Handle browser initialization events
      if (data.type && [
        'navigation_complete',
        'navigation_failed',
        'auth_validated',
        'auth_started',
        'auth_progress',
        'auth_completed',
        'auth_failed',
        'browser_ready',
        'initialization_error'
      ].includes(data.type)) {
        // Dispatch custom events for Studio to handle
        window.dispatchEvent(new CustomEvent('studio:browserInitEvent', {
          detail: {
            type: data.type,
            data: data.data,
            timestamp: data.timestamp
          }
        }));

        // Update URL if navigation event includes it
        if ((data.type === 'navigation_complete' || data.type === 'browser_ready') && data.data?.url) {
          setCurrentBrowserUrl(data.data.url);
        }

        return;
      }

      // Debug log all messages to see what's coming through
      // Track URL changes from the browser
      if (data.event === 'url') {
        setCurrentBrowserUrl(data.href || '');
        addWsDebug(`Browser navigated to: ${data.href}`);
        return;
      }

      // Also check for browser_navigated event (different runners might use different event names)
      if (data.event === 'browser_navigated' || data.type === 'browser_navigated') {
        const url = data.url || data.href || data.data?.url;
        if (url) {
          setCurrentBrowserUrl(url);
          addWsDebug(`Browser navigated to: ${url}`);
        }
        return;
      }

      // Handle selector validation responses
      if (data.event === 'selectorValidation') {
        const event = new CustomEvent('studio:selectorValidationResponse', {
          detail: data
        });
        window.dispatchEvent(event);
        return;
      }

      // Handle recording events
      if (data.event === 'recording_event' && data.data) {
        // Transform the event structure from browser format to expected format
        // Browser sends { type: 'click', ... } but we need { eventType: 'click', ... }
        const transformedEvent = {
          ...data.data,
          eventType: data.data.type,
          timestamp: data.data.timestamp || Date.now()
        };
        onRecordingEvent?.(transformedEvent);
        window.dispatchEvent(new CustomEvent('studio:recordingEvent', { detail: transformedEvent }));
        return;
      }

      // Handle recording status updates
      if (data.event === 'command_status' && data.type?.includes('recording')) {
        window.dispatchEvent(new CustomEvent('studio:recordingStatus', { detail: data }));
        return;
      }

      // Handle auth validation response
      if (data.event === 'auth_validation') {
        window.dispatchEvent(new CustomEvent('studio:authValidation', { detail: data }));
        return;
      }

      // Handle auth validation status from runner
      if (data.event === 'auth_validation_status') {
        window.dispatchEvent(new CustomEvent('studio:authValidationStatus', {
          detail: {
            authValid: data.authValid,
            timestamp: data.timestamp
          }
        }));
        return;
      }

      // Handle successful navigation commands
      if (data.event === 'command_status' && data.status === 'passed') {
        // Check if this was a navigation command by looking at the command data
        if (data.command?.verb === 'GOTO' || data.command?.verb === 'NAVIGATE') {
          const url = data.command?.args?.url || data.command?.url;
          if (url) {
            setCurrentBrowserUrl(url);
            addWsDebug(`Navigation completed: ${url}`);
          }
        }

        // Also check response data for URL
        if (data.response?.url || data.result?.url || data.data?.url || data.currentUrl) {
          const url = data.response?.url || data.result?.url || data.data?.url || data.currentUrl;
          setCurrentBrowserUrl(url);
          addWsDebug(`Updated URL from response: ${url}`);
        }

        // Check store object for URL (runner-v2 pattern)
        if (data.store?.url || data.store?.currentUrl) {
          const url = data.store?.url || data.store?.currentUrl;
          setCurrentBrowserUrl(url);
          addWsDebug(`Updated URL from store: ${url}`);
        }
      }

      // Handle cache updates from runner
      if (data.event === 'cacheUpdate') {
        window.dispatchEvent(new CustomEvent('studio:updateCache', {
          detail: data
        }));
        return;
      }

      // Handle AI substep updates - check both 'type' and 'event' fields
      if (data.type === 'ai_substep' || data.event === 'ai_substep' || data.event === 'ai_nl_substep') {
        // Extract substep data from different possible locations
        const substepData = data.substep || data.data?.substep;
        const stepId = data.stepId || data.data?.stepId || data.step_id;

        if (!stepId) {
          console.warn('[useWebSocketHandlers] AI substep message missing stepId, cannot associate with step');
        }

        addWsDebug(`📤 AI substep for step ${stepId || 'unknown'}: ${substepData?.content || 'No content'}`);

        const eventDetail = {
          stepId: stepId,
          type: 'substep',
          data: substepData
        };

        // Event listeners are properly set up in Studio.tsx

        window.dispatchEvent(new CustomEvent('studio:aiSubstepUpdate', {
          detail: eventDetail
        }));

        return;
      }

      // Normalize DOM-snapshot payload
      const isDomSnapshot =
        data.event === 'domSnapshot' ||
        data.type === 'domSnapshot' ||
        data.event === 'snapshot' ||
        (data.event === 'command_status' && data.snapshot?.html);

      if (!isDomSnapshot) return;

      const html =
        typeof data.html === 'string'
          ? data.html
          : typeof data.snapshot?.html === 'string'
            ? data.snapshot.html
            : null;

      if (html) {
        setLastSnapshotHtml(html);
      }

      // Store viewport information if available
      if (data.viewport) {
        setLastViewport(data.viewport);
      }

      // Check if URL is included in snapshot data
      if (data.url || data.snapshot?.url || data.currentUrl) {
        const url = data.url || data.snapshot?.url || data.currentUrl;
        setCurrentBrowserUrl(url);
      }

      // If we are in picking mode and have a pending click + field info, run AI locate
      if (mode === Mode.PICKING_TARGET && pendingClick.current && pickingForField) {
        try {
          addWsDebug('Running AI locate for picked coordinates...');

          const locateResult = await locateElement.mutateAsync({
            body: {
              html: html || '',
              viewport: lastViewport || data.viewport || undefined,
              hint: { kind: 'click', x: pendingClick.current.x, y: pendingClick.current.y },
              // Add action context if we have the step type
              ...(pickingForField.stepType && {
                actionContext: {
                  stepType: pickingForField.stepType as any,
                  expectedElementType: undefined
                }
              })
            },
          });

          if (locateResult?.elementDescriptor) {
            applyLocatorPatch(pickingForField.stepId, locateResult);

            if (wsRef.current) {
              wsRef.current.send(
                JSON.stringify({
                  id: `hl-${Date.now()}`,
                  type: 'highlight',
                  selector: locateResult.primarySelector ?? locateResult.elementDescriptor,
                })
              );
            }

            addWsDebug(`Picked element: ${locateResult.elementDescriptor}`);
          } else {
            console.error("AI locate failed to find element")
            addWsDebug('AI locate failed to find element');
          }
        } catch (err) {
          console.error('Error locating element via AI:', err);
          addWsDebug(`Error locating element: ${err}`);
        } finally {
          // Reset picking state
          setMode(Mode.IDLE);
          setPickingForField(null);
          pendingClick.current = null;
        }
      }

      // Final catch-all: Check for currentUrl in any event type
      if (!currentBrowserUrl && (data.currentUrl || data.url)) {
        const url = data.currentUrl || data.url;
        setCurrentBrowserUrl(url);
        addWsDebug(`Updated URL from event: ${url}`);
      }
    },
    [mode, pickingForField, applyLocatorPatch, addWsDebug, locateElement, wsRef, onRecordingEvent, lastViewport, currentBrowserUrl]
  );

  // Find element by description
  const findElementByDescription = useCallback(
    async (description: string, stepType?: string) => {
      setIsLocatingElement(true);

      try {
        // If no snapshot available, request one first
        if (!lastSnapshotHtml) {
          addWsDebug('No DOM snapshot available - requesting one...');

          if (wsRef.current) {
            // Request DOM snapshot
            const snapshotId = `ai-locate-snapshot-${Date.now()}`;
            wsRef.current.send(JSON.stringify({
              type: 'domSnapshot',
              id: snapshotId
            }));

            // Wait a bit for the snapshot to arrive
            await new Promise(resolve => setTimeout(resolve, 500));

            // Check if we got a snapshot now
            if (!lastSnapshotHtml) {
              addWsDebug('Failed to get DOM snapshot after request');
              return null;
            }
          } else {
            addWsDebug('No WebSocket connection to request DOM snapshot');
            return null;
          }
        }

        const res = await locateElement.mutateAsync({
          body: {
            html: lastSnapshotHtml,
            viewport: lastViewport || undefined,
            hint: { kind: 'description', text: description },
            // Add action context if we have the step type
            ...(stepType && {
              actionContext: {
                stepType: stepType as any,
                expectedElementType: undefined
              }
            })
          },
        });
        return res;
      } catch (error) {
        console.error('AI locate error:', error);
        addWsDebug(`AI locate error: ${error}`);
        return null;
      } finally {
        setIsLocatingElement(false);
      }
    },
    [lastSnapshotHtml, lastViewport, locateElement, addWsDebug, wsRef]
  );

  return {
    mode,
    setMode,
    pickingForField,
    setPickingForField,
    lastSnapshotHtml,
    currentBrowserUrl,
    pendingClick,
    handleWsMessage,
    findElementByDescription,
    isLocatingElement
  };
}
