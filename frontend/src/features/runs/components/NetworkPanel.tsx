'use client';

import React, { useMemo, useState } from 'react';
import { Card, CardHeader, CardContent } from '@/shared/ui/card';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { AlertCircle, Download } from 'lucide-react';
import { useNetworkData } from '../hooks';
import { BasicLoader } from '@/shared/ui/loader';

interface NetworkPanelProps {
  runId: string;
}

interface HarEntry {
  startedDateTime: string;
  time: number;
  request: {
    method: string;
    url: string;
    headers: Array<{ name: string; value: string }>;
  };
  response: {
    status: number;
    statusText: string;
    headers: Array<{ name: string; value: string }>;
    content: {
      size: number;
      mimeType: string;
    };
  };
  timings: {
    blocked?: number;
    dns?: number;
    connect?: number;
    send?: number;
    wait?: number;
    receive?: number;
  };
}



interface WaterfallEntryProps {
  entry: HarEntry;
  startTime: number;
  maxTime: number;
}

const WaterfallEntry: React.FC<WaterfallEntryProps> = ({
  entry,
  startTime,
  maxTime
}) => {
  const entryStartTime = new Date(entry.startedDateTime).getTime();
  const relativeStart = entryStartTime - startTime;
  const duration = entry.time;

  // Calculate percentages for positioning
  const leftPercent = (relativeStart / maxTime) * 100;
  const widthPercent = (duration / maxTime) * 100;

  const getStatusColor = (status: number) => {
    if (status >= 200 && status < 300) return 'bg-green-500';
    if (status >= 300 && status < 400) return 'bg-yellow-500';
    if (status >= 400 && status < 500) return 'bg-red-500';
    if (status >= 500) return 'bg-red-700';
    return 'bg-gray-500';
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes}B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  };

  const formatUrl = (url: string) => {
    try {
      const urlObj = new URL(url);
      return urlObj.pathname + urlObj.search;
    } catch {
      return url;
    }
  };

  return (
    <div className="flex items-center border-b border-gray-100 hover:bg-gray-50 group">
      {/* Request Info */}
      <div className="flex-1 min-w-0 p-2 text-sm">
        <div className="flex items-center space-x-2">
          <span className={`inline-block w-2 h-2 rounded-full ${getStatusColor(entry.response.status)}`}></span>
          <span className="font-mono text-xs text-gray-500">{entry.request.method}</span>
          <span className="text-xs text-gray-500">{entry.response.status}</span>
        </div>
        <div className="truncate text-xs text-gray-700 mt-1" title={entry.request.url}>
          {formatUrl(entry.request.url)}
        </div>
        <div className="text-xs text-gray-500 mt-1">
          {formatSize(entry.response.content.size)} • {duration.toFixed(0)}ms
        </div>
      </div>

      {/* Waterfall Bar */}
      <div className="w-64 h-8 relative bg-gray-100 mx-2">
        <div
          className={`absolute h-full ${getStatusColor(entry.response.status)} opacity-70`}
          style={{
            left: `${leftPercent}%`,
            width: `${Math.max(widthPercent, 1)}%`
          }}
        ></div>
        <div className="absolute inset-0 flex items-center justify-center text-xs text-white font-medium">
          {duration > 50 ? `${duration.toFixed(0)}ms` : ''}
        </div>
      </div>
    </div>
  );
};

export const NetworkPanel: React.FC<NetworkPanelProps> = ({ runId }) => {
  const { data: harData, isLoading, error } = useNetworkData(runId);
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const processedData = useMemo(() => {
    if (!harData || !harData.log?.entries) return null;

    let entries: HarEntry[] = harData.log.entries;

    // Apply filters
    if (methodFilter !== 'all') {
      entries = entries.filter((entry: HarEntry) => entry.request.method === methodFilter);
    }

    if (statusFilter !== 'all') {
      const statusRange = statusFilter.split('-').map(Number);
      if (statusRange.length === 2) {
        entries = entries.filter((entry: HarEntry) =>
          entry.response.status >= statusRange[0] && entry.response.status < statusRange[1]
        );
      }
    }

    // Calculate timing boundaries
    const startTimes = entries.map((entry: HarEntry) => new Date(entry.startedDateTime).getTime());
    const minTime = Math.min(...startTimes);
    const maxTime = Math.max(...entries.map((entry: HarEntry, index: number) =>
      startTimes[index] + entry.time
    ));

    return {
      entries,
      startTime: minTime,
      maxTime: maxTime - minTime,
    };
  }, [harData, methodFilter, statusFilter]);

  const handleDownloadHar = () => {
    if (!harData) return;

    const blob = new Blob([JSON.stringify(harData, null, 2)], {
      type: 'application/json'
    });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `network-${runId}.har`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="p-8 text-center">
          <div className="flex flex-col items-center justify-center">
            <BasicLoader size={32} />
            <p className="mt-4 text-gray-500">Loading network data...</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center p-8 text-center text-red-500">
          <AlertCircle className="mb-2 h-8 w-8" />
          <p>Failed to load network data</p>
          <p className="mt-2 text-sm text-gray-500">{(error as Error).message}</p>
        </CardContent>
      </Card>
    );
  }

  if (!processedData || processedData.entries.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center p-8 text-center">
          <AlertCircle className="mb-2 h-8 w-8 text-gray-400" />
          <p className="text-gray-500">No network requests found</p>
          {(methodFilter !== 'all' || statusFilter !== 'all') && (
            <p className="mt-2 text-sm text-gray-400">
              Try adjusting your filters to see more results.
            </p>
          )}
        </CardContent>
      </Card>
    );
  }

  const uniqueMethods: string[] = Array.from(
    new Set(harData?.log?.entries?.map((entry: HarEntry) => entry.request.method) || [])
  ).sort() as string[];

  return (
    <div className="space-y-4">
      {/* Controls */}
      <Card>
        <CardHeader className="border-b">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <h3 className="text-sm font-medium">Network Requests</h3>
              <span className="text-sm text-gray-500">
                {processedData.entries.length} requests
              </span>
            </div>
            <div className="flex items-center space-x-2">
              {/* Method Filter */}
              <Select value={methodFilter} onValueChange={setMethodFilter}>
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Methods</SelectItem>
                  {uniqueMethods.map((method) => (
                    <SelectItem key={method} value={method}>{method}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Status Filter */}
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="200-300">2xx Success</SelectItem>
                  <SelectItem value="300-400">3xx Redirect</SelectItem>
                  <SelectItem value="400-500">4xx Error</SelectItem>
                  <SelectItem value="500-600">5xx Error</SelectItem>
                </SelectContent>
              </Select>

              <Button variant="outline" size="sm" onClick={handleDownloadHar}>
                <Download className="h-4 w-4 mr-1" />
                Download HAR
              </Button>
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* Waterfall Chart */}
      <Card>
        <CardContent className="p-0">
          <div className="max-h-[500px] overflow-y-auto">
            {/* Header */}
            <div className="sticky top-0 bg-gray-50 border-b">
              <div className="flex items-center">
                <div className="flex-1 p-2 text-xs font-medium text-gray-600">
                  Request
                </div>
                <div className="w-64 p-2 text-xs font-medium text-gray-600 text-center">
                  Timeline
                </div>
              </div>
            </div>

            {/* Entries */}
            {processedData.entries.map((entry, index) => (
              <WaterfallEntry
                key={index}
                entry={entry}
                startTime={processedData.startTime}
                maxTime={processedData.maxTime}
              />
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
