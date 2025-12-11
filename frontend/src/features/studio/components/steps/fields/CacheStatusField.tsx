'use client';

import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { CheckCircle, Zap, ChevronRight } from 'lucide-react';
import { useCompilationCacheStatus } from '@/features/ai/hooks';

interface CacheStatusFieldProps {
  description: string;
  url: string;
  testId?: string;
  onApplyCached?: (cachedResult: any) => void;
}

export function CacheStatusField({
  description,
  url,
  testId,
  onApplyCached
}: CacheStatusFieldProps) {
  const [showDetails, setShowDetails] = useState(false);

  const { data: cacheStatus, isLoading } = useCompilationCacheStatus(
    description,
    url,
    testId,
    description.trim().length > 3 // Only check cache for meaningful descriptions
  );

  // Don't render anything if no description or still loading initial check
  if (!description.trim() || (isLoading && !cacheStatus)) {
    return null;
  }

  // Don't render if no cache found
  if (!cacheStatus?.cached) {
    return null;
  }

  const { result } = cacheStatus;
  const confidence = (cacheStatus as any).confidence || 1.0; // Default to high confidence if not present

  const getConfidenceBadge = (conf: number) => {
    if (conf >= 0.8) return 'bg-green-100 text-green-800 border-green-200';
    if (conf >= 0.6) return 'bg-yellow-100 text-yellow-800 border-yellow-200';
    return 'bg-red-100 text-red-800 border-red-200';
  };

  return (
    <div className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CheckCircle className="h-4 w-4 text-blue-600" />
          <span className="text-sm font-medium text-blue-900">
            Cached Compilation Available
          </span>
          <Badge className={`text-xs ${getConfidenceBadge(confidence)}`}>
            {Math.round(confidence * 100)}% confidence
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowDetails(!showDetails)}
            className="text-xs"
          >
            {showDetails ? 'Hide' : 'Show'} Details
            <ChevronRight
              className={`h-3 w-3 ml-1 transition-transform ${showDetails ? 'rotate-90' : ''}`}
            />
          </Button>

          <Button
            size="sm"
            onClick={() => onApplyCached?.(result)}
            className="bg-blue-600 hover:bg-blue-700 text-white text-xs"
          >
            <Zap className="h-3 w-3 mr-1" />
            Apply Cached
          </Button>
        </div>
      </div>

      {showDetails && result && (
        <div className="mt-3 pt-3 border-t border-blue-200">
          <div className="space-y-2">
            <div>
              <span className="text-xs text-blue-700 font-medium">Step Type:</span>
              <Badge variant="outline" className="ml-2 text-xs">
                {result?.suggestion?.stepType || 'Unknown'}
              </Badge>
            </div>

            {result?.suggestion?.selector && (
              <div>
                <span className="text-xs text-blue-700 font-medium">Selector:</span>
                <code className="ml-2 text-xs bg-white px-2 py-1 rounded border">
                  {result.suggestion.selector}
                </code>
              </div>
            )}

            <div>
              <span className="text-xs text-blue-700 font-medium">Configuration:</span>
              <pre className="mt-1 text-xs bg-white p-2 rounded border overflow-x-auto max-h-20">
                {JSON.stringify(result?.suggestion?.payload || {}, null, 2)}
              </pre>
            </div>

            {result?.suggestion?.reasoning && (
              <div>
                <span className="text-xs text-blue-700 font-medium">Reasoning:</span>
                <p className="text-xs text-blue-800 mt-1">{result.suggestion.reasoning}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
