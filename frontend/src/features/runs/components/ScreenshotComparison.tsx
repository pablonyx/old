'use client';

import React, { useState } from 'react';
import Image from 'next/image';

import { ZoomIn, ZoomOut, RefreshCw } from 'lucide-react';
import { Button } from '@/shared/ui';

interface ScreenshotComparisonProps {
  step: any;
}

export function ScreenshotComparison({ step }: ScreenshotComparisonProps) {
  const [zoom, setZoom] = useState(1);
  const [imageError, setImageError] = useState<{ before?: boolean; after?: boolean }>({});

  const beforeScreenshot = step.screenshots.beforeUrl || step.beforeScreenshot;
  const afterScreenshot = step.screenshots.afterUrl || step.afterScreenshot;

  const handleZoomIn = () => setZoom(prev => Math.min(prev + 0.25, 3));
  const handleZoomOut = () => setZoom(prev => Math.max(prev - 0.25, 0.5));
  const handleResetZoom = () => setZoom(1);

  const renderScreenshot = (url: string | undefined, label: string, type: 'before' | 'after') => {
    if (!url) {
      return (
        <div className="flex-1 flex items-center justify-center bg-gray-50 dark:bg-gray-800 rounded-lg border-2 border-dashed border-gray-300 dark:border-gray-600 min-h-[200px]">
          <div className="text-center p-8">
            <p className="text-gray-500 dark:text-gray-400 font-medium">No {label} screenshot</p>
            <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">Screenshot not captured for this step</p>
          </div>
        </div>
      );
    }

    if (imageError[type]) {
      return (
        <div className="flex-1 flex items-center justify-center bg-gray-50 dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 min-h-[200px]">
          <div className="text-center p-8">
            <p className="text-gray-500 dark:text-gray-400 font-medium">Failed to load screenshot</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={() => setImageError(prev => ({ ...prev, [type]: false }))}
            >
              Retry
            </Button>
          </div>
        </div>
      );
    }

    return (
      <div className="flex-1 bg-gray-100 dark:bg-gray-900 rounded-lg overflow-hidden relative group">
        <div
          className="w-full overflow-auto"
          style={{ cursor: zoom > 1 ? 'grab' : 'default' }}
        >
          <div
            className="relative inline-flex items-center justify-center min-w-full"
            style={{ transform: `scale(${zoom})`, transformOrigin: 'center' }}
          >
            <Image
              src={url}
              alt={`${label} screenshot`}
              width={1200}
              height={800}
              className="block w-auto h-auto"
              style={{ maxHeight: '600px' }}
              onError={() => setImageError(prev => ({ ...prev, [type]: true }))}
              unoptimized={true}
            />
          </div>
        </div>

        {/* Label Overlay */}
        <div className="absolute top-3 left-3 bg-black/70 text-white px-3 py-1.5 rounded-md text-sm font-medium pointer-events-none">
          {label}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col">
      {/* Toolbar */}
      <div className="flex items-center justify-between p-3 border-b">
        <div className="flex items-center gap-4">
          <h3 className="font-semibold text-sm">Screenshot Comparison</h3>
          {step.action && (
            <span className="text-xs text-muted-foreground">
              {step.action.type}: {step.action.selector || step.action.target || ''}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            onClick={handleZoomOut}
            disabled={zoom <= 0.5}
            className="h-7 w-7 p-0"
          >
            <ZoomOut className="w-3 h-3" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleResetZoom}
            disabled={zoom === 1}
            className="h-7 w-7 p-0"
          >
            <RefreshCw className="w-3 h-3" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleZoomIn}
            disabled={zoom >= 3}
            className="h-7 w-7 p-0"
          >
            <ZoomIn className="w-3 h-3" />
          </Button>
        </div>
      </div>

      {/* Screenshot Area */}
      <div className="p-3">
        <div className="flex gap-3" style={{ maxHeight: 'calc(100vh - 300px)' }}>
          {renderScreenshot(beforeScreenshot, 'Before', 'before')}
          {renderScreenshot(afterScreenshot, 'After', 'after')}
        </div>
      </div>
    </div>
  );
}
