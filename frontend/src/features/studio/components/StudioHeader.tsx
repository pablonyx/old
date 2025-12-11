import React from 'react';
import { Save, Play, X, RotateCcw, AlertCircle, Circle, Square, Loader2, Lock, CheckCircle2 } from "lucide-react";
import { Button } from "@shared/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@shared/ui/tooltip';
import { useRouter } from "next/navigation";
import { useDraftSteps } from "../context/DraftSteps";
import { useTest, useTests } from '@/features/tests/hooks';
import ExportDropdown from './ExportDropdown';
import { validateAllSteps } from '../utils/validation';
import { StudioUrlBar } from './StudioUrlBar';
import { ScenarioSelector } from './ScenarioSelector';
import type { ScenarioRow } from '@/generated';
import type { BrowserInitStatus } from '../hooks/useBrowserInitialization';

interface StudioHeaderProps {
  actions?: React.ReactNode;
  onSave?: () => void;
  onRunAll?: () => void;
  onRunAllWithAuth?: () => void;
  onDiscardChanges?: () => void;
  hasUnsavedChanges?: boolean;
  executionState?: 'idle' | 'executing' | 'running' | 'completed' | 'failed';
  pendingStepsCount?: number;
  steps?: any[]; // Steps to validate
  isRecording?: boolean;
  recordedEventCount?: number;
  onStartRecording?: () => void;
  onStopRecording?: () => void;
  onUrlChange?: (url: string) => void;
  selectedScenario?: ScenarioRow | null;
  onScenarioSelect?: (scenario: ScenarioRow | null) => void;
  sessionStatus?: {
    isLoading: boolean;
    error: string | null;
    retryCount?: number;
  };
  browserStatus?: {
    status: BrowserInitStatus;
    message?: string;
    authProgress?: {
      current: number;
      total: number;
    };
    error?: string;
  };
}

