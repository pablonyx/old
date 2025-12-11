'use client';

import React, { useState, useMemo } from 'react';
import { Card, CardHeader, CardContent } from '@/shared/ui/card';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { AlertCircle, Download, Search, Filter } from 'lucide-react';
import { Input } from '@/shared/ui/input';
import { useConsoleLogs } from '../hooks';
import { BasicLoader } from '@/shared/ui/loader';

interface ConsolePanelProps {
  runId: string;
}

interface ConsoleEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'debug' | 'log';
  message: string;
  args?: any[];
}

interface LogEntryProps {
  entry: ConsoleEntry;
}

const LogEntry: React.FC<LogEntryProps> = ({ entry }) => {
  const getLevelColor = (level: string) => {
    switch (level.toLowerCase()) {
      case 'error':
        return 'text-red-600 bg-red-50';
      case 'warn':
        return 'text-yellow-700 bg-yellow-50';
      case 'info':
        return 'text-blue-600 bg-blue-50';
      case 'debug':
        return 'text-gray-600 bg-gray-50';
      default:
        return 'text-gray-800 bg-white';
    }
  };

  const getLevelIcon = (level: string) => {
    switch (level.toLowerCase()) {
      case 'error':
        return '❌';
      case 'warn':
        return '⚠️';
      case 'info':
        return 'ℹ️';
      case 'debug':
        return '🐛';
      default:
        return '📝';
    }
  };

  const formatTimestamp = (timestamp: string) => {
    try {
      return new Date(timestamp).toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        fractionalSecondDigits: 3,
      });
    } catch {
      return timestamp;
    }
  };

  const formatMessage = (message: string, args: any[] = []) => {
    if (args.length === 0) return message;

    // Simple string interpolation for common patterns
    let formatted = message;
    args.forEach((arg, index) => {
      const argStr = typeof arg === 'object' ? JSON.stringify(arg, null, 2) : String(arg);
      formatted = formatted.replace(`%${index + 1}`, argStr);
      formatted = formatted.replace('%s', argStr);
      formatted = formatted.replace('%d', argStr);
      formatted = formatted.replace('%o', argStr);
    });

    return formatted;
  };

  return (
    <div className={`border-b border-gray-100 p-2 font-mono text-sm ${getLevelColor(entry.level)}`}>
      <div className="flex items-start space-x-2">
        <span className="text-xs text-gray-500 font-sans">
          {formatTimestamp(entry.timestamp)}
        </span>
        <span className="text-xs">{getLevelIcon(entry.level)}</span>
        <span className="text-xs font-sans font-medium uppercase">
          {entry.level}
        </span>
        <div className="flex-1 min-w-0">
          <pre className="whitespace-pre-wrap break-words text-xs">
            {formatMessage(entry.message, entry.args)}
          </pre>
        </div>
      </div>
    </div>
  );
};

export const ConsolePanel: React.FC<ConsolePanelProps> = ({ runId }) => {
  const { data: logsData, isLoading, error } = useConsoleLogs(runId);
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');

  const parsedLogs = useMemo(() => {
    if (!logsData || typeof logsData !== 'string') return [];

    try {
      // Parse NDJSON (newline-delimited JSON)
      const lines = logsData.trim().split('\n');
      return lines
        .filter(line => line.trim())
        .map(line => {
          try {
            return JSON.parse(line) as ConsoleEntry;
          } catch {
            // Fallback for malformed JSON lines
            return {
              timestamp: new Date().toISOString(),
              level: 'info' as const,
              message: line,
              args: [],
            };
          }
        });
    } catch {
      return [];
    }
  }, [logsData]);

  const filteredLogs = useMemo(() => {
    let filtered = parsedLogs;

    // Apply level filter
    if (levelFilter !== 'all') {
      filtered = filtered.filter(entry => entry.level === levelFilter);
    }

    // Apply search filter
    if (searchTerm) {
      const searchLower = searchTerm.toLowerCase();
      filtered = filtered.filter(entry =>
        entry.message.toLowerCase().includes(searchLower) ||
        (entry.args && entry.args.some(arg =>
          String(arg).toLowerCase().includes(searchLower)
        ))
      );
    }

    return filtered;
  }, [parsedLogs, levelFilter, searchTerm]);

  const handleDownloadLogs = () => {
    if (!logsData) return;

    const blob = new Blob([logsData], { type: 'application/x-ndjson' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `console-${runId}.ndjson`;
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
            <p className="mt-4 text-gray-500">Loading console logs...</p>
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
          <p>Failed to load console logs</p>
          <p className="mt-2 text-sm text-gray-500">{(error as Error).message}</p>
        </CardContent>
      </Card>
    );
  }

  if (parsedLogs.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center p-8 text-center">
          <AlertCircle className="mb-2 h-8 w-8 text-gray-400" />
          <p className="text-gray-500">No console logs found</p>
          <p className="mt-2 text-sm text-gray-400">
            Console logs are captured during test execution.
          </p>
        </CardContent>
      </Card>
    );
  }

  const levelCounts = parsedLogs.reduce((acc, entry) => {
    acc[entry.level] = (acc[entry.level] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  return (
    <div className="space-y-4">
      {/* Controls */}
      <Card>
        <CardHeader className="border-b">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <h3 className="text-sm font-medium">Console Logs</h3>
              <span className="text-sm text-gray-500">
                {filteredLogs.length} of {parsedLogs.length} entries
              </span>
            </div>
            <div className="flex items-center space-x-2">
              {/* Search */}
              <div className="relative">
                <Search className="absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  placeholder="Search logs..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-8 w-48"
                />
              </div>

              {/* Level Filter */}
              <Select value={levelFilter} onValueChange={setLevelFilter}>
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Levels</SelectItem>
                  <SelectItem value="error">
                    Error {levelCounts.error ? `(${levelCounts.error})` : ''}
                  </SelectItem>
                  <SelectItem value="warn">
                    Warn {levelCounts.warn ? `(${levelCounts.warn})` : ''}
                  </SelectItem>
                  <SelectItem value="info">
                    Info {levelCounts.info ? `(${levelCounts.info})` : ''}
                  </SelectItem>
                  <SelectItem value="debug">
                    Debug {levelCounts.debug ? `(${levelCounts.debug})` : ''}
                  </SelectItem>
                  <SelectItem value="log">
                    Log {levelCounts.log ? `(${levelCounts.log})` : ''}
                  </SelectItem>
                </SelectContent>
              </Select>

              <Button variant="outline" size="sm" onClick={handleDownloadLogs}>
                <Download className="h-4 w-4 mr-1" />
                Download
              </Button>
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* Logs */}
      <Card>
        <CardContent className="p-0">
          {filteredLogs.length === 0 ? (
            <div className="p-8 text-center text-gray-500">
              <Filter className="h-8 w-8 mx-auto mb-2 text-gray-400" />
              <p>No logs match your current filters</p>
              <p className="text-sm text-gray-400 mt-1">
                Try adjusting your search or level filter.
              </p>
            </div>
          ) : (
            <div className="max-h-[500px] overflow-y-auto">
              {filteredLogs.map((entry, index) => (
                <LogEntry key={index} entry={entry} />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
