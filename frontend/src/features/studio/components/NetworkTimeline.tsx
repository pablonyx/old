import { NetworkEvent } from '../context/RunSession';
import { ScrollArea } from '@shared/ui/scroll-area';
import {  ExternalLink } from 'lucide-react';

function NetRow(ev: NetworkEvent) {
  return (
    <div
      className={`border-l-2 hover:bg-slate-50 px-4 py-2 grid
                  grid-cols-[max-content_90px_70px_1fr] gap-4 items-start transition-colors
                  ${ev.phase==='request' ? 'border-blue-400'
                  : ev.phase==='response' ? 'border-green-400'
                  : 'border-red-400'}`}
    >
      {/* time */}
      <span className="text-slate-500 whitespace-nowrap font-mono text-xs">
        {new Date(ev.ts).toLocaleTimeString()}
      </span>

      {/* phase chip */}
      <span className={`px-2 py-0.5 rounded text-[10px] uppercase tracking-wide font-medium
        ${ev.phase==='request' ? 'bg-blue-50 text-blue-600'
        : ev.phase==='response' ? 'bg-green-50 text-green-600'
        : 'bg-red-50 text-red-600'}`}>
        {ev.phase}
      </span>

      {/* method / status */}
      <span className="font-mono text-xs text-slate-700">
        {ev.method}
        {ev.status !== undefined && (
          <span className={`ml-2 px-1.5 rounded text-[10px] font-medium
            ${ev.status < 300 ? 'bg-green-50 text-green-600'
            : ev.status < 400 ? 'bg-amber-50 text-amber-600'
            : 'bg-red-50 text-red-600'}`}>
            {ev.status}
          </span>
        )}
      </span>

      {/* URL (wraps) */}
      <div className="break-words text-slate-700 text-sm font-inter">
        <div className="flex items-center">
          <span className="truncate">{ev.url}</span>
          <a href={ev.url} target="_blank" rel="noopener noreferrer" className="ml-1 text-slate-400 hover:text-slate-600" onClick={e => e.stopPropagation()}>
            <ExternalLink size={12} />
          </a>
        </div>
        {ev.contentType && (
          <div className="text-[11px] text-slate-500 mt-1">{ev.contentType}</div>
        )}
        {ev.error && (
          <div className="text-[11px] text-red-500 mt-1 font-medium">{ev.error}</div>
        )}
      </div>
    </div>
  );
}

export function NetworkTimeline({ events }: { events: NetworkEvent[] }) {
  return (
    <div className="h-full flex flex-col bg-white font-sans text-[13px]">
      <div className="px-4 py-2 text-xs text-slate-600 font-medium border-b border-slate-200 bg-slate-50 flex justify-between">
        <span>{events.length} requests</span>
        <span className="text-slate-400">Network activity</span>
      </div>

      <ScrollArea className="flex-1">
        {events.length === 0 && (
          <div className="flex flex-col items-center justify-center h-40 text-slate-400">
            <p className="text-center text-sm font-medium">No network activity yet</p>
          </div>
        )}

        {events.map((ev, i) => (
          <NetRow key={i} {...ev} />
        ))}
      </ScrollArea>
    </div>
  );
}
