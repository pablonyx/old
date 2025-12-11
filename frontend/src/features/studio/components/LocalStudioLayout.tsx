import React, { useState, useEffect, useRef } from 'react';
import { Button } from '@/shared/ui/button';
import { ArrowLeft, ArrowRight, RotateCw, Globe, Circle } from 'lucide-react';
import StepsSidebar from './StepsSidebar';
import { toast } from 'sonner';
import type { StepDraft } from '@/generated';

// Recording script inline until we can import from the CLI package
const RECORDING_SCRIPT = `
(function() {
  // Avoid double injection
  if (window.__keystoneRecorder) return;

  window.__keystoneRecorder = {
    enabled: false,

    start() {
      this.enabled = true;
      this.attachListeners();
    },

    stop() {
      this.enabled = false;
    },

    attachListeners() {
      // Click events
      document.addEventListener('click', (e) => {
        if (!this.enabled) return;

        const target = e.target;
        const selector = this.generateSelector(target);

        this.sendAction({
          type: 'click',
          selector,
          text: target.textContent?.trim().substring(0, 50),
          position: { x: e.clientX, y: e.clientY }
        });
      }, true);

      // Input events
      document.addEventListener('input', (e) => {
        if (!this.enabled) return;

        const target = e.target;
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
          this.sendAction({
            type: 'type',
            selector: this.generateSelector(target),
            value: target.value
          });
        }
      }, true);

      // Form submissions
      document.addEventListener('submit', (e) => {
        if (!this.enabled) return;

        this.sendAction({
          type: 'submit',
          selector: this.generateSelector(e.target)
        });
      }, true);
    },

    generateSelector(element) {
      // Priority: id > data-testid > aria-label > class > tag
      if (element.id) return '#' + element.id;
      if (element.dataset.testid) return '[data-testid="' + element.dataset.testid + '"]';
      if (element.getAttribute('aria-label')) return '[aria-label="' + element.getAttribute('aria-label') + '"]';

      // Fallback to path
      const path = [];
      while (element && element.nodeType === Node.ELEMENT_NODE) {
        let selector = element.nodeName.toLowerCase();
        if (element.className) {
          selector += '.' + element.className.split(' ').join('.');
        }
        path.unshift(selector);
        element = element.parentNode;
      }
      return path.join(' > ');
    },

    sendAction(action) {
      // Send to parent window (Studio)
      window.parent.postMessage({
        source: 'keystone-recorder',
        action: action,
        url: window.location.href,
        timestamp: Date.now()
      }, '*');
    }
  };
})();
`;

interface LocalStudioLayoutProps {
  url: string;
  onUrlChange: (url: string) => void;
  steps: StepDraft[];
  onStepsChange: (steps: StepDraft[]) => void;
  recording: boolean;
  onRecordingChange: (recording: boolean) => void;
  testSlug?: string;
  wsDebug: string[];
  debugOpen: boolean;
  toggleDebug: () => void;
  executionState: 'idle' | 'executing';
  stepSelectorOpen: boolean;
  onAddStep: () => void;
  onDeleteStep: (stepId: string) => void;
  onUpdateStep: (stepId: string, updates: any) => void;
  onRunStep: (stepId: string) => void;
  onPauseStep: () => void;
  onHighlight: (selector: string) => void;
  onReorderSteps: (params: { source: number; destination: number }) => void;
}

