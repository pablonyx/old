'use client';

import { useState, useCallback, useRef } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@shared/ui/button';
import { DashboardLayout } from '@shared/ui/dashboard-layout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@shared/ui/tabs';
import { useRouter } from 'next/navigation';
import { BasicLoader } from '@/shared/ui/loader';

import { useFrameManifest, useReplayTimeline, useRrwebEvents, useReplayManifest } from '../hooks';
import { UniversalReplayPlayer, PlayerHandle } from './UniversalReplayPlayer';
import { SyncedNetworkPanel } from './SyncedNetworkPanel';
import { SyncedConsolePanel } from './SyncedConsolePanel';
import { ReplayStepList } from './ReplayStepList';

interface ReplayPageProps {
  runId: string;
}

export const ReplayPage = ({ runId }: ReplayPageProps) => {
  const router = useRouter();
  const [currentFrame, setCurrentFrame] = useState(0); // eslint-disable-line @typescript-eslint/no-unused-vars
  const [selectedStep, setSelectedStep] = useState<string | null>(null);
  const playerRef = useRef<PlayerHandle>(null);

  // Fetch both frame and rrweb data
  const { data: frameManifest, isLoading: isLoadingManifest } = useFrameManifest(runId);
  const { data: timeline, isLoading: isLoadingTimeline } = useReplayTimeline(runId);
  const { data: rrwebEvents, isLoading: isLoadingRrweb } = useRrwebEvents(runId);
  const { data: replayManifest, isLoading: isLoadingReplayManifest } = useReplayManifest(runId);

  // Check if we have rrweb data available
  const hasRrwebData = rrwebEvents && rrwebEvents.length > 0;
  const hasFrameData = frameManifest && frameManifest.totalFrames > 0;

  const seekToStep = useCallback((stepId: string) => {
    if (playerRef.current) {
      playerRef.current.seekStep(stepId);
      setSelectedStep(stepId);
    }
  }, []);

  const getCurrentNetworkCount = (timeline: any, currentFrame: number) => {
    if (!timeline) return 0;
    return timeline.entries.filter(
      (entry: any) => entry.type === 'network' && entry.frameNumber <= currentFrame
    ).length;
  };

  const getCurrentLogCount = (timeline: any, currentFrame: number) => {
    if (!timeline) return 0;
    return timeline.entries.filter(
      (entry: any) => entry.type === 'console' && entry.frameNumber <= currentFrame
    ).length;
  };

  const handleBackToResults = () => {
    router.push(`/results/runs/${runId}`);
  };

  const isLoading = isLoadingManifest || isLoadingTimeline || isLoadingRrweb || isLoadingReplayManifest;

  if (isLoading) {
    return (
      <DashboardLayout title="Loading Replay...">
        <div className="flex items-center justify-center h-64">
          <BasicLoader size={32} color="#111827" />
        </div>
      </DashboardLayout>
    );
  }

  // Check if we have any replay data available (either rrweb or frames)
  if (!hasRrwebData && !hasFrameData) {
    return (
      <DashboardLayout title="Replay Not Available">
        <div className="text-center py-12">
          <h2 className="text-2xl font-bold text-gray-900">Replay not available</h2>
          <p className="text-gray-600 mt-2">No replay data is available for this run.</p>
          <Button onClick={handleBackToResults} className="mt-4">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Results
          </Button>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Results', href: '/results' },
        { label: 'Test Runs', href: '/results?type=test' },
        { label: `Run #${runId.slice(-8)}`, href: `/results/test-runs/${runId}` },
        { label: 'Replay' }
      ]}
    >
      <div className="h-full flex flex-col">
        {/* Header */}
        <div className="flex justify-between items-center mb-4 px-6">
          <div className="flex items-center gap-2">
            {hasRrwebData && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">
                DOM Recording
              </span>
            )}
            {!hasRrwebData && hasFrameData && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                Frame Replay
              </span>
            )}
          </div>
          <Button variant="outline" onClick={handleBackToResults}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Results
          </Button>
        </div>

        {/* Main Content - Fixed height calculation */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Sidebar - Fixed width and proper overflow */}
          <div className="w-80 border-r bg-gray-50 flex-shrink-0 overflow-hidden flex flex-col">
            {timeline && (
              <ReplayStepList
                timeline={timeline}
                steps={replayManifest?.steps || []}
                currentFrame={currentFrame}
                onStepClick={seekToStep}
                selectedStepId={selectedStep}
              />
            )}
          </div>

          {/* Player Area - Flexible width */}
          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
            {/* Player Container */}
            <div className="flex-1 min-h-[400px] bg-gray-100 overflow-hidden">
              <UniversalReplayPlayer
                ref={playerRef}
                events={rrwebEvents}
                frameManifest={frameManifest}
                timeline={timeline?.entries || []}
                runId={runId}
                onStepChange={setSelectedStep}
                className="h-full w-full"
              />
            </div>

            {/* Bottom Panel - Fixed height */}
            <div className="h-48 border-t flex-shrink-0 overflow-hidden">
              <Tabs defaultValue="network" className="h-full flex flex-col">
                <TabsList className="px-4 flex-shrink-0">
                  <TabsTrigger value="network">
                    Network ({getCurrentNetworkCount(timeline, currentFrame)})
                  </TabsTrigger>
                  <TabsTrigger value="console">
                    Console ({getCurrentLogCount(timeline, currentFrame)})
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="network" className="flex-1 overflow-hidden mt-0">
                  {timeline && (
                    <SyncedNetworkPanel
                      timeline={timeline}
                      currentFrame={currentFrame}
                    />
                  )}
                </TabsContent>

                <TabsContent value="console" className="flex-1 overflow-hidden mt-0">
                  {timeline && (
                    <SyncedConsolePanel
                      timeline={timeline}
                      currentFrame={currentFrame}
                    />
                  )}
                </TabsContent>
              </Tabs>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
};
