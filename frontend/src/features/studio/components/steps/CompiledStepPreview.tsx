'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight, Unlock } from 'lucide-react';
import { Button } from '@shared/ui/button';

interface CompiledStepPreviewProps {
  description: string;
  compiledPayload: string;
  onUnlock: () => void;
}

export function CompiledStepPreview({
  description,
  compiledPayload,
  onUnlock
}: CompiledStepPreviewProps) {
  const [showDetails, setShowDetails] = useState(false);

  let payload;
  try {
    payload = JSON.parse(compiledPayload);
  } catch {
    payload = {};
  }

  const formatPayloadValue = (key: string, value: any): string => {
    if (key === 'targetDescription' || key === 'selector') {
      return value || '(not set)';
    }
    if (typeof value === 'boolean') {
      return value ? 'Yes' : 'No';
    }
    if (typeof value === 'object' && value !== null) {
      return JSON.stringify(value, null, 2);
    }
    return String(value || '');
  };

  return (
    <div className="space-y-3">
      {/* Original description */}
      <div className="p-3 bg-purple-50 border border-purple-200 rounded-md">
        <div className="text-xs font-medium text-purple-700 mb-1">Original Request</div>
        <p className="text-sm text-purple-900">{description}</p>
      </div>

      {/* Compiled details */}
      <div className="space-y-2">
        <button
          onClick={() => setShowDetails(!showDetails)}
          className="flex items-center gap-1 text-xs text-gray-600 hover:text-gray-800"
        >
          {showDetails ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          Show compiled details
        </button>

        {showDetails && (
          <div className="pl-4 space-y-2 text-xs">
            {Object.entries(payload).map(([key, value]) => (
              <div key={key} className="flex">
                <span className="font-medium text-gray-600 min-w-[120px]">{key}:</span>
                <span className="text-gray-800 font-mono">{formatPayloadValue(key, value)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Unlock button */}
      <div className="pt-2 border-t">
        <Button
          size="sm"
          variant="outline"
          onClick={onUnlock}
          className="text-xs"
        >
          <Unlock className="h-3 w-3 mr-1" />
          Unlock to edit
        </Button>
      </div>
    </div>
  );
}
