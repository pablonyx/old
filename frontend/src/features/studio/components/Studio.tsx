/* eslint-disable max-lines */
'use client';

import { clearDraftSteps, fetchLatestTest } from '@/features/tests/api';
import { useState, useEffect, useRef, useCallback, createContext, useContext, useMemo } from 'react';
import { flushSync } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useDraftSteps } from '../context/DraftSteps';
import type { Action } from '@/generated/commandTypes';
import type { StepDraft } from '@/generated';
import { ChevronUp, ChevronDown, ChevronLeft, ChevronRight, AlertCircle } from 'lucide-react';

import BrowserFrame from './BrowserFrame';

import {
  useSessionManager,
  useWebSocketConnectionAdapter,
  useTestSave,
  useTest,
  useStepManagement,
  useStepExecution,
  useCompilation,
  useWebSocketHandlers,
  useRecordingSteps
} from '../hooks';
import { useTestScenarioTables } from '../hooks/useTestScenarioTables';
import { useRunStepStatuses, useSetRunStepStatus, useInitScenarioVariables, useInitOrganizationVariables } from '../context/RunSession';

import { v4 as uuid } from 'uuid';
import RunInsightsPanel from './RunInsightsPanel';
import { StepMetadataItem, StepType } from '@/generated';
import { useDeleteDraftStep, useUpdateAuthModule } from '@/features/tests/hooks';
import StudioHeader from './StudioHeader';
import AiCommandModal from './AiCommandModal';
import StepsSidebar from './StepsSidebar';
import NaturalLanguageTestView from './NaturalLanguageTestView';
import NaturalLanguageCompilationModal from './NaturalLanguageCompilationModal';

import { useErrorModal } from '@/shared/ui/error-modal';
import { useSessionCtx } from '@/shared/context';
import { migrateStepDrafts } from '@/features/studio/utils/migrate';
import { validateAllSteps, getValidationMessage } from '@/features/studio/utils/validation';
import { generateAlternativeSelectors } from '@/shared/utils/generateAlternativeSelectors';
import { SaveTestModal } from '@/features/tests/components/SaveTestModal';
import { useLocalRunner } from '../hooks/useLocalRunner';
import { toast } from 'sonner';
import { convertRecordedEventsToSteps } from '../utils/recordingToSteps';
import { generateElementDescription, extractDescriptionFromSelector } from '../utils/elementDescription';
import useLocalSessionManager from '../hooks/useLocalSessionManager';
import useLocalWebSocketConnection from '../hooks/useLocalWebSocketConnection';
import KeystoneBasicLoader, { BasicLoader } from '@/shared/ui/loader';
import { useProxyCheck } from '../hooks/useProxyCheck';
import { ConfirmationModal } from '@/shared/ui/confirmation-modal';
import { DevBranchUrlModal } from './DevBranchUrlModal';
import { useRunSession } from '../context/RunSession';
import { useOrganizationVariables } from '@/features/organizations/hooks';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { ScrollArea } from '@/shared/ui/scroll-area';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { AlertTriangle } from 'lucide-react';

// Define the modes for our state machine
enum Mode {
  IDLE = 'idle',
  PICKING_TARGET = 'pickingTarget',
  PICKING_COORDINATE = 'pickingCoordinate',
  EDITING_FORM = 'editingForm',
}

interface StudioProps {
  startUrl?: string | null;
  initialLocalSteps?: StepDraft[];
  initialAuthSteps?: StepDraft[];
  authModule?: {
    id: number;
    name: string;
    expected_redirect_url?: string | null;
    login_start_url?: string | null;
  };
  headerComponent?: (handlers: {
    onSave: () => void;
    onRunAll: () => void;
    onRunAllWithAuth?: () => void;
    onDiscardChanges: () => void;
    hasUnsavedChanges: boolean;
  }) => React.ReactNode;
  saveDialogOpen?: boolean;
  setSaveDialogOpen?: (open: boolean) => void;
}

// Create context for browser state
interface BrowserContextType {
  currentUrl: string;
  lastSnapshotHtml: string;
}

const BrowserContext = createContext<BrowserContextType>({
  currentUrl: '',
  lastSnapshotHtml: ''
});

export const useBrowserContext = () => useContext(BrowserContext);

// Interface for StepMetadata with AI-generated payload
interface StepMetadataWithPayload extends StepMetadataItem {
  initialPayload?: Record<string, any>;
  creationMode?: string;
}

// Throttling for mousemove events to prevent performance issues
const MOUSEMOVE_THROTTLE_MS = 100; // Send mousemove at most every 100ms