export const LocalStudioLayout: React.FC<LocalStudioLayoutProps> = ({
  url,
  onUrlChange,
  steps,
  onStepsChange,
  recording,
  onRecordingChange,
  testSlug,
  wsDebug,
  debugOpen,
  toggleDebug,
  executionState,
  stepSelectorOpen,
  onAddStep,
  onDeleteStep,
  onUpdateStep,
  onRunStep,
  onPauseStep,
  onHighlight,
  onReorderSteps
}) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [viewMode] = useState<'iframe' | 'canvas'>('iframe');

  // Handle iframe vs canvas display
  const canUseIframe = url.includes('localhost') || url.includes('127.0.0.1');

  // Handle messages from iframe
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      // Verify origin
      if (!event.origin.includes('localhost') && !event.origin.includes('127.0.0.1')) return;

      // Check if it's from our recorder
      if (event.data?.source === 'keystone-recorder') {
        const { action } = event.data;

        // Convert recorded action to step
        const newStep = convertActionToStep(action);

        // Add to steps
        onStepsChange([...steps, newStep]);

        // Visual feedback
        toast.success(`Recorded: ${action.type} action`);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [steps, onStepsChange]);

  // Inject recorder when recording starts
  const handleIframeLoad = () => {
    if (recording && iframeRef.current && iframeRef.current.contentWindow) {
      try {
        // Inject recording script using a script element
        const doc = iframeRef.current.contentDocument;
        if (doc) {
          const script = doc.createElement('script');
          script.textContent = RECORDING_SCRIPT;
          doc.head.appendChild(script);
          (iframeRef.current.contentWindow as any).__keystoneRecorder?.start();
        }
      } catch (error) {
        // Cross-origin, fall back to extension or proxy
        console.warn('Cannot inject recorder directly:', error);
        toast.error('Recording not available for cross-origin pages');
      }
    }
  };

  const handleBack = () => {
    if (iframeRef.current) {
      iframeRef.current.contentWindow?.history.back();
    }
  };

  const handleForward = () => {
    if (iframeRef.current) {
      iframeRef.current.contentWindow?.history.forward();
    }
  };

  const handleRefresh = () => {
    iframeRef.current?.contentWindow?.location.reload();
  };

  const handleToggleRecording = () => {
    onRecordingChange(!recording);

    if (!recording && iframeRef.current) {
      try {
        (iframeRef.current.contentWindow as any).__keystoneRecorder?.start();
        toast.success('Recording started');
      } catch {
        toast.error('Failed to start recording');
      }
    } else if (recording && iframeRef.current) {
      try {
        (iframeRef.current.contentWindow as any).__keystoneRecorder?.stop();
        toast.info('Recording stopped');
      } catch {
        // Ignore
      }
    }
  };

  return (
    <div className="flex h-full">
      {/* Steps sidebar on the left - matching normal studio */}
      <div className="w-150 relative h-full border-r">
        <StepsSidebar
          draftSteps={steps}
          onAddStep={onAddStep}
          onDeleteStep={onDeleteStep}
          onUpdateStep={onUpdateStep}
          onRunStep={async (stepId: string) => {
            onRunStep(stepId);
          }}
          onPauseStep={onPauseStep}
          onHighlight={onHighlight}
          onReorderSteps={(updatedSteps: StepDraft[]) => {
            // Find the source and destination indices
            const oldSteps = steps;
            if (oldSteps.length !== updatedSteps.length) return;

            // Find which step moved
            let source = -1;
            let destination = -1;

            for (let i = 0; i < updatedSteps.length; i++) {
              if (oldSteps[i]?.payload?.id !== updatedSteps[i]?.payload?.id) {
                // Find where this step came from
                source = oldSteps.findIndex(s => s?.payload?.id === updatedSteps[i]?.payload?.id);
                destination = i;
                break;
              }
            }

            if (source >= 0 && destination >= 0) {
              onReorderSteps({ source, destination });
            }
          }}
          wsDebug={wsDebug}
          debugOpen={debugOpen}
          toggleDebug={toggleDebug}
          executionState={executionState === 'executing' ? 'running' : executionState}
          stepSelectorOpen={stepSelectorOpen}
          slug={testSlug || 'local-test'}
        />
      </div>

      {/* Main browser area on the right */}
      <div className="flex-1 flex flex-col bg-gray-100">
        <BrowserToolbar
          url={url}
          onUrlChange={onUrlChange}
          recording={recording}
          onToggleRecording={handleToggleRecording}
          onBack={handleBack}
          onForward={handleForward}
          onRefresh={handleRefresh}
          viewMode={viewMode}
          onViewModeChange={() => {
            // Implementation of viewMode change
          }}
        />

        <div className="flex-1 relative bg-white">
          {viewMode === 'iframe' && canUseIframe ? (
            <iframe
              ref={iframeRef}
              src={url}
              className="w-full h-full border-0 bg-white"
              sandbox="allow-same-origin allow-scripts allow-forms allow-popups"
              onLoad={handleIframeLoad}
            />
          ) : (
            <div className="flex items-center justify-center h-full text-gray-500">
              <p>Canvas mode coming soon for cross-origin sites</p>
            </div>
          )}

          {/* Recording overlay */}
          {recording && (
            <div className="absolute top-4 left-1/2 transform -translate-x-1/2
                          bg-red-500 text-white px-4 py-2 rounded-full
                          shadow-lg flex items-center gap-2 animate-pulse">
              <div className="w-3 h-3 bg-white rounded-full animate-pulse" />
              Recording actions...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface BrowserToolbarProps {
  url: string;
  onUrlChange: (url: string) => void;
  recording: boolean;
  onToggleRecording: () => void;
  onBack: () => void;
  onForward: () => void;
  onRefresh: () => void;
  viewMode: 'iframe' | 'canvas';
  onViewModeChange: (mode: 'iframe' | 'canvas') => void;
}

function BrowserToolbar({
  url,
  onUrlChange,
  recording,
  onToggleRecording,
  onBack,
  onForward,
  onRefresh,
  viewMode,
  onViewModeChange
}: BrowserToolbarProps) {
  return (
    <div className="bg-white border-b px-4 py-2 flex items-center gap-3">
      {/* Navigation controls */}
      <div className="flex items-center gap-1">
        <Button size="sm" variant="ghost" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <Button size="sm" variant="ghost" onClick={onForward}>
          <ArrowRight className="h-4 w-4" />
        </Button>
        <Button size="sm" variant="ghost" onClick={onRefresh}>
          <RotateCw className="h-4 w-4" />
        </Button>
      </div>

      {/* URL bar */}
      <div className="flex-1 flex items-center gap-2">
        <input
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              // Navigate to new URL
              window.location.href = url;
            }
          }}
          className="w-full px-3 py-1 border rounded-md font-mono text-sm"
          placeholder="http://localhost:3000"
        />
      </div>

      {/* Recording control */}
      <Button
        variant={recording ? "destructive" : "default"}
        size="sm"
        onClick={onToggleRecording}
      >
        {recording ? (
          <>
            <Circle className="h-3 w-3 mr-2 fill-current" />
            Stop Recording
          </>
        ) : (
          <>
            <Circle className="h-3 w-3 mr-2" />
            Record Actions
          </>
        )}
      </Button>

      {/* View mode toggle */}
      <div className="flex gap-1">
        <Button
          size="sm"
          variant={viewMode === 'iframe' ? 'default' : 'ghost'}
          onClick={() => onViewModeChange('iframe')}
        >
          <Globe className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

// Helper function to convert recorded actions to steps
function convertActionToStep(action: any): StepDraft {
  const stepId = `step-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  switch (action.type) {
    case 'click':
      return {
        type: 'CLICK',
        payload: {
          id: stepId,
          title: action.text || 'Click element',
          description: `Click on ${action.selector}`,
          targetDescription: action.selector,
          playwright: {
            locator: action.selector
          }
        },
        timestamp: new Date()
      };

    case 'type':
      return {
        type: 'TYPE',
        payload: {
          id: stepId,
          title: `Type "${action.value}"`,
          description: `Type text into ${action.selector}`,
          targetDescription: action.selector,
          text: action.value,
          playwright: {
            locator: action.selector
          }
        },
        timestamp: new Date()
      };

    case 'submit':
      return {
        type: 'CLICK',
        payload: {
          id: stepId,
          title: 'Submit form',
          description: `Submit form ${action.selector}`,
          targetDescription: action.selector,
          playwright: {
            locator: action.selector
          }
        },
        timestamp: new Date()
      };

    default:
      return {
        type: 'CLICK',
        payload: {
          id: stepId,
          title: 'Unknown action',
          description: 'Unknown action recorded',
          targetDescription: 'body',
          playwright: {
            locator: 'body'
          }
        },
        timestamp: new Date()
      };
  }
}
