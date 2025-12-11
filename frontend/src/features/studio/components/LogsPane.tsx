import React, { useEffect, useRef, useState, useMemo } from 'react';
import { LogEvent } from '../context/RunSession';
import { ScrollArea } from '@shared/ui/scroll-area';
import { ChevronsDown, Brain, Lightbulb, Search, MousePointer, CheckCircle, XCircle, Clock, Wrench } from 'lucide-react';


// Helper function to render AI event details
function renderAIEventDetails(data: any) {
  // Handle nested structure from WebSocket
  const eventData = (data as any).data || data;

  if (data.event === 'ai_substep') {
    const substep = eventData.substep;
    return (
      <div className="space-y-2">
        <div className="font-medium text-purple-700">Step: {eventData.stepId}</div>
        {substep?.type === 'thinking' && (
          <>
            <div className="font-medium">Thinking:</div>
            <div className="text-sm whitespace-pre-wrap">{substep.content}</div>
          </>
        )}
        {substep?.type === 'analyzing' && (
          <>
            <div className="font-medium">Analyzing:</div>
            <div className="text-sm whitespace-pre-wrap">{substep.content}</div>
          </>
        )}
        {substep?.type === 'action' && (
          <>
            <div>Action: {substep.verb}</div>
            {substep.selector && <div>Selector: <code className="bg-purple-100 px-1 rounded">{substep.selector}</code></div>}
            {substep.value && <div>Value: {substep.value}</div>}
            {substep.error && <div className="text-red-600">Error: {substep.error}</div>}
          </>
        )}
        {substep?.type === 'result' && (
          <>
            <div className="font-medium">Result:</div>
            <div className="text-sm">{substep.content || substep.message}</div>
          </>
        )}
        {substep?.type === 'tool_call' && (
          <>
            <div className="font-medium">Tool Call:</div>
            <div className="text-sm">{substep.content}</div>
            {substep.metadata?.tool_name && <div className="text-xs text-gray-500">Tool: {substep.metadata.tool_name}</div>}
          </>
        )}
        {substep?.type === 'tool_result' && (
          <>
            <div className="font-medium">Tool Result:</div>
            <div className="text-sm">{substep.content || 'Completed'}</div>
            {substep.metadata?.status && <div className="text-xs text-gray-500">Status: {substep.metadata.status}</div>}
          </>
        )}
        {substep?.type === 'reasoning' && (
          <>
            <div className="font-medium">Reasoning:</div>
            <div className="text-sm">{substep.content}</div>
            {substep.metadata?.iteration && <div className="text-xs text-gray-500">Iteration: {substep.metadata.iteration}</div>}
          </>
        )}
        {substep?.type === 'text' && (
          <>
            <div className="text-sm whitespace-pre-wrap">{substep.content}</div>
          </>
        )}
      </div>
    );
  } else if (data.event === 'ai_wait_status') {
    return (
      <div className="space-y-2">
        <div className="font-medium text-purple-700">Step: {eventData.stepId}</div>
        {eventData.iteration !== undefined && <div>Iteration: {eventData.iteration}</div>}
        {eventData.reasoning && <div className="text-sm">Reasoning: {eventData.reasoning}</div>}
        {eventData.conditionMet !== undefined && (
          <div>Condition Met: <span className={`font-medium ${eventData.conditionMet ? 'text-green-600' : 'text-amber-600'}`}>
            {eventData.conditionMet ? 'Yes' : 'No'}
          </span></div>
        )}
      </div>
    );
  }
  return null;
}

// Helper function to get AI substep icon
function getAISubstepIcon(data: any): React.ReactNode {
  const eventData = (data as any).data || data;

  if (data.event === 'ai_substep' && eventData.substep) {
    const substep = eventData.substep;
    switch (substep.type) {
      case 'thinking':
        return <Lightbulb className="w-3 h-3" />;
      case 'analyzing':
        return <Search className="w-3 h-3" />;
      case 'action':
        return <MousePointer className="w-3 h-3" />;
      case 'result':
        return substep.success ? <CheckCircle className="w-3 h-3" /> : <XCircle className="w-3 h-3" />;
      case 'tool_call':
        return <Wrench className="w-3 h-3" />;
      case 'tool_result':
        return <CheckCircle className="w-3 h-3" />;
      case 'reasoning':
        return <Lightbulb className="w-3 h-3" />;
      case 'text':
        return <Brain className="w-3 h-3" />;
      default:
        return <Brain className="w-3 h-3" />;
    }
  } else if (data.event === 'ai_wait_status') {
    return <Clock className="w-3 h-3" />;
  }

  return <Brain className="w-3 h-3" />;
}