export default function Studio({
  startUrl,
  initialLocalSteps,
  initialAuthSteps,
  authModule,
  headerComponent,
  saveDialogOpen: externalSaveDialogOpen,
  setSaveDialogOpen: externalSetSaveDialogOpen
}: StudioProps = {}) {
  // Use the custom hooks
  const { saveTest } = useTestSave();
  const [debugOpen, setDebugOpen] = useState(false);
  const router = useRouter();
  const [viewMode, setViewMode] = useState<'cloud' | 'local' | null>(null); // Start as null
  const [stepPickerOpen, setStepPickerOpen] = useState(false);
  const [wsDebug, setWsDebug] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<'steps' | 'dependencies' | 'chat' | 'ai-agent'>('steps');
  const stepStatuses = useRunStepStatuses();
  const setStepStatus = useSetRunStepStatus();
  const stepStatusesRef = useRef(stepStatuses);
  useEffect(() => { stepStatusesRef.current = stepStatuses; }, [stepStatuses]);

  // AI Command Modal state
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const lastMousemoveTime = useRef<number>(0);

  // Discard confirmation modal state
  const [discardModalOpen, setDiscardModalOpen] = useState(false);


  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordedEvents, setRecordedEvents] = useState<any[]>([]);

  // Scroll indicator state
  const [scrollIndicator, setScrollIndicator] = useState<{
    direction: 'up' | 'down' | 'left' | 'right';
    timestamp: number;
  } | null>(null);

  // Scroll throttling refs
  const scrollThrottleRef = useRef<number>(0);
  const pendingScrollRef = useRef<{ deltaX: number; deltaY: number } | null>(null);

  // Local runner detection
  const { status: localRunnerStatus, checking: localRunnerChecking } = useLocalRunner();

  // Proxy detection
  const proxyStatus = useProxyCheck();

  // Combined checking state
  const isChecking = proxyStatus.checking || localRunnerChecking;

  // Helper function to check if URL is localhost
  const isLocalUrl = (url: string | null | undefined): boolean => {
    if (!url) return false;
    try {
      const parsed = new URL(url);
      return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname.endsWith('.local');
    } catch {
      return false;
    }
  };

  // Session management - must be called before any early returns
  const user = useSessionCtx();

  // Get RunSession dispatch for updating URL
  const [, runSessionDispatch] = useRunSession();


  // Use the DraftSteps context
  const { draftSteps, addDraftStep, updateDraftStep, testSlug, setDraftSteps, additionalSteps } = useDraftSteps();

  // Get test data early to use in the auto-detection effect
  const { data: test, isLoading: isTestLoading } = useTest(testSlug);
  const isNaturalLanguageTest = (test?.test as any)?.execution_mode === 'natural_language';

  // Extract suite base URL from test data, or use startUrl as fallback
  const suiteBaseUrl = test?.test?.base_url?.url || startUrl || null;

  // Get scenario table data for this test
  const { scenarioVariables } = useTestScenarioTables(test?.test?.id);
  const initScenarioVariables = useInitScenarioVariables();
  const initOrganizationVariables = useInitOrganizationVariables();

  // Get organization variables
  const { data: orgVariablesData } = useOrganizationVariables(
    user?.currentOrg?.id || 0,
    true, // includeSecrets
    !!user?.currentOrg?.id // only enable if we have an org ID
  );

  // Track if scenario variables have been initialized for this test
  const scenarioVariablesInitializedRef = useRef<string | null>(null);
  // Store scenario variables in a ref so they persist across resets
  const scenarioVariablesRef = useRef<any[]>([]);

  // Initialize scenario variables when they're available
  useEffect(() => {
    // Create a unique key for this test's scenario variables
    const testId = test?.test?.id;
    const initKey = testId ? `${testId}-${scenarioVariables?.length || 0}` : null;

    if (scenarioVariables &&
      scenarioVariables.length > 0 &&
      initKey &&
      scenarioVariablesInitializedRef.current !== initKey) {

      // Mark as initialized before calling to prevent any synchronous re-triggers
      scenarioVariablesInitializedRef.current = initKey;

      // Convert scenario variables to the Variable format
      const variables = scenarioVariables.map(sv => ({
        name: sv.name,
        value: `{{${sv.name}}}`, // Initially show as placeholder
        type: sv.type,
        source: 'scenario' as const,
        timestamp: Date.now(),
        reserved: true
      }));

      // Store in ref for persistence
      scenarioVariablesRef.current = variables;

      initScenarioVariables(variables);
    }
  }, [scenarioVariables, initScenarioVariables, test?.test?.id]);

  // Track if organization variables have been initialized
  const orgVariablesInitializedRef = useRef<string | null>(null);

  // Initialize organization variables when they're available
  useEffect(() => {
    // Create a unique key for organization variables
    const orgId = user?.currentOrg?.id;
    const initKey = orgId && orgVariablesData ? `${orgId}-${Object.keys(orgVariablesData.variables || {}).length}` : null;

    if (orgVariablesData?.variables &&
      Object.keys(orgVariablesData.variables).length > 0 &&
      initKey &&
      orgVariablesInitializedRef.current !== initKey) {

      // Mark as initialized before calling to prevent any synchronous re-triggers
      orgVariablesInitializedRef.current = initKey;

      // Convert organization variables to the Variable format
      const variables = Object.entries(orgVariablesData.variables).map(([name, variable]) => ({
        name,
        value: variable.value,
        type: typeof variable.value,
        source: 'organization' as const,
        timestamp: Date.now(),
        reserved: false // Organization variables can be overridden
      }));

      initOrganizationVariables(variables);
    }
  }, [orgVariablesData, initOrganizationVariables, user?.currentOrg?.id]);

  // Auto-detect localhost URLs, local runner, and dev branch tests
  useEffect(() => {
    // Only set mode once we have all the information
    if (viewMode === null) {
      // If test is marked as dev branch test, ALWAYS use local mode
      if (test?.test?.is_dev_branch_test) {
        setViewMode('local');

        // Check if local runner is available
        if (!localRunnerStatus.available && !proxyStatus.available && !localRunnerChecking && !proxyStatus.checking) {
          // Show error modal for dev branch tests without connection
          window.dispatchEvent(new CustomEvent('studio:showError', {
            detail: {
              title: 'Local Connection Required',
              message: 'Dev branch tests can only run with a local CLI connection. Cloud execution is not supported.',
              steps: ['Start your CLI: npx @keystone-app/cli start', 'Ensure the CLI is connected before proceeding']
            }
          }));
        }
        return;
      }

      // For localhost URLs, wait for the runner check to complete
      if (startUrl && isLocalUrl(startUrl) && localRunnerChecking) {
        return; // Don't set mode yet
      }

      // Check if we should use local mode
      if (startUrl && localRunnerStatus.available) {
        setViewMode('local');
        toast.info('Localhost URL detected', {
          description: 'Using local mode for better performance'
        });
      } else {
        // Use cloud mode only if we're sure local mode isn't available
        setViewMode('cloud');

        // Show proxy availability for localhost URLs
        if (startUrl && isLocalUrl(startUrl) && proxyStatus.available) {
          toast.info('CLI Proxy Available', {
            description: 'Your local CLI can handle this localhost URL through the proxy connection'
          });
        }
      }
    }
  }, [startUrl, localRunnerStatus, proxyStatus.checking, localRunnerStatus.available, viewMode, localRunnerChecking, proxyStatus.available, proxyStatus.proxies.length, test?.test?.is_dev_branch_test]);

  // Stable reference so that useWebSocketConnection dependency array remains steady
  const addWsDebug = useCallback((message: string) => {
    // Skip logging high-frequency events to improve performance
    const skipPatterns = ['mousemove', 'Sent mousemove'];
    const shouldSkip = skipPatterns.some(pattern => message.includes(pattern));

    if (!shouldSkip) {
      setWsDebug(prev => [message, ...prev].slice(0, 100));
    }
  }, []);

  // Use step management hook
  const {
    localSteps,
    setLocalSteps,
    updateLocalStep,
    setEditTrackers,
    pendingSaves,
    isUpdatingRef,
    normalizeStep
  } = useStepManagement(initialLocalSteps);

  const updateAuthModuleMutation = useUpdateAuthModule(testSlug);

  // Track if user has started editing
  const [hasStartedEditing, setHasStartedEditing] = useState(false);
  const hasStartedEditingRef = useRef(false);

  // Handle first edit - create drafts in Redis
  const handleFirstEdit = useCallback(async () => {
    if (hasStartedEditingRef.current) return;

    hasStartedEditingRef.current = true;
    setHasStartedEditing(true);

    // If we have local steps (from saved test), save them all as drafts
    if (localSteps.length > 0) {

      // Save all steps to Redis as drafts
      for (const step of localSteps) {
        try {
          await addDraftStep(step);
        } catch (error) {
          console.error('[Studio] Failed to create draft for step:', step.payload.id, error);
        }
      }

      // Update draft steps context - sort by order first
      const sortedSteps = [...localSteps].sort((a, b) =>
        (a.payload?.order || 0) - (b.payload?.order || 0)
      );
      setDraftSteps(sortedSteps);
      addWsDebug('Created draft copies of all steps for editing');
    }
  }, [localSteps, addDraftStep, setDraftSteps, addWsDebug]);

  // Wrap updateLocalStep to trigger first edit
  const updateLocalStepWithEdit = useCallback(async (stepId: string, patch: any, source: 'user' | 'auto') => {
    // If this is a user edit and we haven't started editing yet, create drafts
    if (source === 'user' && !hasStartedEditingRef.current) {
      await handleFirstEdit();
    }

    // Now do the actual update
    updateLocalStep(stepId, patch, source);
  }, [updateLocalStep, handleFirstEdit]);


  // Reset editing state when test slug changes
  useEffect(() => {
    hasStartedEditingRef.current = false;
    setHasStartedEditing(false);
    // Reset auth states to allow auth to run for new test
    authDoneRef.current = false;
    authStartingRef.current = false;
  }, [testSlug]);

  // Load saved steps from test data when no drafts exist
  useEffect(() => {
    // Skip if we already have steps from initial data or drafts
    if (initialLocalSteps && initialLocalSteps.length > 0) {
      return;
    }
    if (draftSteps && draftSteps.length > 0) {
      return;
    }

    // Skip if test data not loaded yet
    if (!test?.steps || test.steps.length === 0) {
      // If test has no steps and we have no drafts, clear local steps
      if (draftSteps.length === 0 && test?.steps?.length === 0) {
        setLocalSteps([]);
      }
      return;
    }

    // Convert saved steps to draft format for local display only
    const savedSteps = test.steps.map((step: any, index: number) => ({
      type: step.type,
      payload: {
        ...step.payload,
        // IMPORTANT: The saved step has 'id' at root level, but draft steps need it in payload
        id: step.id || step.payload?.id || `step-${Date.now()}-${index}`,
        order: index,
      },
      timestamp: new Date(),
    }));

    // Set local steps for display, but DON'T create drafts in Redis
    setLocalSteps(migrateStepDrafts(savedSteps.map(normalizeStep)));
  }, [test, testSlug, draftSteps, test?.steps, initialLocalSteps, draftSteps.length, normalizeStep, setDraftSteps, setLocalSteps]);

  // Use initial auth steps if available, fallback to fetched data
  const effectiveAuthSteps = useMemo(() =>
    initialAuthSteps && initialAuthSteps.length > 0
      ? initialAuthSteps
      : [],
    [initialAuthSteps]
  );

  /* Run them once, automatically, right after the runner websocket is up. */
  const authDoneRef = useRef(false); // Persistent auth tracking
  const authStartingRef = useRef(false); // Prevent concurrent auth starts

  // AI substeps map for displaying action steps below step cards
  const [aiSubstepsMap, setAiSubstepsMap] = useState<Record<string, Array<any>>>({});

  // Handle AI substep events for displaying action steps below step cards
  useEffect(() => {
    const handleGlobalAiSubstepUpdate = (e: CustomEvent) => {
      const { stepId, type, data } = e.detail || {};

      if (stepId && type === 'substep' && data) {
        const substep = data;

        // Trust the backend to send clean substeps
        const content = substep.content || '';
        // Map tool_call to action type for display
        let displayType = (substep.type || 'thinking') as 'thinking' | 'analyzing' | 'action' | 'result' | 'tool_call';
        if (substep.type === 'tool_call') {
          displayType = 'action';
        }

        // Update the substeps map with flushSync to force immediate rendering
        flushSync(() => {
          setAiSubstepsMap(prev => {
            const stepSubsteps = prev[stepId] || [];
            const newSubstep = {
              id: substep.id || `substep-${Date.now()}`,
              type: displayType,
              content: content,
              status: (substep.status || 'completed') as 'pending' | 'in_progress' | 'completed' | 'failed',
              timestamp: substep.timestamp || Date.now(),
              metadata: substep.metadata || {},
              // Include success field from backend for result substeps
              ...(displayType === 'result' && substep.success !== undefined && { success: substep.success })
            };

            // Check if substep with this ID already exists
            const existingIndex = stepSubsteps.findIndex(s => s.id === newSubstep.id);

            if (existingIndex !== -1) {
              // Update existing substep, but preserve action type if it exists
              const existingSubstep = stepSubsteps[existingIndex];
              const updatedSubsteps = [...stepSubsteps];
              updatedSubsteps[existingIndex] = {
                ...existingSubstep,
                ...newSubstep,
                // Preserve action type if the existing substep had it
                type: existingSubstep.type === 'action' ? 'action' : newSubstep.type,
                // Preserve original timestamp if updating
                timestamp: existingSubstep.timestamp
              };
              return { ...prev, [stepId]: updatedSubsteps };
            } else {
              // Add new substep
              const newState: Record<string, Array<any>> = { ...prev, [stepId]: [...stepSubsteps, newSubstep] };
              return newState;
            }
          });
        });

        // Log the updated state after setAiSubstepsMap

        // Force a re-render by updating a dummy state after a microtask
        Promise.resolve().then(() => {
          // This runs after the current event loop iteration
        });

        // If this is a result substep, update the step status
        if (displayType === 'result') {
          // Backend sends 'success' field in metadata for result substeps
          const isSuccess = substep.metadata?.success === true || substep.success === true || substep.status === 'completed';
          setStepStatus(stepId, isSuccess ? 'passed' : 'failed');
        }
      }
    };

    window.addEventListener('studio:aiSubstepUpdate', handleGlobalAiSubstepUpdate as EventListener);
    return () => {
      window.removeEventListener('studio:aiSubstepUpdate', handleGlobalAiSubstepUpdate as EventListener);
    };
  }, [localSteps, setStepStatus]);

  /* Commented out - AI reasoning now displayed in RunInsightsPanel
  // Listen for AI substeps update from execution result (with full metadata)
  useEffect(() => {
    const handleUpdateAiSubsteps = (e: CustomEvent) => {
      const { stepId, substeps } = e.detail || {};
      if (stepId && substeps && Array.isArray(substeps)) {
          stepId,
          substepsCount: substeps?.length,
          hasMetadata: substeps?.some((s: any) => s.metadata && Object.keys(s.metadata).length > 0)
        });

        // Replace the entire substeps array for this step
        setAiSubstepsMap(prev => ({
          ...prev,
          [stepId]: substeps
        }));
      }
    };

    window.addEventListener('studio:updateAiSubsteps', handleUpdateAiSubsteps as unknown as EventListener);
    return () => {
      window.removeEventListener('studio:updateAiSubsteps', handleUpdateAiSubsteps as unknown as EventListener);
    };
  }, []);
  */

  // Clear AI substeps when step status CHANGES TO running (not while running)
  const previousStepStatusesRef = useRef<Record<string, any>>({});
  useEffect(() => {
    localSteps.forEach(step => {
      const currentStatus = stepStatuses[step.payload.id];
      const previousStatus = previousStepStatusesRef.current[step.payload.id];

      // Only clear if status changed TO running from a defined state (not from undefined)
      // This prevents clearing substeps that arrive after the step starts
      if (currentStatus === 'running' && previousStatus !== 'running' && previousStatus !== undefined && step.type === StepType.AiNl) {
        setAiSubstepsMap(prev => ({
          ...prev,
          [step.payload.id]: []
        }));
      }
    });

    // Update the ref with current statuses for next comparison
    previousStepStatusesRef.current = { ...stepStatuses };
  }, [stepStatuses, localSteps]);

  const [isRunningAuthSteps, setIsRunningAuthSteps] = useState(false);
  const [authProgress, setAuthProgress] = useState<{
    isRunning: boolean;
    currentStep: number;
    totalSteps: number;
    testName: string;
  } | null>(null);

  // Track auth validation status from runner
  const [authValidationStatus, setAuthValidationStatus] = useState<boolean | null>(null);

  // Track auth step IDs and their status
  const authStepIdsRef = useRef<Set<string>>(new Set());
  const authStepStatusRef = useRef<Record<string, string>>({});
  const authStepCountRef = useRef(0);

  // Check if URL is local (unused but kept for future use)
  // const isLocal = isLocalUrl(startUrl);


  // Get effective URL from session storage (set by StudioUrlBar)
  const [effectiveUrl, setEffectiveUrl] = useState(() => {
    // Try to get from session storage first
    const savedUrl = typeof window !== 'undefined' ? sessionStorage.getItem(`studio-effective-url-${testSlug}`) : null;
    if (savedUrl) return savedUrl;

    // Otherwise use the provided URL or base URL from test
    return startUrl || test?.test?.base_url?.url || '';
  });

  // Use a ref to always have access to the latest effectiveUrl value
  const effectiveUrlRef = useRef(effectiveUrl);
  useEffect(() => {
    effectiveUrlRef.current = effectiveUrl;
  }, [effectiveUrl]);

  useEffect(() => {
    const savedUrl = sessionStorage.getItem(`studio-effective-url-${testSlug}`);
    if (savedUrl) {
      setEffectiveUrl(savedUrl);
    }
  }, [testSlug]);

  // Update effectiveUrl when test data loads
  useEffect(() => {
    // Check if we have test data with a base URL
    const testBaseUrl = test?.test?.base_url?.url;

    if (testBaseUrl && effectiveUrl === '') {
      setEffectiveUrl(testBaseUrl);
    }
  }, [test?.test?.base_url?.url]); // Only depend on the test base URL, not effectiveUrl to avoid loops
  // For dev branch tests, check if we need to show the modal
  const [showDevBranchModal, setShowDevBranchModal] = useState(false);

  // Scenario selection state
  const [selectedScenario, setSelectedScenario] = useState<import('@/generated').ScenarioRow | null>(null);

  // Update scenario variables when a scenario is selected
  useEffect(() => {
    if (selectedScenario && selectedScenario.data) {

      // Create variables from the selected scenario's data
      const variables = Object.entries(selectedScenario.data).map(([name, value]) => ({
        name,
        value: String(value), // Convert to string for display
        type: typeof value,
        source: 'scenario' as const,
        timestamp: Date.now(),
        reserved: true
      }));

      // Update the scenario variables
      initScenarioVariables(variables);
    }
    // Remove the else clause that was causing the infinite loop
  }, [selectedScenario]); // Remove scenarioVariables from dependencies

  // Add a separate effect to handle deselection of scenario
  useEffect(() => {
    // Only reset to placeholders when transitioning from a selected scenario to none
    if (!selectedScenario && scenarioVariablesRef.current.length > 0) {
      // Use the ref that stores the original scenario variables
      const variables = scenarioVariablesRef.current.map(sv => ({
        ...sv,
        value: `{{${sv.name}}}`, // Reset to placeholder
        timestamp: Date.now()
      }));

      initScenarioVariables(variables);
    }
  }, []);

  useEffect(() => {
    if (test?.test?.is_dev_branch_test) {
      // Check if we have a saved URL for this test
      const savedUrl = sessionStorage.getItem(`studio-effective-url-${testSlug}`);
      if (!savedUrl) {
        setShowDevBranchModal(true);
      }
    }
  }, [test?.test?.is_dev_branch_test, testSlug]);

  // Use appropriate session manager based on mode - but they must always be called
  // CRITICAL: For dev branch tests, NEVER use cloud session (no Docker provisioning)
  const regularSessionOrgId = viewMode === 'cloud' && !test?.test?.is_dev_branch_test ? user?.currentOrg?.id : undefined;

  const regularSession = useSessionManager({
    startUrl: effectiveUrl,
    testSlug: viewMode === 'cloud' && !test?.test?.is_dev_branch_test ? testSlug : undefined,
    orgId: regularSessionOrgId,
    enabled: viewMode === 'cloud' && !test?.test?.is_dev_branch_test  // NEVER enable for dev branch tests
  });

  const localSession = useLocalSessionManager({
    startUrl: viewMode === 'local' ? effectiveUrl : '',
    enabled: viewMode === 'local' && (localRunnerStatus.available || proxyStatus.available)  // Only enable if we have a connection
  });

  // Create refs to handle circular dependencies
  const messageHandlerRef = useRef<(data: any) => void>(() => { });
  const applyLocatorPatchRef = useRef<(stepId: string, res: any) => void>(() => { });

  // WebSocket connection - must be called regardless of viewMode
  const localWsConnection = useLocalWebSocketConnection({
    sessionId: viewMode === 'local' ? (localSession.session?.sessionId || '') : '',
    onMessage: (data) => messageHandlerRef.current(data),
    onDebugMessage: addWsDebug,
    onHealing: (stepId, newSelector, confidence, reason) => {
      // Update the draft step with the healed selector
      updateDraftStep(stepId, {
        targetDescription: newSelector,
        healedSelector: newSelector,
        healingConfidence: confidence,
        healingReason: reason,
        healedAt: new Date().toISOString()
      });

      // Also update the local step for immediate UI feedback
      updateLocalStepWithEdit(stepId, {
        targetDescription: newSelector
      }, 'auto');

      addWsDebug(`🩹 Step ${stepId} healed with confidence ${confidence}: ${newSelector}`);
      toast.success('Step healed automatically', {
        description: `Updated selector to: ${newSelector}`,
        duration: 5000
      });
    },
    enabled: viewMode === 'local' && !!localSession.session
  });

  const cloudWsConnection = useWebSocketConnectionAdapter({
    sessionId: viewMode === 'cloud' ? regularSession.session?.sessionId : undefined,
    onMessage: (data) => messageHandlerRef.current(data),
    onDebugMessage: addWsDebug,
    onHealing: (stepId, newSelector, confidence, reason) => {
      // Update the draft step with the healed selector
      updateDraftStep(stepId, {
        targetDescription: newSelector,
        healedSelector: newSelector,
        healingConfidence: confidence,
        healingReason: reason,
        healedAt: new Date().toISOString()
      });

      // Also update the local step for immediate UI feedback
      updateLocalStepWithEdit(stepId, {
        targetDescription: newSelector
      }, 'auto');

      addWsDebug(`🩹 Step ${stepId} healed with confidence ${confidence}: ${newSelector}`);
      toast.success('Step healed automatically', {
        description: `Updated selector to: ${newSelector}`,
        duration: 5000
      });
    }
  });

  // Select the appropriate connection based on mode
  // For dev branch tests, ALWAYS use local connection (never cloud)
  const { wsConnected, wsRef, awaitResult } = (viewMode === 'local' || test?.test?.is_dev_branch_test)
    ? localWsConnection
    : cloudWsConnection;

  // Browser initialization logic removed - hook not available
  // TODO: Re-implement browser initialization if needed

  // Send organization variables to runner when WebSocket connects
  useEffect(() => {
    if (wsConnected && wsRef.current && orgVariablesData?.variables) {

      // Convert org variables to the format expected by the runner
      const orgVarsForRunner: Record<string, string> = {};
      Object.entries(orgVariablesData.variables).forEach(([name, variable]) => {
        // Send with ORG_ prefix as the runner expects
        orgVarsForRunner[`ORG_${name}`] = String(variable.value);
      });

      if (Object.keys(orgVarsForRunner).length > 0) {
        const setOrgVarsMessage = {
          type: 'setOrganizationVariables',
          id: `org-vars-${Date.now()}`,
          variables: orgVarsForRunner
        };
        wsRef.current.send(JSON.stringify(setOrgVarsMessage));
      }
    }
  }, [wsConnected, wsRef, orgVariablesData]);

  // Send scenario variables to runner when WebSocket connects and scenario is selected
  useEffect(() => {
    if (wsConnected && wsRef.current && selectedScenario?.data) {

      // Convert scenario data to the format expected by the runner
      const scenarioVarsForRunner: Record<string, string> = {};
      Object.entries(selectedScenario.data).forEach(([key, value]) => {
        scenarioVarsForRunner[`SCENARIO_${key}`] = String(value);
      });

      if (Object.keys(scenarioVarsForRunner).length > 0) {
        const setScenarioVarsMessage = {
          type: 'setScenarioVariables',
          id: `scenario-vars-init-${Date.now()}`,
          variables: scenarioVarsForRunner
        };
        wsRef.current.send(JSON.stringify(setScenarioVarsMessage));
      }
    }
  }, [wsConnected, wsRef, selectedScenario]);

  // Use recording steps hook for real-time step tracking
  const {
    recordingSteps,
    clearRecordingSteps,
    confirmedSteps
  } = useRecordingSteps(wsRef);

  // Recording event handler - forward to backend for processing
  const onRecordingEvent = useCallback((event: any) => {
    setRecordedEvents(prev => [...prev, event]);

    // Forward to backend RecordingProcessor for real-time step creation
    if (wsRef.current && wsConnected) {
      const message = {
        type: 'process_recording_event',
        id: `rec-event-${Date.now()}`,
        event: event
      };
      wsRef.current.send(JSON.stringify(message));
    }
  }, [wsRef, wsConnected]);

  // Recording handlers
  const handleStartRecording = useCallback(() => {
    if (!wsRef.current || !wsConnected) {
      toast.error('Not connected to browser');
      return;
    }

    setRecordedEvents([]); // Clear previous events
    clearRecordingSteps(); // Clear any previous recording steps
    wsRef.current.send(JSON.stringify({
      type: 'start_recording',
      id: `start-recording-${Date.now()}`
    }));
    setIsRecording(true);
    toast.success('Recording started');
  }, [wsRef, wsConnected, clearRecordingSteps]);

  const [isProcessingRecording, setIsProcessingRecording] = useState(false);

  const handleStopRecording = useCallback(async () => {
    if (!wsRef.current) return;

    wsRef.current.send(JSON.stringify({
      type: 'stop_recording',
      id: `stop-recording-${Date.now()}`
    }));
    setIsRecording(false);

    // Send a flush command to backend to immediately resolve any pending merges
    wsRef.current.send(JSON.stringify({
      type: 'flush_recording_merges',
      id: `flush-recording-${Date.now()}`
    }));

    // Small delay to allow flush to complete
    await new Promise(resolve => setTimeout(resolve, 100));

    // Process steps after flushing merges
    const processSteps = async () => {
      // Only show processing if we don't have confirmed steps yet
      if (confirmedSteps.length === 0 && recordedEvents.length > 0) {
        setIsProcessingRecording(true);
      }

      // Use confirmed steps from the recording processor
      if (confirmedSteps.length > 0) {
        // Convert recording steps to regular steps
        const newSteps = confirmedSteps.map(step => ({
          type: step.type,
          payload: {
            ...step.payload,
            id: step.payload.id || uuid(),
            order: 0 // Will be set by setLocalSteps
          },
          timestamp: new Date()
        }));

        // Trigger first edit if needed
        if (!hasStartedEditingRef.current) {
          await handleFirstEdit();
        }

        // Add to local steps
        setLocalSteps(prev => [...prev, ...newSteps]);

        // IMPORTANT: Also add each new step as a draft step
        for (const step of newSteps) {
          try {
            await addDraftStep(step);
          } catch (error) {
            console.error('[Studio] Failed to create draft for recorded step:', step.payload.id, error);
          }
        }

        // Update draft steps context
        setDraftSteps(prev => [...prev, ...newSteps]);

        toast.success(`Added ${confirmedSteps.length} steps from recording`);

        // Clear recording steps after adding
        clearRecordingSteps();
      } else if (recordedEvents.length > 0) {
        // Fallback to old method if no confirmed steps
        try {
          const { steps } = convertRecordedEventsToSteps(recordedEvents);

          if (steps.length > 0) {
            const newSteps = steps.map(step => ({
              ...step,
              id: uuid()
            }));

            // Trigger first edit if needed
            if (!hasStartedEditingRef.current) {
              await handleFirstEdit();
            }

            // Add to local steps
            setLocalSteps(prev => [...prev, ...newSteps]);

            // IMPORTANT: Also add each new step as a draft step
            for (const step of newSteps) {
              try {
                await addDraftStep(step);
              } catch (error) {
                console.error('[Studio] Failed to create draft for recorded step:', step.payload.id, error);
              }
            }

            // Update draft steps context
            setDraftSteps(prev => [...prev, ...newSteps]);

            toast.success(`Added ${steps.length} steps from recording`);
          } else {
            toast.info('No steps were generated from the recording 1');
          }
        } catch (error) {
          console.error('Error converting recording to steps:', error);
          toast.error('Failed to convert recording to steps');
        }
      } else {
        toast.info('No steps were generated from the recording 2');
      }

      setRecordedEvents([]);
      setIsProcessingRecording(false);
    };

    // Process immediately
    await processSteps();
  }, [wsRef, recordedEvents, setLocalSteps, confirmedSteps, clearRecordingSteps, addDraftStep, setDraftSteps, handleFirstEdit]);

  // Listen for recording status events
  useEffect(() => {
    const handleRecordingStatus = (e: CustomEvent) => {
      const { type, recordedEvents: events } = e.detail;

      if (type === 'recording_stopped' && events) {
        // Handle events received on stop
        setRecordedEvents(events);
        // The conversion will happen in handleStopRecording
      }
    };

    window.addEventListener('studio:recordingStatus', handleRecordingStatus as EventListener);
    return () => {
      window.removeEventListener('studio:recordingStatus', handleRecordingStatus as EventListener);
    };
  }, []);

  // Listen for auth validation results from the backend auth strategy
  useEffect(() => {
    const handleAuthValidation = (e: CustomEvent) => {
      const { valid } = e.detail;

      // The backend auth strategy has already determined what to do
      // We just need to update our local state accordingly
      if (valid) {
        addWsDebug(`✅ [AUTH STRATEGY] Auth validation passed - auth steps will be skipped`);
        // // setAuthDone(true);
        authDoneRef.current = true;
      } else if (!valid && initialAuthSteps && initialAuthSteps.length > 0) {
        addWsDebug(`⚠️ [AUTH STRATEGY] Auth validation failed - auth steps will run`);
        // Auth will run automatically via the existing useEffect
      }
    };

    window.addEventListener('studio:authValidation', handleAuthValidation as EventListener);
    return () => {
      window.removeEventListener('studio:authValidation', handleAuthValidation as EventListener);
    };
  }, [initialAuthSteps, addWsDebug]);

  // Listen for auth validation status from runner
  useEffect(() => {
    const handleAuthValidationStatus = (e: CustomEvent) => {
      const { authValid } = e.detail;
      addWsDebug(`🔐 Auth validation status from runner: ${authValid ? 'VALID' : 'INVALID'}`);

      // Update the auth validation status state
      setAuthValidationStatus(authValid);

      // If auth is valid, mark auth as done
      if (authValid) {
        authDoneRef.current = true;
      }
    };

    window.addEventListener('studio:authValidationStatus', handleAuthValidationStatus as EventListener);
    return () => {
      window.removeEventListener('studio:authValidationStatus', handleAuthValidationStatus as EventListener);
    };
  }, [addWsDebug, authValidationStatus, effectiveAuthSteps.length]);

  // Use WebSocket handlers hook
  const {
    mode,
    setMode,
    pickingForField,
    setPickingForField,
    lastSnapshotHtml,
    currentBrowserUrl,
    pendingClick,
    handleWsMessage,
    findElementByDescription,
    isLocatingElement
  } = useWebSocketHandlers({
    addWsDebug,
    applyLocatorPatch: (stepId, res) => applyLocatorPatchRef.current(stepId, res),
    wsRef,
    onRecordingEvent
  });

  // Update the refs after hooks are initialized
  useEffect(() => {
    messageHandlerRef.current = handleWsMessage;
  }, [handleWsMessage]);

  // Update RunSession context when browser URL changes
  useEffect(() => {
    if (currentBrowserUrl) {
      runSessionDispatch({ t: 'SET_CURRENT_URL', payload: currentBrowserUrl });
    }
  }, [currentBrowserUrl, runSessionDispatch]);

  // Prepare scenario variables for execution
  const scenarioVariablesForExecution = useMemo(() => {
    if (!selectedScenario || !selectedScenario.data) {
      return undefined;
    }


    // Convert scenario data to the format expected by the runner
    // The runner expects SCENARIO_ prefixed variables
    const variables: Record<string, any> = {};
    Object.entries(selectedScenario.data).forEach(([key, value]) => {
      variables[`SCENARIO_${key}`] = String(value);
    });

    return variables;
  }, [selectedScenario]);

  // Use step execution hook
  const {
    executionState,
    pauseStep,
    stopAllExecution,
    runAllSteps: runAllStepsBase,
    runDependencySteps,
    runStep: runStepBase
  } = useStepExecution({
    wsRef,
    awaitResult,
    setStepStatus,
    addWsDebug,
    additionalSteps,
    scenarioVariables: scenarioVariablesForExecution,
    ensureInitialNavigation: async () => {
      // Use the ref to get the latest value to avoid closure issues
      let currentEffectiveUrl = effectiveUrlRef.current;

      // If effectiveUrl is still empty, try to use test base URL or startUrl
      if (!currentEffectiveUrl || currentEffectiveUrl.trim() === '') {
        currentEffectiveUrl = test?.test?.base_url?.url || startUrl || '';
      }

      // Ensure we have a valid URL to navigate to
      if (!currentEffectiveUrl || currentEffectiveUrl.trim() === '') {
        throw new Error('No base URL configured for test');
      }

      // Check if we're already on the correct URL
      if (currentBrowserUrl === currentEffectiveUrl) {
        addWsDebug(`✅ Already on correct URL: ${currentEffectiveUrl}`);
        return;
      }

      // If we need to navigate, do it now
      if (currentBrowserUrl !== currentEffectiveUrl) {
        addWsDebug(`🔄 Navigating from ${currentBrowserUrl} to ${currentEffectiveUrl}`);
        const navCommand = {
          type: 'execute',
          payload: {
            id: `pre-test-nav-${Date.now()}`,
            verb: 'GOTO',
            args: {
              url: currentEffectiveUrl
            }
          }
        };

        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify(navCommand));

          // Update lastNavigatedUrl to prevent duplicate navigation
          lastNavigatedUrl.current = currentEffectiveUrl;

          // Wait for navigation to complete (check currentBrowserUrl updates)
          const navStartTime = Date.now();
          let lastUrl = currentBrowserUrl;
          while (currentBrowserUrl !== currentEffectiveUrl && Date.now() - navStartTime < 5000) {
            await new Promise(resolve => setTimeout(resolve, 100));
            // If URL changed at all, reset timeout
            if (currentBrowserUrl !== lastUrl) {
              lastUrl = currentBrowserUrl;
            }
          }

          if (currentBrowserUrl !== currentEffectiveUrl) {
            addWsDebug(`⚠️ Navigation may not have completed fully. Current: ${currentBrowserUrl}, Expected: ${currentEffectiveUrl}`);
          } else {
            addWsDebug(`✅ Navigation complete to: ${currentBrowserUrl}`);
          }
        } else {
          throw new Error('WebSocket not connected for navigation');
        }
      }
    },
    onAiExecutionComplete: (stepId, substeps, _metadata) => {

      // Also update the StepCard's aiSubsteps with the final result that has metadata
      const updateEvent = new CustomEvent('studio:updateAiSubsteps', {
        detail: {
          stepId,
          substeps
        }
      });
      window.dispatchEvent(updateEvent);

    }
  });

  // Handle compilation from step card (checkbox toggle)
  const handleDeleteCachedSubstep = useCallback((stepId: string, substepIndex: number) => {
    const step = localSteps.find(s => s.payload.id === stepId);

    if (!step || step.type !== StepType.AiNl || !step.payload.cachedSubsteps) {
      console.error('[Studio] Cannot delete substep - step not found or invalid');
      return;
    }

    // Create a copy of cached substeps and remove the specified index
    const updatedCachedSubsteps = [...step.payload.cachedSubsteps];
    updatedCachedSubsteps.splice(substepIndex, 1);

    // Update the step payload
    const updatedPayload = {
      ...step.payload,
      cachedSubsteps: updatedCachedSubsteps
    };

    // Update draft step in Redis
    updateDraftStep(stepId, updatedPayload);

    // Also update local step for immediate UI feedback
    updateLocalStepWithEdit(stepId, updatedPayload, 'user');

    toast.success('Substep removed successfully');
  }, [localSteps, updateDraftStep, updateLocalStepWithEdit]);

  const handleCompileAiNlFromCard = useCallback(async (stepId: string) => {
    const step = localSteps.find(s => s.payload.id === stepId);
    const substeps = aiSubstepsMap[stepId];

    if (!step || !substeps || substeps.length === 0) {
      console.error('[Studio] Cannot compile - no step or substeps found');
      toast.error('No substeps available to cache');
      return;
    }

    if (!test?.test?.id) {
      toast.error('Test not found');
      return;
    }

    const actionSubsteps = substeps.filter(s => s.type === 'action');

    // Filter substeps to only include completed action steps and remove duplicates
    const substepMap = new Map();
    const contentSeen = new Set();

    actionSubsteps.forEach(substep => {
      if (substep.type === 'action' && substep.status === 'completed') {
        const verb = (substep as any).verb || substep.metadata?.action || 'UNKNOWN';
        const contentKey = `${verb}_${substep.content}`;

        if (!contentSeen.has(contentKey)) {
          contentSeen.add(contentKey);
          substepMap.set(substep.id, substep);
        }
      }
    });

    // Convert to compilable format
    const compilableSubsteps = Array.from(substepMap.values()).map(substep => {
      const verb = (substep as any).verb || substep.metadata?.action || '';
      const metadata = substep.metadata || {};

      let args: any = {};
      if ((substep as any).args) {
        args = (substep as any).args;
      } else {
        const metadataArgs = { ...metadata };
        delete metadataArgs.action;
        delete metadataArgs.confidence;
        delete metadataArgs.cost;
        args = metadataArgs;
      }

      let reasoning = substep.content || '';
      if (reasoning.startsWith(`${verb}: ${verb}:`)) {
        reasoning = reasoning.substring(`${verb}: `.length);
      }
      reasoning = reasoning.replace(/ - SUCCESS - SUCCESS$/, ' - SUCCESS');

      return {
        verb,
        args,
        reasoning
      };
    }).filter(s => s.verb);

    try {
      const response = await fetch(`/api/v1/tests/${test.test.id}/steps/${stepId}/compile`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          substeps: compilableSubsteps,
          metadata: {
            cost: substeps.reduce((sum, s) => sum + (s.metadata?.cost || 0), 0),
            duration: substeps[substeps.length - 1]?.timestamp - substeps[0]?.timestamp || 5000
          }
        })
      });

      if (!response.ok) {
        throw new Error('Failed to cache steps');
      }

      const result = await response.json();

      // Update the local step to reflect compilation
      const updatedPayload = {
        ...step.payload,
        mode: 'compiled',
        cachedSubsteps: compilableSubsteps,
        cacheMetadata: {
          compiledAt: new Date().toISOString(),
          compiledCount: compilableSubsteps.length
        }
      };

      // Update draft step in Redis
      updateDraftStep(stepId, updatedPayload);

      // Also update local step for immediate UI feedback
      updateLocalStepWithEdit(stepId, updatedPayload, 'user');

      toast.success('Steps cached successfully', {
        description: `${result.compiled_count} steps saved for faster execution`
      });

    } catch (error) {
      console.error('Failed to cache steps:', error);
      toast.error('Failed to cache steps');
    }
  }, [localSteps, aiSubstepsMap, test?.test?.id, updateDraftStep, updateLocalStepWithEdit]);


  // Track auth step progress when status changes
  useEffect(() => {
    // This effect monitors step status changes for auth steps
    if (authStepIdsRef.current.size > 0 && isRunningAuthSteps) {
      // Check current step statuses
      let completedCount = 0;
      authStepIdsRef.current.forEach(stepId => {
        const status = stepStatuses[stepId];
        if (status === 'passed' || status === 'failed') {
          completedCount++;
        }
      });

      // Update progress if changed
      if (completedCount > 0 && authProgress && completedCount !== authProgress.currentStep) {
        setAuthProgress({
          isRunning: true,
          currentStep: completedCount,
          totalSteps: authStepCountRef.current,
          testName: 'Authentication Module'
        });
      }
    }
  }, [stepStatuses, isRunningAuthSteps, authProgress]);

  // Wrap execution functions to check for dev branch requirements
  const checkDevBranchConnection = useCallback(() => {
    if (test?.test?.is_dev_branch_test && !localRunnerStatus.available && !proxyStatus.available) {
      window.dispatchEvent(new CustomEvent('studio:showError', {
        detail: {
          title: 'Local Connection Required for Dev Branch Test',
          message: 'This is a development branch test that requires a local CLI connection. Please start your Keystone CLI to run this test.',
          steps: ['Run: npx @keystone-app/cli start', 'Make sure your CLI is connected before running tests']
        }
      }));
      return false;
    }
    return true;
  }, [test?.test?.is_dev_branch_test, localRunnerStatus.available, proxyStatus.available]);

  const runAllSteps = useCallback(async (stepsToRun: StepDraft[]) => {
    if (!checkDevBranchConnection()) return;
    // Use runDependencySteps to run ONLY the test steps without auth
    return runDependencySteps(stepsToRun);
  }, [runDependencySteps, checkDevBranchConnection]);

  const runAllWithAuth = useCallback(async (stepsToRun: StepDraft[]) => {
    if (!checkDevBranchConnection()) return;

    addWsDebug('🔄 Restarting session with auth module...');

    // Stop all current execution
    stopAllExecution();

    // Reset auth state
    // setAuthDone(false);
    authDoneRef.current = false;

    try {
      // Get the appropriate session manager
      const sessionManager = viewMode === 'local' ? localSession : regularSession;

      if (!sessionManager.restart) {
        console.error('[Studio] Session manager does not support restart');
        addWsDebug('❌ Session restart not supported in this mode');
        return;
      }

      // Restart the session with the current URL
      const restartUrl = effectiveUrl || startUrl || '';

      await sessionManager.restart(restartUrl);

      // Wait for new WebSocket connection
      addWsDebug('⏳ Waiting for new session connection...');

      /* Extra safety: once connected, ask runner to reset context so
         cookies/localStorage are definitely blank (works in both
         CLI and Fargate runners). */
      const waitForWs = async () => {
        while (!wsConnected) await new Promise(r => setTimeout(r, 100));
        wsRef.current?.send(JSON.stringify({ id: `reset-${Date.now()}`, type: 'reset' }));
      };
      await waitForWs();

      // The auth module will auto-run on first DOM frame …

      // Store the steps to run after auth
      const runAfterAuth = () => {
        runAllStepsBase(stepsToRun);
      };

      // Watch for auth completion
      const checkAuthInterval = setInterval(() => {
        if (authDoneRef.current) {
          clearInterval(checkAuthInterval);
          // Give a small delay to ensure everything is settled
          setTimeout(() => {
            runAfterAuth();
          }, 500);
        }
      }, 100);

      // Timeout after 30 seconds
      setTimeout(() => {
        clearInterval(checkAuthInterval);
        if (!authDoneRef.current) {
          addWsDebug('❌ Auth module timeout - running test anyway');
          runAfterAuth();
        }
      }, 30000);

    } catch (error) {
      console.error('[Studio] Error restarting session:', error);
      addWsDebug(`❌ Failed to restart session: ${error}`);
    }
  }, [
    checkDevBranchConnection,
    stopAllExecution,
    viewMode,
    localSession,
    regularSession,
    effectiveUrl,
    startUrl,
    addWsDebug,
    runAllStepsBase,
    // setAuthDone,
    wsConnected,
    wsRef
  ]);

  const runStep = useCallback(async (stepId: string, allSteps: StepDraft[]) => {
    if (!checkDevBranchConnection()) return;
    return runStepBase(stepId, allSteps);
  }, [runStepBase, checkDevBranchConnection]);

  // Use compilation hook
  const {
    compilationModalOpen,
    setCompilationModalOpen,
    currentCompilationStep,
    compilationResult,
    handleCompileNaturalLanguage,
    handleRecompileNaturalLanguage,
    handleApproveCompilation
  } = useCompilation({
    localSteps,
    updateLocalStep,
    lastSnapshotHtml,
    currentBrowserUrl,
    startUrl,
    testSlug,
    addWsDebug,
    wsRef
  });

  // Navigate state
  const lastNavigatedUrl = useRef<string>('');
  const [hasReceivedFrame, setHasReceivedFrame] = useState(false);
  const hasReceivedFrameRef = useRef(false);

  // State for convert AI step dialog
  const [convertStepId, setConvertStepId] = useState<string | null>(null);

  // Keep ref in sync with state
  useEffect(() => {
    hasReceivedFrameRef.current = hasReceivedFrame;
  }, [hasReceivedFrame]);

  // Select the appropriate session based on mode - moved before hooks to avoid conditional hook issues
  // const { session } = viewMode === 'local' ? localSession : regularSession;

  // UPDATED: Smart locator helper that respects user edits
  type LocateResponse = {
    elementDescriptor: string;
    primarySelector?: string;
    generatedSelectors?: string[];
    role?: string;
    name?: string;
    attributes?: Record<string, string>;
    boundingBox?: number[];
    naturalLanguageDescription?: string;
  };

  function buildAssertionPatch(
    assertionType: 'ELEMENT_TEXT' | 'ELEMENT_ATTRIBUTE' | 'ELEMENT_STATE' | 'EXISTS',
    attrs: Record<string, any>
  ) {
    switch (assertionType) {
      case 'ELEMENT_TEXT':
        return { expectedValue: attrs.__text?.slice(0, 200) ?? '' };

      case 'ELEMENT_ATTRIBUTE': {
        // heuristics: pick the "most interesting" attribute first
        const pick = ['value', 'href', 'src', 'alt', 'title', 'aria-label', 'name']
          .find(k => attrs[k] != null);
        if (!pick) return {};
        return { attributeName: pick, expectedValue: String(attrs[pick]).slice(0, 200) };
      }

      case 'ELEMENT_STATE': {
        if (attrs.__states?.visible) return { elementState: 'visible' };
        if (attrs.__states?.enabled) return { elementState: 'enabled' };
        if (attrs.__states?.editable) return { elementState: 'editable' };
        return {};
      }

      default:
        return {};
    }
  }

  // UPDATED: Smart locator patch that doesn't overwrite user edits
  const applyLocatorPatch = useCallback(
    (stepId: string, res: LocateResponse, userDescription?: string) => {

      const step = localSteps.find(s => s.payload.id === stepId);
      if (!step) {
        console.error("[LOCATE] Step not found! StepId:", stepId)
        console.error("[LOCATE] Available step IDs:", localSteps.map(s => s.payload.id))
        return;
      }

      const primarySelector = res.primarySelector ?? res.elementDescriptor;

      // Build cache object first so we can use it for description generation
      // Preserve existing cache data if available
      const existingCache = step.payload.cache || {};
      const cacheData = {
        ...existingCache,  // Preserve any existing cache data
        selector: primarySelector,
        alternativeSelectors: res.generatedSelectors || [],
        tagName: existingCache.tagName || '',  // Preserve if exists
        text: existingCache.text || '',     // Preserve if exists
        attributes: res.attributes || existingCache.attributes || {},
        boundingBox: res.boundingBox || existingCache.boundingBox,
        visible: existingCache.visible !== undefined ? existingCache.visible : true,
        enabled: existingCache.enabled !== undefined ? existingCache.enabled : true,
        naturalLanguageDescription: res.naturalLanguageDescription || existingCache.naturalLanguageDescription
      };
      // Generate a proper title using available data
      let title = userDescription || res.naturalLanguageDescription;

      // If no natural language description or it's a generic fallback, generate a better one
      if (!title || title === 'element' || title === 'element at clicked location') {
        // Try to generate from cache metadata
        const generatedDesc = generateElementDescription({
          selector: primarySelector,
          attributes: res.attributes,
          tagName: res.attributes?.tagName || res.attributes?.['__tagName'] || '',
          text: res.attributes?.['__text'] || ''
        });

        // If we got a good description, use it
        if (generatedDesc && generatedDesc !== 'Element') {
          title = generatedDesc;
        } else {
          // Last resort: extract from selector if possible
          const extracted = extractDescriptionFromSelector(primarySelector);
          title = extracted || 'Selected element';
        }
      }

      const basePatch = {
        // Properly populate targetDescription with the selector
        targetDescription: primarySelector,
        // Always preserve the user's typed description
        elementDescription: userDescription || res.naturalLanguageDescription || title,
        // Only update title if it's empty or clearly auto-generated
        ...((!step.payload.title ||
          step.payload.title.startsWith('New ') ||
          step.payload.title === 'element') && {
          title
        }),
        playwright: {
          ...(step.payload.playwright || {}),
          locator: primarySelector,
        },
        cache: cacheData,
      };

      /*  ⬇️  EXTRA for *ELEMENT_CHECK* only  */
      let assertionPatch = {};
      if (step.type === 'ELEMENT_CHECK') {
        assertionPatch = buildAssertionPatch(
          step.payload.assertionType,
          res.attributes ?? {}
        );
      }

      // Apply as auto-update (will respect user edits)
      const finalPatch = { ...basePatch, ...assertionPatch };
      try {
        updateLocalStepWithEdit(stepId, finalPatch, 'auto');
      } catch (error) {
        console.error("[LOCATE] ERROR calling updateLocalStepWithEdit:", error)
      }
    },
    [localSteps, updateLocalStepWithEdit],
  );

  // Update the applyLocatorPatch ref
  useEffect(() => {
    applyLocatorPatchRef.current = applyLocatorPatch;
  }, [applyLocatorPatch]);

  // Add handler for URL bar navigation
  useEffect(() => {
    if (!wsRef.current) return;

    const originalSend = wsRef.current.send.bind(wsRef.current);
    wsRef.current.send = function (data: string) {
      try {
        const parsed = JSON.parse(data);
        // Log URL bar navigations using v2 protocol format
        if (parsed.type === 'execute' && parsed.payload) {
          const { verb, args, id } = parsed.payload;
          if (verb === 'GOTO' && id?.startsWith('nav-')) {
            addWsDebug(`URL bar navigation to: ${args.url}`);
          } else if (verb === 'GOTO' && id?.startsWith('reload-')) {
            addWsDebug(`Page reload requested`);
          } else if (verb === 'BROWSER_BACK' && id?.startsWith('back-')) {
            addWsDebug(`Browser back navigation`);
          } else if (verb === 'BROWSER_FORWARD' && id?.startsWith('forward-')) {
            addWsDebug(`Browser forward navigation`);
          }
        }

        // Log highlight commands
        if (parsed.type === 'highlight') {
        }
      } catch {
        // Not JSON, ignore
      }
      return originalSend(data);
    };
  }, [wsRef, addWsDebug]);

  useEffect(() => {
    // Skip if auth already done or currently starting (prevents race conditions)
    if (authDoneRef.current || authStartingRef.current) {
      return;
    }

    // Check if page is ready: WebSocket connected and frame received
    // Auth steps should run even on about:blank since they often include the initial navigation
    const isPageReady = wsConnected && hasReceivedFrame;

    if (isPageReady && effectiveAuthSteps && effectiveAuthSteps.length > 0) {
      // Check if auth validation already passed - if so, skip auth execution entirely
      if (authValidationStatus === true) {
        authDoneRef.current = true;
        addWsDebug('✅ Auth already valid - skipping auth module execution');
        return;
      }

      // Trust the backend auth strategy - it has already determined if auth is needed
      // The runner will skip auth steps if validation passed

      (async () => {
        // Triple-check we haven't already started auth (race condition prevention)
        if (authDoneRef.current || authStartingRef.current) {
          return;
        }

        // Mark that we're starting auth to prevent concurrent executions
        authStartingRef.current = true;

        // Add a small delay to ensure browser is fully initialized
        // This helps with cloud environments where the browser might need extra time
        await new Promise(r => setTimeout(r, 500));

        addWsDebug('🔐 Starting auth module execution...');
        addWsDebug(`📍 Current URL: ${currentBrowserUrl}`);

        // Give a longer grace period for page to fully load after navigation
        await new Promise(r => setTimeout(r, 1000));

        // Final check after delay
        if (authDoneRef.current) {
          authStartingRef.current = false;
          return;
        }

        // Start auth indicator
        setIsRunningAuthSteps(true);
        setAuthProgress({
          isRunning: true,
          currentStep: 0,
          totalSteps: effectiveAuthSteps.length,
          testName: 'Authentication Module'
        });

        // Check if we should wait for auth validation
        const shouldWaitForValidation = false
        //  expectedRedirectUrl && !process.env.AUTH_VALIDATION_FAILED;

        if (shouldWaitForValidation) {
          addWsDebug(`🔍 Waiting for auth context validation...`);
          // Give time for validation to occur
          await new Promise(resolve => setTimeout(resolve, 5000));

          // If auth is now done, validation succeeded
          if (authDoneRef.current) {
            setIsRunningAuthSteps(false);
            setAuthProgress(null);
            authStartingRef.current = false;
            return;
          }
        }

        // Create auth steps with trackable IDs
        const authStepsWithIds = effectiveAuthSteps.map((step, index) => ({
          ...step,
          payload: {
            ...step.payload,
            id: step.payload.id || `auth-step-${Date.now()}-${index}`
          }
        }));

        // Store auth step IDs for tracking
        authStepIdsRef.current = new Set(authStepsWithIds.map(s => s.payload.id));
        authStepCountRef.current = authStepsWithIds.length;
        authStepStatusRef.current = {};

        try {
          // Execute auth steps using dependency runner (no additionalSteps merge)
          await runDependencySteps(authStepsWithIds);

          // Wait 1 second for any navigation to complete
          addWsDebug('⏳ Waiting for navigation to complete...');
          await new Promise(resolve => setTimeout(resolve, 1000));

          // Request current page URL to check if auth was successful
          addWsDebug('🔍 Getting current page URL...');
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            // Send a GET_PAGE_INFO command to get the current URL
            const getPageInfoCmd = {
              type: 'execute',
              payload: {
                id: `get-page-info-${Date.now()}`,
                verb: 'GET_PAGE_INFO',
                args: {}
              }
            };

            try {
              wsRef.current.send(JSON.stringify(getPageInfoCmd));

              // Wait a bit for the response
              await new Promise(resolve => setTimeout(resolve, 500));

              // Now check if we need to save auth context
              // We need to get the auth module test details to find expected_redirect_url
              // For now, let's just save the context if auth steps completed successfully
              addWsDebug('✅ Auth module steps completed - saving context...');

              // Execute AUTH_SAVE_CONTEXT step to save the browser context
              try {
                // Instead of running the step through the normal flow, send the command directly
                const authSaveCommand = {
                  type: 'execute',
                  payload: {
                    id: `auth-save-context-${Date.now()}`,
                    verb: 'AUTH_SAVE_CONTEXT',
                    args: {}
                  }
                };

                wsRef.current.send(JSON.stringify(authSaveCommand));

                // Wait for it to complete
                await new Promise(resolve => setTimeout(resolve, 1000));
                addWsDebug('✅ Auth context saved successfully');
              } catch (error) {
                addWsDebug(`❌ Failed to save auth context: ${error}`);
              }
            } catch (error) {
              addWsDebug(`❌ Failed to get page info: ${error}`);
            }
          }

          // Mark auth as done persistently BEFORE clearing starting flag
          authDoneRef.current = true;
          // setAuthDone(true);

          addWsDebug('✅ Auth module completed successfully');
        } catch (error) {
          addWsDebug(`❌ Auth module failed: ${error}`);
          // Don't mark as done so it can retry on next connection
        } finally {
          // Clear starting flag
          authStartingRef.current = false;

          // Clear progress after a short delay
          setAuthProgress({
            isRunning: false,
            currentStep: authStepCountRef.current,
            totalSteps: authStepCountRef.current,
            testName: 'Authentication Module'
          });

          setTimeout(() => {
            setIsRunningAuthSteps(false);
            setAuthProgress(null);
            // Clear auth step tracking
            authStepIdsRef.current.clear();
            authStepStatusRef.current = {};
            authStepCountRef.current = 0;
          }, 1000);
        }
      })();
    }
    // Use stable dependencies to prevent re-execution
  }, [wsConnected, hasReceivedFrame, currentBrowserUrl, startUrl, effectiveAuthSteps.length > 0, addWsDebug, runDependencySteps, authModule, authValidationStatus]);

  const highlightElement = useCallback(
    (selector: string) => {
      if (!wsRef.current) return;
      wsRef.current.send(
        JSON.stringify({
          id: `hl-${Date.now()}`,
          type: 'highlight',
          selector,
        })
      );
    },
    [wsRef]
  );

  // Navigate to rootUrl once WebSocket is connected
  useEffect(() => {
    // Don't navigate if test data is still loading
    if (isTestLoading && !sessionStorage.getItem(`studio-effective-url-${testSlug}`)) {
      return;
    }

    // Don't navigate if we don't have a valid URL yet
    // Also skip navigation to localhost:3000 unless it's explicitly set by user
    const hasValidUrl = effectiveUrl &&
      effectiveUrl.trim() !== '' &&
      (effectiveUrl !== 'http://localhost:3000' || sessionStorage.getItem(`studio-effective-url-${testSlug}`) === 'http://localhost:3000');

    if (wsConnected && hasValidUrl && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      // Check if we should navigate
      const isInitialNavigation = !lastNavigatedUrl.current;
      const urlChanged = effectiveUrl !== lastNavigatedUrl.current;

      // For initial navigation, always navigate regardless of mode
      // For subsequent navigations, check view mode conditions
      const shouldNavigate = isInitialNavigation ||
        (urlChanged && (viewMode === 'local' || hasReceivedFrameRef.current));

      if (shouldNavigate) {
        // Add a small delay for initial navigation to ensure runner is ready
        const navigateWithDelay = async () => {
          if (isInitialNavigation) {
            // Wait for the first frame to be received (up to 5 seconds)
            const startTime = Date.now();
            while (!hasReceivedFrameRef.current && Date.now() - startTime < 5000) {
              await new Promise(resolve => setTimeout(resolve, 100));
            }

            if (!hasReceivedFrameRef.current) {
              console.warn('[Studio] Timeout waiting for first frame, proceeding anyway');
            }
          }

          try {
            const navCommand = {
              type: 'execute',
              payload: {
                id: `nav-${Date.now()}`,
                verb: 'GOTO',
                args: {
                  url: effectiveUrl
                }
              }
            };
            wsRef.current.send(JSON.stringify(navCommand));
            addWsDebug(`Navigated to base URL: ${effectiveUrl}`);
            lastNavigatedUrl.current = effectiveUrl;

            // Also update the RunSession context with the initial URL
            runSessionDispatch({ t: 'SET_CURRENT_URL', payload: effectiveUrl });
          } catch (err) {
            console.error('Error navigating to base URL:', err);
            addWsDebug(`Failed to navigate: ${err}`);
          }
        };

        navigateWithDelay();
      }
    }
  }, [wsConnected, effectiveUrl, wsRef, addWsDebug, viewMode, testSlug, isTestLoading, localSession.session?.sessionId, regularSession.session?.sessionId, runSessionDispatch]); // Remove hasReceivedFrame from deps to prevent re-firing

  // Handle recompilation of ANY step type
  const handleRecompileStep = useCallback(async (e: CustomEvent) => {
    const { stepId, description } = e.detail;

    try {
      addWsDebug(`Recompiling step ${stepId} from: ${description}`);

      // Mark step as being recompiled
      updateLocalStepWithEdit(stepId, {
        isRecompiling: true,
        compilationError: null
      }, 'user');

      // Ensure we have fresh DOM state
      if (wsRef.current) {
        const snapshotId = `recompile-snapshot-${Date.now()}`;
        wsRef.current.send(JSON.stringify({
          type: 'domSnapshot',
          id: snapshotId
        }));

        // Wait for snapshot
        await new Promise(resolve => setTimeout(resolve, 500));
      }

      // Use the compilation hook's handler which will show the modal
      await handleCompileNaturalLanguage(stepId, description);

      // Clear recompiling flag
      updateLocalStepWithEdit(stepId, { isRecompiling: false }, 'user');

      // Fire event to reset any loading states
      window.dispatchEvent(new CustomEvent('studio:compilationResult', {
        detail: { stepId }
      }));

    } catch (error: any) {
      console.error('Failed to recompile step:', error);

      const errorMessage = error.message || 'Failed to recompile step';
      updateLocalStepWithEdit(stepId, {
        compilationError: errorMessage,
        isRecompiling: false
      }, 'user');

      addWsDebug(`Recompilation failed: ${errorMessage}`);

      // Show error modal
      window.dispatchEvent(new CustomEvent('studio:showError', {
        detail: {
          title: 'Recompilation Failed',
          message: errorMessage
        }
      }));

      // Fire event to reset any loading states
      window.dispatchEvent(new CustomEvent('studio:compilationResult', {
        detail: { stepId }
      }));
    }
  }, [addWsDebug, wsRef, handleCompileNaturalLanguage, updateLocalStepWithEdit]);

  // Handle the actual conversion after dialog confirmation
  const handleConfirmConvert = async () => {
    if (!convertStepId) return;

    try {
      addWsDebug(`Converting AI_NL step ${convertStepId} to regular steps`);

      // Call the API to convert the step
      const response = await fetch(`/api/v1/tests/${testSlug}/draft/step/convert-ai`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(convertStepId)
      });

      if (!response.ok) {
        throw new Error(`Failed to convert step: ${response.statusText}`);
      }

      const result = await response.json();

      if (result.success && result.steps) {
        // The API returns the entire updated steps array
        setLocalSteps(result.steps);

        addWsDebug(`Successfully converted AI_NL step to ${result.message}`);

        // Show success message
        window.dispatchEvent(new CustomEvent('studio:showSuccess', {
          detail: {
            title: 'Step Converted',
            message: result.message
          }
        }));
      }
    } catch (error) {
      console.error('Failed to convert AI step:', error);
      addWsDebug(`Error converting AI step: ${error}`);

      // Show error message
      window.dispatchEvent(new CustomEvent('studio:showError', {
        detail: {
          title: 'Conversion Failed',
          message: error instanceof Error ? error.message : 'Failed to convert AI step'
        }
      }));
    } finally {
      setConvertStepId(null);
    }
  };

  // Listen for studio:pick and studio:aiFind events
  useEffect(() => {
    const handlePick = (e: CustomEvent) => {
      const { id, field } = e.detail;
      // Find the step to get its type
      const step = localSteps.find(s => s.payload.id === id);
      setPickingForField({ stepId: id, field, stepType: step?.type });
      setMode(Mode.PICKING_TARGET);
    };

    const handlePickCoordinate = (e: CustomEvent) => {
      const { id } = e.detail;
      // Find the step to get its type
      const step = localSteps.find(s => s.payload.id === id);
      setPickingForField({ stepId: id, field: 'targetDescription', stepType: step?.type });
      setMode(Mode.PICKING_COORDINATE);
      addWsDebug('Entering coordinate picking mode - click on the canvas to select coordinates');
    };

    const handleAIFind = async (e: CustomEvent) => {
      const { id, text } = e.detail; // Use the text from the event, not the step title
      const relevantStep = localSteps.find(s => s.payload.id === id);
      if (!relevantStep) {
        return;
      }

      try {
        addWsDebug(`Finding element for "${text}" via AI locate…`);

        const locateRes = await findElementByDescription(text, relevantStep.type);

        if (!locateRes?.elementDescriptor) {
          addWsDebug('AI locate returned no selector');
          return;
        }

        // Update the step with the found selector (as auto-update)
        // Pass the user's description to preserve it
        applyLocatorPatch(id, locateRes as LocateResponse, text);

        // Highlight resolved element
        const highlightSelector = locateRes.primarySelector ?? locateRes.elementDescriptor;
        wsRef.current?.send(
          JSON.stringify({
            id: `hl-${Date.now()}`,
            type: 'highlight',
            selector: highlightSelector,
          }),
        );

        addWsDebug(`AI picked element: ${locateRes.elementDescriptor}`);
      } catch (error) {
        console.error('Error finding element with AI:', error);
        addWsDebug(`AI locate error: ${error}`);
      }
    };

    // Handle the new addStep event coming from StepsSidebar
    const handleAddStepEvent = (e: CustomEvent) => {
      const { meta } = e.detail;
      if (meta) {
        handleAddStep(meta);
        // Note: handleAddStep now handles closing other steps
      }
    };

    // Handle closing all steps
    const handleCloseAllSteps = () => {
      // Find all StepCard components and close them
      const event = new CustomEvent('studio:closeStep', { detail: { closeAll: true } });
      window.dispatchEvent(event);
    };

    // FIXED: Handle step type changes with proper conflict prevention
    const handleChangeStepType = async (e: CustomEvent) => {
      const { stepId, newStep } = e.detail;

      // Clear any pending saves for this step to prevent conflicts
      const timeout = pendingSaves.current.get(stepId);
      if (timeout) {
        clearTimeout(timeout);
        pendingSaves.current.delete(stepId);
      }

      // Mark that we're updating to prevent sync conflicts
      isUpdatingRef.current = true;

      // Update local state immediately
      setLocalSteps(prevSteps => {
        const stepIndex = prevSteps.findIndex(step => step.payload.id === stepId);
        if (stepIndex === -1) return prevSteps;

        const updatedSteps = [...prevSteps];
        updatedSteps[stepIndex] = newStep;
        return updatedSteps;
      });

      // Update the context immediately to prevent sync conflicts
      setDraftSteps(prevSteps => {
        const stepIndex = prevSteps.findIndex(step => step.payload.id === stepId);
        if (stepIndex === -1) return prevSteps;

        const updatedSteps = [...prevSteps];
        updatedSteps[stepIndex] = newStep;
        return updatedSteps;
      });

      // Save to backend
      try {
        addWsDebug(`Saving step type change to ${newStep.type}...`);

        await updateDraftStep(testSlug, newStep);

        addWsDebug(`Step type changed to ${newStep.type} and saved successfully`);
      } catch (error) {
        console.error('Failed to save step type change to backend:', error);
        addWsDebug(`Error saving step type change: ${error}`);
      } finally {
        isUpdatingRef.current = false;
      }
    };

    // Handle compilation events
    const handleCompileEvent = (e: CustomEvent) => {
      const { stepId, description } = e.detail;
      handleCompileNaturalLanguage(stepId, description);
    };

    const handleRecompileEvent = (e: CustomEvent) => {
      const { stepId } = e.detail;
      handleRecompileNaturalLanguage(stepId);
    };

    const handleRecompileStepEvent = (e: CustomEvent) => {
      handleRecompileStep(e);
    };

    // Handle selector validation
    const handleValidateSelector = async (e: CustomEvent) => {
      const { stepId, selector, onResult } = e.detail;

      if (!wsRef.current || !selector?.trim()) {
        onResult(false);
        return;
      }

      try {
        // Request selector validation from runner
        const validationId = `validate-${Date.now()}`;

        // Set up one-time listener for validation response
        const handleValidationResponse = (event: CustomEvent) => {
          const data = event.detail;
          if (data.event === 'selectorValidation' && data.actionId === validationId) {
            const isValid = data.exists;
            const metadata = data.metadata || {};

            // Update step cache with metadata if valid
            if (isValid && metadata) {
              const cache = {
                selector: selector.trim(),
                alternativeSelectors: generateAlternativeSelectors(
                  metadata.attributes || {},
                  metadata.tagName || '',
                  metadata.text || ''
                ),
                tagName: metadata.tagName || '',
                text: metadata.text || '',
                attributes: metadata.attributes || {},
                boundingBox: metadata.bounds || metadata.boundingBox,
                visible: metadata.visible,
                enabled: metadata.enabled
              };

              updateLocalStepWithEdit(stepId, { cache }, 'auto');

              addWsDebug(`Selector validated and cached: ${selector.trim()}`);
            } else {
              // Clear cache if validation failed
              const step = localSteps.find(s => s.payload.id === stepId);
              if (step?.payload.cache) {
                updateLocalStepWithEdit(stepId, { cache: null }, 'auto');
                addWsDebug(`Selector validation failed, cache cleared: ${selector.trim()}`);
              } else {
                addWsDebug(`Selector validation failed: ${selector.trim()}`);
              }
            }

            onResult(isValid, metadata);

            // Remove the listener
            window.removeEventListener('studio:selectorValidationResponse', handleValidationResponse as EventListener);
          }
        };

        // Add temporary listener
        window.addEventListener('studio:selectorValidationResponse', handleValidationResponse as EventListener);

        // Send validation request
        wsRef.current.send(JSON.stringify({
          type: 'validateSelector',
          id: validationId,
          selector: selector.trim()
        }));

        // Set timeout to clean up listener if no response
        setTimeout(() => {
          window.removeEventListener('studio:selectorValidationResponse', handleValidationResponse as EventListener);
          onResult(false);
        }, 10000); // 10 second timeout

      } catch (error) {
        console.error('Selector validation error:', error);
        addWsDebug(`Selector validation error: ${error}`);
        onResult(false);
      }
    };

    // Handle cache updates from runner
    const handleCacheUpdate = (e: CustomEvent) => {
      const { stepId, cache } = e.detail;
      if (stepId && cache) {
        updateLocalStepWithEdit(stepId, { cache }, 'auto');
        addWsDebug(`Cache updated for step ${stepId}`);
      } else {
      }
    };

    // Handle converting AI_NL step to regular steps
    const handleConvertAiStep = async (e: CustomEvent) => {
      const { stepId } = e.detail;
      setConvertStepId(stepId);
    };


    // Add event listeners
    window.addEventListener('studio:pick', handlePick as unknown as EventListener);
    window.addEventListener('studio:pickCoordinate', handlePickCoordinate as unknown as EventListener);
    window.addEventListener('studio:aiFind', handleAIFind as unknown as EventListener);
    window.addEventListener('studio:addStep', handleAddStepEvent as unknown as EventListener);
    window.addEventListener('studio:closeAllSteps', handleCloseAllSteps as EventListener);
    window.addEventListener('studio:changeStepType', handleChangeStepType as unknown as EventListener);
    window.addEventListener('studio:compileNaturalLanguage', handleCompileEvent as unknown as EventListener);
    window.addEventListener('studio:recompileNaturalLanguage', handleRecompileEvent as unknown as EventListener);
    window.addEventListener('studio:recompileStep', handleRecompileStepEvent as unknown as EventListener);
    window.addEventListener('studio:validateSelector', handleValidateSelector as unknown as EventListener);
    window.addEventListener('studio:updateCache', handleCacheUpdate as unknown as EventListener);
    window.addEventListener('studio:convertAiStep', handleConvertAiStep as unknown as EventListener);

    // Clean up
    return () => {
      // Remove event listeners
      window.removeEventListener('studio:pick', handlePick as unknown as EventListener);
      window.removeEventListener('studio:pickCoordinate', handlePickCoordinate as unknown as EventListener);
      window.removeEventListener('studio:aiFind', handleAIFind as unknown as EventListener);
      window.removeEventListener('studio:addStep', handleAddStepEvent as unknown as EventListener);
      window.removeEventListener('studio:closeAllSteps', handleCloseAllSteps as EventListener);
      window.removeEventListener('studio:changeStepType', handleChangeStepType as unknown as EventListener);
      window.removeEventListener('studio:compileNaturalLanguage', handleCompileEvent as unknown as EventListener);
      window.removeEventListener('studio:recompileNaturalLanguage', handleRecompileEvent as unknown as EventListener);
      window.removeEventListener('studio:recompileStep', handleRecompileStepEvent as unknown as EventListener);
      window.removeEventListener('studio:validateSelector', handleValidateSelector as unknown as EventListener);
      window.removeEventListener('studio:updateCache', handleCacheUpdate as unknown as EventListener);
      window.removeEventListener('studio:convertAiStep', handleConvertAiStep as unknown as EventListener);
    };
  }, [localSteps, applyLocatorPatch, addWsDebug, findElementByDescription, setDraftSteps, testSlug, handleCompileNaturalLanguage, handleRecompileNaturalLanguage, handleRecompileStep, updateLocalStepWithEdit, wsRef, setMode, setPickingForField, updateDraftStep, setLocalSteps, pendingSaves, isUpdatingRef, handleFirstEdit]);

  // Cleanup on component unmount
  useEffect(() => {
    return () => {
      // Stop all running execution
      stopAllExecution();

      // Clear all toast notifications
      toast.dismiss();

      // Clear WebSocket debug logs to prevent memory leaks
      setWsDebug([]);

      // Reset auth states
      authDoneRef.current = false;
      authStartingRef.current = false;
    };
  }, []); // Empty dependency array - only runs on mount/unmount

  // Mouse event handler for canvas
  const handleMouseEvent = (
    e: React.MouseEvent<HTMLCanvasElement>,
    state: 'down' | 'up' | 'move'
  ) => {

    // Only process mouse events when on the steps tab (except in picking mode)
    if (activeTab !== 'steps' && mode !== Mode.PICKING_TARGET && mode !== Mode.PICKING_COORDINATE) {
      return;
    }

    if (!wsRef.current || !wsConnected) {
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Only send mousemove if in recording mode
    if (state === 'move') {
      if (Date.now() - lastMousemoveTime.current >= MOUSEMOVE_THROTTLE_MS) {
        wsRef.current.send(
          JSON.stringify({
            type: 'execute',
            payload: {
              id: `mousemove-${Date.now()}`,
              verb: 'MOUSEMOVE',
              args: { x, y }
            }
          })
        );
        // Remove debug logging for mouse moves to improve performance
        // addWsDebug(`Sent mousemove at ${x},${y}`);
        lastMousemoveTime.current = Date.now();
      }
      return;
    }

    // Check if we're in picking mode
    if (mode === Mode.PICKING_TARGET) {
      // Only handle mousedown in picking mode - don't send actual click
      if (state === 'down') {
        pendingClick.current = { x, y };
        addWsDebug(`Captured coordinates at ${x},${y} for element picking`);

        // Request a DOM snapshot immediately
        const snapshotId = `dom-snapshot-${Date.now()}`;
        wsRef.current.send(JSON.stringify({
          type: 'domSnapshot',
          event: 'domSnapshot',
          id: snapshotId
        }));
      }
      return; // Skip normal mouse event processing in picking mode
    }

    // Check if we're in coordinate picking mode
    if (mode === Mode.PICKING_COORDINATE) {
      // Only handle mousedown in coordinate picking mode
      if (state === 'down') {
        const stepId = pickingForField?.stepId;
        if (stepId) {
          // Update the step with the clicked coordinates
          updateLocalStepWithEdit(stepId, {
            targetType: 'coordinates',
            x: Math.round(x),
            y: Math.round(y),
            targetDescription: '' // Clear any selector when using coordinates
          }, 'user');

          addWsDebug(`Selected coordinates: (${Math.round(x)}, ${Math.round(y)})`);

          // Exit coordinate picking mode
          setMode(Mode.IDLE);
          setPickingForField(null);
        }
      }
      return; // Skip normal mouse event processing
    }

    // Normal mouse event processing (when not in picking mode)
    // Always send mousedown
    if (state === 'down') {
      const actionId = uuid();
      const cmd = {
        type: 'execute',
        payload: {
          id: actionId,
          verb: 'MOUSEDOWN',
          args: {
            x,
            y,
            button: 'left'
          }
        }
      };
      wsRef.current.send(JSON.stringify(cmd));
      addWsDebug(`Sent MOUSEDOWN at ${x},${y} (${actionId})`);
      return;
    }

    // Handle mouseup
    if (state === 'up') {
      const actionId = uuid();
      const cmd = {
        type: 'execute',
        payload: {
          id: actionId,
          verb: 'MOUSEUP',
          args: {
            x,
            y,
            button: 'left'
          }
        }
      };

      wsRef.current.send(JSON.stringify(cmd));
      addWsDebug(`Sent MOUSEUP at ${x},${y} (${actionId})`);
    }
  };

  // Key event handler for canvas
  const handleKeyEvent = (e: React.KeyboardEvent<HTMLCanvasElement>, state: 'down' | 'up') => {

    // Only process keyboard events when on the steps tab
    if (activeTab !== 'steps') {
      return;
    }

    if (!wsRef.current || !wsConnected) return;

    // Cancel picking mode on escape
    if (e.key === 'Escape' && mode === Mode.PICKING_TARGET) {
      setMode(Mode.IDLE);
      setPickingForField(null);
      return;
    }

    // Send key events to browser using v2 protocol
    const cmd = {
      type: 'execute',
      payload: {
        id: `key-${Date.now()}`,
        verb: state === 'down' ? 'KEYDOWN' : 'KEYUP',
        args: {
          key: e.key,
          code: e.code,
          altKey: e.altKey,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          shiftKey: e.shiftKey,
        }
      }
    };

    wsRef.current.send(JSON.stringify(cmd));
    if (state === 'down') {
      const timestamp = new Date().toISOString();
      addWsDebug(`Sent ${cmd.payload.verb} for key: ${e.key} at ${timestamp}`);
    }
  };

  // Scroll event handler for canvas
  const handleScrollEvent = useCallback((e: React.WheelEvent<HTMLCanvasElement>) => {

    // Only process scroll events when on the steps tab
    if (activeTab !== 'steps') {
      return;
    }

    if (!wsRef.current || !wsConnected) {
      return;
    }

    // Prevent default to avoid scrolling the Studio page
    e.preventDefault();
    e.stopPropagation();

    // Skip zoom gestures
    if (e.ctrlKey || e.metaKey) {
      addWsDebug('Skipping zoom gesture (Ctrl/Cmd+scroll)');
      return;
    }

    // Determine direction
    const direction = Math.abs(e.deltaY) > Math.abs(e.deltaX)
      ? (e.deltaY > 0 ? 'down' : 'up')
      : (e.deltaX > 0 ? 'right' : 'left');

    // Show indicator at fixed position
    setScrollIndicator({ direction, timestamp: Date.now() });

    // Auto-hide after 300ms
    setTimeout(() => {
      setScrollIndicator(prev =>
        prev && Date.now() - prev.timestamp >= 300 ? null : prev
      );
    }, 300);

    // Throttle WebSocket messages
    const now = Date.now();
    if (now - scrollThrottleRef.current < 60) {
      // Accumulate scroll deltas
      if (!pendingScrollRef.current) {
        pendingScrollRef.current = { deltaX: 0, deltaY: 0 };
      }
      pendingScrollRef.current.deltaX += e.deltaX;
      pendingScrollRef.current.deltaY += e.deltaY;
      return;
    }

    // Send accumulated or current scroll using v2 protocol
    const deltaX = pendingScrollRef.current?.deltaX ?? e.deltaX;
    const deltaY = pendingScrollRef.current?.deltaY ?? e.deltaY;
    pendingScrollRef.current = null;
    scrollThrottleRef.current = now;

    const scrollMessage = {
      type: 'scroll',
      id: `scroll-${now}`,
      deltaX,
      deltaY,
      deltaMode: e.deltaMode,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey
    };

    wsRef.current.send(JSON.stringify(scrollMessage));

    addWsDebug(`Sent scroll: deltaY=${deltaY}, deltaX=${deltaX}`);
  }, [wsConnected, wsRef, addWsDebug, activeTab]);

  // Handle adding a new step from StepPicker or AI Chat
  const handleAddStep = useCallback(async (meta: StepMetadataItem | StepMetadataWithPayload) => {

    const stepType = meta.type;  // Use string directly
    // Don't allow adding steps during execution
    if (executionState === 'running') {
      addWsDebug('Cannot add steps during execution');
      console.warn('[Studio] Cannot add steps during execution');
      return;
    }

    // Trigger first edit if needed
    if (!hasStartedEditingRef.current) {
      await handleFirstEdit();
    }

    // Generate a unique ID
    const stepId = uuid();

    // Check if this is a natural language creation mode
    const isNaturalCreation = 'creationMode' in meta && meta.creationMode === 'natural';

    // Create base payload for all step types
    const basePayload = {
      schema: '1.0.0',
      id: stepId,
      type: stepType,
      title: '',
      description: '', // Keep for backward compatibility
      creationMode: isNaturalCreation ? 'natural' : 'direct',
    };

    // Create payload specific to step type
    let payload: Record<string, any> & { type?: string; };

    // If initialPayload is provided (e.g., from AI), use it instead of creating empty templates
    if ('initialPayload' in meta && meta.initialPayload) {
      payload = {
        ...meta.initialPayload,
        type: meta.initialPayload.type || stepType,  // Ensure type is present
        id: stepId,  // Override with our generated ID
        schema: '1.0.0',  // Ensure schema version
        creationMode: meta.initialPayload.creationMode || 'direct'
      };
    } else if (isNaturalCreation) {
      // If natural creation mode, create a pending step
      payload = {
        ...basePayload,
        type: 'PENDING',
        description: '',
        creationMode: 'natural'
      };
    } else {
      // Only create empty templates when initialPayload is not provided
      switch (stepType as any) {  // Cast to any to handle types not yet in generated code
        case 'NAVIGATE':
          payload = {
            ...basePayload,
            type: 'NAVIGATE',
            url: 'https://example.com',
            title: 'Navigate to URL'
          };
          break;

        case 'CLICK':
          // Use the generated Action type for CLICK
          const baseClick: Action = {
            type: 'CLICK',
            targetDescription: '',
            targetType: 'description',
            x: '0',
            y: '0',
            pressEnter: false,
            selectorMode: 'direct',
            cache: '{}',
            disableAiRecovery: false,
            title: 'Click element'
          };

          payload = {
            ...basePayload,
            ...baseClick,
            title: 'Click element'
          };
          break;

        case 'TYPE':
          payload = {
            ...basePayload,
            type: 'TYPE',
            targetDescription: '',
            value: '',
            delay: '',
            replaceContent: false,
            pressEnter: false,
            selectorMode: 'direct',
            cache: {} as any,
            disableAiRecovery: false,
            title: 'Type text'
          };
          break;

        case 'JS_ASSERT':
          payload = {
            ...basePayload,
            type: 'JS_ASSERT',
            code: '',
            description: '',
            inBrowser: true,
            title: 'JavaScript assertion'
          };
          break;

        case 'AI_ASSERTION':
          payload = {
            ...basePayload,
            type: 'AI_ASSERTION',
            assertion: '',
            title: 'AI assertion'
          };
          break;

        case 'NATURAL_LANGUAGE':
          payload = {
            ...basePayload,
            type: 'NATURAL_LANGUAGE',
            objective: '',
            maxAttempts: 5,
            timeout: 30000,
            costLimit: 0.10,
            includeVisualContext: true,
            lockSuccessPath: false,
            title: 'AI Natural Language'
          };
          break;

        case 'ELEMENT_CHECK':
          payload = {
            ...basePayload,
            type: 'ELEMENT_CHECK',
            targetDescription: '',
            assertionType: 'EXISTS',
            expectedValue: '',
            attributeName: '',
            elementState: 'visible',
            selectorMode: 'direct',
            cache: {} as any,
            disableAiRecovery: false,
            title: 'Check element'
          };
          break;

        case 'PAGE_CHECK':
          payload = {
            ...basePayload,
            type: 'PAGE_CHECK',
            value: '',
            caseSensitive: false,
            title: 'Check page content'
          };
          break;

        case 'WAIT_FOR_URL':
          payload = {
            ...basePayload,
            type: 'WAIT_FOR_URL',
            pattern: '',
            matcherType: 'GLOB',
            timeout: '10000',
            description: '',
            title: 'Wait for URL'
          };
          break;

        case 'FILE_UPLOAD':
          payload = {
            ...basePayload,
            type: 'FILE_UPLOAD',
            targetDescription: '',
            files: [],
            waitForProcessing: false,
            selectorMode: 'direct',
            cache: {} as any,
            disableAiRecovery: false,
            title: 'Upload files'
          };
          break;

        case 'STEP_MODULE':
          payload = {
            ...basePayload,
            type: 'STEP_MODULE',
            moduleSlug: (meta as any).moduleSlug || '',  // Use the moduleSlug from the selected module
            parameters: {},
            title: meta.title || 'Step Module'  // Also use the title from the selected module
          };
          break;

        case 'SCROLL':
          payload = {
            ...basePayload,
            type: 'SCROLL',
            targetDescription: '',  // Optional - empty means scroll the page
            direction: 'down',
            scrollBy: 'viewport',
            amount: '300',
            behavior: 'instant',
            waitAfter: '100',
            selectorMode: 'direct',
            cache: {} as any,
            disableAiRecovery: false,
            title: 'Scroll page'
          };
          break;

        case 'HOVER':
          payload = {
            ...basePayload,
            type: 'HOVER',
            targetDescription: '',
            duration: '0',
            offsetX: '0',
            offsetY: '0',
            position: 'center',
            selectorMode: 'direct',
            cache: {} as any,
            disableAiRecovery: false,
            title: 'Hover over element'
          };
          break;

        case 'SELECT':
          payload = {
            ...basePayload,
            type: 'SELECT',
            targetDescription: '',
            selectionMethod: 'value',
            optionValue: '',
            optionText: '',
            optionIndex: 0,
            waitForChange: true,
            selectorMode: 'direct',
            cache: {} as any,
            disableAiRecovery: false,
            title: 'Select option'
          };
          break;

        case 'COPY':
          payload = {
            ...basePayload,
            type: 'COPY',
            targetDescription: '',
            copyMethod: 'element',
            storeAs: '',
            disableAiRecovery: false,
            title: 'Copy text'
          };
          break;

        case 'PASTE':
          payload = {
            ...basePayload,
            type: 'PASTE',
            targetDescription: '',
            pasteMethod: 'keyboard',
            clearFirst: false,
            fromVariable: '',
            disableAiRecovery: false,
            title: 'Paste text'
          };
          break;

        case 'COPY_TO_CLIPBOARD':
          payload = {
            ...basePayload,
            type: 'COPY_TO_CLIPBOARD',
            text: '',
            fromVariable: '',
            template: '',
            title: 'Copy to clipboard'
          };
          break;

        case 'STORE':
          payload = {
            ...basePayload,
            type: 'STORE',
            variableName: '',
            extractionMethod: 'javascript',
            javascriptCode: '',
            aiPrompt: '',
            transformation: 'none',
            fallbackValue: '',
            title: 'Store variable'
          };
          break;

        case 'RELOAD':
          payload = {
            ...basePayload,
            type: 'RELOAD',
            hardReload: false,
            waitUntil: 'domcontentloaded',
            timeout: '30000',
            title: 'Reload page'
          };
          break;

        case 'BROWSER_BACK':
          payload = {
            ...basePayload,
            type: 'BROWSER_BACK',
            timeout: '10000',
            title: 'Go back'
          };
          break;

        case 'BROWSER_FORWARD':
          payload = {
            ...basePayload,
            type: 'BROWSER_FORWARD',
            timeout: '10000',
            title: 'Go forward'
          };
          break;

        case 'EMAIL_CREATE_INBOX':
          payload = {
            ...basePayload,
            type: 'EMAIL_CREATE_INBOX',
            inboxName: '',
            storeAs: '',
            title: 'Create email inbox'
          };
          break;

        case 'WAIT_FOR_EMAIL':
          payload = {
            ...basePayload,
            type: 'WAIT_FOR_EMAIL',
            inbox: '',
            timeout: '60',
            from: '',
            subject: '',
            storeAs: '',
            title: 'Wait for email'
          };
          break;

        case 'EMAIL_EXTRACT':
          payload = {
            ...basePayload,
            type: 'EMAIL_EXTRACT',
            emailVariable: '',
            extractType: 'code',
            pattern: '',
            linkText: '',
            storeAs: '',
            title: 'Extract from email'
          };
          break;

        case 'WAIT':
          payload = {
            ...basePayload,
            type: 'WAIT',
            duration: 1000,
            useAi: false,
            condition: '',
            title: 'Wait'
          };
          break;

        case 'COOKIE':
          payload = {
            ...basePayload,
            type: 'COOKIE' as any,  // TODO: Regenerate OpenAPI spec to include COOKIE in StepType
            action: 'set',
            name: '',
            value: '',
            domain: '',
            path: '/',
            secure: false,
            httpOnly: false,
            sameSite: 'Lax',
            storeVariable: '',
            title: 'Manage cookie'
          };
          break;

        default:
          payload = {
            ...basePayload,
            type: stepType,
            title: `New ${stepType.toLowerCase()} step`
          };
      }
    }

    // Add order field to payload to maintain correct step ordering
    payload.order = localSteps.length;

    // BEFORE: directly awaited addDraftStep
    // Add step to draft steps
    const newStepDraft = {
      type: payload.type || (isNaturalCreation ? ('PENDING' as any) : (stepType as any)),
      payload,
      timestamp: new Date()
    } as const;


    // 1️⃣ Persist to backend drafts
    try {
      await addDraftStep(newStepDraft);
    } catch (error) {
      console.error('[Studio] Failed to add draft step:', error);
      throw error;
    }

    // 2️⃣ Optimistically update localSteps so sidebar refreshes immediately
    setLocalSteps(prev => [...prev, newStepDraft]);

    // Close step picker and close all steps
    setStepPickerOpen(false);

    // Close all steps EXCEPT the newly added one
    window.dispatchEvent(new CustomEvent('studio:closeStep', {
      detail: {
        closeAll: true,
        exceptStepId: stepId  // Keep this step open
      }
    }));

    // Dispatch event to trigger title generation for collapsed steps with default titles
    window.dispatchEvent(new CustomEvent('studio:newStepAdded', {
      detail: { stepId: stepId }
    }));
  }, [addDraftStep, setLocalSteps, addWsDebug, executionState, handleFirstEdit]);

  // Handler for deleting a step
  const { mutate: deleteDraftStep } = useDeleteDraftStep(testSlug);

  const handleDeleteStep = async (stepId: string) => {
    // Trigger first edit if needed
    if (!hasStartedEditingRef.current) {
      await handleFirstEdit();
    }

    // Clear any pending saves for this step
    const timeout = pendingSaves.current.get(stepId);
    if (timeout) {
      clearTimeout(timeout);
      pendingSaves.current.delete(stepId);
    }

    // Remove from edit trackers
    setEditTrackers(prev => {
      const newTrackers = new Map(prev);
      newTrackers.delete(stepId);
      return newTrackers;
    });

    deleteDraftStep(stepId);
    const updatedSteps = localSteps.filter(step => step.payload.id !== stepId);
    setLocalSteps(updatedSteps);
  };

  // Handle saving the test
  const [localSaveDialogOpen, localSetSaveDialogOpen] = useState<boolean>(false);

  const saveDialogOpen = externalSaveDialogOpen !== undefined ? externalSaveDialogOpen : localSaveDialogOpen;
  const setSaveDialogOpen = externalSetSaveDialogOpen || localSetSaveDialogOpen;

  // Handle save test - always use the same modal state
  const handleSaveTest = () => {
    // For existing tests, save directly without modal
    if (testSlug) {
      handleSaveTestConfirm();
    } else {
      // For new tests, we still need the modal to get the name
      setSaveDialogOpen(true);
    }
  };

  // Handle save confirmation from dialog
  const handleSaveTestConfirm = async (data?: {
    name: string;
    description: string;
    businessLogicDescription: string;
  }) => {
    // Validate all steps for completeness
    const validation = validateAllSteps(localSteps);

    if (!validation.isValid) {
      // Close save dialog
      setSaveDialogOpen(false);

      // Show detailed validation error
      const message = getValidationMessage(validation);

      window.dispatchEvent(new CustomEvent('studio:showError', {
        detail: {
          title: 'Cannot Save Test - Incomplete Steps',
          message: message,
          steps: validation.incompleteSteps.map(s => s.stepId)
        }
      }));

      return;
    }

    // Check for uncompiled steps before saving (keeping existing check)
    const uncompiledSteps = localSteps.filter(
      s => s.type === ('PENDING' as any) ||
        (s.payload.creationMode === 'natural' && !s.payload.isCompiled)
    );

    if (uncompiledSteps.length > 0) {
      // Close save dialog
      setSaveDialogOpen(false);

      // Show error
      window.dispatchEvent(new CustomEvent('studio:showError', {
        detail: {
          title: 'Cannot Save Test',
          message: `Please compile all ${uncompiledSteps.length} natural language step(s) before saving the test.`,
          steps: uncompiledSteps.map(s => s.payload.id)
        }
      }));

      return;
    }

    try {
      // If data is provided (from SaveTestModal), use it
      if (data) {
        await saveTest({
          testSlug,
          name: data.name,
          description: data.description,
          businessLogicDescription: data.businessLogicDescription,
        });
      } else {
        // For existing tests, just save without updating metadata
        await saveTest({
          name: test?.test?.name || '',
          description: test?.test?.description || '',
          testSlug,
        });
      }

      setSaveDialogOpen(false);

      // Clear draft steps from context after successful save
      setDraftSteps([]);

      // Reset editing state
      hasStartedEditingRef.current = false;
      setHasStartedEditing(false);

      // Only update URL for brand new tests that were just created with auto-generated slugs
      const isNewTest = !test?.test?.id && data && testSlug.match(/^test-\d+$/);
      if (isNewTest) {
        // This is a newly created test with an auto-generated slug (test-123456)
        // The backend will have created it with the proper slug based on the name
        const expectedSlug = data.name.toLowerCase().replace(/\s+/g, '-');

        // Navigate to the new slug
        router.push(`/studio/${expectedSlug}`);
        addWsDebug('New test created - updating URL to match backend slug');
      } else {
        // For existing tests, the URL should stay the same
        // Test data will refresh automatically via query invalidation
      }
    } catch (error) {
      console.error("Error saving test:", error);
      if (data) {
        throw error; // Let SaveTestModal handle the error
      }
    }
  };

  // Check for unsaved changes - only true if we've started editing
  const hasUnsavedChanges = hasStartedEditing;

  // Handle discard changes
  const handleDiscardChanges = useCallback(() => {
    setDiscardModalOpen(true);
  }, []);

  // Handle confirmed discard
  const handleConfirmDiscard = useCallback(async () => {
    setDiscardModalOpen(false);

    try {
      // Clear Redis drafts
      await clearDraftSteps(testSlug);

      // Reload saved version
      const data = await fetchLatestTest(testSlug);

      // Convert saved steps to draft format for local display
      const savedSteps = (data.steps || []).map((step: any, index: number) => ({
        type: step.type,
        payload: {
          ...step.payload,
          id: step.id || step.payload?.id || `step-${Date.now()}-${index}`,
          order: index,
        },
        timestamp: new Date(),
      }));

      // Reset to saved steps
      setLocalSteps(savedSteps.map(normalizeStep));
      setDraftSteps([]); // Clear all drafts

      // Reset editing state
      hasStartedEditingRef.current = false;
      setHasStartedEditing(false);

      // Clear pending saves
      pendingSaves.current.forEach(timeout => clearTimeout(timeout));
      pendingSaves.current.clear();

      addWsDebug('Discarded all changes and reverted to saved version');
    } catch (error) {
      console.error('Failed to discard changes:', error);
      addWsDebug(`Failed to discard changes: ${error}`);
    }
  }, [testSlug, setDraftSteps, addWsDebug, pendingSaves, setLocalSteps, normalizeStep]);

  // Set up Cmd+K handler to open AI modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setAiModalOpen(true);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Handle frame timeout events from StudioCanvas
  useEffect(() => {
    const handleFrameTimeout = (e: CustomEvent) => {
      const { message, canRetry } = e.detail;

      // Show error modal
      window.dispatchEvent(new CustomEvent('studio:showError', {
        detail: {
          title: 'Browser Connection Issue',
          message: message || 'No browser frames received. The runner may need to be restarted.',
          steps: canRetry ? [
            'Check that the runner is still connected',
            'Try refreshing the page',
            'If the issue persists, restart your session'
          ] : undefined
        }
      }));

      // Optionally try to restart the session if in cloud mode
      if (canRetry && viewMode === 'cloud') {
        addWsDebug('Frame timeout detected - attempting to recover...');
        // Could add session restart logic here if needed
      }
    };

    window.addEventListener('studio:frameTimeout', handleFrameTimeout as EventListener);
    return () => {
      window.removeEventListener('studio:frameTimeout', handleFrameTimeout as EventListener);
    };
  }, [viewMode, addWsDebug]);

  // Handle provisioning failures from useSessionManager
  useEffect(() => {
    const handleProvisioningFailed = (e: CustomEvent) => {
      const { error, retryCount } = e.detail;

      // Show error modal with retry option
      window.dispatchEvent(new CustomEvent('studio:showError', {
        detail: {
          title: 'Failed to Start Browser Session',
          message: `Unable to provision a test runner after ${retryCount} attempts. ${error}`,
          steps: [
            'Check that the runner pool has available capacity',
            'Try refreshing the page',
            'Contact support if the issue persists'
          ],
          retryAction: () => {
            // Attempt to recover the session
            const sessionManager = viewMode === 'local' ? localSession : regularSession;
            if (sessionManager.start) {
              addWsDebug('User initiated session recovery...');
              sessionManager.start();
            }
          }
        }
      }));

      // Log for debugging
      addWsDebug(`Provisioning failed after ${retryCount} attempts: ${error}`);
    };

    window.addEventListener('studio:provisioningFailed', handleProvisioningFailed as EventListener);
    return () => {
      window.removeEventListener('studio:provisioningFailed', handleProvisioningFailed as EventListener);
    };
  }, [addWsDebug, viewMode, localSession, regularSession]);

  // Handle add step events from BrowserFrame
  useEffect(() => {
    const handleAddStepEvent = (e: CustomEvent) => {
      const { stepType, data } = e.detail;

      // Create a StepMetadataWithPayload from the event detail
      const stepMeta: StepMetadataWithPayload = {
        type: stepType,
        id: '',  // Will be generated in handleAddStep
        title: data?.title || `New ${stepType.toLowerCase()} step`,
        description: data?.description || '',
        category: 'action',  // Default category
        initialPayload: data,
        creationMode: data?.creationMode
      };

      handleAddStep(stepMeta);
    };

    window.addEventListener('studio:addStep', handleAddStepEvent as EventListener);
    return () => {
      window.removeEventListener('studio:addStep', handleAddStepEvent as EventListener);
    };
  }, [handleAddStep]);

  const { ErrorModal } = useErrorModal();

  // Redirect natural language tests away from Studio
  useEffect(() => {
    if (!isTestLoading && isNaturalLanguageTest) {
      toast.info('Natural language tests cannot be edited in Studio');
      router.push('/suites'); // Or wherever you want to redirect
    }
  }, [isTestLoading, isNaturalLanguageTest, router]);

  // If test is still loading, show a loading state
  if (isTestLoading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <KeystoneBasicLoader size={40} color="#6b7280" />

          <p className="mt-4 text-sm text-gray-500">Loading test...</p>
        </div>
      </div>
    );
  }

  // If we're still determining the mode, show a loading state
  if (viewMode === null) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <KeystoneBasicLoader size={40} color="#6b7280" />

          <p className="mt-4 text-sm text-gray-500">Loading test...</p>
        </div>
      </div>
    );
  }

  // For dev branch tests, show loading + modal if needed
  if (test?.test?.is_dev_branch_test && showDevBranchModal) {
    return (
      <>
        <div className="flex h-full items-center justify-center bg-gray-50">
          <div className="text-center">
            <BasicLoader />
            <p className="mt-4 text-sm text-gray-600">Development Branch Test Setup</p>
          </div>
        </div>
        <DevBranchUrlModal
          isOpen={showDevBranchModal}
          testName={test.test.name}
          defaultUrl={startUrl || ''}
          onSubmit={(url) => {
            // Store the URL and update state
            sessionStorage.setItem(`studio-effective-url-${testSlug}`, url);
            setEffectiveUrl(url);
            setShowDevBranchModal(false);
          }}
          onOpenChange={(open) => {
            // Allow closing only if we have a URL
            if (!open && effectiveUrl) {
              setShowDevBranchModal(false);
            }
          }}
        />
      </>
    );
  }

  // TEMPORARILY DISABLED: LocalStudioLayout needs proper WebSocket integration
  // For now, use the regular Studio component for both local and cloud modes
  // This ensures consistent behavior and proper command execution
  /*
  if (viewMode === 'local' && localRunnerStatus.available) {
    return (
      <LocalStudioLayout
        url={startUrl || 'http://localhost:8021'}
        onUrlChange={(newUrl) => {
          // Handle URL changes if needed
          addWsDebug(`URL changed to: ${newUrl}`);
        }}
        steps={localSteps}
        onStepsChange={setLocalSteps}

        recording={false} // You can add recording state if needed
        onRecordingChange={() => { }}
        testSlug={testSlug}
        wsDebug={wsDebug}
        debugOpen={debugOpen}
        toggleDebug={() => setDebugOpen(!debugOpen)}
        executionState={executionState === 'running' ? 'executing' : 'idle'}
        stepSelectorOpen={stepPickerOpen}
        onAddStep={() => setStepPickerOpen(!stepPickerOpen)}
        onDeleteStep={handleDeleteStep}
        onUpdateStep={(stepId, patch) => updateLocalStep(stepId, patch, 'user')}
        onRunStep={(stepId) => runStep(stepId, localSteps)}
        onPauseStep={() => { }}
        onHighlight={highlightElement}
        onReorderSteps={handleReorderSteps}
      />
    );
  }
  */

  return (
    <BrowserContext.Provider value={{
      currentUrl: currentBrowserUrl || startUrl || '',
      lastSnapshotHtml: lastSnapshotHtml
    }}>
      <div className="flex flex-col h-full overflow-hidden">
        {/* Maintenance Banner - Only show in production */}
        {process.env.NODE_ENV === 'production' && (
          <div className="bg-gradient-to-r from-amber-50 to-orange-50 border-b border-amber-200/50 px-4 py-3">
            <div className="max-w-7xl mx-auto flex items-center justify-center gap-2">
              <svg className="w-5 h-5 text-amber-600 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <p className="text-sm text-amber-800 text-center">
                <span className="font-medium">Undergoing maintenance until August 8 </span> - There may be some connection-related issues until then for non-premium accountss. If your browser doesn{"'"}t load, try pasting your url into the input bar.
                Thank you for your patience. Please email{' '}
                <a href="mailto:pablo@withkeystone.com" className="underline hover:text-amber-900">
                  pablo@withkeystone.com
                </a>{' '}
                if you have any concerns.
              </p>
            </div>
          </div>
        )}

        {/* Conditionally render the header */}
        {headerComponent ? (
          headerComponent({
            onSave: handleSaveTest,
            onRunAll: () => runAllSteps(localSteps),
            onRunAllWithAuth: effectiveAuthSteps && effectiveAuthSteps.length > 0
              ? () => runAllWithAuth(localSteps)
              : undefined,
            onDiscardChanges: handleDiscardChanges,
            hasUnsavedChanges: hasUnsavedChanges
          })
        ) : (
          <StudioHeader
            onSave={handleSaveTest}
            onRunAll={() => runAllSteps(localSteps)}
            onRunAllWithAuth={effectiveAuthSteps && effectiveAuthSteps.length > 0
              ? () => runAllWithAuth(localSteps)
              : undefined}
            onDiscardChanges={handleDiscardChanges}
            hasUnsavedChanges={hasUnsavedChanges}
            executionState={executionState}
            pendingStepsCount={localSteps.filter(s => s.type === ('PENDING' as any)).length}
            steps={localSteps}
            isRecording={isRecording}
            recordedEventCount={recordedEvents.length}
            onStartRecording={handleStartRecording}
            onStopRecording={handleStopRecording}
            browserStatus={{
              status: 'ready',
              message: undefined,
              authProgress: undefined,
              error: undefined
            }}
            onUrlChange={(url) => {
              // Store the URL for use when starting sessions
              sessionStorage.setItem(`studio-effective-url-${testSlug}`, url);
              setEffectiveUrl(url);
            }}
            selectedScenario={selectedScenario}
            onScenarioSelect={setSelectedScenario}
            sessionStatus={{
              isLoading: viewMode === 'local' ? localSession.isLoading : regularSession.isLoading,
              error: viewMode === 'local' ? localSession.error : regularSession.error,
              retryCount: (viewMode === 'local' ? localSession : regularSession).retryCount
            }}
          />
        )}


        {/* Dev Branch Connection Warning */}
        {test?.test?.is_dev_branch_test && !localRunnerStatus.available && !proxyStatus.available && !isChecking && (
          <div className="bg-red-50 border-b border-red-200 px-4 py-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0" />
              <div className="flex-1">
                <p className="text-sm font-medium text-red-800">
                  Local Connection Required for Dev Branch Test
                </p>
                <p className="text-xs text-red-700 mt-1">
                  This test requires a local CLI connection. Please start your Keystone CLI: <code className="bg-red-100 px-1 py-0.5 rounded">npx @keystone-app/cli start</code>
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-1 overflow-hidden">
          {/* Left sidebar - Test Steps or Natural Language View */}
          <div className="w-150 relative h-full">

            {isNaturalLanguageTest ? (
              <NaturalLanguageTestView
                description={test?.test?.business_logic_description || ''}
                onRunTest={() => runAllSteps(localSteps)}
                executionState={executionState}
              />
            ) : (
              <StepsSidebar
                key={`sidebar-${JSON.stringify(Object.keys(aiSubstepsMap))}-${Object.values(aiSubstepsMap).reduce((acc, substeps) => acc + substeps.length, 0)}`}
                draftSteps={localSteps}
                recordingSteps={recordingSteps}
                isRecording={isRecording}
                isProcessingRecording={isProcessingRecording}
                activeTab={activeTab}
                onActiveTabChange={setActiveTab}
                onAddStep={() => setStepPickerOpen(!stepPickerOpen)}
                onAddStepFromChat={(stepMeta: { type: string; initialPayload?: Record<string, any> }) => {
                  const metaWithDefaults: StepMetadataWithPayload = {
                    ...stepMeta,
                    id: '',
                    title: '',
                    description: '',
                    category: 'action',
                    type: stepMeta.type as StepType
                  };
                  handleAddStep(metaWithDefaults);
                }}
                onDeleteStep={handleDeleteStep}
                onUpdateStep={(stepId, patch) => updateLocalStepWithEdit(stepId, patch, 'user')}
                onRunStep={(stepId) => runStep(stepId, localSteps)}
                onPauseStep={pauseStep}
                onHighlight={highlightElement}
                onReorderSteps={async (updatedSteps) => {
                  // Trigger first edit if needed
                  if (!hasStartedEditingRef.current) {
                    await handleFirstEdit();
                  }

                  // Update local state immediately for responsive UI
                  const stepsWithCorrectOrder = updatedSteps.map((step, index) => ({
                    ...step,
                    payload: {
                      ...step.payload,
                      order: index
                    }
                  }));
                  setLocalSteps(stepsWithCorrectOrder);

                  // Use batch reorder endpoint to update all orders atomically
                  const stepIds = updatedSteps
                    .map(step => step.payload?.id)
                    .filter((id): id is string => !!id);

                  if (stepIds.length > 0) {
                    try {
                      const response = await fetch(`/api/v1/tests/${testSlug}/draft/reorder`, {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json',
                        },
                        credentials: 'include',
                        body: JSON.stringify(stepIds),
                      });

                      const responseText = await response.text();

                      if (!response.ok) {
                        throw new Error(`Reorder failed: ${response.status} ${response.statusText} - ${responseText}`);
                      }

                      let result;
                      try {
                        result = JSON.parse(responseText);
                      } catch (e) {
                        console.error('[Studio] Failed to parse response as JSON:', e);
                        throw new Error(`Invalid JSON response: ${responseText}`);
                      }

                      addWsDebug(`Steps reordered successfully: ${result.total_steps} steps`);
                    } catch (error) {
                      console.error('[Studio] Failed to reorder steps:', error);
                      addWsDebug(`Failed to reorder steps: ${error}`);
                      // Revert local state on error
                      setLocalSteps(localSteps);
                    }
                  } else {
                    console.warn('[Studio] No valid step IDs to reorder');
                  }

                  // Log the final state
                }}
                wsDebug={wsDebug}
                debugOpen={debugOpen}
                toggleDebug={() => setDebugOpen(!debugOpen)}
                executionState={executionState}
                stepSelectorOpen={stepPickerOpen}
                slug={testSlug}
                aiSubstepsMap={aiSubstepsMap}
                onCompileAiNl={handleCompileAiNlFromCard}
                onDeleteCachedSubstep={handleDeleteCachedSubstep}
                currentAuthModuleId={test?.test?.auth_module_id}
                onUpdateAuthModule={(authModuleId) => {
                  updateAuthModuleMutation.mutate(authModuleId);
                }}
                onRunDependencySteps={runDependencySteps}
                addWsDebug={addWsDebug}
                isLocatingElement={isLocatingElement}
                isRunningAuthSteps={isRunningAuthSteps}
                authProgress={authProgress}
                authValidationStatus={authValidationStatus}
                studioSessionId={viewMode === 'local' ? localSession.session?.sessionId : regularSession.session?.sessionId}
                testId={test?.test?.id}
              />
            )}
          </div>

          {/* Main content - Browser Frame */}
          <div className="flex-1 flex flex-col bg-gray-100 overflow-hidden">
            {/* keep the frame centred and fully visible */}
            <div className="flex-1 min-h-0 overflow-hidden flex items-center justify-center relative">
              {/* Scroll indicator - test with fixed position */}
              {scrollIndicator && (
                <div
                  className="absolute p-4 pointer-events-none z-50"
                  style={{
                    left: '50%',
                    top: '50%',
                    transform: 'translate(-50%, -50%)',
                  }}
                >
                  <div className="bg-blue-500/20 backdrop-blur-sm rounded-full p-2 shadow-lg">
                    {scrollIndicator.direction === 'up' && <ChevronUp className="w-5 h-5 text-blue-600 animate-bounce-up" />}
                    {scrollIndicator.direction === 'down' && <ChevronDown className="w-5 h-5 text-blue-600 animate-bounce-down" />}
                    {scrollIndicator.direction === 'left' && <ChevronLeft className="w-5 h-5 text-blue-600 animate-bounce-left" />}
                    {scrollIndicator.direction === 'right' && <ChevronRight className="w-5 h-5 text-blue-600 animate-bounce-right" />}
                  </div>
                </div>
              )}

              <BrowserFrame
                wsConnected={wsConnected}
                onFrameReceived={() => setHasReceivedFrame(true)}
                isRecording={isRecording}
                recordedEventCount={recordedEvents.length}
                suiteBaseUrl={suiteBaseUrl}
                canvasProps={{
                  wsConnected,
                  handleMouseEvent,
                  handleKeyEvent,
                  handleScrollEvent,
                  mode,
                  wsRef,
                  activeTab
                }}
              />

            </div>
            {/* height-56 ≈ 14 rem  — adjust as you like */}
            <div className="h-64 border-t bg-white overflow-hidden">
              <RunInsightsPanel />
            </div>
          </div>
        </div>

        {/* Save Test Dialog */}
        {saveDialogOpen && (
          <SaveTestModal
            isOpen={saveDialogOpen}
            onClose={() => setSaveDialogOpen(false)}
            onSave={handleSaveTestConfirm}
            initialName={test?.test?.name || `Test ${new Date().toISOString().split('T')[0]}`}
            initialDescription={test?.test?.description || ''}
            initialBusinessLogicDescription={test?.test?.business_logic_description || ''}
            // steps={localSteps}
            // testUrl={startUrl || ''}
            isGenerating={false}
            isFirstSave={!test?.test?.first_saved_at}
          />
        )}


        {/* AI Command Modal (triggered by Cmd+K) */}
        <AiCommandModal
          isOpen={aiModalOpen}
          onClose={() => setAiModalOpen(false)}
        />


        {/* Natural Language Compilation Modal */}
        {compilationModalOpen && currentCompilationStep && compilationResult && (
          <NaturalLanguageCompilationModal
            isOpen={compilationModalOpen}
            onClose={() => setCompilationModalOpen(false)}
            step={currentCompilationStep}
            compilationResult={compilationResult}
            onApprove={handleApproveCompilation}
            onRecompile={() => handleCompileNaturalLanguage(currentCompilationStep.payload.id)}
          />
        )}


        {/* Add Error Modal */}
        <ErrorModal />

        {/* Discard Changes Confirmation Modal */}
        {discardModalOpen && (
          <ConfirmationModal
            entityType="Changes"
            entityName="all unsaved changes"
            onClose={() => setDiscardModalOpen(false)}
            onSubmit={handleConfirmDiscard}
            actionButtonText="Discard"
            actionText="discard"
            variant="destructive"
          />
        )}

        {/* Convert AI Step Dialog */}
        <Dialog open={!!convertStepId} onOpenChange={(open) => !open && setConvertStepId(null)}>
          <DialogContent className="overflow-hidden max-w-xl">
            <DialogHeader>
              <DialogTitle>Convert to Regular Steps?</DialogTitle>
              <DialogDescription>
                This will replace the AI step with {localSteps.find(s => s.payload.id === convertStepId)?.payload.cachedSubsteps?.length || 0} individual steps:
              </DialogDescription>
            </DialogHeader>

            <ScrollArea className="h-[300px] pr-4">
              <div className="space-y-2">
                {localSteps.find(s => s.payload.id === convertStepId)?.payload.cachedSubsteps?.map((substep: any, idx: number) => (
                  <div key={idx} className="flex items-start gap-3 p-3 bg-muted rounded-lg">
                    <Badge variant="secondary" className="mt-0.5">{idx + 1}</Badge>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline gap-2">
                        <span className="font-medium text-sm">{substep.verb}</span>
                        <span className="text-muted-foreground text-sm truncate">
                          {substep.args?.targetDescription || substep.description || ''}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </ScrollArea>

            <Alert variant="destructive" className="mt-4">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                This action cannot be undone. The AI step will be permanently replaced with the individual steps shown above.
              </AlertDescription>
            </Alert>

            <DialogFooter className="mt-6">
              <Button variant="outline" onClick={() => setConvertStepId(null)}>
                Cancel
              </Button>
              <Button onClick={handleConfirmConvert}>
                Convert to Steps
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </BrowserContext.Provider>
  );
}
