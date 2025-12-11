'use client';

import { useState } from 'react';
import { Clipboard, Check } from 'lucide-react';
import { ApiKeyWithSecret } from '@/generated';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';

interface ApiKeyCreatedDisplayProps {
  apiKey: ApiKeyWithSecret;
  onDone: () => void;
}

export const ApiKeyCreatedDisplay = ({ apiKey, onDone }: ApiKeyCreatedDisplayProps) => {
  const [copied, setCopied] = useState(false);

  const handleCopyKey = () => {
    navigator.clipboard.writeText(apiKey.secret);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-4 py-4">
      <div className="rounded-md bg-yellow-50 p-4 text-sm text-yellow-700">
        <p className="font-bold">
          Important: Copy your API key now
        </p>
        <p className="mt-1">
          For security reasons, this is the only time the full API key will be shown.
          It won&apos;t be displayed again.
        </p>
      </div>

      <div className="space-y-2">
        <label className="block text-sm font-medium text-gray-700">Your API Key</label>
        <div className="relative">
          <div className="overflow-auto rounded-md bg-gray-50 p-3 font-mono text-sm">
            {apiKey.secret}
          </div>
          <button
            onClick={handleCopyKey}
            className="absolute right-2 top-2 rounded-md bg-gray-200 p-1 text-gray-600 hover:bg-gray-300"
            title="Copy API key"
          >
            {copied ? <Check className="h-4 w-4 text-green-600" /> : <Clipboard className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <div className="mt-4 space-y-3 rounded-md border border-gray-200 p-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <div className="text-xs font-medium text-gray-500">Name</div>
            <div className="text-sm">{apiKey.name}</div>
          </div>
        </div>
      </div>

      <DialogFooter>
        <Button onClick={onDone}>Done</Button>
      </DialogFooter>
    </div>
  );
};