const StudioHeader: React.FC<StudioHeaderProps> = ({
  actions,
  onSave,
  onRunAll,
  // onRunAllWithAuth,
  onDiscardChanges,
  hasUnsavedChanges,
  executionState = 'idle',
  pendingStepsCount = 0,
  steps = [],
  isRecording = false,
  recordedEventCount = 0,
  onStartRecording,
  onStopRecording,
  onUrlChange,
  selectedScenario,
  onScenarioSelect,
  sessionStatus,
  browserStatus,
}) => {
  const router = useRouter();
  const { testSlug, draftSteps } = useDraftSteps();
  const { data: testData } = useTest(testSlug && testSlug !== 'demo-test' ? testSlug : '');

  // Validate steps
  const validation = validateAllSteps(steps);
  const hasValidationErrors = !validation.isValid;
  const { refetch: refetchTests } = useTests({
    suite_id: testData?.test?.suite_id
  });

  return (
    <TooltipProvider>
      <header className="flex items-center justify-between px-4 py-2 border-b bg-white sticky top-0 z-50">
        <div className="flex items-center">
          <button onClick={async () => {
            await refetchTests();
            router.push(`/suites/${testData?.test?.suite_id}`);
          }} className="cursor-pointer mr-2">
            <X className="h-5 w-5 text-gray-500 hover:text-gray-700" />
          </button>

          {testData && testData.test ? (
            <>
              <div className="mr-4 flex items-center">
                <h1 className="font-medium text-gray-900">{testData.test.name}</h1>
              </div>
              <span className="text-gray-500 text-sm">Editing test</span>
            </>
          ) : (
            <>
              <span className="text-gray-500 text-sm mr-2">New test</span>
              <h1 className="font-medium">Untitled Test</h1>
            </>
          )}

          <div className="ml-6">
            <StudioUrlBar
              testSlug={testSlug}
              isDevBranchTest={testData?.test?.is_dev_branch_test || false}
              defaultUrl={testData?.test?.base_url?.url || ''}
              onUrlChange={onUrlChange || (() => { })}
            />
          </div>

          {testSlug && onScenarioSelect && (
            <div className="ml-3">
              <ScenarioSelector
                testSlug={testSlug}
                selectedScenario={selectedScenario || null}
                onScenarioSelect={onScenarioSelect}
              />
            </div>

          )}

          {pendingStepsCount > 0 && (
            <div className="ml-4 flex items-center gap-1.5 text-sm text-amber-600 bg-amber-50 px-2.5 py-1 rounded-md">
              <AlertCircle className="h-4 w-4" />
              <span>{pendingStepsCount} uncompiled step{pendingStepsCount > 1 ? 's' : ''}</span>
            </div>
          )}

          {(sessionStatus || browserStatus) && (
            <div className={`ml-4 flex items-center gap-1.5 text-sm px-2.5 py-1 rounded-md ${
              browserStatus?.status === 'error' || sessionStatus?.error
                ? 'text-red-600 bg-red-50'
                : browserStatus?.status === 'ready' || (!sessionStatus?.isLoading && !sessionStatus?.error)
                ? 'text-green-600 bg-green-50'
                : 'text-blue-600 bg-blue-50'
            }`}>
              {browserStatus?.status === 'authenticating' ? (
                <Lock className="h-3 w-3 animate-pulse" />
              ) : browserStatus?.status === 'navigating' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : browserStatus?.status === 'ready' ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : browserStatus?.status === 'error' || sessionStatus?.error ? (
                <AlertCircle className="h-3 w-3" />
              ) : (
                <Circle className={`h-3 w-3 ${
                  sessionStatus?.isLoading || browserStatus?.status === 'provisioning' || browserStatus?.status === 'connecting'
                    ? 'animate-pulse'
                    : browserStatus?.status === 'ready'
                    ? 'fill-green-600'
                    : ''
                }`} />
              )}
              <span>
                {browserStatus?.status === 'provisioning' || (sessionStatus?.isLoading && !browserStatus)
                  ? `Provisioning runner${sessionStatus?.retryCount ? ` (retry ${sessionStatus.retryCount})` : ''}...`
                  : browserStatus?.status === 'connecting'
                  ? 'Connecting...'
                  : browserStatus?.status === 'navigating'
                  ? 'Navigating...'
                  : browserStatus?.status === 'authenticating' && browserStatus.authProgress
                  ? `Auth step ${browserStatus.authProgress.current}/${browserStatus.authProgress.total}`
                  : browserStatus?.status === 'authenticating'
                  ? 'Authenticating...'
                  : browserStatus?.status === 'error' || sessionStatus?.error
                  ? browserStatus?.error || sessionStatus?.error || 'Connection failed'
                  : browserStatus?.status === 'ready'
                  ? 'Ready'
                  : 'Connected'}
              </span>
            </div>
          )}
        </div>

        <div className="flex gap-2">
          {isRecording ? (
            <Button
              variant="destructive"
              size="sm"
              className="flex items-center gap-1"
              onClick={onStopRecording}
            >
              <Square className="h-4 w-4" />
              <span>Stop Recording</span>
              {recordedEventCount > 0 && (
                <span className="ml-1 text-xs bg-white/20 px-1.5 py-0.5 rounded">
                  {recordedEventCount}
                </span>
              )}
            </Button>
          ) : (
            <Tooltip>
              <TooltipTrigger>
                <Button
                  variant="outline"
                  size="sm"
                  className="flex items-center gap-1"
                  onClick={() => {
                    if (onStartRecording) {
                      onStartRecording()
                    }
                  }}
                  disabled={executionState === 'executing'}
                >
                  <Circle className="h-4 w-4 text-red-500" />
                  <span>Record</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Record browser interactions and convert them to test steps</p>
              </TooltipContent>
            </Tooltip>
          )}

          {hasUnsavedChanges && (
            <Button
              variant="outline"
              size="sm"
              className="flex items-center gap-1"
              onClick={onDiscardChanges}
            >
              <RotateCcw className="h-4 w-4" />
              <span>Discard</span>
            </Button>
          )}

          <Tooltip>
            <TooltipTrigger>
              <Button
                variant="outline"
                size="sm"
                className="flex items-center gap-1"
                onClick={onSave}
                disabled={!hasUnsavedChanges || hasValidationErrors}
              >
                <Save className="h-4 w-4" />
                <span>Save</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <div className="max-w-xs">
                {!hasUnsavedChanges ? (
                  <p>No changes to save</p>
                ) : hasValidationErrors ? (
                  <>
                    <p className="font-medium mb-1">Cannot save - incomplete steps:</p>
                    <p className="text-xs">{validation.incompleteSteps.length} step{validation.incompleteSteps.length > 1 ? 's' : ''} need to be completed</p>
                  </>
                ) : (
                  <>
                    <p className="font-medium mb-1">Save test</p>
                    <p className="text-xs text-gray-400">Save all changes and create a new version of this test</p>
                  </>
                )}
              </div>
            </TooltipContent>
          </Tooltip>

          <Button
            variant="default"
            size="sm"
            className="flex items-center gap-1"
            onClick={onRunAll}
            disabled={executionState === 'executing'}
          >
            <Play className="h-4 w-4" />
            <span>Run</span>
          </Button>

          {/* {onRunAllWithAuth && (
            <Tooltip>
              <TooltipTrigger>
                <Button
                  variant="outline"
                  size="sm"
                  className="flex items-center gap-1"
                  onClick={onRunAllWithAuth}
                  disabled={executionState === 'executing'}
                >
                  <UserCheck className="h-4 w-4" />
                  <span>Run with Auth</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <div className="max-w-xs">
                  <p className="font-medium mb-1">Run with Authentication</p>
                  <p className="text-xs text-gray-400">Restart session and run authentication module before test steps</p>
                </div>
              </TooltipContent>
            </Tooltip>
          )} */}

          <ExportDropdown
            testSlug={testSlug}
            disabled={draftSteps.length === 0}
          />

          {actions}
        </div>
      </header>
    </TooltipProvider>
  );
};

export default StudioHeader;
