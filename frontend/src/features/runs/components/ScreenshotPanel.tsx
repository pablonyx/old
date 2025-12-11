'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { Card, CardHeader, CardContent } from '@/shared/ui/card';
import { Button } from '@/shared/ui/button';
import { AlertCircle, Download, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { fetchScreenshot } from '../api';
import { BasicLoader } from '@/shared/ui/loader';

// Type definition for step data
type StepReplayData = {
  stepId: string;
  actionId: string;
  type: string;
  status: string;
  startTime: Date;
  endTime: Date;
  duration: number;
  screenshots: {
    stepId: string;
    beforeUrl?: string | null;
    afterUrl?: string | null;
  };
  consoleLogsCount: number;
  networkRequestsCount: number;
};

interface ScreenshotPanelProps {
  runId: string;
  selectedStep: StepReplayData | null;
}

interface ScreenshotViewerProps {
  url: string;
  title: string;
  stepId: string;
  timing: 'before' | 'after';
  runId: string;
}

const ScreenshotViewer: React.FC<ScreenshotViewerProps> = ({
  url,
  title,
  stepId,
  timing,
  runId
}) => {
  const [loading, setLoading] = useState(true);
  const [
    error, setError] = useState(false);
  const [zoom, setZoom] = useState(1);

  const handleImageLoad = () => {
    setLoading(false);
    setError(false);
  };

  const handleImageError = () => {
    alert("ERROR")
    setLoading(false);
    setError(true);
  };

  const handleDownload = async () => {
    try {
      // Use the generated API client
      const response = await fetchScreenshot(runId, stepId, timing);

      // The response should be a blob or we need to handle the redirect
      let blob: Blob;
      if (response instanceof Blob) {
        blob = response;
      } else {
        // If it's a redirect response, fetch the actual URL
        const actualResponse = await fetch(response as any);
        blob = await actualResponse.blob();
      }

      const downloadUrl = window.URL.createObjectURL(blob);

      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `${stepId}-${timing}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(downloadUrl);
    } catch (err) {
      console.error('Failed to download screenshot:', err);
    }
  };

  const zoomIn = () => setZoom(prev => Math.min(prev + 0.25, 3));
  const zoomOut = () => setZoom(prev => Math.max(prev - 0.25, 0.25));
  const resetZoom = () => setZoom(1);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-medium text-gray-900">{title}</h4>
        <div className="flex items-center space-x-1">

          <Button variant="outline" size="sm" onClick={zoomOut} disabled={zoom <= 0.25}>
            <ZoomOut className="h-3 w-3" />
          </Button>
          <Button variant="outline" size="sm" onClick={resetZoom}>
            <RotateCcw className="h-3 w-3" />
          </Button>
          <Button variant="outline" size="sm" onClick={zoomIn} disabled={zoom >= 3}>
            <ZoomIn className="h-3 w-3" />
          </Button>
          <Button variant="outline" size="sm" onClick={handleDownload}>
            <Download className="h-3 w-3" />
          </Button>
        </div>
      </div>

      <div className="relative border rounded-lg bg-gray-50 overflow-hidden" style={{ height: '300px' }}>
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center">
            <BasicLoader size={32} />
          </div>
        )}

        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-500">
            <AlertCircle className="h-8 w-8 mb-2" />
            <p className="text-sm">Failed to load screenshot</p>
          </div>
        )}

        {url}
        {!error && (
          <div className="h-full overflow-auto flex items-start justify-center">
            <Image
              src={url}
              alt={`${title} for ${stepId}`}
              width={1200}
              height={800}
              className="w-full max-w-none origin-center transition-transform"
              style={{
                transform: `scale(${zoom})`,
                minWidth: zoom > 1 ? 'auto' : '100%'
              }}
              onLoad={handleImageLoad}
              onError={(e) => {
                handleImageError()
              }}
              unoptimized={true}
            />
          </div>
        )}
      </div>

      {!error && (
        <p className="text-xs text-gray-500 text-center">
          Zoom: {Math.round(zoom * 100)}%
        </p>
      )}
    </div>
  );
};

export const ScreenshotPanel: React.FC<ScreenshotPanelProps> = ({
  runId,
  selectedStep
}) => {
  if (!selectedStep) {
    return (
      <Card>
        <CardContent className="p-8 text-center text-gray-500">
          <p>Select a step from the timeline to view screenshots</p>
        </CardContent>
      </Card>
    );
  }

  const hasBeforeScreenshot = !!selectedStep.screenshots.beforeUrl;
  const hasAfterScreenshot = !!selectedStep.screenshots.afterUrl;

  if (!hasBeforeScreenshot && !hasAfterScreenshot) {
    return (
      <Card>
        <CardContent className="p-8 text-center text-gray-500">
          <AlertCircle className="h-8 w-8 mx-auto mb-2 text-gray-400" />
          <p>No screenshots available for this step</p>
          <p className="text-sm text-gray-400 mt-1">
            Screenshots are captured for visual actions like clicks and navigation.
          </p>
        </CardContent>
      </Card>
    );
  }

  // Generate screenshot URLs using the API endpoint pattern
  // Note: These URLs will be handled by the API client which has the correct base path
  const beforeUrl = hasBeforeScreenshot
    ? `/api/runds/${runId}/replay/screenshot/${selectedStep.stepId}/before`
    : null;

  const afterUrl = hasAfterScreenshot
    ? `/api/runds/${runId}/replay/screenshot/${selectedStep.stepId}/after`
    : null;

  return (
    <div className="space-y-6">
      {/* Step Info */}
      <Card>
        <CardHeader className="border-b">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium">Step Screenshots</h3>
            <span className="text-sm text-gray-500">
              Step {selectedStep.stepId} - {selectedStep.type}
            </span>
          </div>
        </CardHeader>
      </Card>

      {/* Screenshots */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {beforeUrl && (
          <ScreenshotViewer
            url={beforeUrl}
            title="Before Action"
            stepId={selectedStep.stepId}
            timing="before"
            runId={runId}
          />
        )}

        {afterUrl && (
          <ScreenshotViewer
            url={afterUrl}
            title="After Action"
            stepId={selectedStep.stepId}
            timing="after"
            runId={runId}
          />
        )}
      </div>

      {/* Step Details */}
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <span className="text-gray-500">Duration:</span>
              <span className="ml-2 font-medium">{selectedStep.duration}ms</span>
            </div>
            <div>
              <span className="text-gray-500">Status:</span>
              <span className="ml-2 font-medium capitalize">{selectedStep.status}</span>
            </div>
            <div>
              <span className="text-gray-500">Start Time:</span>
              <span className="ml-2 font-medium">
                {new Date(selectedStep.startTime).toLocaleTimeString()}
              </span>
            </div>
            <div>
              <span className="text-gray-500">End Time:</span>
              <span className="ml-2 font-medium">
                {new Date(selectedStep.endTime).toLocaleTimeString()}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