const LEVEL_SCHEME: Record<string, { rail: string; chip: string; text: string; icon?: React.ReactNode }> = {
  error: { rail: 'border-red-400', chip: 'bg-red-50 text-red-600', text: 'text-red-600' },
  warn: { rail: 'border-amber-400', chip: 'bg-amber-50 text-amber-600', text: 'text-amber-600' },
  info: { rail: 'border-blue-400', chip: 'bg-blue-50 text-blue-600', text: 'text-blue-600' },
  debug: { rail: 'border-slate-400', chip: 'bg-slate-50 text-slate-600', text: 'text-slate-600' },
  ai: { rail: 'border-purple-400', chip: 'bg-purple-50 text-purple-600', text: 'text-purple-600' },
};

const LogLine = React.memo(function LogLine(props: { log: LogEvent }) {
  const { log } = props;
  const [open, setOpen] = useState(false);
  const ts = new Date(log.ts).toLocaleTimeString();
  const scheme = LEVEL_SCHEME[log.level] ?? LEVEL_SCHEME.info;

  // Get AI-specific icon if this is an AI event
  const aiIcon = log.level === 'ai' && log.data ? getAISubstepIcon(log.data) : scheme.icon;

  // Special rendering for AI reasoning events
  const isAIEvent = log.level === 'ai';

  // Generate message for AI events if empty
  let displayMessage = log.message;
  if (isAIEvent && !displayMessage && log.data) {
    const eventData = (log.data as any).data || log.data;
    if ((log.data as any).event === 'ai_wait_status') {
      const iteration = eventData.iteration ?? 0;
      const conditionMet = eventData.conditionMet;
      if (iteration === 0) {
        displayMessage = '[AI Wait] Starting evaluation...';
      } else if (conditionMet) {
        displayMessage = `[AI Wait] Condition met after ${iteration} iteration${iteration !== 1 ? 's' : ''}`;
      } else {
        displayMessage = `[AI Wait] Evaluating condition (iteration ${iteration})`;
      }
    } else if ((log.data as any).event === 'ai_substep') {
      // Don't override the message - it should already be set by aiEventToLogEntry
      displayMessage = log.message || '[AI Step] Processing...';
    }
  }

  return (
    <>
      <div
        onClick={() => log.data && setOpen(o => !o)}
        className={`group border-l-2 ${scheme.rail} hover:bg-slate-50
                    grid grid-cols-[max-content_90px_1fr] items-start gap-4
                    px-4 py-2 cursor-pointer select-none transition-colors`}
      >
        {/* ts column (fixed 85 px) */}
        <span className="text-slate-500 whitespace-nowrap font-mono text-xs">{ts}</span>

        {/* level chip (fixed 90 px) */}
        <span
          className={`justify-self-start px-2 py-0.5 rounded text-[10px] uppercase tracking-wide font-medium
                      ${scheme.chip} ${aiIcon ? 'flex items-center gap-1' : ''}`}
        >
          {aiIcon}
          {log.level}
        </span>

        {/* message (fills remaining space) */}
        <span className="text-slate-700 break-words font-inter text-sm">{displayMessage}</span>
      </div>

      {open && log.data && (
        <div className="ml-[calc(85px+90px)] mr-4 mb-3">
          {isAIEvent && log.data ? (
            <div className="bg-purple-50 border border-purple-200 p-3 rounded text-[12px] text-slate-700">
              {renderAIEventDetails(log.data)}
            </div>
          ) : (
            <pre className="bg-slate-50 border border-slate-100 p-3 rounded text-[12px] font-mono text-slate-700 overflow-x-auto">
              {JSON.stringify(log.data, null, 2)}
            </pre>
          )}
        </div>
      )}
    </>
  );
});

export function LogsPane({ logs }: { logs: LogEvent[] }) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const logsLengthRef = useRef(0);

  // Memoize logs rendering to prevent unnecessary re-renders
  const logItems = useMemo(() => {
    return logs.map((log, i) => (
      // Use a more stable key based on timestamp and index to prevent unnecessary re-renders
      <LogLine key={`${log.ts}-${i}`} log={log} />
    ));
  }, [logs]);

  /* keep view pinned unless user manually scrolls up */
  useEffect(() => {
    // Only scroll if logs length has changed and auto-scroll is enabled
    if (autoScroll && logs.length !== logsLengthRef.current) {
      logsLengthRef.current = logs.length;
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs.length, autoScroll]);

  return (
    <div className="h-full max-h-10 flex flex-col bg-white font-sans text-[13px]">
      {/* header */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-slate-200 bg-slate-50 text-slate-600 text-xs">
        <span className="font-medium">{logs.length} events</span>
        <button
          onClick={() => setAutoScroll(v => !v)}
          className="flex items-center gap-1 hover:text-slate-900 transition-colors"
        >
          <ChevronsDown className="w-3.5 h-3.5" />
          {autoScroll ? 'Auto-scroll on' : 'Auto-scroll off'}
        </button>
      </div>


      <ScrollArea className="flex-1">
        {logs.length === 0 && (
          <p className="text-center text-slate-400 py-8 font-medium">No logs yet</p>
        )}

        {logItems}


        <div ref={bottomRef} />
      </ScrollArea>
    </div>
  );
}
