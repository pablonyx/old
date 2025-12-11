import { useState, useCallback, useRef } from 'react';
import { compile } from '@/generated/compile';
import { v4 as uuid } from 'uuid';
import { validateAllSteps, getValidationMessage } from '../utils/validation';
import type { StepDraft } from '@/generated';
import { StepType } from '@/generated';
import type { Action } from '@/generated/commandTypes';
import { toast } from 'sonner';
import { fetchTest } from '@/features/tests/api';

const STEP_EXECUTION_DELAY = 0; // No delay between steps for immediate feedback

interface UseStepExecutionProps {
  wsRef: React.MutableRefObject<WebSocket | null>;
  awaitResult: (actionId: string) => Promise<any>;
  setStepStatus: (stepId: string, status: any) => void;
  addWsDebug: (message: string) => void;
  additionalSteps: StepDraft[];
  scenarioVariables?: Record<string, any>;
  onAiExecutionComplete?: (stepId: string, substeps: any[], metadata: any) => void;
  ensureInitialNavigation?: () => Promise<void>;
}

export function useStepExecution({
  wsRef,
  awaitResult,
  setStepStatus,
  addWsDebug,
  additionalSteps,
  scenarioVariables,
  onAiExecutionComplete,
  ensureInitialNavigation
}: UseStepExecutionProps) {
  const [executionState, setExecutionState] = useState<'idle' | 'running' | 'completed' | 'failed'>('idle');
  const [activeExecutions, setActiveExecutions] = useState<Map<string, AbortController>>(new Map());
  const stepStatusesRef = useRef<Record<string, any>>({});

  // Track currently executing step
  const currentExecutingStepRef = useRef<string | null>(null);

  // Track execution history to prevent duplicate runs
  const executionHistoryRef = useRef<Set<string>>(new Set());

  // Cache for step modules to avoid repeated fetches
  const stepModuleCacheRef = useRef<Map<string, any>>(new Map());

  // Update step status with tracking
  const updateStepStatus = useCallback((stepId: string, status: any) => {
    stepStatusesRef.current[stepId] = status;
    setStepStatus(stepId, status);
    addWsDebug(`📊 Step ${stepId} status → ${status}`);
  }, [setStepStatus, addWsDebug]);

  // Pause step execution
  const pauseStep = useCallback((stepId: string) => {
    const controller = activeExecutions.get(stepId);
    if (controller) {
      controller.abort();
      activeExecutions.delete(stepId);
      setActiveExecutions(new Map(activeExecutions));

      updateStepStatus(stepId, 'pending');
      addWsDebug(`⏸️ Step ${stepId} execution paused`);

      if (wsRef.current) {
        wsRef.current.send(
          JSON.stringify({
            type: 'pause',
            stepId: stepId,
            id: `pause-${Date.now()}`
          })
        );
      }
    }
  }, [activeExecutions, updateStepStatus, addWsDebug, wsRef]);

  // Run all steps
  const runAllSteps = useCallback(async (stepsToRun: StepDraft[]) => {

    if (!wsRef.current) {
      addWsDebug('❌ Cannot run steps: WebSocket not connected');
      return;
    }

    // Check if already executing
    if (executionState === 'running') {
      addWsDebug('⚠️ Already executing steps, ignoring duplicate run request');
      return;
    }

    // Detect if this is a single step run (for disabling smart wait)
    const isSingleStepRun = stepsToRun.length === 1;

    // Debug: Log initial steps before expansion
    addWsDebug(`🔍 Initial steps before expansion: ${stepsToRun.map(s => `${s.type}(${s.payload.id})`).join(', ')}`);
    const stepModuleCount = stepsToRun.filter(s => s.type === 'STEP_MODULE').length;
    const stepModuleCountEnum = stepsToRun.filter(s => s.type === StepType.StepModule).length;
    if (stepModuleCount > 0 || stepModuleCountEnum > 0) {
      addWsDebug(`📦 Found ${stepModuleCount} STEP_MODULE(s) by string, ${stepModuleCountEnum} by enum`);
      addWsDebug(`📦 StepType.StepModule value: "${StepType.StepModule}"`);

      // Debug each step's type
      stepsToRun.forEach((step, idx) => {
        addWsDebug(`  Step ${idx}: type="${step.type}" (type: ${typeof step.type}), equals 'STEP_MODULE': ${step.type === 'STEP_MODULE'}, equals StepType.StepModule: ${step.type === StepType.StepModule}`);
      });
    }

    // Expand step modules before validation
    const expandedSteps: StepDraft[] = [];
    for (const step of stepsToRun) {

      // Check both string and enum values for compatibility
      // Use type assertion to handle potential mismatch between generated types
      const stepTypeStr = step.type as string;
      const isStepModule = stepTypeStr === 'STEP_MODULE' || stepTypeStr === StepType.StepModule;

      if (isStepModule) {
        addWsDebug(`🔍 Found STEP_MODULE: id=${step.payload.id}, slug=${step.payload.moduleSlug}, title="${step.payload.title}"`);

        // Validate that the step module has a slug
        if (!step.payload.moduleSlug) {
          addWsDebug(`❌ STEP_MODULE missing moduleSlug: ${step.payload.id}`);

          window.dispatchEvent(new CustomEvent('studio:showError', {
            detail: {
              title: 'Incomplete Step Module',
              message: `Step module "${step.payload.title || 'Untitled'}" does not have a module selected. Please select a module before running.`,
              steps: [step.payload.id]
            }
          }));

          return;
        }

        try {
          addWsDebug(`📦 Expanding step module: ${step.payload.title || 'Untitled module'}`);

          let moduleData = stepModuleCacheRef.current.get(step.payload.moduleSlug);

          // Fetch from cache or API
          if (moduleData) {
            addWsDebug(`📋 Using cached module data for: ${step.payload.moduleSlug}`);
          } else {
            // Fetch the module test by slug
            const response = await fetchTest(step.payload.moduleSlug);
            if (!response?.steps || response.steps.length === 0) {
              throw new Error('Module test not found or has no steps');
            }

            // Cache the module data
            moduleData = response;
            stepModuleCacheRef.current.set(step.payload.moduleSlug, moduleData);
            addWsDebug(`📥 Fetched and cached module: ${step.payload.moduleSlug}`);
          }

          // Debug: log first step structure
          if (moduleData.steps.length > 0) {
            addWsDebug(`📝 Module step structure: ${JSON.stringify(moduleData.steps[0])}`);
          }

          // Get parameters for substitution
          const parameters = step.payload.parameters || {};
          addWsDebug(`🔧 Module parameters: ${JSON.stringify(parameters)}`);

          // Expand module steps with parameter substitution
          const moduleSteps = moduleData.steps.map((moduleStep: any, index: number) => {
            // Deep clone the step
            const clonedStep = JSON.parse(JSON.stringify(moduleStep));

            addWsDebug(`  📄 Processing module step ${index}: type="${clonedStep.type}", has payload: ${!!clonedStep.payload}`);

            // Convert string type to StepType enum
            let stepType: StepType;
            try {
              // The backend returns type as a string, we need to convert it to the enum
              // First check if it's already a valid StepType value
              if (Object.values(StepType).includes(clonedStep.type as StepType)) {
                stepType = clonedStep.type as StepType;
                addWsDebug(`    ✅ Step type "${clonedStep.type}" is already a valid enum value`);
              } else {
                // Try to find the enum key that matches the string value
                const enumKey = Object.keys(StepType).find(
                  key => StepType[key as keyof typeof StepType] === clonedStep.type
                );
                if (enumKey) {
                  stepType = StepType[enumKey as keyof typeof StepType];
                  addWsDebug(`    ✅ Converted step type "${clonedStep.type}" to enum value "${stepType}"`);
                } else {
                  throw new Error(`Invalid step type: ${clonedStep.type}`);
                }
              }
            } catch {
              addWsDebug(`❌ Unknown step type "${clonedStep.type}" in module - cannot expand`);
              throw new Error(`Unknown step type "${clonedStep.type}" in module`);
            }

            // Ensure payload exists and has the correct structure
            const payload = clonedStep.payload || {};

            // Generate unique ID for expanded step
            payload.id = `${step.payload.id}-module-${index}`;

            // Preserve order from module
            payload.order = payload.order ?? index;

            // Create the StepDraft with proper structure
            const stepDraft: StepDraft = {
              type: stepType,
              payload: payload,
              timestamp: new Date()
            };

            addWsDebug(`    ✅ Created StepDraft: type="${stepDraft.type}", id="${stepDraft.payload.id}"`);

            // Perform parameter substitution in relevant fields
            const substituteParams = (value: string): string => {
              if (typeof value !== 'string') return value;

              // Replace {{paramName}} with parameter values
              return value.replace(/\{\{(\w+)\}\}/g, (match, paramName) => {
                const replacement = parameters[paramName] || match;
                if (replacement !== match) {
                  addWsDebug(`    🔄 Substituted {{${paramName}}} with "${replacement}"`);
                }
                return replacement;
              });
            };

            // Substitute in common fields
            if (stepDraft.payload.url) {
              stepDraft.payload.url = substituteParams(stepDraft.payload.url);
            }
            if (stepDraft.payload.value) {
              stepDraft.payload.value = substituteParams(stepDraft.payload.value);
            }
            if (stepDraft.payload.code) {
              stepDraft.payload.code = substituteParams(stepDraft.payload.code);
            }
            if (stepDraft.payload.assertion) {
              stepDraft.payload.assertion = substituteParams(stepDraft.payload.assertion);
            }
            if (stepDraft.payload.pattern) {
              stepDraft.payload.pattern = substituteParams(stepDraft.payload.pattern);
            }
            if (stepDraft.payload.title) {
              stepDraft.payload.title = substituteParams(stepDraft.payload.title);
            }
            if (stepDraft.payload.targetDescription) {
              stepDraft.payload.targetDescription = substituteParams(stepDraft.payload.targetDescription);
            }

            return stepDraft;
          });

          expandedSteps.push(...moduleSteps);
          addWsDebug(`✅ Expanded module to ${moduleData.steps.length} steps with types: ${moduleSteps.map((s: StepDraft) => s.type).join(', ')}`);
        } catch (error: any) {
          addWsDebug(`❌ Failed to expand step module: ${error.message}`);

          window.dispatchEvent(new CustomEvent('studio:showError', {
            detail: {
              title: 'Failed to expand step module',
              message: `Could not load module steps: ${error.message}`,
              steps: [step.payload.id]
            }
          }));

          return;
        }
      } else {
        // Not a step module, add as-is
        expandedSteps.push(step);
        addWsDebug(`➕ Added non-module step: type=${step.type}, id=${step.payload.id}`);
      }
    }

    // Debug: Verify no STEP_MODULE types remain
    const remainingModules = expandedSteps.filter(s => s.type === 'STEP_MODULE');
    if (remainingModules.length > 0) {
      addWsDebug(`🚨 ERROR: ${remainingModules.length} STEP_MODULE(s) still present after expansion!`);
      remainingModules.forEach(m => {
        addWsDebug(`  - id: ${m.payload.id}, slug: ${m.payload.moduleSlug}, title: "${m.payload.title}"`);
      });
    }

    // Use expanded steps for the rest of the execution
    stepsToRun = expandedSteps;

    // Debug: log the step types after expansion
    addWsDebug(`📋 Steps after expansion: ${stepsToRun.map(s => `${s.type}(${s.payload.id})`).join(', ')}`);

    // Validate all steps for completeness
    const validation = validateAllSteps(stepsToRun);

    if (!validation.isValid) {
      addWsDebug(`❌ Cannot run test: ${validation.incompleteSteps.length} incomplete step(s)`);

      const message = getValidationMessage(validation);

      window.dispatchEvent(new CustomEvent('studio:showError', {
        detail: {
          title: 'Cannot Run Test - Incomplete Steps',
          message: message,
          steps: validation.incompleteSteps.map(s => s.stepId)
        }
      }));

      return;
    }

    // Check for uncompiled steps
    const uncompiledSteps = stepsToRun.filter(
      s => s.type === ('PENDING' as any) ||
        (s.payload.creationMode === 'natural' && !s.payload.isCompiled)
    );

    if (uncompiledSteps.length > 0) {
      addWsDebug(`❌ Cannot run test: ${uncompiledSteps.length} uncompiled step(s)`);

      window.dispatchEvent(new CustomEvent('studio:showError', {
        detail: {
          title: 'Uncompiled Steps',
          message: `Please compile all ${uncompiledSteps.length} step(s) before running the test.`,
          steps: uncompiledSteps.map(s => s.payload.id)
        }
      }));

      return;
    }

    if (stepsToRun.length === 0) {
      addWsDebug('ℹ️ No steps to run');
      return;
    }

    // Filter out redundant CLICK steps that immediately precede TYPE steps on the same element
    const filteredSteps: StepDraft[] = [];
    for (let i = 0; i < stepsToRun.length; i++) {
      const currentStep = stepsToRun[i];
      const nextStep = stepsToRun[i + 1];

      // Check if this is a CLICK followed by TYPE on the same element
      if (currentStep.type === StepType.Click &&
          nextStep?.type === StepType.Type &&
          currentStep.payload.targetDescription === nextStep.payload.targetDescription) {
        addWsDebug(`🔄 Skipping redundant CLICK before TYPE on same element: ${currentStep.payload.targetDescription}`);
        continue; // Skip this click
      }

      filteredSteps.push(currentStep);
    }

    // Update stepsToRun with filtered steps
    if (filteredSteps.length < stepsToRun.length) {
      addWsDebug(`📉 Filtered ${stepsToRun.length - filteredSteps.length} redundant CLICK steps`);
      stepsToRun = filteredSteps;
    }

    addWsDebug(`🚀 Starting execution of ${stepsToRun.length} steps`);

    // Clear execution history for new run
    executionHistoryRef.current.clear();

    // Send scenario variables if provided
    if (scenarioVariables && Object.keys(scenarioVariables).length > 0) {
      addWsDebug(`📊 Sending scenario variables to runner: ${Object.keys(scenarioVariables).join(', ')}`);
      addWsDebug(`📊 Scenario variable values: ${JSON.stringify(scenarioVariables, null, 2)}`);

      const scenarioMessage = {
        type: 'setScenarioVariables',
        id: `scenario-vars-${Date.now()}`,
        variables: scenarioVariables
      };

      wsRef.current.send(JSON.stringify(scenarioMessage));

      // Small delay to ensure variables are set before execution
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    // Small delay to ensure WebSocket is ready
    // await new Promise(resolve => setTimeout(resolve, 200));

    // Ensure initial navigation has completed before running steps
    // Skip navigation for single step runs - user likely wants to run on current page
    if (ensureInitialNavigation && !isSingleStepRun) {
      addWsDebug('🔄 Ensuring initial navigation is complete before running steps...');
      try {
        await ensureInitialNavigation();
        addWsDebug('✅ Initial navigation confirmed, proceeding with test execution');
      } catch (error) {
        addWsDebug(`❌ Failed to ensure initial navigation: ${error}`);
        setExecutionState('failed');
        return;
      }
    } else if (isSingleStepRun) {
      addWsDebug('⚡ Single step run - skipping initial navigation to run on current page');
    }

    setExecutionState('running');

    // Initialize all step statuses
    stepsToRun.forEach(s => {
      updateStepStatus(s.payload.id, 'pending');
    });

    let shouldContinue = true;

    try {
      for (let index = 0; index < stepsToRun.length; index++) {
        // await new Promise(resolve => setTimeout(resolve, 400));
        const step = stepsToRun[index];
        if (!shouldContinue) break;
        await new Promise(resolve => setTimeout(resolve, 400));

        const stepId = step.payload.id;

        // Check for duplicate execution
        if (executionHistoryRef.current.has(stepId)) {
          addWsDebug(`⚠️ Skipping already executed step ${stepId}`);
          continue;
        }

        // Execute the step once
        let stepSuccess = false;
        let lastError: any = null;

          executionHistoryRef.current.add(stepId);
          currentExecutingStepRef.current = stepId;

          const abortController = new AbortController();
          setActiveExecutions(prev => new Map(prev).set(stepId, abortController));

          updateStepStatus(stepId, 'running');

          // AI_NL steps send substeps via WebSocket from the runner
          // No need for SSE connection - the runner handles everything
          if (step.type === 'AI_NL') {
            const mode = step.payload.mode || 'ai';
            const cachedSubsteps = step.payload.cachedSubsteps || [];
            addWsDebug(`🤖 [AI_NL_FRONTEND] AI_NL step execution starting`);
            addWsDebug(`  - Step ID: ${stepId}`);
            addWsDebug(`  - Title: ${step.payload.title}`);
            addWsDebug(`  - Mode: ${mode}`);
            addWsDebug(`  - Cached substeps: ${cachedSubsteps.length}`);
            if (cachedSubsteps.length > 0) {
              addWsDebug(`  - Substeps: ${cachedSubsteps.map((s: any) => s.verb || 'UNKNOWN').join(', ')}`);
            }
            addWsDebug(`🤖 [AI_NL_FRONTEND] AI_NL step ${stepId} will be executed by runner`);
          }

          // Safety check - STEP_MODULE should never reach this point
          if ((step.type as string) === 'STEP_MODULE' || (step.type as string) === StepType.StepModule) {
            addWsDebug(`🚨 CRITICAL ERROR: STEP_MODULE reached execution phase!`);
            addWsDebug(`  - Step ID: ${step.payload.id}`);
            addWsDebug(`  - Module Slug: ${step.payload.moduleSlug}`);
            addWsDebug(`  - Title: ${step.payload.title}`);
            addWsDebug(`  - Full payload: ${JSON.stringify(step.payload)}`);
            throw new Error('Step module should have been expanded before execution');
          }

          addWsDebug(`🎯 Compiling step type: ${step.type}`);

          // Special debug logging for SCROLL steps
          if (step.type === 'SCROLL') {
            addWsDebug(`📜 SCROLL step payload:`);
            addWsDebug(`  - direction: ${step.payload.direction}`);
            addWsDebug(`  - scrollBy: ${step.payload.scrollBy}`);
            addWsDebug(`  - amount: ${step.payload.amount}`);
            addWsDebug(`  - behavior: ${step.payload.behavior}`);
            addWsDebug(`  - waitAfter: ${step.payload.waitAfter}`);
            addWsDebug(`  - targetDescription: ${step.payload.targetDescription || '(page)'}`);
          }

          // Extract only the fields that are part of the Action interface
          // The payload contains additional fields like id, order, etc. that aren't part of the Action types
          const actionPayload = { ...step.payload };

          // Remove fields that are not part of the Action interface
          // These are internal fields used by the studio but not needed for compilation
          const fieldsToRemove = [
            'id',
            'order',
            'creationMode',
            'isCompiled'
            // Note: We used to remove 'playwright' here, but some steps store targetDescription
            // in playwright.locator, so we need to extract it first
          ];

          // For steps that might have targetDescription in playwright.locator, extract it first
          if (actionPayload.playwright?.locator && !actionPayload.targetDescription) {
            actionPayload.targetDescription = actionPayload.playwright.locator;
          }

          fieldsToRemove.forEach(field => {
            delete actionPayload[field];
          });

          // Now we can safely remove playwright after extracting what we need
          delete actionPayload.playwright;

          // Ensure type field is included (it's part of the Action interface)
          const action = {
            type: step.type,
            ...actionPayload
          } as Action;

          // Debug: Log what we're passing to compile for SCROLL steps
          if (step.type === 'SCROLL') {
            addWsDebug(`📜 Action object being passed to compile:`);
            addWsDebug(`  ${JSON.stringify(action, null, 2)}`);
          }

          // Debug: Log what we're passing to compile for COOKIE steps
          if (step.type === 'COOKIE') {
            addWsDebug(`🍪 COOKIE step payload before compile:`);
            addWsDebug(`  - Original payload: ${JSON.stringify(step.payload, null, 2)}`);
            addWsDebug(`  - Action object for compile: ${JSON.stringify(action, null, 2)}`);
          }

          const lowLevelCmds = compile(action);

          // Debug logging for TYPE steps
          if (step.type === StepType.Type) {
            const typeAction = action as any; // Type assertion since Action union doesn't have common properties
            addWsDebug(`📝 TYPE step - action.targetDescription: "${typeAction.targetDescription}", compiled selector: "${lowLevelCmds[0]?.selector}"`);
          }

          // Debug log compiled SCROLL commands
          if (step.type === 'SCROLL' && lowLevelCmds.length > 0) {
            addWsDebug(`📜 Compiled SCROLL command:`);
            addWsDebug(`  ${JSON.stringify(lowLevelCmds[0], null, 2)}`);
          }

          // Debug log compiled COOKIE commands
          if (step.type === 'COOKIE' && lowLevelCmds.length > 0) {
            addWsDebug(`🍪 Compiled COOKIE command:`);
            addWsDebug(`  ${JSON.stringify(lowLevelCmds[0], null, 2)}`);
          }

          addWsDebug(`\n🔷 ===== STEP ${stepId} (${step.type}) =====`);
          addWsDebug(`  Title: ${step.payload.title || 'Untitled'}`);
          addWsDebug(`  Commands: ${lowLevelCmds.length}`);

          try {
            for (let cmdIndex = 0; cmdIndex < lowLevelCmds.length; cmdIndex++) {
              const cmd = lowLevelCmds[cmdIndex];
              // Removed unnecessary 500ms delay
              if (abortController.signal.aborted) {
                throw new Error('Execution paused');
              }

              // Extract the verb from the compiled command
              const { type: cmdType, ...cmdArgs } = cmd;

              // Map compiled command types to Runner v2 verbs
              const verbMap: Record<string, string> = {
                'goto': 'GOTO',
                'click': 'CLICK',
                'type': 'TYPE',
                'scroll': 'SCROLL',
                'wait': 'WAIT',
                'wait_for_url': 'WAIT_FOR_URL',
                'element_check': 'ELEMENT_CHECK',
                'page_check': 'PAGE_CHECK',
                'js_assert': 'JS_ASSERT',
                'ai_assert': 'AI_ASSERTION',
                'file_upload': 'FILE_UPLOAD',
                'select': 'SELECT',
                'hover': 'HOVER',
                'copy': 'COPY',
                'paste': 'PASTE',
                'copyToClipboard': 'COPY_TO_CLIPBOARD',
                'store': 'STORE',
                'reload': 'RELOAD',
                'browser_back': 'BROWSER_BACK',
                'browser_forward': 'BROWSER_FORWARD',
                'email_create_inbox': 'EMAIL_CREATE_INBOX',
                'wait_for_email': 'WAIT_FOR_EMAIL',
                'email_extract': 'EMAIL_EXTRACT',
                'ai_nl': 'AI_NL',
                'cookie': 'COOKIE'
              };

              const verb = verbMap[cmdType] || cmdType.toUpperCase();

              // For AI_NL steps, use the original step ID as the action ID
              // This ensures substeps sent by the runner match the step ID in the UI
              const actionId = verb === 'AI_NL' ? stepId : uuid();

              if (verb === 'AI_NL') {
                addWsDebug(`🤖 AI_NL step using original stepId as actionId: ${actionId}`);
              }

              // Transform compiled args to runner v2 format
              // The compile function maps targetDescription to selector for some commands,
              // but runner-v2 expects targetDescription, not selector
              const transformedArgs = { ...cmdArgs };

              // For commands that use selectors, map selector back to targetDescription
              if (verb === 'TYPE' || verb === 'CLICK' || verb === 'ELEMENT_CHECK' ||
                  verb === 'HOVER' || verb === 'SCROLL' || verb === 'SELECT' ||
                  verb === 'COPY' || verb === 'PASTE' || verb === 'FILE_UPLOAD') {
                if (cmdArgs.selector && !cmdArgs.targetDescription) {
                  transformedArgs.targetDescription = cmdArgs.selector;
                  // Keep selector as well for backward compatibility
                }
              }

              // Transform to Runner v2 format
              const v2Command = {
                type: 'execute',
                payload: {
                  id: actionId,
                  verb,
                  args: {
                    ...transformedArgs,
                    stepId,
                    ...(isSingleStepRun && { skipSmartWait: true })
                  }
                }
              };

              // Final debug log for TYPE commands
              if (verb === 'TYPE') {
                addWsDebug(`📝 TYPE command debug - targetDescription: "${v2Command.payload.args.targetDescription}", selector: "${v2Command.payload.args.selector}", text: "${v2Command.payload.args.text}"`);
              }

              const commandJson = JSON.stringify(v2Command);

              addWsDebug(`  📤 [${cmdIndex + 1}/${lowLevelCmds.length}] Sending ${v2Command.payload.verb} (${actionId})${isSingleStepRun ? ' [skipSmartWait]' : ''}`);

              // Extra debug for COOKIE commands
              if (v2Command.payload.verb === 'COOKIE') {
                addWsDebug(`  🍪 Full COOKIE command being sent:`);
                addWsDebug(`    ${commandJson}`);
              }

              // Check WebSocket state before sending
              if (wsRef.current.readyState !== WebSocket.OPEN) {
                throw new Error('WebSocket disconnected during execution');
              }

              wsRef.current.send(commandJson);

              const waitStart = Date.now();
              const MAX_WAIT_TIME = 50000;
              let waitLogged = false;

              const waitInterval = setInterval(() => {
                const elapsed = Math.floor((Date.now() - waitStart) / 1000);
                if (elapsed % 5 === 0) {
                  if (!waitLogged) {
                    addWsDebug(`  ⏱️ Waiting for ${v2Command.payload.verb} response (${actionId})...`);
                    waitLogged = true;
                  }
                  addWsDebug(`    Still waiting... (${elapsed}s elapsed)`);
                }
              }, 1000);

              try {
                const res = await Promise.race([
                  awaitResult(actionId).catch(err => {
                    // Handle duplicate execution attempt gracefully
                    if (err.message.includes('Duplicate execution attempted')) {
                      addWsDebug(`  ⚠️ Duplicate execution prevented for ${v2Command.payload.verb} (${actionId})`);
                      // Return a fake "passed" response to continue execution
                      return { actionId, status: 'passed' as const };
                    }
                    throw err;
                  }),
                  new Promise<any>((_, reject) =>
                    setTimeout(() => {
                      addWsDebug(`  ⏰ Timeout reached for ${v2Command.payload.verb} (${actionId})`);
                      reject(new Error(`Timeout waiting for ${v2Command.payload.verb} response after ${MAX_WAIT_TIME / 1000}s`));
                    }, MAX_WAIT_TIME)
                  ),
                  new Promise<any>((_, reject) => {
                    abortController.signal.addEventListener('abort', () => {
                      reject(new Error('Execution paused'));
                    });
                  })
                ]);

                clearInterval(waitInterval);
                addWsDebug(`  📥 [${cmdIndex + 1}/${lowLevelCmds.length}] Response: ${v2Command.payload.verb} → ${res.status}`);

                // For successful AI_NL executions, extract substeps and notify
                if (verb === 'AI_NL' && res.status === 'passed' && res.store?.substeps) {
                  addWsDebug(`🤖 [AI_NL_FRONTEND] AI_NL execution completed`);
                  addWsDebug(`  - Substeps returned: ${res.store.substeps.length}`);
                  addWsDebug(`  - Mode: ${step.payload.mode || 'ai'}`);
                  addWsDebug(`  - Had cached substeps: ${(step.payload.cachedSubsteps || []).length}`);

                  if (res.store.substeps.length > 0) {
                    addWsDebug(`  - Substep verbs: ${res.store.substeps.map((s: any) => s.verb || 'UNKNOWN').join(', ')}`);
                  }

                  if (onAiExecutionComplete) {
                    const metadata = {
                      cost: res.store.total_cost,
                      duration: res.store.duration_ms,
                      objective: step.payload.objective,
                      baseUrl: res.store.base_url
                    };
                    onAiExecutionComplete(stepId, res.store.substeps, metadata);
                  }
                }

                if (res.status !== 'passed') {
                  throw new Error(res.error || 'Step failed');
                }
              } catch (err) {
                clearInterval(waitInterval);
                throw err;
              }
            }

            // For AI_NL steps in 'ai' mode, keep them as 'running' to show real-time substeps
            // The status will be updated when substeps finish arriving
            if (step.type === StepType.AiNl && step.payload.mode !== 'compiled') {
              // Don't update status here - keep it as 'running' for real-time substep display
              addWsDebug(`🤖 Step ${stepId} (AI_NL) execution complete - keeping as 'running' for substep display\n`);
            } else {
              updateStepStatus(stepId, 'passed');
              addWsDebug(`✅ Step ${stepId} completed successfully\n`);
            }
            stepSuccess = true;

          } catch (err: any) {
            lastError = err;

            if (err.message === 'Execution paused') {
              addWsDebug(`⏸️ Step ${stepId} was paused`);
              updateStepStatus(stepId, 'pending');
              shouldContinue = false;
            } else {
              // Step failed
              addWsDebug(`❌ Step ${stepId} failed: ${err.message}\n`);
              updateStepStatus(stepId, 'failed');

              toast.error(`Step failed`, {
                description: step.payload.title || 'Untitled step',
                duration: 5000
              });

              // Stop execution on failure
              shouldContinue = false;
              stepSuccess = false;
            }

          } finally {
            currentExecutingStepRef.current = null;
            setActiveExecutions(prev => {
              const next = new Map(prev);
              next.delete(stepId);
              return next;
            });
          }

          // If step failed, optionally continue or stop
          if (!stepSuccess && lastError && lastError.message !== 'Execution paused') {
            // Continue to next step instead of stopping entire execution
            addWsDebug(`⚠️ Continuing to next step despite failure`);
          }

        // Add delay between steps (but not after the last step)
        if (shouldContinue && index < stepsToRun.length - 1 && STEP_EXECUTION_DELAY > 0) {
          addWsDebug(`⏳ Waiting ${STEP_EXECUTION_DELAY / 1000}s before next step...`);
          await new Promise(resolve => setTimeout(resolve, STEP_EXECUTION_DELAY));
        }
      }

      if (shouldContinue) {
        addWsDebug(`🎉 Test execution completed!`);

        // Send SESSION_END to properly close the test session
        // try {
          // addWsDebug(`📤 Sending SESSION_END to signal test completion`);

          // const sessionEndCommand = {
          //   type: 'execute',
          //   payload: {
          //     id: `session-end-${Date.now()}`,
          //     verb: 'SESSION_END',
          //     args: {}
          //   }
          // };

          // wsRef.current.send(JSON.stringify(sessionEndCommand));

          // Wait briefly for SESSION_END to be processed
          // await new Promise(resolve => setTimeout(resolve, 1000));

          // addWsDebug(`✅ SESSION_END sent successfully`);
        // } catch (error) {
        //   addWsDebug(`⚠️ Failed to send SESSION_END: ${error}`);
        // }

        // Check if any steps failed
        const failedSteps = stepsToRun.filter(s =>
          stepStatusesRef.current[s.payload.id] === 'failed'
        );

        if (failedSteps.length > 0) {
          setExecutionState('failed');
          toast.warning(`Test completed with ${failedSteps.length} failed step(s)`, {
            duration: 5000
          });
        } else {
          setExecutionState('completed');
          // toast.success('All steps completed successfully!', {
          //   duration: 3000
          // });
        }
      } else {
        setExecutionState('idle');
      }

    } catch (err: any) {
      console.error('Step execution error:', err);
      addWsDebug(`💥 Execution failed: ${err.message}`);

      // Mark the current step as failed
      if (currentExecutingStepRef.current) {
        updateStepStatus(currentExecutingStepRef.current, 'failed');
      }

      setExecutionState('failed');

    } finally {
      // Don't reset state here, it's set above based on outcome
      // Clean up any remaining executions
      activeExecutions.forEach((controller, stepId) => {
        controller.abort();
        updateStepStatus(stepId, 'pending');
      });
      setActiveExecutions(new Map());
      currentExecutingStepRef.current = null;
      addWsDebug('🏁 Execution completed\n');
    }
  }, [wsRef, awaitResult, updateStepStatus, addWsDebug, executionState, activeExecutions, scenarioVariables, onAiExecutionComplete]);

  // Run all steps including additional steps
  const runAllStepsWithAdditional = useCallback(async (localSteps: StepDraft[]) => {
    await runAllSteps([...additionalSteps, ...localSteps]);
  }, [runAllSteps, additionalSteps]);

  // Stop all execution
  const stopAllExecution = useCallback(() => {
    addWsDebug('🛑 Stopping all execution...');

    // Use setActiveExecutions with a function to get current value
    setActiveExecutions(current => {
      // Abort all active executions
      current.forEach((controller, stepId) => {
        controller.abort();
        updateStepStatus(stepId, 'pending');
        addWsDebug(`  ⏸️ Aborted step ${stepId}`);
      });

      // Return empty map
      return new Map();
    });

    // Reset execution state
    setExecutionState('idle');

    // Clear current executing step
    currentExecutingStepRef.current = null;

    addWsDebug('✅ All execution stopped');
  }, [updateStepStatus, addWsDebug]);

  // Run a single step
  const runStep = useCallback(async (stepId: string, localSteps: StepDraft[]) => {
    addWsDebug(`🎬 Running single step: ${stepId}`);

    const stepsToRun = localSteps.filter(s => s.payload.id === stepId);

    if (stepsToRun.length === 0) {
      addWsDebug(`❌ Step ${stepId} not found in local steps`);
      return;
    }

    const step = stepsToRun[0];
    addWsDebug(`📍 Found step: type=${step.type}, title="${step.payload.title}"`);

    if (step.type === 'STEP_MODULE') {
      addWsDebug(`🔍 Running a STEP_MODULE - will be expanded in runAllSteps`);
      addWsDebug(`  - Module slug: ${step.payload.moduleSlug}`);
      addWsDebug(`  - Parameters: ${JSON.stringify(step.payload.parameters || {})}`);
    }

    await runAllSteps(stepsToRun);
  }, [runAllSteps, addWsDebug]);

  return {
    executionState,
    setExecutionState,
    pauseStep,
    stopAllExecution,
    runAllSteps: runAllStepsWithAdditional,
    runDependencySteps: runAllSteps,
    runStep
  };
}
