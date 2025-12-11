'use client';

import React, { useState, useEffect } from 'react';
import { ChevronRight, ChevronDown, Lock, Edit2, X, File, Plus, Trash2, Play, GitBranch, CheckCircle2, Circle } from 'lucide-react';
import { Button } from '@shared/ui/button';
import { BasicLoader } from '@/shared/ui/loader';
import { useAuthSteps, useTests, useUpdateAuthModule, useAssociateFilesWithTest, useRemoveFileFromTest } from '@/features/tests/hooks';
import { useTestDetails } from '@/features/studio/hooks';
import { useOrgFiles } from '@/features/files/hooks/index';
import { StepResponse, TestListItem } from '@/generated';
import { STEP_ICONS } from '@/features/tests/components/stepIcons';
import { formatFileSize, formatRelativeTime } from '@/shared/utils/utils';
import { toast } from 'sonner';
import { fetchLatestTest } from '@/features/tests/api';

// Add cn utility function
const cn = (...classes: (string | boolean | undefined)[]) => {
  return classes.filter(Boolean).join(' ');
};

interface ExecutionProgress {
  isRunning: boolean;
  currentStep: number;
  totalSteps: number;
  steps: Array<{
    id: string;
    title: string;
    status: 'pending' | 'running' | 'completed' | 'failed';
  }>;
  testName: string;
}

interface AuthStepCardProps {
  step: StepResponse;
  index: number;
  isRunning?: boolean;
  currentStepIndex?: number;
}

const AuthStepCard = ({ step, index, isRunning = false, currentStepIndex = -1 }: AuthStepCardProps) => {
  const getStepDescription = (step: StepResponse) => {
    if (step.payload?.description) {
      return step.payload.description;
    }

    // Generate description based on type and payload
    switch (step.type?.toLowerCase()) {
      case 'click':
        return `Click ${step.payload?.target?.selector || 'element'}`;
      case 'type':
        return `Type "${step.payload?.value || 'text'}"`;
      case 'goto':
        return `Navigate to ${step.payload?.url || 'page'}`;
      case 'assert':
        return `Assert ${step.payload?.assertion || 'condition'}`;
      default:
        return `${step.type} step`;
    }
  };

  // Determine step status based on execution state
  const getStepStatus = () => {
    if (!isRunning) return 'pending';
    if (index < currentStepIndex) return 'completed';
    if (index === currentStepIndex) return 'running';
    return 'pending';
  };

  const status = getStepStatus();
  const StepIcon = STEP_ICONS[step.type?.toUpperCase()] || Circle;

  return (
    <div className={`flex items-center gap-3 p-3 rounded-lg transition-all duration-200 ${
      status === 'running' ? 'bg-blue-50 border border-blue-200' :
      status === 'completed' ? 'bg-emerald-50 border border-emerald-200' :
      'border border-transparent'
    }`}>
      <div className="flex-shrink-0">
        {status === 'running' && <BasicLoader size={16} className="text-blue-600" />}
        {status === 'completed' && <CheckCircle2 size={16} className="text-emerald-600" />}
        {status === 'pending' && <Circle size={16} className="text-gray-400" />}
      </div>

      <StepIcon className="w-4 h-4 text-gray-600 flex-shrink-0" />

      <div className="flex-1 min-w-0">
        <div className={`text-sm transition-colors ${
          status === 'running' ? 'text-blue-900 font-medium' :
          status === 'completed' ? 'text-emerald-900' :
          'text-gray-600'
        }`}>
          {getStepDescription(step)}
        </div>
        <div className="text-xs text-gray-500 font-mono uppercase tracking-wide mt-1">
          {step.type}
        </div>
      </div>
    </div>
  );
};

interface CollapsibleSectionProps {
  title: string;
  icon: React.ReactNode;
  isExpanded: boolean;
  onToggle: () => void;
  hasAction?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}

