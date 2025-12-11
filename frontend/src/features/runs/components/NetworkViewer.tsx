'use client';

import React, { useMemo, useState } from 'react';
import { ScrollArea } from '@/shared/ui';
import { cn } from '@/lib/utils';
import { Copy, X } from 'lucide-react';
import { Button } from '@/shared/ui';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { generateCurlCommand } from '../lib/curlGenerator';

interface HarEntry {
  startedDateTime: string;
  time: number;
  request: {
    method: string;
    url: string;
    headers?: { name: string; value: string }[];
    postData?: {
      mimeType: string;
      text: string;
    };
  };
  response: {
    status: number;
    statusText: string;
    content: {
      size: number;
      mimeType: string;
      text?: string;
    };
    headers?: { name: string; value: string }[];
  };
  stepId?: string;
  stepInfo?: {
    type: string;
    description: string;
    status: string;
  };
}

interface NetworkViewerProps {
  data?: {
    log: {
      entries: HarEntry[];
    };
  } | string;
  timeRange?: {
    start: Date;
    end: Date;
  } | null;
  highlightedStepId?: string;
  onLogRef?: (stepId: string, index: number, element: HTMLDivElement | null) => void;
}

export function NetworkViewer({ data, timeRange, highlightedStepId, onLogRef }: NetworkViewerProps) {
  const [selectedEntry, setSelectedEntry] = useState<{ entry: HarEntry; index: number } | null>(null);

  // Parse HAR data if it's a string
  const harData = useMemo(() => {
    if (!data) return null;

    if (typeof data === 'string') {
      try {
        return JSON.parse(data) as { log: { entries: HarEntry[] } };
      } catch {
        return null;
      }
    }

    return data;
  }, [data]);

  // Filter entries by time range if provided
  const filteredEntries = useMemo(() => {
    if (!harData?.log?.entries) return [];

    if (!timeRange) return harData.log.entries;

    return harData.log.entries.filter(entry => {
      const entryTime = new Date(entry.startedDateTime);
      return entryTime >= timeRange.start && entryTime <= timeRange.end;
    });
  }, [harData, timeRange]);

  const getStatusColor = (status: number) => {
    if (status >= 200 && status < 300) return 'text-emerald-600 dark:text-emerald-400';
    if (status >= 300 && status < 400) return 'text-amber-600 dark:text-amber-400';
    if (status >= 400 && status < 500) return 'text-orange-600 dark:text-orange-400';
    if (status >= 500) return 'text-rose-600 dark:text-rose-400';
    return 'text-stone-600 dark:text-stone-400';
  };

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  };

  const formatDuration = (ms: number) => {
    if (ms < 1000) return `${Math.round(ms)}ms`;
    return `${(ms / 1000).toFixed(2)}s`;
  };

  const getMethodColor = (method: string) => {
    const colors: Record<string, string> = {
      GET: 'text-sky-600 dark:text-sky-400',
      POST: 'text-emerald-600 dark:text-emerald-400',
      PUT: 'text-amber-600 dark:text-amber-400',
      DELETE: 'text-rose-600 dark:text-rose-400',
      PATCH: 'text-purple-600 dark:text-purple-400',
    };
    return colors[method] || 'text-stone-600 dark:text-stone-400';
  };

  const copyCurl = () => {
    if (!selectedEntry) return;
    const curl = generateCurlCommand(selectedEntry.entry);
    navigator.clipboard.writeText(curl);
  };

  if (filteredEntries.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground bg-stone-50 dark:bg-stone-900/50">
        <p>No network requests {timeRange ? 'for this step' : 'available'}</p>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-stone-50 dark:bg-stone-900/95">
      {/* Network Request List */}
      <div className={cn(
        "overflow-hidden transition-all duration-200",
        selectedEntry ? "h-1/2" : "h-full"
      )}>
        <ScrollArea className="h-full">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-white dark:bg-stone-900 border-b border-stone-200 dark:border-stone-800 z-10">
              <tr>
                <th className="text-left p-3 font-medium">Method</th>
                <th className="text-left p-3 font-medium">Status</th>
                <th className="text-left p-3 font-medium">URL</th>
                <th className="text-left p-3 font-medium">Step</th>
                <th className="text-right p-3 font-medium">Size</th>
                <th className="text-right p-3 font-medium">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
              {filteredEntries.map((entry, index) => {
                const url = new URL(entry.request.url);
                const path = url.pathname + url.search;
                const isSelected = selectedEntry?.index === index;
                const isHighlighted = highlightedStepId && entry.stepId === highlightedStepId;

                return (
                  <tr
                    key={index}
                    ref={(el) => {
                      if (onLogRef && entry.stepId) {
                        onLogRef(entry.stepId, index, el as HTMLDivElement | null);
                      }
                    }}
                    className={cn(
                      "hover:bg-stone-100 dark:hover:bg-stone-800/50 transition-colors cursor-pointer",
                      isSelected && "bg-stone-100 dark:bg-stone-800",
                      isHighlighted && "bg-amber-50 dark:bg-amber-900/20 ring-2 ring-amber-400 dark:ring-amber-600",
                      index % 2 === 0 && !isHighlighted && "bg-white dark:bg-stone-900/50"
                    )}
                    onClick={() => setSelectedEntry({ entry, index })}
                  >
                    <td className="p-3">
                      <span className={cn("font-medium", getMethodColor(entry.request.method))}>
                        {entry.request.method}
                      </span>
                    </td>
                    <td className="p-3">
                      <span className={cn("font-medium", getStatusColor(entry.response.status))}>
                        {entry.response.status}
                      </span>
                    </td>
                    <td className="p-3">
                      <span className="truncate block max-w-md" title={entry.request.url}>
                        {path}
                      </span>
                    </td>
                    <td className="p-3">
                      {entry.stepInfo ? (
                        <div className="flex items-center gap-1">
                          <span className={cn(
                            "inline-flex items-center px-2 py-0.5 rounded text-xs font-medium",
                            entry.stepInfo.status === 'passed' && "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
                            entry.stepInfo.status === 'failed' && "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
                            entry.stepInfo.status === 'error' && "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400",
                            !['passed', 'failed', 'error'].includes(entry.stepInfo.status) && "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-400"
                          )}>
                            {entry.stepInfo.type}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </td>
                    <td className="p-3 text-right text-muted-foreground">
                      {formatSize(entry.response.content.size)}
                    </td>
                    <td className="p-3 text-right text-muted-foreground">
                      {formatDuration(entry.time)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollArea>
      </div>

      {/* Details Panel - Always visible when item selected */}
      {selectedEntry && (
        <div className="h-full border-t-2 border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900/50 flex flex-col shadow-lg">
          <div className="flex-1 flex flex-col min-h-0">
            {/* Panel Header */}
            <div className="flex-shrink-0 flex items-center justify-between p-4 border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/70">
              <div className="flex items-center gap-3">
                <span className={cn("font-medium", getMethodColor(selectedEntry.entry.request.method))}>
                  {selectedEntry.entry.request.method}
                </span>
                <span className="text-sm text-muted-foreground truncate max-w-lg">
                  {selectedEntry.entry.request.url}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={copyCurl}>
                  <Copy className="h-3 w-3 mr-2" />
                  Copy as cURL
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedEntry(null)}
                >
                  <X className="h-3 w-3" />
                </Button>
              </div>
            </div>

            {/* Tabs for different sections */}
            <Tabs defaultValue="headers" className="flex-1 flex flex-col min-h-0">
              <TabsList className="flex-shrink-0 w-full justify-start rounded-none border-b border-stone-200 dark:border-stone-800 px-3 bg-stone-50 dark:bg-stone-900">
                <TabsTrigger value="headers">Headers</TabsTrigger>
                <TabsTrigger value="request">Request</TabsTrigger>
                <TabsTrigger value="response">Response</TabsTrigger>
              </TabsList>

              <div className="flex-1 min-h-0">
                <TabsContent value="headers" className="h-full m-0">
                  <ScrollArea className="h-full p-4">
                    <div className="space-y-6">
                      <div>
                        <h4 className="font-semibold mb-3 text-stone-900 dark:text-stone-100">Request Headers</h4>
                        <div className="space-y-1">
                          {selectedEntry.entry.request.headers?.map((header, i) => (
                            <div key={i} className="flex gap-2 text-xs font-mono">
                              <span className="font-semibold text-stone-600 dark:text-stone-400 min-w-[200px]">
                                {header.name}:
                              </span>
                              <span className="text-stone-800 dark:text-stone-200 break-all">{header.value}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <h4 className="font-semibold mb-3 text-stone-900 dark:text-stone-100">Response Headers</h4>
                        <div className="space-y-1">
                          {selectedEntry.entry.response.headers?.map((header, i) => (
                            <div key={i} className="flex gap-2 text-xs font-mono">
                              <span className="font-semibold text-stone-600 dark:text-stone-400 min-w-[200px]">
                                {header.name}:
                              </span>
                              <span className="text-stone-800 dark:text-stone-200 break-all">{header.value}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </ScrollArea>
                </TabsContent>

                <TabsContent value="request" className="h-full m-0">
                  <ScrollArea className="h-full">
                    <div className="p-4">
                      {selectedEntry.entry.request.postData?.text ? (
                        <pre className="text-xs font-mono whitespace-pre-wrap break-all bg-stone-100 dark:bg-stone-800/50 p-3 rounded-lg">
                        {(() => {
                          try {
                            return JSON.stringify(
                              JSON.parse(selectedEntry.entry.request.postData.text),
                              null,
                              2
                            );
                          } catch {
                            return selectedEntry.entry.request.postData.text;
                          }
                        })()}
                        </pre>
                      ) : (
                        <p className="text-muted-foreground text-sm">No request body</p>
                      )}
                    </div>
                  </ScrollArea>
                </TabsContent>

                <TabsContent value="response" className="h-full m-0">
                  <ScrollArea className="h-full">
                    <div className="p-4">
                      {selectedEntry.entry.response.content?.text ? (
                        <pre className="text-xs font-mono whitespace-pre-wrap break-all bg-stone-100 dark:bg-stone-800/50 p-3 rounded-lg">
                        {(() => {
                          try {
                            return JSON.stringify(
                              JSON.parse(selectedEntry.entry.response.content.text),
                              null,
                              2
                            );
                          } catch {
                            return selectedEntry.entry.response.content.text;
                          }
                        })()}
                        </pre>
                      ) : (
                        <p className="text-muted-foreground text-sm">No response body available</p>
                      )}
                    </div>
                  </ScrollArea>
                </TabsContent>
              </div>
            </Tabs>
          </div>
        </div>
      )}
    </div>
  );
}
