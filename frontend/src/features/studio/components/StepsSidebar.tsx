'use client';

import React from 'react';
import { ChevronDown, Plus, Bug, MessageSquare, GitBranch } from 'lucide-react';
import { BasicLoader } from '@shared/ui/loader';
import { Button } from '@shared/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@shared/ui/tooltip';
import { useRef, useEffect, useState } from 'react';
import { StepCard, StepPicker } from './steps';
import { SubstepCard } from './steps/SubstepCard';
import { StepDraft, StepType } from '@/generated';
import { useRunStepStatuses } from '../context/RunSession';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import AuthDependencyPanel from './AuthDependencyPanel';
import { useSessionCtx } from '@/shared/context';
import { cn } from '@/lib/utils';
import type { RecordingStep } from '../models';
import { ChatInterface } from '@/features/ai-chat/components';
// import AiAgentPanel from './AiAgentPanel';

// Sortable Step Item Component
interface SortableStepItemProps {
  step: StepDraft;
  index: number;
  status: any;
  onUpdateStep: (stepId: string, patch: Record<string, any>) => void;
  onDeleteStep: (stepId: string) => void;
  onRunStep?: (stepId: string) => void;
  onPauseStep?: (stepId: string) => void;
  onHighlight?: (stepId: string) => void;
  isLocatingElement?: boolean;
  disabled?: boolean;
}

function SortableStepItem({
  step,
  index,
  status,
  onUpdateStep,
  onDeleteStep,
  onRunStep,
  onPauseStep,
  onHighlight,
  isLocatingElement,
  disabled = false,
  hasRealtimeSubsteps = false,
  onCompileAiNl,
}: SortableStepItemProps & { hasRealtimeSubsteps?: boolean; onCompileAiNl?: () => void }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: step.payload.id, disabled });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "transition-transform duration-200",
        isDragging && "opacity-90 rotate-1 scale-105 z-50 shadow-lg"
      )}
    >
      <StepCard
        step={step}
        index={index}
        status={status}
        update={(patch) => onUpdateStep(step.payload.id, patch)}
        onDelete={() => onDeleteStep(step.payload.id)}
        onRun={onRunStep ? () => onRunStep(step.payload.id) : undefined}
        onPause={onPauseStep ? () => onPauseStep(step.payload.id) : undefined}
        onHighlight={onHighlight}
        dragHandleProps={{ ...attributes, ...listeners }}
        isLocatingElement={isLocatingElement}
        hasRealtimeSubsteps={hasRealtimeSubsteps}
        onCompileAiNl={onCompileAiNl}
      />
    </div>
  );
}

interface StepMeta {
  type: string;
  initialPayload?: Record<string, any>;
}

interface StepsSidebarProps {
  draftSteps: StepDraft[];
  recordingSteps?: RecordingStep[];
  isRecording?: boolean;
  isProcessingRecording?: boolean;
  activeTab?: 'steps' | 'dependencies' | 'chat' | 'ai-agent';
  onActiveTabChange?: (tab: 'steps' | 'dependencies' | 'chat' | 'ai-agent') => void;
  onAddStep: () => void;
  onAddStepFromChat?: (stepMeta: StepMeta) => void;
  onDeleteStep: (stepId: string) => void;
  onRunStep: (stepId: string) => Promise<void>;
  onPauseStep: (stepId: string) => void;
  onUpdateStep: (stepId: string, patch: Record<string, any>) => void;
  onHighlight: (stepId: string) => void;
  onReorderSteps: (updatedSteps: StepDraft[]) => void;
  wsDebug: string[];
  debugOpen: boolean;
  toggleDebug: () => void;
  executionState: 'idle' | 'running' | 'completed' | 'failed';
  stepSelectorOpen: boolean;
  slug: string;
  currentAuthModuleId?: number | null;
  onUpdateAuthModule?: (authModuleId: number | null) => void;
  onRunDependencySteps?: (steps: any[]) => Promise<void>;
  isRunningAuthSteps?: boolean;
  authProgress?: {
    isRunning: boolean;
    currentStep: number;
    totalSteps: number;
    testName: string;
  } | null;
  authValidationStatus?: boolean | null;
  addWsDebug?: (message: string) => void;
  isLocatingElement?: boolean;
  studioSessionId?: string;
  testId?: number;
  aiSubstepsMap?: Record<string, Array<{
    id: string;
    type: 'thinking' | 'analyzing' | 'action' | 'result';
    content: string;
    status: 'pending' | 'in_progress' | 'completed' | 'failed';
    timestamp: number;
    metadata?: {
      action?: string;
      selector?: string;
      confidence?: number;
      cost?: number;
      [key: string]: any;
    };
  }>>;
  onCompileAiNl?: (stepId: string) => void;
  onDeleteCachedSubstep?: (stepId: string, substepIndex: number) => void;
}

