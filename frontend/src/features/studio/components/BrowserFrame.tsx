'use client';

import { useState, useRef, useEffect } from 'react';
import Image from 'next/image';
import useSWR from 'swr';
import { Lock, RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react';
import StudioCanvas from './StudioCanvas';
import { useCurrentUrl } from '../context/RunSession';

interface BrowserFrameProps {
  wsConnected: boolean;
  onFrameReceived: () => void;
  isRecording?: boolean;
  recordedEventCount?: number;
  suiteBaseUrl?: string | null;
  canvasProps: {
    wsConnected: boolean;
    handleMouseEvent: (e: React.MouseEvent<HTMLCanvasElement>, state: 'down' | 'up' | 'move') => void;
    handleKeyEvent: (e: React.KeyboardEvent<HTMLCanvasElement>, state: 'down' | 'up') => void;
    handleScrollEvent: (e: React.WheelEvent<HTMLCanvasElement>) => void;
    mode: string;
    wsRef: React.RefObject<WebSocket>;
    activeTab?: string;
  };
}

const fetcher = (url: string) => fetch(url).then(r => r.json());

export default function BrowserFrame({ wsConnected, onFrameReceived, isRecording = false, recordedEventCount = 0, suiteBaseUrl, canvasProps }: BrowserFrameProps) {
  const currentUrl = useCurrentUrl();
  const [isEditingUrl, setIsEditingUrl] = useState(false);
  const [editedUrl, setEditedUrl] = useState('');
  const urlInputRef = useRef<HTMLInputElement>(null);

  // Update edited URL when current URL changes (from navigation)
  useEffect(() => {
    if (!isEditingUrl && currentUrl) {
      setEditedUrl(currentUrl);
    }
  }, [currentUrl, isEditingUrl]);

  // Fetch metadata for current URL (for title)
  const { data: currentUrlData } = useSWR(
    currentUrl ? `/api/metadata?url=${encodeURIComponent(currentUrl)}` : null,
    fetcher
  );

  // Fetch metadata for suite base URL (for favicon)
  const { data: suiteUrlData } = useSWR(
    suiteBaseUrl ? `/api/metadata?url=${encodeURIComponent(suiteBaseUrl)}` : null,
    fetcher
  );

  // Default favicon - Chrome's default new tab icon (grey document)
  const defaultFavicon = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNiIgaGVpZ2h0PSIxNiIgdmlld0JveD0iMCAwIDE2IDE2Ij48cGF0aCBmaWxsPSIjNWY2MzY4IiBkPSJNMyAydjEyYzAgLjU1LjQ1IDEgMSAxaDhjLjU1IDAgMS0uNDUgMS0xVjVsLTMtM0g0Yy0uNTUgMC0xIC40NS0xIDF6bTcgMHYzaDNsLTMtM3oiLz48L3N2Zz4=';

  // Start with defaults that look like a real browser
  let title = 'Untitled';
  let favicon = defaultFavicon;

  // Check if we have a meaningful URL (not blank or about:blank)
  const hasValidUrl = currentUrl && currentUrl !== 'about:blank' && currentUrl !== '';

  // If we have a valid URL, use it for title
  if (hasValidUrl) {
    try {
      const urlObj = new URL(currentUrl);
      title = urlObj.hostname || 'Untitled';
    } catch {
      // Keep the defaults if URL parsing fails
    }
  }

  // Override title with fetched metadata if available and valid
  if (currentUrlData?.title && currentUrlData.title.trim()) {
    title = currentUrlData.title;
  }

  // Always use the suite's base URL for favicon if available
  if (suiteBaseUrl) {
    // First try to use the fetched favicon from metadata
    if (suiteUrlData?.favicon && suiteUrlData.favicon.trim() && !suiteUrlData.favicon.includes('globe-icon')) {
      favicon = suiteUrlData.favicon;
    } else {
      // Fallback to Google favicon service
      try {
        const baseUrlObj = new URL(suiteBaseUrl);
        favicon = `https://www.google.com/s2/favicons?domain=${baseUrlObj.hostname}&sz=64`;
      } catch {
        // Keep the default favicon if URL parsing fails
      }
    }
  }

  // IMPORTANT: Never show globe icon - always fallback to default document icon
  if (favicon.includes('globe-icon') || !favicon || favicon === '') {
    favicon = defaultFavicon;
  }
  if (currentUrl?.includes('keystone')) {
    favicon = 'https://withkeystone.com/logos/keystone.png'
  }


  const handleUrlSubmit = () => {
    if (!wsConnected || !editedUrl.trim() || !canvasProps.wsRef.current) {
      return;
    }

    // Ensure URL has a protocol
    let urlToNavigate = editedUrl.trim();
    if (!urlToNavigate.match(/^https?:\/\//)) {
      urlToNavigate = `https://${urlToNavigate}`;
    }

    // Always navigate directly
    const navigateCommand = {
      id: `nav-${Date.now()}`,
      type: 'execute',
      payload: {
        id: `nav-${Date.now()}`,
        verb: 'NAVIGATE',
        args: {
          url: urlToNavigate,
          waitUntil: 'domcontentloaded',
          timeout: 30000
        }
      }
    };
    canvasProps.wsRef.current.send(JSON.stringify(navigateCommand));

    // If recording, also send a recording event
    if (isRecording && canvasProps.wsRef.current) {
      const recordingEvent = {
        type: 'process_recording_event',
        id: `rec-event-${Date.now()}`,
        event: {
          timestamp: Date.now(),
          eventType: 'navigate',  // Backend expects 'eventType' not 'type'
          data: { url: urlToNavigate }
        }
      };

      // Send recording event directly via WebSocket
      canvasProps.wsRef.current.send(JSON.stringify(recordingEvent));
    }

    // Exit editing mode
    setIsEditingUrl(false);
  };

  const handleUrlKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleUrlSubmit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsEditingUrl(false);
      setEditedUrl(currentUrl || '');
    }
  };

  const handleUrlFocus = () => {
    setIsEditingUrl(true);
    // Select all text when focusing
    setTimeout(() => {
      urlInputRef.current?.select();
    }, 0);
  };

  const handleUrlBlur = () => {
    // Delay to allow submit on enter to work
    setTimeout(() => {
      setIsEditingUrl(false);
      setEditedUrl(currentUrl || '');
    }, 200);
  };

  const handleGoBack = () => {
    if (!wsConnected || !canvasProps.wsRef.current) return;

    const backCommand = {
      id: `back-${Date.now()}`,
      type: 'execute',
      payload: {
        id: `back-${Date.now()}`,
        verb: 'BROWSER_BACK',
        args: {}
      }
    };

    canvasProps.wsRef.current.send(JSON.stringify(backCommand));
  };

  const handleGoForward = () => {
    if (!wsConnected || !canvasProps.wsRef.current) return;

    const forwardCommand = {
      id: `forward-${Date.now()}`,
      type: 'execute',
      payload: {
        id: `forward-${Date.now()}`,
        verb: 'BROWSER_FORWARD',
        args: {}
      }
    };

    canvasProps.wsRef.current.send(JSON.stringify(forwardCommand));
  };

  return (
    <div className="w-full min-h-0 flex items-center justify-center px-4">
      <div className="flex flex-col rounded-xl border bg-white/95 shadow-md">
        {/* Title-bar */}
        <div className="flex items-center space-x-2 h-9 bg-gradient-to-b from-gray-100 to-gray-200/80 px-3 flex-shrink-0 rounded-t-xl">
          <Image
            src={favicon}
            alt=""
            width={24}
            height={24}
            className="flex-shrink-0 object-contain"
            onError={(e) => ((e.target as HTMLImageElement).src = defaultFavicon)}
            unoptimized={true}
          />
          <span className="text-xs font-medium truncate max-w-[50vw]">{title}</span>
        </div>

        {/* Toolbar */}
        <div className="flex items-center space-x-3 px-4 py-2 bg-gradient-to-b from-white to-gray-50 border-b flex-shrink-0">
          {/* Traffic lights */}
          <div className="flex space-x-2">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
            <span className="h-2.5 w-2.5 rounded-full bg-yellow-500" />
            <span className="h-2.5 w-2.5 rounded-full bg-green-500" />
          </div>

          {/* Navigation buttons */}
          <div className="flex space-x-1">
            <button
              className="h-7 w-7 rounded hover:bg-gray-100 grid place-items-center disabled:opacity-50 disabled:cursor-not-allowed"
              onClick={handleGoBack}
              disabled={!wsConnected}
              title="Go back"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              className="h-7 w-7 rounded hover:bg-gray-100 grid place-items-center disabled:opacity-50 disabled:cursor-not-allowed"
              onClick={handleGoForward}
              disabled={!wsConnected}
              title="Go forward"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* URL box */}
          <div className={`flex items-center flex-1 px-4 py-1.5 bg-gray-50 rounded-full border ${isEditingUrl ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}>
            <Lock className="w-3.5 h-3.5 mr-2 text-emerald-600" />
            <input
              ref={urlInputRef}
              value={wsConnected ? (isEditingUrl ? editedUrl : currentUrl == "about:blank" ? "Connecting..." : currentUrl) : 'Connecting…'}
              onChange={(e) => setEditedUrl(e.target.value)}
              onFocus={handleUrlFocus}
              onBlur={handleUrlBlur}
              onKeyDown={handleUrlKeyDown}
              readOnly={!wsConnected}
              className="flex-1 bg-transparent text-xs truncate outline-none"
              placeholder="Enter URL and press Enter"
            />
          </div>

          {/* Reload button */}
          <button
            className="h-7 w-7 rounded-full hover:bg-gray-100 grid place-items-center disabled:opacity-50 disabled:cursor-not-allowed"
            onClick={() => {
              if (wsConnected && currentUrl && canvasProps.wsRef.current) {
                // Always reload directly
                const reloadCommand = {
                  id: `reload-${Date.now()}`,
                  type: 'execute',
                  payload: {
                    id: `reload-${Date.now()}`,
                    verb: 'RELOAD',
                    args: {
                      hardReload: false,
                      waitUntil: 'domcontentloaded',
                      timeout: 30000
                    }
                  }
                };
                canvasProps.wsRef.current.send(JSON.stringify(reloadCommand));

                // If recording, also send a recording event
                if (isRecording) {
                  const recordingEvent = {
                    type: 'process_recording_event',
                    id: `rec-event-${Date.now()}`,
                    event: {
                      timestamp: Date.now(),
                      eventType: 'reload',  // Backend expects 'eventType' not 'type'
                      data: { hardReload: false }
                    }
                  };

                  // Send recording event directly via WebSocket
                  canvasProps.wsRef.current.send(JSON.stringify(recordingEvent));
                }
              }
            }}
            disabled={!wsConnected}
            title="Reload page"
          >
            {wsConnected ? <RefreshCw className="h-4 w-4" /> : <div className="h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-gray-600" />}

          </button>

          {/* WS indicator */}
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              wsConnected ? 'bg-emerald-500 shadow-sm shadow-emerald-200' : 'bg-gray-400 animate-pulse'
            }`}
          />
        </div>


        {/* Canvas Container with Recording Indicator */}
        <div className="relative">
          {/* Canvas - StudioCanvas handles its own aspect ratio */}
          <StudioCanvas
            {...canvasProps}
            onFrameReceived={onFrameReceived}
          />

          {/* Recording Indicator Overlay */}
          {isRecording && (
            <>
              {/* Red border overlay */}
              <div className="absolute inset-0 pointer-events-none">
                <div className="absolute inset-0 border-4 border-red-500 animate-pulse" />
              </div>

              {/* Recording badge */}
              <div className="absolute top-4 right-4 pointer-events-none">
                <div className="flex items-center gap-2 bg-red-500 text-white px-3 py-1.5 rounded-full shadow-lg animate-pulse">
                  <div className="w-3 h-3 bg-white rounded-full" />
                  <span className="text-sm font-medium">Recording</span>
                  {recordedEventCount > 0 && (
                    <span className="text-xs bg-red-600 px-1.5 py-0.5 rounded-full">
                      {recordedEventCount}
                    </span>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
