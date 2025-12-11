'use client';

import { useState, useEffect, useRef, useCallback } from 'react';


import KeystoneBasicLoader from '@/shared/ui/loader';
import { useCurrentUrl } from '../context/RunSession';

// Add cn utility function
const cn = (...classes: (string | boolean | undefined)[]) => {
  return classes.filter(Boolean).join(' ');
};

export interface StudioCanvasProps {
  wsConnected: boolean;
  handleMouseEvent: (e: React.MouseEvent<HTMLCanvasElement>, state: 'down' | 'up' | 'move') => void;
  handleKeyEvent: (e: React.KeyboardEvent<HTMLCanvasElement>, state: 'down' | 'up') => void;
  handleScrollEvent: (e: React.WheelEvent<HTMLCanvasElement>) => void;
  mode: string;
  wsRef: React.RefObject<WebSocket>;
  onFrameReceived: () => void;
  activeTab?: string;
}

export default function StudioCanvas({
  wsConnected,
  handleMouseEvent,
  handleKeyEvent,
  handleScrollEvent,
  mode,
  wsRef,
  onFrameReceived,
  activeTab
}: StudioCanvasProps) {
  const currentUrl = useCurrentUrl();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hasReceivedFrame, setHasReceivedFrame] = useState<boolean>(false);
  const [frameSize, setFrameSize] = useState<{ w: number, h: number }>({ w: 1280, h: 720 });
  const frameCountRef = useRef<number>(0);

  // Blur canvas when switching away from steps tab, focus when switching back
  useEffect(() => {
    if (activeTab !== 'steps' && canvasRef.current) {
      canvasRef.current.blur();
    } else if (activeTab === 'steps' && canvasRef.current && hasReceivedFrame) {
      // Focus the canvas when switching back to steps tab
      // Small delay to ensure the tab switch has completed
      setTimeout(() => {
        canvasRef.current?.focus();
      }, 50);
    }
  }, [activeTab, hasReceivedFrame]);

  // Initialize canvas context
  useEffect(() => {
    if (canvasRef.current) {
      ctxRef.current = canvasRef.current.getContext('2d', {
        alpha: false,
        desynchronized: true,
      });
    }
  }, []);


  // Simplified sizing - no ResizeObserver to prevent feedback loops
  // Canvas will be sized purely via CSS with max constraints

  // Set up message handler for frame data
  useEffect(() => {
    if (!wsConnected || !wsRef.current) {
      // Reset frame count when disconnected
      frameCountRef.current = 0;
      return;
    }

    // Store the current value of the websocket ref
    const ws = wsRef.current;

    const messageHandler = (event: MessageEvent) => {

      try {
        const data = JSON.parse(event.data);

        if (data.event === 'frame' && data.data && canvasRef.current) {
          try {
            // Lazily create 2D context
            if (!ctxRef.current) {
              ctxRef.current = canvasRef.current.getContext('2d', {
                alpha: false,
                desynchronized: true,
              });
            }
            if (ctxRef.current) {
              // Decode WebP via Image object (widely supported)
              const img = new Image();

              // Count frames to ensure we have real content, not just about:blank
              frameCountRef.current++;

              // Mark that we've received meaningful frames after the first frame
              // This helps avoid showing blank content when first loading about:blank
              if (!hasReceivedFrame && frameCountRef.current >= 1) {
                setHasReceivedFrame(true);

                // Read actual dimensions from frame data, fallback to 1280x720
                const fw = data.width || 1280;
                const fh = data.height || 720;

                canvasRef.current.width = fw;   // intrinsic bitmap pixels
                canvasRef.current.height = fh;

                // Update the frame size state for accurate coordinate scaling
                setFrameSize({ w: fw, h: fh });
              } else if (!hasReceivedFrame) {
                // Still initializing - update dimensions but don't show yet
                const fw = data.width || 1280;
                const fh = data.height || 720;
                canvasRef.current.width = fw;
                canvasRef.current.height = fh;
                setFrameSize({ w: fw, h: fh });
              }
              img.onload = () => {
                if (ctxRef.current && canvasRef.current) {
                  ctxRef.current.drawImage(
                    img,
                    0,
                    0,
                    canvasRef.current.width,
                    canvasRef.current.height
                  );
                }
              };
              img.src = `data:image/webp;base64,${data.data}`;
            }
          } catch (err) {
            console.error('Error drawing frame:', err);
          }
        }
      } catch (err) {
        console.error('Error parsing WebSocket message:', err);
      }
    };

    ws.addEventListener('message', messageHandler);

    return () => {
      ws.removeEventListener('message', messageHandler);
    };
  }, [wsConnected, wsRef, hasReceivedFrame]);

  // Notify parent when we receive the first frame
  useEffect(() => {
    if (hasReceivedFrame) {
      onFrameReceived();
    }
  }, [hasReceivedFrame, onFrameReceived]);

  // Add timeout to force hide loading after 10s if no frame

  useEffect(() => {
    if (wsConnected && !hasReceivedFrame) {
      const timeout = setTimeout(() => {
        if (!hasReceivedFrame) {
          console.error('[StudioCanvas] No frames received after 10s timeout');

          // Dispatch a custom event that Studio can listen to
          window.dispatchEvent(new CustomEvent('studio:frameTimeout', {
            detail: {
              message: 'No browser frames received. The runner may need to be restarted.',
              canRetry: true
            }
          }));
        }
      }, 10000);  // 10 second timeout

      return () => clearTimeout(timeout);
    }
  }, [wsConnected, hasReceivedFrame]);

  // Cache the bounding rect to avoid frequent recalculations
  const rectCacheRef = useRef<DOMRect | null>(null);
  const rectCacheTimeRef = useRef<number>(0);

  // Create a wrapped mouse event handler to scale coordinates properly
  const handleMouseEventWithScaling = useCallback((e: React.MouseEvent<HTMLCanvasElement>, state: 'down' | 'up' | 'move') => {
    // For mousedown/mouseup, always get fresh rect. For mousemove, use cache
    const now = Date.now();
    const timeSinceLastUpdate = now - rectCacheTimeRef.current;
    const shouldUpdateCache = state !== 'move' ||
      !rectCacheRef.current ||
      timeSinceLastUpdate > 500; // Increased cache time for better performance

    if (shouldUpdateCache) {
      rectCacheRef.current = e.currentTarget.getBoundingClientRect();
      rectCacheTimeRef.current = now;
    }

    const rect = rectCacheRef.current!;

    // Calculate the CSS coordinates relative to the canvas
    const cssX = e.clientX - rect.left;
    const cssY = e.clientY - rect.top;

    // Scale CSS coordinates to device pixel coordinates
    const x = Math.round(cssX * (frameSize.w / rect.width));
    const y = Math.round(cssY * (frameSize.h / rect.height));

    // Create a synthetic event with pre-calculated coordinates
    // This avoids double-calculation in the parent handler
    const syntheticEvent = {
      ...e,
      clientX: x,  // Already scaled coordinates
      clientY: y,
      currentTarget: {
        getBoundingClientRect: () => ({ left: 0, top: 0 })  // Return zeros so parent doesn't re-adjust
      }
    } as unknown as React.MouseEvent<HTMLCanvasElement>;

    // Pass the synthetic event to the original handler
    handleMouseEvent(syntheticEvent, state);

  }, [frameSize.w, frameSize.h, handleMouseEvent]);

  // Add passive: false wheel event listener to prevent page scroll
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const handleWheel = (e: WheelEvent) => {
      // Only prevent default if the cursor is over the canvas
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX;
      const y = e.clientY;

      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        e.preventDefault();
        e.stopPropagation();

        // Create a synthetic React wheel event
        const syntheticEvent = {
          deltaX: e.deltaX,
          deltaY: e.deltaY,
          deltaMode: e.deltaMode,
          clientX: e.clientX,
          clientY: e.clientY,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          preventDefault: () => { },
          stopPropagation: () => { },
          currentTarget: canvas,
          target: canvas,
          nativeEvent: e
        } as unknown as React.WheelEvent<HTMLCanvasElement>;

        // Call the scroll handler directly
        handleScrollEvent(syntheticEvent);
      }
    };

    // Must be non-passive to allow preventDefault
    container.addEventListener('wheel', handleWheel, { passive: false });
    canvas.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      container.removeEventListener('wheel', handleWheel);
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, [handleScrollEvent]);

  useEffect(() => {
    if (wsConnected) {
      const timeout = setTimeout(() => {
        if (!hasReceivedFrame) {
          console.error('[StudioCanvas] Timeout waiting for initial frame');
          // Trigger error modal or toast
          window.dispatchEvent(new CustomEvent('studio:showError', {
            detail: {
              title: 'Connection Timeout',
              message: 'No browser frame received. Please refresh or check your connection.'
            }
          }));
        }
      }, 30000); // 30s timeout

      return () => clearTimeout(timeout);
    }
  }, [wsConnected, hasReceivedFrame]);

  return (
    <div
      ref={containerRef}
      className="relative w-full flex-1 min-h-0 flex items-center justify-center overflow-hidden"
    >
      {/* Canvas Container with fixed aspect ratio */}
      <div
        className={cn(
          "relative mx-auto",
          "shadow-sm",
          "bg-gray-100 border border-gray-200"
        )}
        style={{
          // Use dynamic aspect ratio based on actual frame size
          aspectRatio: `${frameSize.w} / ${frameSize.h}`,
          maxWidth: '100%',
          maxHeight: 'calc(100vh - 300px)',
          width: 'auto',
          height: 'auto',
        }}
      >
        {/* Canvas Layer */}
        <canvas
          ref={canvasRef}
          className={cn(
            "block w-full h-full max-h-[calc(100vh-450px)]",
            (mode === 'pickingTarget' || mode === 'pickingCoordinate') && "cursor-crosshair"
          )}
          width={frameSize.w}
          height={frameSize.h}
          style={{ width: '100%', height: '100%' }}
          onMouseDown={(e) => {
            handleMouseEventWithScaling(e, 'down');
          }}
          onMouseUp={(e) => {
            handleMouseEventWithScaling(e, 'up');
          }}
          onMouseMove={(e) => handleMouseEventWithScaling(e, 'move')}
          onKeyDown={(e) => {
            handleKeyEvent(e, 'down');
          }}
          onKeyUp={(e) => {
            handleKeyEvent(e, 'up');
          }}
          tabIndex={activeTab === 'steps' ? 0 : -1} // Only focusable when on steps tab
        />

        {/* Picking mode overlay */}
        {mode === 'pickingTarget' && hasReceivedFrame && (
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-white border border-gray-200 text-gray-700 px-3 py-2 rounded-md text-sm font-medium shadow-sm">
              Click on an element to select it
            </div>
          </div>
        )}

        {/* Coordinate picking mode overlay */}
        {mode === 'pickingCoordinate' && hasReceivedFrame && (
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-blue-50 border border-blue-200 text-blue-700 px-3 py-2 rounded-md text-sm font-medium shadow-sm">
              Click anywhere to select coordinates
            </div>
          </div>
        )}
      </div>

      {/* Loading States */}
      {!wsConnected && (
        <div className={cn(
          "absolute inset-0 flex flex-col items-center justify-center",
          "bg-gray-50",
        )}>
          <div className="flex flex-col items-center gap-6">
            <KeystoneBasicLoader size={32} color="#6b7280" />
            <div className="text-center">
              <p className="text-sm font-medium text-gray-600">Connecting to browser</p>
              <p className="text-xs text-gray-400 mt-1">This may take a few seconds</p>
            </div>
          </div>
        </div>
      )}


      {
        ((wsConnected && !hasReceivedFrame) || currentUrl.includes('about:blank') || !currentUrl.includes('https://')) && (
          < div className={cn(
            "absolute inset-0 flex flex-col items-center justify-center",
            "bg-gray-50",
          )}>
            <div className="flex flex-col items-center gap-6">
              <KeystoneBasicLoader size={32} color="#6b7280" />
              <div className="text-center">
                {/* {currentUrl} */}
                <p className="text-sm font-medium text-gray-600">Initializing browser</p>
                <p className="text-xs text-gray-400 mt-1">Setting up your testing environment</p>
              </div>
            </div>
          </div>
        )
      }
    </div >
  );
}
