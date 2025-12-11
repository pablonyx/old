'use client';

import React, { useState, useMemo } from 'react';
import { Card, CardHeader, CardContent } from '@/shared/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { AlertCircle, Clock, Globe, Terminal, Camera } from 'lucide-react';
import { useReplayManifest } from '../hooks';
import { StepTimeline } from './StepTimeline';
import { NetworkPanel } from './NetworkPanel';
import { ConsolePanel } from './ConsolePanel';
import { ScreenshotPanel } from './ScreenshotPanel';
import { BasicLoader } from '@/shared/ui/loader';

interface ReplayViewerProps {
  runId: string;
}

export const ReplayViewer: React.FC<ReplayViewerProps> = ({ runId }) => {
  const { data: manifest, isLoading, error } = useReplayManifest(runId);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('timeline');

  // Auto-select first step when manifest loads
  React.useEffect(() => {
    if (manifest?.steps && manifest.steps.length > 0 && !selectedStepId) {
      setSelectedStepId(manifest.steps[0].stepId);
    }
  }, [manifest, selectedStepId]);

  const selectedStep = useMemo(() => {
    if (!manifest?.steps || !selectedStepId) return null;
    return manifest.steps.find(step => step.stepId === selectedStepId) || null;
  }, [manifest, selectedStepId]);

  if (isLoading) {
    return (
      <Card>
        <CardContent className="p-8 text-center">
          <div className="flex flex-col items-center justify-center">
            <BasicLoader size={32} />
            <p className="mt-4 text-gray-500">Loading replay data...</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center p-8 text-center text-red-500">
          <AlertCircle className="mb-2 h-8 w-8" />
          <p>Failed to load replay data</p>
          <p className="mt-2 text-sm text-gray-500">{(error as Error).message}</p>
        </CardContent>
      </Card>
    );
  }

  if (!manifest || manifest.stepsCount === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center p-8 text-center">
          <AlertCircle className="mb-2 h-8 w-8 text-gray-400" />
          <p className="text-gray-500">No replay data available for this run</p>
          <p className="mt-2 text-sm text-gray-400">
            Replay data is only available for runs executed with recording enabled.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Replay Header */}
      <Card>
        <CardHeader className="border-b">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-medium">Test Replay</h2>
              <p className="text-sm text-gray-500">
                Recorded on {new Date(manifest.recordedAt).toLocaleString()}
              </p>
            </div>
            <div className="text-right">
              <p className="text-sm text-gray-500">{manifest.stepsCount} steps</p>
              {selectedStep && (
                <p className="text-sm text-gray-500">
                  Step duration: {selectedStep.duration}ms
                </p>
              )}
            </div>
          </div>
        </CardHeader>
      </Card>

      {/* Main Replay Interface */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Step Timeline - Left Column */}
        <div className="lg:col-span-1">
          <Card>
            <CardHeader className="border-b">
              <h3 className="text-sm font-medium flex items-center">
                <Clock className="mr-2 h-4 w-4" />
                Timeline
              </h3>
            </CardHeader>
            <CardContent className="p-0">
              <StepTimeline
                steps={manifest.steps}
                selectedStepId={selectedStepId}
                onStepSelect={setSelectedStepId}
              />
            </CardContent>
          </Card>
        </div>

        {/* Replay Panels - Right Columns */}
        <div className="lg:col-span-2">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="w-full">
              <TabsTrigger value="timeline" className="flex items-center">
                <Camera className="mr-2 h-4 w-4" />
                Screenshots
              </TabsTrigger>
              <TabsTrigger value="network" className="flex items-center">
                <Globe className="mr-2 h-4 w-4" />
                Network
              </TabsTrigger>
              <TabsTrigger value="console" className="flex items-center">
                <Terminal className="mr-2 h-4 w-4" />
                Console
              </TabsTrigger>
            </TabsList>

            <TabsContent value="timeline" className="mt-4">
              <ScreenshotPanel runId={runId} selectedStep={selectedStep} />
            </TabsContent>

            <TabsContent value="network" className="mt-4">
              <NetworkPanel runId={runId} />
            </TabsContent>

            <TabsContent value="console" className="mt-4">
              <ConsolePanel runId={runId} />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
};
