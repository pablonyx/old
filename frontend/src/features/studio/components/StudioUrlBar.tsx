'use client';

import { useState, useEffect } from 'react';
import { Globe } from 'lucide-react';
import { Input } from '@/shared/ui/input';
import { Badge } from '@/shared/ui/badge';
import { validateAndFormatUrl } from '@/shared/utils/url';
import { toast } from 'sonner';

interface StudioUrlBarProps {
  testSlug: string;
  isDevBranchTest: boolean;
  defaultUrl: string;
  onUrlChange: (url: string) => void;
}

export function StudioUrlBar({
  testSlug,
  isDevBranchTest,
  defaultUrl,
  onUrlChange
}: StudioUrlBarProps) {

  const [url, setUrl] = useState(() => {
    // Check session storage first
    const sessionKey = `studio-url-${testSlug}`;
    const savedUrl = sessionStorage.getItem(sessionKey);

    if (savedUrl) return savedUrl;

    // For dev branch tests, always require explicit URL input
    if (isDevBranchTest) {
      return ''; // Empty string to force user input
    }

    return defaultUrl;
  });

  // Update parent component when URL changes
  useEffect(() => {
    onUrlChange(url);
  }, [url, onUrlChange]);

  const handleUrlChange = (newUrl: string) => {
    const validated = validateAndFormatUrl(newUrl);
    if (validated) {
      setUrl(validated);
      sessionStorage.setItem(`studio-url-${testSlug}`, validated);
      onUrlChange(validated);
    } else if (newUrl.trim()) {
      toast.error('Invalid URL format');
    }
  };

  if (!isDevBranchTest) {
    // Production tests show URL as read-only
    return (
      <div className="flex items-center text-sm text-gray-600">
        <Globe className="h-4 w-4 mr-1" />
        <span>{defaultUrl}</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Globe className="h-4 w-4 text-gray-500" />
      <Input
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        onBlur={(e) => handleUrlChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            handleUrlChange(url);
          }
        }}
        placeholder="Enter your local development URL"
        className={`w-64 h-8 text-sm ${!url && isDevBranchTest ? 'border-amber-500' : ''}`}
        required={isDevBranchTest}
      />
      <Badge variant="outline" className="text-xs">
        Dev Mode
      </Badge>
      {!url && isDevBranchTest && (
        <span className="text-xs text-amber-600">URL required</span>
      )}
    </div>
  );
}