const CollapsibleSection = ({
  title,
  icon,
  isExpanded,
  onToggle,
  hasAction,
  actionLabel,
  onAction,
  children
}: CollapsibleSectionProps) => {
  return (
    <div className="border-b border-gray-200">
      <div
        className="flex items-center justify-between p-4 cursor-pointer hover:bg-gray-50 transition-colors"
        onClick={onToggle}
      >
        <div className="flex items-center gap-3">
          <div className="text-gray-500 transition-transform duration-200">
            {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </div>
          {icon}
          <h3 className="text-sm font-medium text-gray-900">{title}</h3>
        </div>
        {hasAction && (
          <Button
            variant="ghost"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onAction?.();
            }}
            className="h-8 px-3 text-sm text-gray-600 hover:text-gray-900"
          >
            <Edit2 size={14} className="mr-1" />
            {actionLabel}
          </Button>
        )}
      </div>

      {isExpanded && (
        <div className="px-4 pb-4">
          {children}
        </div>
      )}
    </div>
  );
};

interface AuthSelectorProps {
  currentAuthModuleId?: number | null;
  currentBaseUrlId?: number;
  onSelect: (authModuleId: number | null) => void;
  onCancel: () => void;
}

const AuthSelector = ({ currentAuthModuleId, currentBaseUrlId, onSelect, onCancel }: AuthSelectorProps) => {
  const { data: tests } = useTests();
  const [selectedId, setSelectedId] = useState<number | null>(currentAuthModuleId || null);
  const [searchQuery, setSearchQuery] = useState('');

  const handleSave = () => {
    onSelect(selectedId);
  };

  // Filter tests based on search query
  const filteredTests = tests?.filter((test: any) =>
    test.base_url?.id === currentBaseUrlId &&
    (test.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
     test.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
     test.slug?.toLowerCase().includes(searchQuery.toLowerCase()))
  ) || [];

  return (
    <div className="bg-gray-50 rounded-lg border border-gray-200 mt-4">
      {/* Header */}
      <div className="flex items-center justify-between p-3 border-b border-gray-200">
        <h4 className="text-sm font-medium text-gray-900">Select Authentication Module</h4>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={onCancel}
            className="h-7 px-2 text-xs text-gray-600 hover:text-gray-900"
          >
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={handleSave}
            className="h-7 px-2 text-xs bg-gray-900 text-white hover:bg-gray-800"
          >
            Apply
          </Button>
        </div>
      </div>

      {/* Search */}
      <div className="p-3 border-b border-gray-200">
        <input
          type="text"
          placeholder="Search authentication modules..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full h-8 px-3 text-sm border border-gray-200 rounded bg-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-gray-900 focus:border-gray-900"
        />
      </div>

      {/* Options */}
      <div className="max-h-48 overflow-y-auto">
        {/* None option */}
        <label className={cn(
          "flex items-center gap-3 p-3 cursor-pointer border-b border-gray-200 transition-colors",
          selectedId === null ? "bg-white" : "hover:bg-white"
        )}>
          <div className="flex items-center justify-center w-4 h-4 border-2 border-gray-300 rounded-full">
            {selectedId === null && (
              <div className="w-2 h-2 bg-gray-900 rounded-full"></div>
            )}
          </div>
          <div className="flex-1">
            <div className="text-sm font-medium text-gray-900">No Authentication</div>
            <div className="text-xs text-gray-500">Test runs without any authentication dependency</div>
          </div>
          <input
            type="radio"
            name="auth-module"
            checked={selectedId === null}
            onChange={() => setSelectedId(null)}
            className="sr-only"
          />
        </label>

        {/* Available tests */}
        {filteredTests.length > 0 ? (
          filteredTests.map((test: any) => (
            <label
              key={test.id}
              className={cn(
                "flex items-center gap-3 p-3 cursor-pointer border-b border-gray-200 transition-colors",
                selectedId === parseInt(test.id) ? "bg-white" : "hover:bg-white"
              )}
            >
              <div className="flex items-center justify-center w-4 h-4 border-2 border-gray-300 rounded-full">
                {selectedId === parseInt(test.id) && (
                  <div className="w-2 h-2 bg-gray-900 rounded-full"></div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-gray-900 truncate">
                  {test.name}
                </div>
                <div className="text-xs text-gray-500 truncate">
                  {test.description || `/${test.slug}`}
                </div>
              </div>
              <input
                type="radio"
                name="auth-module"
                checked={selectedId === parseInt(test.id)}
                onChange={() => setSelectedId(parseInt(test.id))}
                className="sr-only"
              />
            </label>
          ))
        ) : searchQuery ? (
          <div className="p-6 text-center">
            <p className="text-sm text-gray-500">No tests found matching &quot;{searchQuery}&quot;</p>
          </div>
        ) : (
          <div className="p-6 text-center">
            <p className="text-sm text-gray-500">No tests available</p>
          </div>
        )}
      </div>
    </div>
  );
};

interface FileSelectorProps {
  availableFiles: any[];
  onAddFile: (fileId: string) => void;
  onCancel: () => void;
}

const FileSelector = ({ availableFiles, onAddFile, onCancel }: FileSelectorProps) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredFiles = availableFiles.filter(file =>
    file.display_name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="bg-gray-50 rounded-lg border border-gray-200 mt-4">
      {/* Header */}
      <div className="flex items-center justify-between p-3 border-b border-gray-200">
        <h4 className="text-sm font-medium text-gray-900">Add Files</h4>
        <Button
          variant="ghost"
          size="sm"
          onClick={onCancel}
          className="h-7 px-2 text-xs text-gray-600 hover:text-gray-900"
        >
          <X size={12} />
        </Button>
      </div>

      {/* Search */}
      {availableFiles.length > 3 && (
        <div className="p-3 border-b border-gray-200">
          <input
            type="text"
            placeholder="Search files..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-8 px-3 text-sm border border-gray-200 rounded bg-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-gray-900 focus:border-gray-900"
          />
        </div>
      )}

      {/* Files */}
      <div className="max-h-48 overflow-y-auto">
        {filteredFiles.length > 0 ? (
          filteredFiles.map((file) => (
            <div
              key={file.id}
              className="flex items-center gap-3 p-3 border-b border-gray-200 cursor-pointer hover:bg-white transition-colors"
              onClick={() => {
                onAddFile(file.id);
                onCancel();
              }}
            >
              <File size={14} className="text-gray-400" />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-gray-900 truncate">{file.display_name}</div>
                <div className="text-xs text-gray-500">
                  {formatFileSize(file.size_bytes)}
                </div>
              </div>
              <Plus size={14} className="text-gray-400" />
            </div>
          ))
        ) : searchQuery ? (
          <div className="p-6 text-center">
            <p className="text-sm text-gray-500">No files found matching &quot;{searchQuery}&quot;</p>
          </div>
        ) : (
          <div className="p-6 text-center">
            <p className="text-sm text-gray-500">All files are already associated with this test</p>
          </div>
        )}
      </div>
    </div>
  );
};

interface ExecutionProgressIndicatorProps {
  progress: ExecutionProgress;
}

const ExecutionProgressIndicator = ({ progress }: ExecutionProgressIndicatorProps) => {
  const completedCount = progress.steps.filter(s => s.status === 'completed').length;
  const percentage = Math.round((completedCount / progress.totalSteps) * 100);

  return (
    <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-4 animate-in fade-in slide-in-from-top-2 duration-300">
      <div className="flex items-center gap-3 mb-3">
        <BasicLoader size={16} className="text-blue-600" />
        <h4 className="text-sm font-medium text-blue-900">Running {progress.testName}</h4>
      </div>

      {/* Progress bar */}
      <div className="mb-3">
        <div className="flex items-center justify-between text-xs text-blue-700 mb-1">
          <span>Step {progress.currentStep} of {progress.totalSteps}</span>
          <span>{percentage}%</span>
        </div>
        <div className="h-2 bg-blue-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-blue-500 transition-all duration-300 ease-out"
            style={{ width: `${percentage}%` }}
          />
        </div>
      </div>

      {/* Step list */}
      <div className="space-y-1 max-h-40 overflow-y-auto">
        {progress.steps.map((step) => (
          <div key={step.id} className="flex items-center gap-2 text-xs">
            <div className="flex-shrink-0">
              {step.status === 'completed' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
              ) : step.status === 'running' ? (
                <BasicLoader size={16} className="text-blue-600" />
              ) : step.status === 'failed' ? (
                <X className="w-3.5 h-3.5 text-red-600" />
              ) : (
                <Circle className="w-3.5 h-3.5 text-gray-400" />
              )}
            </div>
            <span className={cn(
              "flex-1 truncate",
              step.status === 'completed' && "text-green-700",
              step.status === 'running' && "text-blue-700 font-medium",
              step.status === 'failed' && "text-red-700",
              step.status === 'pending' && "text-gray-500"
            )}>
              {step.title}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

interface DependencyItemProps {
  dependency: TestListItem;
  onRun: () => void;
  isRunning: boolean;
}

const DependencyItem = ({ dependency, onRun, isRunning }: DependencyItemProps) => {
  const handleRun = async () => {
    await onRun();
  };

  return (
    <div className="flex items-center gap-3 p-3 border border-gray-200 rounded bg-gray-50 group hover:bg-white transition-colors">
      <GitBranch size={16} className="text-gray-600 flex-shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-gray-900 truncate">{dependency.name}</div>
        <div className="text-xs text-gray-500 truncate">
          {dependency.description || `/${dependency.slug}`}
        </div>
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={handleRun}
        disabled={isRunning}
        className="h-7 px-2 text-xs opacity-0 group-hover:opacity-100 transition-opacity"
      >
        {isRunning ? (
          <BasicLoader size={16} />
        ) : (
          <>
            <Play size={12} className="mr-1" />
            Run
          </>
        )}
      </Button>
    </div>
  );
};

interface AuthDependencyPanelProps {
  slug: string;
  currentAuthModuleId?: number | null;
  onUpdateAuthModule?: (authModuleId: number | null) => void;
  onRunDependencySteps?: (steps: any[]) => Promise<void>;
  addWsDebug?: (message: string) => void;
  onStepStatusUpdate?: (stepId: string, status: 'pending' | 'running' | 'completed' | 'failed') => void;
  isRunningAuthSteps?: boolean;
  authProgress?: {
    isRunning: boolean;
    currentStep: number;
    totalSteps: number;
    testName: string;
  } | null;
  authValidationStatus?: boolean | null;
}

export default function AuthDependencyPanel({
  slug,
  currentAuthModuleId,
  onUpdateAuthModule,
  onRunDependencySteps,
  addWsDebug = () => {},
  onStepStatusUpdate,
  isRunningAuthSteps = false,
  authProgress,
  authValidationStatus
}: AuthDependencyPanelProps) {
  const { data: authSteps, isLoading } = useAuthSteps(slug);
  const { data: testData } = useTestDetails(slug);
  const { data: orgFiles = [] } = useOrgFiles();
  const { data: allTests = [] } = useTests();
  const updateAuthModuleMutation = useUpdateAuthModule(slug);
  const associateFilesMutation = useAssociateFilesWithTest();
  const removeFileMutation = useRemoveFileFromTest();

  const [authExpanded, setAuthExpanded] = useState(false);
  const [filesExpanded, setFilesExpanded] = useState(false);
  const [depsExpanded, setDepsExpanded] = useState(false);

  // Auto-expand Authentication section when auth is running and panel is first shown
  useEffect(() => {
    if (isRunningAuthSteps) {
      setAuthExpanded(true);
    }
  }, [isRunningAuthSteps]);
  const [isEditingAuth, setIsEditingAuth] = useState(false);
  const [isAddingFiles, setIsAddingFiles] = useState(false);
  const [executionProgress, setExecutionProgress] = useState<ExecutionProgress | null>(null);
  const [runningDependencyId, setRunningDependencyId] = useState<string | null>(null);

  const handleAuthModuleChange = (authModuleId: number | null) => {
    updateAuthModuleMutation.mutate(authModuleId);
    onUpdateAuthModule?.(authModuleId);
    setIsEditingAuth(false);
  };

  const handleRemoveFile = (fileId: string) => {
    if (!testData?.test?.id) return;

    removeFileMutation.mutate({
      testId: testData.test.id,
      fileId: parseInt(fileId)
    });
  };

  if (isLoading) {
    return (
      <div className="p-6">
        <div className="animate-pulse space-y-4">
          <div className="h-4 bg-gray-200 rounded w-1/3"></div>
          <div className="h-16 bg-gray-200 rounded"></div>
          <div className="h-4 bg-gray-200 rounded w-1/4"></div>
          <div className="h-12 bg-gray-200 rounded"></div>
        </div>
      </div>
    );
  }

  const hasAuthSteps = authSteps && authSteps.steps && authSteps.steps.length > 0;
  const testFiles = testData?.test?.files || [];
  const testFileIds = testFiles.map(f => f.id);
  const availableFiles = orgFiles.filter(f => !testFileIds.includes(f.id));

  // Get dependency details
  const dependencyIds = testData?.dependency_ids || [];
  const dependencies = allTests.filter((test: TestListItem) =>
    dependencyIds.includes(parseInt(test.id))
  );

  const handleRunDependency = async (dependency: TestListItem) => {
    try {
      setRunningDependencyId(dependency.id);
      addWsDebug(`📊 Fetching steps for dependency test: ${dependency.name} (${dependency.slug})`);

      // Fetch the dependency test's steps
      const testData = await fetchLatestTest(dependency.slug || '');

      if (!testData || !testData.steps || testData.steps.length === 0) {
        toast.error(`No steps found for dependency ${dependency.name}`);
        setRunningDependencyId(null);
        return;
      }

      // Check if dependency has auth module
      if (testData.test?.auth_module_id) {
        addWsDebug(`⚠️ Dependency ${dependency.name} has auth module (ID: ${testData.test.auth_module_id}) - skipping auth steps`);
      }

      addWsDebug(`📋 Found ${testData.steps.length} steps for dependency ${dependency.name}`);

      // Convert steps to the format expected by runAllSteps
      const stepsToRun = testData.steps.map((step: any) => ({
        type: step.type,
        payload: {
          ...step.payload,
          id: step.payload.id || `dep-step-${Date.now()}-${Math.random()}`,
          order: step.order,
        },
        timestamp: new Date(),
      }));

      // Create progress tracking
      const progress: ExecutionProgress = {
        isRunning: true,
        currentStep: 1,
        totalSteps: stepsToRun.length,
        testName: dependency.name,
        steps: stepsToRun.map((step: any) => ({
          id: step.payload.id,
          title: step.payload.title || step.payload.description || `${step.type} step`,
          status: 'pending' as const
        }))
      };
      setExecutionProgress(progress);

      // If onRunDependencySteps is provided (from Studio), use it
      if (onRunDependencySteps) {
        addWsDebug(`🚀 Running dependency ${dependency.name} steps directly via WebSocket`);

        // Wrap the execution to track progress
        const originalOnStepStatusUpdate = onStepStatusUpdate;

        // Create a custom status updater
        const progressTracker = (stepId: string, status: any) => {
          setExecutionProgress(prev => {
            if (!prev) return null;

            const stepIndex = prev.steps.findIndex(s => s.id === stepId);
            if (stepIndex === -1) return prev;

            const newSteps = [...prev.steps];
            newSteps[stepIndex].status = status === 'running' ? 'running' :
                                       status === 'passed' ? 'completed' :
                                       status === 'failed' ? 'failed' : 'pending';

            const currentRunningIndex = newSteps.findIndex(s => s.status === 'running');
            const completedCount = newSteps.filter(s => s.status === 'completed').length;

            return {
              ...prev,
              currentStep: currentRunningIndex >= 0 ? currentRunningIndex + 1 : completedCount + 1,
              steps: newSteps
            };
          });

          // Call original if exists
          if (originalOnStepStatusUpdate) {
            originalOnStepStatusUpdate(stepId, status);
          }
        };

        // Listen for step status updates
        const handleStepStatusEvent = (event: CustomEvent) => {
          const { stepId, status } = event.detail;
          progressTracker(stepId, status);
        };

        window.addEventListener('studio:stepStatus' as any, handleStepStatusEvent);

        try {
          await onRunDependencySteps(stepsToRun);
          toast.success(`Dependency ${dependency.name} completed`);
        } finally {
          window.removeEventListener('studio:stepStatus' as any, handleStepStatusEvent);
          setExecutionProgress(null);
          setRunningDependencyId(null);
        }
      } else {
        // Fallback: shouldn't happen but kept for safety
        toast.error('Cannot run dependency: Studio context not available');
        addWsDebug('❌ Studio context (onRunDependencySteps) not available');
        setExecutionProgress(null);
        setRunningDependencyId(null);
      }
    } catch (error: any) {
      console.error('Failed to run dependency:', error);
      addWsDebug(`❌ Failed to run dependency: ${error.message}`);
      toast.error(`Failed to run dependency: ${error.message}`);
      setExecutionProgress(null);
      setRunningDependencyId(null);
    }
  };

  const handleAddFile = (fileId: string) => {
    if (!testData?.test?.id) return;

    associateFilesMutation.mutate({
      testId: testData.test.id,
      fileIds: [fileId, ...testFiles.map(f => f.id)]
    });
  };

  return (
    <div className="h-full flex flex-col bg-white">

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {/* Authentication Section */}
        <CollapsibleSection
          title="Authentication"
          icon={<Lock size={16} className="text-gray-600" />}
          isExpanded={authExpanded}
          onToggle={() => setAuthExpanded(!authExpanded)}
          hasAction={true}
          actionLabel={hasAuthSteps ? 'Change' : 'Add'}
          onAction={() => {
            setAuthExpanded(true)
            setIsEditingAuth(true)
          }}
        >

          {hasAuthSteps ? (
            <div className="space-y-1">
              {/* Show auth validation status message when auth is already valid */}
              {authValidationStatus === true && (
                <div className="mb-4 p-3 bg-green-50 border border-green-200 rounded">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={16} className="text-green-600" />
                    <p className="text-sm text-green-800 font-medium">
                      Authentication is already valid
                    </p>
                  </div>
                  <p className="text-xs text-green-700 mt-1">
                    Auth steps will be skipped since you&apos;re already authenticated
                  </p>
                </div>
              )}

              <div className="flex items-center gap-2 text-sm text-gray-500 mb-3">
                <span>Runs before test execution</span>
              </div>

              <div className={cn("space-y-1", authValidationStatus === true && "opacity-50")}>
                {authSteps.steps.map((step, index) => (
                  <AuthStepCard
                    key={`${step.order}-${index}`}
                    step={step}
                    index={index}
                    isRunning={isRunningAuthSteps && authValidationStatus !== true}
                    currentStepIndex={authProgress && authValidationStatus !== true ? authProgress.currentStep - 1 : -1}
                  />
                ))}
              </div>

              <div className="mt-4 p-3 bg-gray-50 rounded border border-gray-200">
                <p className="text-sm text-gray-600">
                  {authValidationStatus === true
                    ? "These authentication steps are configured but will be skipped since you're already authenticated."
                    : "These authentication steps run automatically before each test execution."
                  }
                </p>
              </div>
            </div>
          ) : (
            <div className="text-center py-6">
              <div className="w-10 h-10 mx-auto mb-3 rounded-full bg-gray-100 flex items-center justify-center">
                <Lock size={18} className="text-gray-500" />
              </div>
              <h4 className="text-sm font-medium text-gray-900 mb-2">No Authentication</h4>
              <p className="text-sm text-gray-500 max-w-xs mx-auto">
                This test runs without authentication. Add an auth module if your test requires login.
              </p>
            </div>
          )}

          {/* Auth Selector - appears inline when editing */}
          {isEditingAuth && (
            <AuthSelector
              currentAuthModuleId={currentAuthModuleId}
              currentBaseUrlId={testData?.test?.base_url?.id}
              onSelect={handleAuthModuleChange}
              onCancel={() => setIsEditingAuth(false)}
            />
          )}
        </CollapsibleSection>

        {/* Dependencies Section */}
        <CollapsibleSection
          title="Dependencies"
          icon={<GitBranch size={16} className="text-gray-600" />}
          isExpanded={depsExpanded}
          onToggle={() => setDepsExpanded(!depsExpanded)}
        >
          {/* Show execution progress if running */}
          {executionProgress && (
            <ExecutionProgressIndicator progress={executionProgress} />
          )}

          {dependencies.length > 0 ? (
            <div className="space-y-2">
              <div className="text-sm text-gray-500 mb-3">
                Tests that must complete before this test runs
              </div>
              {dependencies.map((dep) => (
                <DependencyItem
                  key={dep.id}
                  dependency={dep}
                  onRun={() => handleRunDependency(dep)}
                  isRunning={runningDependencyId === dep.id}
                />
              ))}
              <div className="mt-4 p-3 bg-gray-50 rounded border border-gray-200">
                <p className="text-sm text-gray-600">
                  Dependencies run directly in the current browser session. Click Run to execute them individually.
                </p>
              </div>
            </div>
          ) : (
            <div className="text-center py-6">
              <div className="w-10 h-10 mx-auto mb-3 rounded-full bg-gray-100 flex items-center justify-center">
                <GitBranch size={18} className="text-gray-500" />
              </div>
              <h4 className="text-sm font-medium text-gray-900 mb-2">No Dependencies</h4>
              <p className="text-sm text-gray-500 max-w-xs mx-auto">
                This test has no dependencies. It can run independently.
              </p>
            </div>
          )}
        </CollapsibleSection>

        {/* Files Section */}
        <CollapsibleSection
          title="Files"
          icon={<File size={16} className="text-gray-600" />}
          isExpanded={filesExpanded}
          onToggle={() => setFilesExpanded(!filesExpanded)}
          hasAction={availableFiles.length > 0}
          actionLabel="Add"
          onAction={() => {
            setFilesExpanded(true)
            setIsAddingFiles(true)
          }}
        >

          {testFiles.length > 0 ? (
            <div className="space-y-2">
              <div className="text-sm text-gray-500 mb-3">
                Available to FILE_UPLOAD steps
              </div>
              {testFiles.map((file) => (
                <div key={file.id} className="flex items-center gap-3 p-3 border border-gray-200 rounded bg-gray-50">
                  <File size={16} className="text-gray-600" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-gray-900 truncate">{file.file_name}</div>
                    <div className="text-xs text-gray-500">
                      {formatFileSize(file.size_bytes)} • {formatRelativeTime(file.created_at)}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleRemoveFile(file.id)}
                    className="h-7 w-7 p-0 text-gray-400 hover:text-red-600"
                  >
                    <Trash2 size={12} />
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-6">
              <div className="w-10 h-10 mx-auto mb-3 rounded-full bg-gray-100 flex items-center justify-center">
                <File size={18} className="text-gray-500" />
              </div>
              <h4 className="text-sm font-medium text-gray-900 mb-2">No Files</h4>
              <p className="text-sm text-gray-500 max-w-xs mx-auto">
                FILE_UPLOAD steps won&apos;t have access to any files. Add files to make them available during test execution.
              </p>
            </div>
          )}

          {/* File Selector - appears inline when adding */}
          {isAddingFiles && (
            <FileSelector
              availableFiles={availableFiles}
              onAddFile={handleAddFile}
              onCancel={() => setIsAddingFiles(false)}
            />
          )}
        </CollapsibleSection>
      </div>
    </div>
  );
}
