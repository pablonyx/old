'use client';

import {  useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@shared/ui/button';

interface StudioDebugPanelProps {
  wsDebug: string[];
  isOpen: boolean;
  onToggle: () => void;
}

export default function StudioDebugPanel({
  wsDebug,
  isOpen,
  onToggle
}: StudioDebugPanelProps) {
  const debugEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll debug to bottom when new messages arrive
  useEffect(() => {
    if (isOpen && debugEndRef.current) {
      debugEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [wsDebug, isOpen]);

  return (
    <div className="border-t border-gray-200">
      <div
        className="flex cursor-pointer items-center justify-between p-2 hover:bg-gray-50"
        onClick={onToggle}
      >
        <h3 className="text-sm font-semibold">Debug Panel</h3>
        <Button variant="ghost" size="sm">
          {isOpen ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </Button>
      </div>

      {isOpen && (
        <div className="h-40 overflow-auto bg-gray-800 p-2 text-sm text-gray-200">
          {wsDebug.map((msg, idx) => (
            <div key={idx} className="mb-1">
              <span className="text-gray-400">[{new Date().toLocaleTimeString()}]</span> {msg}
            </div>
          ))}
          <div ref={debugEndRef} />
        </div>
      )}
    </div>
  );
}
