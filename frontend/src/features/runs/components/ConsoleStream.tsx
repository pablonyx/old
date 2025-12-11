'use client';

import React, { useMemo, useEffect, useRef } from 'react';
import { ScrollArea } from '@/shared/ui';
import { cn } from '@/lib/utils';
import { useConsoleLogs } from '../hooks';

interface ConsoleStreamProps {
  runId: string;
  currentTime: number;
  className?: string;
}

export function ConsoleStream({ runId, currentTime, className }: ConsoleStreamProps) {
  const { data: logs } = useConsoleLogs(runId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastLogCountRef = useRef(0);

  // Parse logs if they're in NDJSON format
  const parsedLogs = useMemo(() => {
    if (!logs) return [];

    if (typeof logs === 'string') {
      return logs
        .split('\n')
        .filter(line => line.trim())
        .map((line, index) => {
          try {
            return { ...JSON.parse(line), _index: index };
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    }

    return logs.map((log: any, index: number) => ({ ...log, _index: index }));
  }, [logs]);

  // Filter logs up to current time
  const visibleLogs = useMemo(() => {
    return parsedLogs.filter((log: any) => {
      const logTime = new Date(log.ts).getTime();
      const runStartTime = parsedLogs[0]?.ts ? new Date(parsedLogs[0].ts).getTime() : 0;
      const relativeLogTime = logTime - runStartTime;
      return relativeLogTime <= currentTime;
    });
  }, [parsedLogs, currentTime]);

  // Auto-scroll to bottom when new logs appear
  useEffect(() => {
    if (visibleLogs.length > lastLogCountRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
    lastLogCountRef.current = visibleLogs.length;
  }, [visibleLogs.length]);

  const getLevelColor = (level: string) => {
    switch (level.toLowerCase()) {
      case 'error':
        return 'text-red-400';
      case 'warn':
      case 'warning':
        return 'text-yellow-400';
      case 'info':
        return 'text-blue-400';
      case 'debug':
        return 'text-gray-500';
      default:
        return 'text-white/70';
    }
  };

  const formatTimestamp = (ts: string) => {
    const date = new Date(ts);
    return date.toLocaleTimeString('en-US', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3
    });
  };

  return (
    <ScrollArea className={cn("h-full", className)}>
      <div ref={scrollRef} className="p-4 font-mono text-xs space-y-1">
        {visibleLogs.length === 0 ? (
          <p className="text-white/40 text-center">No console output yet</p>
        ) : (
          visibleLogs.map((log: any) => (
            <div
              key={log._index}
              className="flex gap-2 hover:bg-white/5 px-2 py-0.5 rounded"
            >
              <span className="text-white/40 shrink-0">
                {formatTimestamp(log.ts)}
              </span>
              <span className={cn("shrink-0 font-semibold uppercase", getLevelColor(log.level))}>
                [{log.level}]
              </span>
              <span className="text-white/70 break-all">
                {log.message}
                {log.data && (
                  <span className="text-white/40 ml-2">
                    {typeof log.data === 'object' ? JSON.stringify(log.data) : log.data}
                  </span>
                )}
              </span>
            </div>
          ))
        )}
      </div>
    </ScrollArea>
  );
}
