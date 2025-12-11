'use client';

import React, { useMemo } from 'react';
import { Globe, ArrowDown, Clock, ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@shared/ui/badge';
import { ScrollArea } from '@shared/ui/scroll-area';
import { Card, CardContent } from '@shared/ui/card';
import type { ReplayTimeline, TimelineEntry } from '@/generated';

interface SyncedNetworkPanelProps {
  timeline: ReplayTimeline;
  currentFrame: number;
}

interface NetworkEvent {
  frameNumber: number;
  timestamp: number;
  method: string;
  url: string;
  status?: number;
  statusText?: string;
  contentType?: string;
  size?: number;
  duration?: number;
  error?: string;
  requestHeaders?: Record<string, string>;
  responseHeaders?: Record<string, string>;
}

const getMethodColor = (method: string) => {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'bg-blue-100 text-blue-800';
    case 'POST':
      return 'bg-green-100 text-green-800';
    case 'PUT':
      return 'bg-yellow-100 text-yellow-800';
    case 'DELETE':
      return 'bg-red-100 text-red-800';
    case 'PATCH':
      return 'bg-purple-100 text-purple-800';
    default:
      return 'bg-gray-100 text-gray-800';
  }
};

const getStatusColor = (status: number) => {
  if (status >= 200 && status < 300) return 'text-green-600';
  if (status >= 300 && status < 400) return 'text-yellow-600';
  if (status >= 400 && status < 500) return 'text-red-600';
  if (status >= 500) return 'text-red-700';
  return 'text-gray-600';
};

const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
};

const formatUrl = (url: string) => {
  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname;
    const search = urlObj.search;
    return {
      domain: urlObj.hostname,
      path: pathname + search,
      full: url
    };
  } catch {
    return {
      domain: '',
      path: url,
      full: url
    };
  }
};

export const SyncedNetworkPanel: React.FC<SyncedNetworkPanelProps> = ({
  timeline,
  currentFrame
}) => {
  // Extract and filter network events up to current frame
  const networkEvents: NetworkEvent[] = useMemo(() => {
    const events: NetworkEvent[] = [];

    timeline.entries.forEach((entry: TimelineEntry) => {
      if (entry.type === 'network' && entry.frameNumber <= currentFrame) {
        // Parse network event data
        const data = entry.data;
        events.push({
          frameNumber: entry.frameNumber,
          timestamp: entry.timestamp,
          method: data.method || 'UNKNOWN',
          url: data.url || '',
          status: data.status,
          statusText: data.statusText,
          contentType: data.contentType,
          size: data.size,
          duration: data.duration,
          error: data.error,
          requestHeaders: data.requestHeaders,
          responseHeaders: data.responseHeaders,
        });
      }
    });

    // Sort by timestamp (most recent first for replay view)
    return events.sort((a, b) => b.timestamp - a.timestamp);
  }, [timeline, currentFrame]);

  const totalRequests = networkEvents.length;
  const errorCount = networkEvents.filter(e => e.error || (e.status && e.status >= 400)).length;
  const totalSize = networkEvents.reduce((sum, e) => sum + (e.size || 0), 0);

  return (
    <div className="h-full flex flex-col bg-white">
      {/* Header with stats */}
      <div className="p-4 border-b bg-gray-50">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Globe className="h-4 w-4 text-gray-600" />
            <h3 className="text-sm font-medium text-gray-900">Network Activity</h3>
          </div>
          <div className="flex items-center space-x-4 text-xs text-gray-500">
            <span>{totalRequests} requests</span>
            {errorCount > 0 && (
              <span className="text-red-600">{errorCount} errors</span>
            )}
            {totalSize > 0 && (
              <span>{formatSize(totalSize)} transferred</span>
            )}
          </div>
        </div>
      </div>

      {/* Network events list */}
      <ScrollArea className="flex-1">
        {networkEvents.length === 0 ? (
          <div className="flex items-center justify-center h-32 text-gray-500">
            <div className="text-center">
              <Globe className="h-8 w-8 mx-auto mb-2 text-gray-400" />
              <p className="text-sm">No network activity</p>
              <p className="text-xs text-gray-400 mt-1">
                Frame {currentFrame}
              </p>
            </div>
          </div>
        ) : (
          <div className="p-2 space-y-1">
            {networkEvents.map((event, index) => {
              const { domain, path } = formatUrl(event.url);
              const isRecent = event.frameNumber === currentFrame;
              const hasError = event.error || (event.status && event.status >= 400);

              return (
                <Card
                  key={index}
                  className={cn(
                    'transition-all duration-200 hover:shadow-sm',
                    isRecent && 'ring-2 ring-blue-500 ring-offset-1',
                    hasError && 'border-red-200 bg-red-50/50'
                  )}
                >
                  <CardContent className="p-3">
                    <div className="flex items-start justify-between mb-2">
                      <div className="flex items-center space-x-2 flex-1 min-w-0">
                        <Badge
                          variant="secondary"
                          className={cn('text-xs px-2 py-0.5 font-mono', getMethodColor(event.method))}
                        >
                          {event.method}
                        </Badge>

                        {event.status && (
                          <span className={cn(
                            'text-xs font-mono font-medium',
                            getStatusColor(event.status)
                          )}>
                            {event.status}
                          </span>
                        )}

                        <div className="flex items-center space-x-1 text-xs text-gray-500">
                          <Clock className="h-3 w-3" />
                          <span>Frame {event.frameNumber}</span>
                        </div>
                      </div>

                      <div className="flex items-center space-x-2 text-xs text-gray-500">
                        {event.duration && (
                          <span>{event.duration}ms</span>
                        )}
                        {event.size && (
                          <span>{formatSize(event.size)}</span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center space-x-2">
                        <span className="text-xs text-gray-500 font-medium">{domain}</span>
                        <ExternalLink
                          className="h-3 w-3 text-gray-400 cursor-pointer hover:text-gray-600"
                          onClick={() => window.open(event.url, '_blank')}
                        />
                      </div>
                      <div className="text-sm font-mono text-gray-900 break-all">
                        {path}
                      </div>

                      {event.contentType && (
                        <div className="text-xs text-gray-500">
                          {event.contentType}
                        </div>
                      )}

                      {event.error && (
                        <div className="text-xs text-red-600 font-medium mt-2 p-2 bg-red-50 rounded">
                          <span className="inline-flex items-center space-x-1">
                            <ArrowDown className="h-3 w-3" />
                            <span>Error: {event.error}</span>
                          </span>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </ScrollArea>

      {/* Frame indicator */}
      <div className="px-4 py-2 border-t bg-gray-50 text-xs text-gray-500">
        Showing network activity up to frame {currentFrame}
      </div>
    </div>
  );
};