const DebugAccordion = ({
  isOpen,
  toggle,
  wsDebug = [],
}: {
  isOpen?: boolean;
  toggle?: () => void;
  wsDebug?: string[];
}) => {
  return (
    <div className={cn(
      "border-t border-gray-200 transition-all duration-300",
      isOpen && "shadow-inner"
    )}>
      <button
        className={cn(
          "flex w-full items-center justify-between p-3 text-left transition-colors",
          "hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-500",
          isOpen && "bg-gray-50"
        )}
        onClick={toggle}
      >
        <div className="flex items-center gap-2">
          <Bug size={16} className="text-gray-500" />
          <h3 className="text-sm font-semibold text-gray-700">Debug Console</h3>
        </div>
        <ChevronDown
          size={16}
          className={cn(
            "text-gray-400 transition-transform duration-200",
            isOpen && "rotate-180"
          )}
        />
      </button>

      <div
        className={cn(
          "overflow-hidden transition-all duration-300 ease-in-out",
          isOpen ? "max-h-48" : "max-h-0"
        )}
      >
        <div className="h-48 overflow-auto bg-gray-900 p-3 font-mono text-xs">
          {wsDebug.length === 0 ? (
            <div className="text-gray-500">No debug messages yet...</div>
          ) : (
            wsDebug.map((msg, idx) => (
              <div key={idx} className="mb-1 text-gray-300">
                <span className="text-gray-500">[{new Date().toLocaleTimeString()}]</span> {msg}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default function StepsSidebar({
  draftSteps,
  recordingSteps = [],
  isRecording = false,
  isProcessingRecording = false,
  activeTab: externalActiveTab,
  onActiveTabChange,
  onAddStep,
  onAddStepFromChat,
  onDeleteStep,
  onRunStep,
  onPauseStep,
  onUpdateStep,
  onHighlight,
  onReorderSteps,
  wsDebug = [],
  debugOpen = false,
  toggleDebug,
  stepSelectorOpen = false,
  executionState = 'idle',
  slug,
  currentAuthModuleId,
  onUpdateAuthModule,
  onRunDependencySteps,
  isLocatingElement = false,
  addWsDebug,
  isRunningAuthSteps = false,
  authProgress,
  authValidationStatus,
  studioSessionId,
  testId,
  aiSubstepsMap = {},
  onCompileAiNl,
  onDeleteCachedSubstep,
}: StepsSidebarProps) {
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const stepStatuses = useRunStepStatuses();

  // AI substeps are now displayed in RunInsightsPanel logs tab
  const [pickerPosition, setPickerPosition] = useState<'above' | 'below'>('above');

  // Use external state if provided, otherwise fallback to local state
  const [localActiveTab, setLocalActiveTab] = useState<'steps' | 'dependencies' | 'chat' | 'ai-agent'>('steps');
  const activeTab = externalActiveTab ?? localActiveTab;
  const setActiveTab = onActiveTabChange ?? setLocalActiveTab;


  // Get hasRawCode preference from session context
  const { currentOrg } = useSessionCtx();
  const hasRawCode = currentOrg?.preferences?.raw_code;

  // Decide where to render the StepPicker when it opens
  useEffect(() => {
    if (!stepSelectorOpen || !addButtonRef.current) return;

    const rect = addButtonRef.current.getBoundingClientRect();
    const pickerHeight = 380;
    const spaceAbove = rect.top;
    const spaceBelow = window.innerHeight - rect.bottom;

    if (spaceBelow < pickerHeight && spaceAbove > spaceBelow) {
      setPickerPosition('above');
    } else {
      setPickerPosition('below');
    }
  }, [stepSelectorOpen]);

  // Close StepPicker on outside click - only when showing picker
  useEffect(() => {
    if (!stepSelectorOpen || !hasRawCode) return;

    const handler = (e: MouseEvent) => {
      if (addButtonRef.current && !addButtonRef.current.contains(e.target as Node)) {
        const pickerElement = document.querySelector('[data-step-picker]');
        if (!pickerElement || !pickerElement.contains(e.target as Node)) {
          onAddStep(); // toggles state to false
        }
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [stepSelectorOpen, onAddStep, hasRawCode]);

  // Handle step pick events
  const handleStepSelect = (meta: any) => {
    const event = new CustomEvent('studio:addStep', { detail: { meta } });
    window.dispatchEvent(event);
    onAddStep();
  };

  // Handle adding a step - either show picker or auto-create natural language step
  const handleAddStep = () => {
    if (hasRawCode) {
      // Advanced users: Show the step picker to choose from all available step types
      onAddStep();
    } else {
      // Basic users: Create a pending step with natural language creation mode
      const pendingStepMeta = {
        id: 'pending',
        type: 'PENDING' as any,
        title: 'New Step',
        description: 'Describe what to do',
        category: 'action',
        icon: 'lucide:message-square',
        fields: [],
        creationMode: 'natural'
      };
      handleStepSelect(pendingStepMeta);
    }
  };

  // Handle drag end event
  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (!over || active.id === over.id || !onReorderSteps) {
      return;
    }

    const oldIndex = draftSteps.findIndex((step) => step.payload.id === active.id);
    const newIndex = draftSteps.findIndex((step) => step.payload.id === over.id);

    if (oldIndex !== -1 && newIndex !== -1) {
      const newSteps = arrayMove(draftSteps, oldIndex, newIndex);
      onReorderSteps(newSteps);
    } else {
      console.error('[StepsSidebar] Invalid indices:', { oldIndex, newIndex });
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  function formatSubstep(substep: any, isRealtime: boolean = false) {
    // Handle thinking/analyzing substeps differently
    if (isRealtime && (substep.type === 'thinking' || substep.type === 'analyzing')) {
      return {
        verb: substep.type.toUpperCase(),
        args: substep.metadata || {},
        reasoning: substep.content || '',
        status: substep.status === 'in_progress' ? 'running' : substep.status
      };
    }

    // Extract verb from various possible locations
    let verb = 'UNKNOWN';
    if (isRealtime) {
      // For realtime substeps, check metadata.action first, then tool_name
      verb = substep.metadata?.action || '';

      // If no action, try to extract from tool_name (e.g., "test_step.navigate" -> "NAVIGATE")
      if (!verb && substep.metadata?.tool_name) {
        const toolParts = substep.metadata.tool_name.split('.');
        if (toolParts.length > 1) {
          verb = toolParts[1].toUpperCase();
        }
      }

      // Still no verb? Check if substep has verb field
      if (!verb && substep.verb) {
        verb = substep.verb;
      }

      verb = verb || 'UNKNOWN';
    } else {
      verb = substep.verb || substep.metadata?.action || 'UNKNOWN';
    }

    const args = isRealtime ? (substep.metadata || {}) : (substep.args || {});
    let reasoning = isRealtime ? substep.content : substep.reasoning;
    const status = isRealtime ? (substep.status === 'in_progress' ? 'running' : substep.status) : substep.status;

    if (verb === 'UNKNOWN' && reasoning) {
      const match = reasoning.match(/^([A-Z_]+):\s*(.*)$/);
      if (match) {
        verb = match[1];
        reasoning = match[2];
      }
    }

    // Remove SUCCESS from reasoning if present
    reasoning = reasoning?.replace(/ - SUCCESS$/, '');

    return { verb, args, reasoning, status };
  }

  return (
    <TooltipProvider>
      <aside className="flex h-full w-full flex-col bg-white">
        {/* Tabs Header */}
        <div className="border-b border-gray-200">
          <div className="flex">
            <button
              className={cn(
                "flex-1 px-4 py-3 text-sm font-medium transition-colors relative",
                activeTab === 'steps'
                  ? "text-gray-900 bg-white"
                  : "text-gray-600 hover:text-gray-900 hover:bg-gray-50"
              )}
              onClick={() => setActiveTab('steps')}
            >
              <div className="flex items-center justify-center gap-2">
                <span>Steps</span>
                {activeTab === 'steps' && (
                  <span className="text-xs text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">
                    {draftSteps.length}
                  </span>
                )}
              </div>
              {activeTab === 'steps' && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gray-900" />
              )}
            </button>

            <button
              className={cn(
                "flex-1 px-4 py-3 text-sm font-medium transition-colors relative",
                activeTab === 'dependencies'
                  ? "text-gray-900 bg-white"
                  : "text-gray-600 hover:text-gray-900 hover:bg-gray-50"
              )}
              onClick={() => setActiveTab('dependencies')}
            >
              <div className="flex items-center justify-center gap-2">
                {isRunningAuthSteps ? (
                  <BasicLoader size={12} className="text-blue-600" />
                ) : (
                  <GitBranch size={12} />
                )}
                <span>
                  {isRunningAuthSteps && authProgress
                    ? `Setup (${authProgress.currentStep}/${authProgress.totalSteps})`
                    : 'Setup'
                  }
                </span>
              </div>
              {activeTab === 'dependencies' && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gray-900" />
              )}
            </button>

            <button
              className={cn(
                "flex-1 px-4 py-3 text-sm font-medium transition-colors relative",
                activeTab === 'chat'
                  ? "text-gray-900 bg-white"
                  : "text-gray-600 hover:text-gray-900 hover:bg-gray-50"
              )}
              onClick={() => setActiveTab('chat')}
            >
              <div className="flex items-center justify-center gap-2">
                <MessageSquare size={12} />
                <span>Chat</span>
              </div>
              {activeTab === 'chat' && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gray-900" />
              )}
            </button>

            {/* <button
              className={cn(
                "flex-1 px-4 py-3 text-sm font-medium transition-colors relative",
                // activeTab === 'ai-agent'
                //   ? "text-gray-900 bg-white"
                //   : "text-gray-600 hover:text-gray-900 hover:bg-gray-50"
              )}
              onClick={() => setActiveTab('ai-agent')}
            >
              <div className="flex items-center justify-center gap-2">
                <Bot size={12} />
                <span>AI Agent</span>
              </div>
              {activeTab === 'ai-agent' && (
                <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-gray-900" />
              )}
            </button>*/}
          </div>
        </div>


        {/* Content Area */}
        <div className="flex-1 min-h-0 overflow-y-auto">
          {activeTab === 'dependencies' ? (
            <AuthDependencyPanel
              key={currentAuthModuleId}
              slug={slug}
              currentAuthModuleId={currentAuthModuleId}
              onUpdateAuthModule={onUpdateAuthModule}
              onRunDependencySteps={onRunDependencySteps}
              addWsDebug={addWsDebug}
              isRunningAuthSteps={isRunningAuthSteps}
              authProgress={authProgress}
              authValidationStatus={authValidationStatus}
            />
          ) : activeTab === 'chat' ? (
            <div className="h-full">
              {studioSessionId ? (
                <>

                  <ChatInterface
                    studioSessionId={studioSessionId}
                    testId={testId}
                    onAddStep={onAddStepFromChat}
                  />
                </>
              ) : (
                <div className="p-4 text-center text-gray-500">
                  <p className="mb-2">Chat requires an active browser session</p>
                  <p className="text-sm">Start running your test to enable chat</p>
                </div>
              )}
            </div>

          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <div className="p-3 relative">
                <div className="transition-colors duration-200 min-h-[40px]">
                  {draftSteps.length === 0 && (!recordingSteps || recordingSteps.length === 0) ? (
                    <div className={cn(
                      "rounded-lg border-2 border-dashed border-gray-200 p-8 text-center",
                      "transition-all duration-300 hover:border-gray-300 hover:bg-gray-25"
                    )}>
                      <p className="text-sm font-medium text-gray-700 mb-1">No steps yet</p>
                      <p className="text-xs text-gray-500 mb-4">
                        Add your first step to start building your test
                      </p>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-block">
                            <Button
                              ref={addButtonRef}
                              variant="outline"
                              size="sm"
                              onClick={handleAddStep}
                              className={cn(
                                "mx-auto",
                                !hasRawCode && "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 hover:border-blue-300"
                              )}
                              disabled={executionState === 'running'}
                            >
                              {hasRawCode ? (
                                <>
                                  <Plus size={14} className="mr-1" />
                                  Add First Step
                                </>
                              ) : (
                                <>
                                  <MessageSquare size={14} className="mr-1" />
                                  Add Step
                                </>
                              )}
                            </Button>
                          </span>
                        </TooltipTrigger>
                        {executionState === 'running' && (
                          <TooltipContent>
                            Cannot add steps while test is running
                          </TooltipContent>
                        )}
                      </Tooltip>


                      {/* StepPicker for empty state - only show if hasRawCode is true */}
                      {stepSelectorOpen && hasRawCode && (
                        <div
                          className={cn(
                            "absolute left-1/2 -translate-x-1/2 z-50",
                            pickerPosition === 'above' ? 'bottom-full mb-2' : 'top-full mt-2'
                          )}
                          data-step-picker
                        >
                          <StepPicker onSelect={handleStepSelect} onClose={onAddStep} />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {/* Regular Steps */}
                      {draftSteps.length > 0 && (
                        <SortableContext
                          items={draftSteps.map(step => step.payload.id)}
                          strategy={verticalListSortingStrategy}
                        >
                          {draftSteps.filter(step => step && step.payload && step.payload.id).map((step, i) => {
                            return (
                              <React.Fragment key={step.payload.id}>
                                <SortableStepItem
                                  step={step}
                                  index={i}
                                  status={stepStatuses[step.payload.id]}
                                  onUpdateStep={onUpdateStep}
                                  onDeleteStep={onDeleteStep}
                                  onRunStep={onRunStep}
                                  onPauseStep={onPauseStep}
                                  onHighlight={onHighlight}
                                  isLocatingElement={isLocatingElement}
                                  disabled={executionState === 'running'}
                                  hasRealtimeSubsteps={step.type === StepType.AiNl && aiSubstepsMap[step.payload.id]?.some(s => s.type === 'action')}
                                  onCompileAiNl={step.type === StepType.AiNl && onCompileAiNl ? () => onCompileAiNl(step.payload.id) : undefined}
                                />

                                {/* Render substeps for AI_NL steps */}
                                {step.type === StepType.AiNl && (() => {
                                  // Use real-time substeps if available, otherwise fall back to cached substeps
                                  const realtimeSubsteps = aiSubstepsMap[step.payload.id];
                                  const hasRealtimeSubsteps = realtimeSubsteps && realtimeSubsteps.length > 0;
                                  const isGenerating = stepStatuses[step.payload.id] === 'running';

                                  // AI reasoning is now displayed in the RunInsightsPanel logs tab

                                  // Render real-time AI substeps below the step card
                                  if (hasRealtimeSubsteps) {
                                    // During generation, show ALL substeps (thinking, analyzing, action)
                                    // After completion, only show action substeps (tool_call is an action)
                                    // For now, show thinking substeps that contain action information
                                    // This is a temporary fix until we properly send action substeps
                                    // Only show actual test steps in the sidebar
                                    // All other messages (exploration, thinking, etc.) go to the logs panel
                                    const substepsToShow = realtimeSubsteps.filter(s => {
                                      // Only show actual test step actions (not tool_result entries)
                                      return s.metadata?.is_test_step === true && s.type === 'action';
                                    }); // Only test step actions

                                    if (substepsToShow.length === 0) return null;

                                    return (
                                      <div className="ml-8 relative mb-2">
                                        {/* Vertical connection line */}
                                        <div className="absolute left-0 top-0 bottom-0 w-px bg-gray-200" />


                                        {substepsToShow.map((substep, idx) => {
                                          // Convert real-time substep format to SubstepCard format
                                          const formattedSubstep = formatSubstep(substep, true);

                                          // Check parent step status - if parent is done, substep should not be running
                                          const parentStepStatus = stepStatuses[step.payload.id];
                                          const isParentCompleted = parentStepStatus === 'passed' || parentStepStatus === 'failed';

                                          // Override substep status if parent is completed
                                          if (isParentCompleted && formattedSubstep.status === 'running') {
                                            formattedSubstep.status = 'completed';
                                          }

                                          return (
                                            <div
                                              key={`${step.payload.id}-realtime-${substep.id}`}
                                              className={cn(
                                                // Add visual distinction for different types
                                                substep.type === 'thinking' && "opacity-70",
                                                substep.type === 'analyzing' && "opacity-70"
                                              )}
                                            >
                                              {/* {JSON.stringify(substep)} */}
                                              <SubstepCard
                                                content={substep.content || ''}
                                                substep={formattedSubstep}
                                                isLast={idx === substepsToShow.length - 1}
                                                isRunning={formattedSubstep.status === 'running' && !isParentCompleted}
                                                index={idx}
                                                isThinking={substep.type === 'thinking' || substep.type === 'analyzing'}
                                              />
                                            </div>
                                          );
                                        })}
                                      </div>
                                    );
                                  }

                                  // For compiled mode with cached substeps
                                  if (step.payload.mode === 'compiled' &&
                                    step.payload.cachedSubsteps &&
                                    step.payload.cachedSubsteps.length > 0) {
                                    return (
                                      <div className="ml-8 relative mb-2">
                                        {/* Vertical connection line */}
                                        <div className="absolute left-0 top-0 bottom-0 w-px bg-gray-200" />

                                        {step.payload.cachedSubsteps
                                          .filter((substep: any) => substep.verb || substep.metadata?.action)
                                          .map((substep: any, idx: number, array: any[]) => {
                                            const formattedSubstep = formatSubstep(substep);

                                            // Check parent step status - if parent is done, substep should not be running
                                            const parentStepStatus = stepStatuses[step.payload.id];
                                            const isParentCompleted = parentStepStatus === 'passed' || parentStepStatus === 'failed';

                                            // Override substep status if parent is completed
                                            if (isParentCompleted && formattedSubstep.status === 'running') {
                                              formattedSubstep.status = 'completed';
                                            }

                                            return (
                                              <SubstepCard
                                                content={substep.content || ''}
                                                key={`${step.payload.id}-cached-${idx}`}
                                                substep={formattedSubstep}
                                                isLast={idx === array.length - 1}
                                                isRunning={stepStatuses[step.payload.id] === 'running' && !isParentCompleted}
                                                index={idx}
                                                canDelete={step.payload.mode === 'compiled'}
                                                onDelete={onDeleteCachedSubstep ? () => onDeleteCachedSubstep(step.payload.id, idx) : undefined}
                                              />
                                            );
                                          })}
                                      </div>
                                    );
                                  }

                                  return null;
                                })()}
                              </React.Fragment>
                            );
                          })}
                        </SortableContext>
                      )}

                      {/* Recording Steps Section - Always show when recording steps exist */}
                      {(isRecording || isProcessingRecording) && recordingSteps && recordingSteps.length > 0 && (
                        <div className={draftSteps.length > 0 ? "mt-4" : ""}>
                          {draftSteps.length > 0 && <div className="h-px bg-gray-200 mb-3" />}
                          <div className="flex items-center gap-2 mb-2 px-2">
                            {isProcessingRecording ? (
                              <>
                                <BasicLoader size={16} />
                                <span className="text-xs font-medium text-gray-600">
                                  Processing {recordingSteps.length} recorded {recordingSteps.length === 1 ? 'step' : 'steps'}...
                                </span>
                              </>
                            ) : (
                              <>
                                <div className="h-2 w-2 bg-red-500 rounded-full animate-pulse" />
                                <span className="text-xs font-medium text-gray-600">
                                  Recording ({recordingSteps.length} {recordingSteps.length === 1 ? 'step' : 'steps'})
                                </span>
                              </>
                            )}
                          </div>
                          <div className="space-y-2 opacity-80">
                            {recordingSteps.map((step, i) => (
                              <StepCard
                                key={step.payload.id}
                                step={step} // Use proper typing
                                index={draftSteps.length + i}
                                status={'pending'}
                                update={() => { }} // Recording steps are read-only
                                onDelete={() => { }} // Can't delete recording steps
                                dragHandleProps={{} as any}
                                isRecording={true}
                                isLocatingElement={isLocatingElement}
                                isDefaultCollapsed={true}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Add step button - always visible when there are steps */}
                {draftSteps.length > 0 && (
                  <div className="mt-3">
                    <div className="relative">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="block">
                            <Button
                              ref={addButtonRef}
                              variant="outline"
                              size="sm"
                              className={cn(
                                "w-full transition-all duration-200",
                                "hover:border-gray-300 hover:bg-gray-50",
                                stepSelectorOpen && "ring-1 ring-gray-300 bg-gray-50 border-gray-300",
                                !hasRawCode && "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 hover:border-blue-300"
                              )}
                              onClick={handleAddStep}
                              disabled={executionState === 'running'}
                            >
                              {hasRawCode ? (
                                <>
                                  <Plus size={16} className="mr-1.5" />
                                  Add Step
                                </>
                              ) : (
                                <>
                                  <MessageSquare size={16} className="mr-1.5" />
                                  Add Step
                                </>
                              )}
                            </Button>
                          </span>
                        </TooltipTrigger>
                        {executionState === 'running' && (
                          <TooltipContent>
                            Cannot add steps while test is running
                          </TooltipContent>
                        )}
                      </Tooltip>

                      {/* StepPicker - only show if hasRawCode is true */}
                      {stepSelectorOpen && hasRawCode && (
                        <div
                          className={cn(
                            "absolute right-0 z-50",
                            pickerPosition === 'above' ? 'bottom-full mb-2' : 'top-full mt-2'
                          )}
                          data-step-picker
                        >
                          <StepPicker onSelect={handleStepSelect} onClose={onAddStep} />
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </DndContext>
          )}
        </div>

        {/* Debug accordion */}
        {toggleDebug && (
          <DebugAccordion isOpen={debugOpen} toggle={toggleDebug} wsDebug={wsDebug} />
        )}
      </aside>
    </TooltipProvider>
  );
}
