'use client';

import { useState, useEffect } from 'react';
import {
  Play,
  Pause,
  Trash2,
  Eye,
  GripVertical,
  CheckCircle2,
  XCircle,
  Clock,
  Navigation,
  MousePointer,
  Type,
  CheckCircle,
  Code,
  MessageSquare,
  Zap,
  RefreshCw,
  AlertCircle,
  Info,
  Upload,
  Edit2,
  Save,
  X,
  Package,
  ExternalLink,
  ChevronDownSquare,
  Copy,
  ClipboardPaste,
  ClipboardCopy,
  ChevronDown,
  Timer,
  Cookie,
} from 'lucide-react';
// import { BasicLoader } from '@/shared/ui/loader';
import { Card } from '@shared/ui/card';
import { Button } from '@shared/ui/button';
import { Badge } from '@shared/ui/badge';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@shared/ui/tooltip';
import { Textarea } from '@shared/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/ui/select';
import { Checkbox } from '@shared/ui/checkbox';
import { StepEditor } from './StepEditor';
import { StepDraft, StepType } from '@/generated';
import type { StepStatus } from '../../context/RunSession';
import { useGenerateTitle } from '@/features/ai/hooks';
import { getDefaultTitle } from '@/features/studio/utils/migrate';
import { getStepDisplayTitle, isDefaultTitle } from '@/features/studio/utils/stepTitle';
import { useCompileStep } from '../../hooks/useCompileStep';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@shared/ui/dialog';


// Add cn utility function
const cn = (...classes: (string | boolean | undefined)[]) => {
  return classes.filter(Boolean).join(' ');
};

interface StepCardProps {
  step: StepDraft;
  index: number;
  status?: StepStatus;
  update: (patch: Record<string, any>) => void;
  onDelete: () => void;
  onRun?: () => void;
  onPause?: () => void;
  onHighlight?: (selector: string) => void;
  dragHandleProps?: any;
  isRecording?: boolean;
  isLocatingElement?: boolean;
  isDefaultCollapsed?: boolean;
  hasRealtimeSubsteps?: boolean;
  onCompileAiNl?: () => void;
}

// Custom Scroll icon component
const ScrollIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 5v14" />
    <path d="m19 12-7 7-7-7" />
  </svg>
);

const stepTypeConfig = {
  NAVIGATE: { label: 'Navigate', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: Navigation },
  CLICK: { label: 'Click', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: MousePointer },
  TYPE: { label: 'Type', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: Type },
  ELEMENT_CHECK: { label: 'Check Element', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: CheckCircle },
  AI_ASSERTION: { label: 'AI Assert', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: Code },
  JS_ASSERT: { label: 'JS Assert', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: Code },
  WAIT_FOR_URL: { label: 'Wait for URL', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: Clock },
  WAIT: { label: 'Wait', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: Timer },
  FILE_UPLOAD: { label: 'Upload Files', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: Upload },
  PENDING: { label: 'Natural Language', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: MessageSquare },
  AI_NL: { label: 'AI Natural Language', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: Zap },
  STEP_MODULE: { label: 'Step Module', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: Package },
  SCROLL: { label: 'Scroll', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: ScrollIcon },
  PAGE_CHECK: { label: 'Check Page', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: CheckCircle },
  SELECT: { label: 'Select', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: ChevronDownSquare },
  FLEXIBLE_SELECT: { label: 'Flexible Select', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: ChevronDown },
  HOVER: { label: 'Hover', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: MousePointer },
  COPY: { label: 'Copy', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: Copy },
  PASTE: { label: 'Paste', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: ClipboardPaste },
  COPY_TO_CLIPBOARD: { label: 'Copy to Clipboard', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: ClipboardCopy },
  STORE: { label: 'Store', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: ClipboardCopy },
  RELOAD: { label: 'Reload', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: RefreshCw },
  COOKIE: { label: 'Cookie', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: Cookie },
  EMAIL_CREATE_INBOX: {
    label: 'Create Email Inbox', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: () => (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="4" width="20" height="16" rx="2"></rect>
        <path d="m22 7-10 5L2 7"></path>
        <line x1="12" y1="12" x2="12" y2="16"></line>
        <line x1="10" y1="14" x2="14" y2="14"></line>
      </svg>
    )
  },
  WAIT_FOR_EMAIL: {
    label: 'Wait for Email', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: () => (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="4" width="20" height="16" rx="2"></rect>
        <path d="m22 7-10 5L2 7"></path>
        <path d="M12 16v-4"></path>
        <circle cx="12" cy="16" r="1"></circle>
      </svg>
    )
  },
  EMAIL_EXTRACT: {
    label: 'Extract from Email', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: () => (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="4" width="20" height="16" rx="2"></rect>
        <path d="m22 7-10 5L2 7"></path>
        <circle cx="18" cy="16" r="3"></circle>
        <line x1="21" y1="19" x2="19.65" y2="17.65"></line>
      </svg>
    )
  },
  BROWSER_BACK: {
    label: 'Go Back', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: () => (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="15 18 9 12 15 6"></polyline>
      </svg>
    )
  },
  BROWSER_FORWARD: {
    label: 'Go Forward', color: 'text-neutral-600 bg-neutral-100 border-neutral-200', icon: () => (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="9 18 15 12 9 6"></polyline>
      </svg>
    )
  },
};

const statusConfig = {
  pending: {
    icon: Clock,
    color: 'text-gray-500',
    bgColor: 'bg-gray-50/50',
    borderColor: 'border-gray-200/50',
    label: 'Pending'
  },
  running: {
    icon: null,
    color: 'text-blue-600',
    bgColor: 'bg-blue-50/50',
    borderColor: 'border-blue-200/50',
    label: 'Running'
  },
  passed: {
    icon: CheckCircle2,
    color: 'text-emerald-600',
    bgColor: 'bg-emerald-50/50',
    borderColor: 'border-emerald-200/50',
    label: 'Passed'
  },
  failed: {
    icon: XCircle,
    color: 'text-red-600',
    bgColor: 'bg-red-50/50',
    borderColor: 'border-red-200/50',
    label: 'Failed'
  }
};

export function StepCard({
  step,
  status,
  update,
  onDelete,
  onRun,
  onPause,
  onHighlight,
  dragHandleProps,
  isRecording = false,
  isLocatingElement = false,
  hasRealtimeSubsteps = false,
  onCompileAiNl
}: StepCardProps) {
  // State for different modes
  const [isOpen, setIsOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [pendingTitle, setPendingTitle] = useState(step.payload.title || step.payload.description || '');
  const [isCompiling, setIsCompiling] = useState(false);
  const { isCompiling: isCompilingStep } = useCompileStep();
  const [showDisableConfirm, setShowDisableConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Validate the step


  // Sync pendingTitle when step title changes
  useEffect(() => {
    setPendingTitle(step.payload.title || step.payload.description || '');
  }, [step.payload.title, step.payload.description]);



  const generateTitle = useGenerateTitle();

  // Check if this is a new step without a title
  const isNewStep = !step.payload.title && !step.payload.description && step.payload.creationMode !== 'natural';

  // Check if this is an uncompiled natural language step
  const isUncompiledNatural =
    step.type === ('PENDING' as any) ||
    (step.payload.creationMode === 'natural' && !step.payload.isCompiled);

  // Auto-open new steps
  useEffect(() => {
    if (isNewStep || isUncompiledNatural) {
      // setIsOpen(true);
    }
  }, [isNewStep, isUncompiledNatural]);

  // Generate title for steps created directly without one
  useEffect(() => {
    if (step.payload.creationMode === 'direct' && !step.payload.title && !step.payload.description && step.type !== ('PENDING' as any)) {
      // Try to use default title generation first
      const defaultTitle = getDefaultTitle(step.type, step.payload);
      if (defaultTitle && defaultTitle !== `${step.type} action`) {
        update({ title: defaultTitle, description: defaultTitle });
      } else {
        // Fall back to AI generation
        generateTitle.mutate(
          { type: step.type, payload: step.payload },
          {
            onSuccess: (data) => {
              update({ title: data.title, description: data.title });
            }
          }
        );
      }
    }
  }, [step.payload, step.payload.creationMode, step.payload.title, step.payload.description, step.type, update, generateTitle]);

  // Auto-generate better titles when configuration changes
  useEffect(() => {
    // Skip if user has customized the title
    if (!isDefaultTitle(step.payload.title) && step.payload.title) {
      return;
    }

    // Skip natural language steps - they have their own compilation process
    if (step.type === ('PENDING' as any) || step.payload.creationMode === 'natural') {
      return;
    }

    // Check if step has meaningful configuration
    const hasMeaningfulConfig =
      (step.type === 'CLICK' && step.payload.targetDescription) ||
      (step.type === 'TYPE' && step.payload.targetDescription && step.payload.value) ||
      (step.type === 'NAVIGATE' && step.payload.url && step.payload.url !== 'https://example.com') ||
      (step.type === 'ELEMENT_CHECK' && step.payload.targetDescription) ||
      (step.type === 'FILE_UPLOAD' && step.payload.targetDescription && step.payload.files?.length > 0) ||
      (step.type === 'JS_ASSERT' && step.payload.code) ||
      (step.type === 'AI_ASSERTION' && step.payload.assertion) ||
      (step.type === 'WAIT_FOR_URL' && step.payload.pattern);

    if (!hasMeaningfulConfig) return;

    // Debounce the API call
    const timeout = setTimeout(() => {
      // Double-check title is still default before making API call
      if (isDefaultTitle(step.payload.title)) {
        generateTitle.mutate(
          { type: step.type, payload: step.payload },
          {
            onSuccess: (data) => {
              // Only update if title is still default
              if (isDefaultTitle(step.payload.title)) {
                update({ title: data.title });
              }
            },
            onError: (error) => {
              console.error('Failed to generate title:', error);
            }
          }
        );
      }
    }, 1500); // Wait 1.5 seconds after last change

    return () => clearTimeout(timeout);
  }, [
    step.type,
    step.payload,
    update,
    generateTitle
  ]);

  // Auto-generate titles for collapsed steps when a new step is added
  useEffect(() => {
    const handleNewStepAdded = (e: Event) => {
      const customEvent = e as CustomEvent;
      const newStepId = customEvent.detail?.stepId;

      // If this is the newly added step, open it
      if (newStepId && newStepId === step.payload.id) {
        setIsOpen(true);
        return;
      }

      // Only process if this step is collapsed and has a default title
      if (isOpen || !isDefaultTitle(step.payload.title)) {
        return;
      }

      // Skip natural language steps
      // if (step.type === ('PENDING' as any) || step.payload.creationMode === 'natural') {
      //   return;
      // }

      // Check if step has meaningful configuration
      const hasMeaningfulConfig = true;
      // (step.type === 'CLICK' && step.payload.targetDescription) ||
      // (step.type === 'TYPE' && step.payload.targetDescription && step.payload.value) ||
      // (step.type === 'NAVIGATE' && step.payload.url && step.payload.url !== 'https://example.com') ||
      // (step.type === 'ELEMENT_CHECK' && step.payload.targetDescription) ||
      // (step.type === 'FILE_UPLOAD' && step.payload.targetDescription && step.payload.files?.length > 0) ||
      // (step.type === 'JS_ASSERT' && step.payload.code) ||
      // (step.type === 'AI_ASSERTION' && step.payload.assertion) ||
      // (step.type === 'WAIT_FOR_URL' && step.payload.pattern);

      if (!hasMeaningfulConfig) return;

      // Add a small random delay to stagger API calls when multiple steps need titles
      const randomDelay = Math.random() * 1000 + 500; // 500ms to 1500ms

      const timeout = setTimeout(() => {
        if (isDefaultTitle(step.payload.title) && !isOpen) {
          generateTitle.mutate(
            { type: step.type, payload: step.payload },
            {
              onSuccess: (data) => {
                if (isDefaultTitle(step.payload.title)) {
                  update({ title: data.title });
                }
              },
              onError: (error) => {
                console.error('Failed to generate title for collapsed step:', error);
              }
            }
          );
        }
      }, randomDelay);

      return () => clearTimeout(timeout);
    };

    // Listen for the studio:newStepAdded event
    window.addEventListener('studio:newStepAdded', handleNewStepAdded as EventListener);

    return () => {
      window.removeEventListener('studio:newStepAdded', handleNewStepAdded as EventListener);
    };
  }, [isOpen, step.type, step.payload, generateTitle, update]);

  // Listen for compilation result
  useEffect(() => {
    const handleCompilationResult = (e: CustomEvent) => {
      const { stepId } = e.detail || {};
      if (stepId === step.payload.id) {
        setIsCompiling(false);
      }
    };

    window.addEventListener('studio:compilationResult', handleCompilationResult as unknown as EventListener);
    return () => {
      window.removeEventListener('studio:compilationResult', handleCompilationResult as unknown as EventListener);
    };
  }, [step.payload.id]);

  // Listen for the studio:closeStep event
  useEffect(() => {
    const handleCloseSteps = (e: CustomEvent) => {
      const { closeAll, exceptStepId } = e.detail || {};
      if (closeAll) {
        // Don't close if this step is the exception
        if (exceptStepId && exceptStepId === step.payload.id) {
          return;
        }
        setIsOpen(false);
      }
    };

    window.addEventListener('studio:closeStep', handleCloseSteps as unknown as EventListener);
    return () => {
      window.removeEventListener('studio:closeStep', handleCloseSteps as unknown as EventListener);
    };
  }, [step.payload.id]);




  // Auto-open when step is running- turned off for now
  // useEffect(() => {
  //   if (status === 'running') {
  //     setIsOpen(true);
  //   }
  // }, [status]);

  const handleCompileNaturalLanguage = () => {
    if (!pendingTitle.trim()) return;

    // Ensure title is saved before compiling
    update({ title: pendingTitle, description: pendingTitle });

    setIsCompiling(true);
    const event = new CustomEvent('studio:compileNaturalLanguage', {
      detail: {
        stepId: step.payload.id,
        description: pendingTitle // Keep as description for backward compatibility
      }
    });
    window.dispatchEvent(event);
  };

  const handleSaveTitle = () => {
    update({ title: pendingTitle, description: pendingTitle });
    setIsEditingTitle(false);
  };

  const handleCompileAiNl = () => {
    // Compilation is handled by parent component through onCompileAiNl
    toast.info('Please use the compile button in the Studio toolbar');
  };


  const handleRemoveCompilation = () => {
    // Reset to dynamic mode
    update({ mode: 'ai', cachedSubsteps: null });
    toast.info('Compilation disabled', {
      description: 'AI will regenerate steps on each run'
    });
  };

  const handleDelete = () => {
    setShowDeleteConfirm(true);
  };

  const handleConfirmDelete = async () => {
    setIsDeleting(true);
    setShowDeleteConfirm(false);
    await new Promise(resolve => setTimeout(resolve, 200));
    onDelete();
  };

  const handleToggleOpen = () => {
    setIsOpen(!isOpen);
  };

  const handleTypeChange = (newType: string) => {
    const currentPayload = step.payload;

    // Create a new payload preserving compatible fields
    const basePayload = {
      schema: currentPayload.schema || '1.0.0',
      id: currentPayload.id,
      title: currentPayload.title || currentPayload.description || '',
      description: currentPayload.title || currentPayload.description || '', // Keep for backward compatibility
      creationMode: currentPayload.creationMode || 'direct',
    };

    let newPayload;
    switch (newType) {
      case 'NAVIGATE':
        newPayload = {
          ...basePayload,
          url: currentPayload.url || 'https://example.com'
        };
        break;

      case 'CLICK':
        newPayload = {
          ...basePayload,
          targetType: currentPayload.targetType || 'description',
          targetDescription: currentPayload.targetDescription || '',
          x: currentPayload.x,
          y: currentPayload.y,
          pressEnter: currentPayload.pressEnter || false,
          playwright: currentPayload.playwright || { command: '', locator: '', options: {} }
        };
        break;

      case 'TYPE':
        newPayload = {
          ...basePayload,
          targetDescription: currentPayload.targetDescription || '',
          value: currentPayload.value || currentPayload.text || '',
          playwright: currentPayload.playwright || { command: '', locator: '', options: {} }
        };
        break;

      case 'ELEMENT_CHECK':
        newPayload = {
          ...basePayload,
          targetDescription: currentPayload.targetDescription || '',
          assertionType: currentPayload.assertionType || 'EXISTS',
          expectedValue: currentPayload.expectedValue || '',
          playwright: currentPayload.playwright || { command: '', locator: '', options: {} }
        };
        break;

      case 'JS_ASSERT':
        newPayload = {
          ...basePayload,
          code: currentPayload.code || ''
        };
        break;

      case 'AI_ASSERTION':
        newPayload = {
          ...basePayload,
          assertion: currentPayload.assertion || ''
        };
        break;

      case 'AI_NL':
        newPayload = {
          ...basePayload,
          objective: currentPayload.objective || '',
          maxAttempts: currentPayload.maxAttempts || 5,
          timeout: currentPayload.timeout || 30000,
          costLimit: currentPayload.costLimit || 0.10,
          includeVisualContext: currentPayload.includeVisualContext !== false,
          lockSuccessPath: currentPayload.lockSuccessPath || false
        };
        break;

      case 'WAIT_FOR_URL':
        newPayload = {
          ...basePayload,
          pattern: currentPayload.pattern || ''
        };
        break;

      case 'FILE_UPLOAD':
        newPayload = {
          ...basePayload,
          targetDescription: currentPayload.targetDescription || '',
          files: currentPayload.files || [],
          waitForProcessing: currentPayload.waitForProcessing || false,
        };
        break;

      case 'SCROLL':
        newPayload = {
          ...basePayload,
          targetDescription: currentPayload.targetDescription || '',
          direction: currentPayload.direction || 'down',
          scrollBy: currentPayload.scrollBy || 'viewport',
          amount: currentPayload.amount || '300',
          behavior: currentPayload.behavior || 'instant',
          waitAfter: currentPayload.waitAfter || '100',
          selectorMode: currentPayload.selectorMode || 'direct',
          cache: currentPayload.cache || '',
        };
        break;

      case 'HOVER':
        newPayload = {
          ...basePayload,
          targetDescription: currentPayload.targetDescription || '',
          duration: currentPayload.duration || '0',
          offsetX: currentPayload.offsetX || '0',
          offsetY: currentPayload.offsetY || '0',
          position: currentPayload.position || 'center',
          selectorMode: currentPayload.selectorMode || 'direct',
          cache: currentPayload.cache || '',
        };
        break;

      case 'SELECT':
        newPayload = {
          ...basePayload,
          targetDescription: currentPayload.targetDescription || '',
          selectionMethod: currentPayload.selectionMethod || 'value',
          optionValue: currentPayload.optionValue || '',
          optionText: currentPayload.optionText || '',
          optionIndex: currentPayload.optionIndex || 0,
          waitForChange: currentPayload.waitForChange !== false,
          selectorMode: currentPayload.selectorMode || 'direct',
          cache: currentPayload.cache || '',
        };
        break;

      case 'PAGE_CHECK':
        newPayload = {
          ...basePayload,
          value: currentPayload.value || '',
          caseSensitive: currentPayload.caseSensitive || false,
        };
        break;

      case 'STEP_MODULE':
        newPayload = {
          ...basePayload,
          moduleSlug: currentPayload.moduleSlug || '',
          parameters: currentPayload.parameters || {},
        };
        break;

      case 'COPY':
        newPayload = {
          ...basePayload,
          targetDescription: currentPayload.targetDescription || '',
          copyMethod: currentPayload.copyMethod || 'element',
          storeAs: currentPayload.storeAs || '',
        };
        break;

      case 'PASTE':
        newPayload = {
          ...basePayload,
          targetDescription: currentPayload.targetDescription || '',
          pasteMethod: currentPayload.pasteMethod || 'keyboard',
          clearFirst: currentPayload.clearFirst || false,
          fromVariable: currentPayload.fromVariable || '',
        };
        break;

      case 'COPY_TO_CLIPBOARD':
        newPayload = {
          ...basePayload,
          text: currentPayload.text || '',
          fromVariable: currentPayload.fromVariable || '',
          template: currentPayload.template || '',
        };
        break;

      case 'EMAIL_CREATE_INBOX':
        newPayload = {
          ...basePayload,
          inboxName: currentPayload.inboxName || '',
          storeAs: currentPayload.storeAs || '',
        };
        break;

      case 'WAIT_FOR_EMAIL':
        newPayload = {
          ...basePayload,
          inbox: currentPayload.inbox || '',
          timeout: currentPayload.timeout || '60',
          from: currentPayload.from || '',
          subject: currentPayload.subject || '',
          storeAs: currentPayload.storeAs || '',
        };
        break;

      case 'EMAIL_EXTRACT':
        newPayload = {
          ...basePayload,
          emailVariable: currentPayload.emailVariable || '',
          extractType: currentPayload.extractType || 'code',
          pattern: currentPayload.pattern || '',
          linkText: currentPayload.linkText || '',
          storeAs: currentPayload.storeAs || '',
        };
        break;

      case 'WAIT':
        newPayload = {
          ...basePayload,
          waitMode: currentPayload.waitMode || 'fixed',
          fixedDuration: currentPayload.fixedDuration || 1000,
          maxTimeout: currentPayload.maxTimeout || 30000,
          condition: currentPayload.condition || '',
          // Text mode fields
          targetText: currentPayload.targetText || '',
          caseSensitive: currentPayload.caseSensitive !== undefined ? currentPayload.caseSensitive : false,
          partialMatch: currentPayload.partialMatch !== undefined ? currentPayload.partialMatch : true,
        };
        break;

      case 'COOKIE':
        newPayload = {
          ...basePayload,
          action: currentPayload.action || 'set',
          name: currentPayload.name || '',
          value: currentPayload.value || '',
          domain: currentPayload.domain || '',
          path: currentPayload.path || '/',
          secure: currentPayload.secure || false,
          httpOnly: currentPayload.httpOnly || false,
          sameSite: currentPayload.sameSite || 'Lax',
          storeVariable: currentPayload.storeVariable || '',
        };
        break;

      default:
        newPayload = basePayload;
    }

    // Create the new step with the updated type and payload
    const newStep = {
      ...step,
      type: newType as any,
      payload: newPayload,
    };

    // Dispatch custom event to notify Studio component to replace the entire step
    const event = new CustomEvent('studio:changeStepType', {
      detail: { stepId: step.payload.id, newStep }
    });
    window.dispatchEvent(event);

    setIsOpen(true);
  };

  const typeConfig = stepTypeConfig[step.type as keyof typeof stepTypeConfig] || {
    label: 'Configure Step',
    color: 'text-gray-600 bg-gray-50 border-gray-200',
    icon: Code
  };

  let currentStatus = status && statusConfig[status];

  // Override status for recording steps
  if (isRecording) {
    // Check if step has recordingStatus property
    const recordingStatus = (step as any).recordingStatus;
    if (recordingStatus === 'streaming') {
      currentStatus = {
        icon: null,
        color: 'text-red-600',
        bgColor: 'bg-red-50/30',
        borderColor: 'border-red-200/50',
        label: 'Recording...'
      };
    } else if (recordingStatus === 'confirming') {
      currentStatus = {
        icon: Clock,
        color: 'text-orange-600',
        bgColor: 'bg-orange-50/30',
        borderColor: 'border-orange-200/50',
        label: 'Confirming...'
      };
    }
  }

  // Special handling for STEP_MODULE type
  if (step.type === 'STEP_MODULE') {
    const moduleSlug = step.payload.moduleSlug;
    const parameters = step.payload.parameters || {};

    return (
      <TooltipProvider>
        <Card
          className={cn(
            "border transition-all duration-200 mb-2 relative",
            isDeleting && "opacity-0 scale-95",
            currentStatus?.borderColor || "border-purple-200",
            status === 'running' && "shadow-md ring-1 ring-purple-200",
            status === 'failed' && "ring-1 ring-red-200"
          )}
        >
          {/* Header */}
          <div
            className={cn(
              "p-3 flex items-center gap-3 transition-colors duration-150 relative z-10",
              currentStatus?.bgColor || "bg-purple-50"
            )}
          >
            {/* Drag handle */}
            <div
              {...dragHandleProps}
              className="flex-shrink-0 cursor-grab active:cursor-grabbing hover:text-gray-600 transition-colors"
            >
              <GripVertical size={14} className="text-gray-400" />
            </div>

            {/* Step icon */}
            <div className={cn(
              "flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-medium transition-all relative",
              typeConfig.color,
              // Status ring styles
              status === 'running' && "ring-2 ring-blue-400/50 ring-offset-1 animate-pulse",
              status === 'passed' && "ring-2 ring-emerald-500/50 ring-offset-1",
              status === 'failed' && "ring-2 ring-red-500/50 ring-offset-1",
              (step as any).recordingStatus === 'streaming' && "ring-2 ring-red-400 ring-offset-1 animate-pulse"
            )}>
              <Package className="h-3.5 w-3.5" />
            </div>

            {/* Step info */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-purple-600 flex-shrink-0" />
                <span className="text-sm font-medium text-gray-700 truncate block flex-1">
                  {getStepDisplayTitle(step.type, step.payload)}
                </span>
              </div>
              {moduleSlug && (
                <div className="text-xs text-gray-500 mt-0.5">
                  Module: {moduleSlug}
                </div>
              )}
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-1 flex-shrink-0">
              {/* Edit module button */}
              {moduleSlug && (
                <Tooltip>
                  <TooltipTrigger>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 hover:bg-purple-100 hover:text-purple-700"
                      onClick={(e) => {
                        e.stopPropagation();
                        // Navigate to the module test
                        window.open(`/tests/${moduleSlug}`, '_blank');
                      }}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Edit module test
                  </TooltipContent>
                </Tooltip>
              )}

              {onRun && (
                <Tooltip>
                  <TooltipTrigger>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 hover:bg-gray-100 hover:text-gray-700"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (status === 'running' && onPause) {
                          onPause();
                        } else {
                          onRun();
                        }
                      }}
                      disabled={status === 'running' && !onPause}
                    >
                      {status === 'running' ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {status === 'running' ? 'Pause execution' : 'Run this step'}
                  </TooltipContent>
                </Tooltip>
              )}

              <Tooltip>
                <TooltipTrigger>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 hover:bg-red-50 hover:text-red-600"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete();
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  Delete step
                </TooltipContent>
              </Tooltip>
            </div>
          </div>

          {/* Parameters preview (if any) */}
          {Object.keys(parameters).length > 0 && (
            <div className="px-3 pb-3 pt-1">
              <div className="text-xs text-gray-600 mb-1">Parameters:</div>
              <div className="flex flex-wrap gap-1">
                {Object.entries(parameters).map(([key, value]) => (
                  <Badge key={key} variant="secondary" className="text-xs">
                    {key}: {String(value)}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </Card>
      </TooltipProvider>
    );
  }

  // Render uncompiled natural language step
  if (isUncompiledNatural) {
    return (
      <TooltipProvider>
        <Card className={cn(
          "border-2 border-dashed transition-all duration-200 mb-2",
          isCompiling && "border-blue-300 bg-blue-50 shadow-sm",
          isDeleting && "opacity-0 scale-95"
        )}>
          <div className="p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <div
                  {...dragHandleProps}
                  className="flex-shrink-0 cursor-grab active:cursor-grabbing hover:text-gray-600 transition-colors"
                >
                  <GripVertical size={14} className="text-gray-400" />
                </div>
                <span className="font-medium text-gray-900">New Step</span>
              </div>

              <div className="flex items-center gap-2">
                <Tooltip>
                  <TooltipTrigger>
                    <Button
                      variant="default"
                      size="sm"
                      onClick={handleCompileNaturalLanguage}
                      disabled={!pendingTitle.trim() || isCompiling}
                      className={cn(
                        "bg-neutral-700 hover:bg-neutral-800 text-white font-medium",
                        "shadow-sm hover:shadow-md transition-all",
                        isCompiling && "cursor-not-allowed opacity-75"
                      )}
                    >
                      {isCompiling ? (
                        <span className="block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <Zap className="h-4 w-4" />
                      )}
                      {isCompiling ? 'Compiling...' : 'Compile'}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Convert natural language to executable test step
                  </TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 hover:bg-red-50 hover:text-red-600"
                      onClick={handleDelete}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    Delete step
                  </TooltipContent>
                </Tooltip>
              </div>
            </div>

            <Textarea
              placeholder="What should this step do?"
              value={pendingTitle}
              onChange={(e) => {
                setPendingTitle(e.target.value);
                // Also update the step's title immediately
                update({ title: e.target.value, description: e.target.value });
              }}
              className="w-full min-h-[80px] resize-none"
              autoFocus
            />

            {step.payload.compilationError && (
              <div className="mt-3 p-2 bg-red-50 border border-red-200 rounded-md">
                <div className="flex items-start gap-2 text-xs text-red-600">
                  <AlertCircle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
                  <span>{step.payload.compilationError}</span>
                </div>
              </div>
            )}

            <div className="mt-3 flex items-center gap-1 text-xs text-gray-600">
              <Info className="h-3 w-3" />
              <span>Describe what you want to test in plain language</span>
            </div>
          </div>
        </Card>
      </TooltipProvider>
    );
  }

  // Render compiled step with title
  return (
    <TooltipProvider>
      <Card
        className={cn(
          "border transition-all duration-200 mb-2 relative",
          isDeleting && "opacity-0 scale-95",
          currentStatus?.borderColor || "border-gray-200",
          status === 'running' && "shadow-md ring-1 ring-blue-200",
          status === 'failed' && "ring-1 ring-red-200",
          isRecording && "animate-slideIn opacity-90 border-red-300 bg-red-50/20"
        )}
      >
        {/* Header */}
        <div
          className={cn(
            "p-3 flex items-center gap-3 cursor-pointer transition-colors duration-150 relative z-10",
            // "hover:bg-gray-50/50",
            currentStatus?.bgColor || "bg-white"
          )}
          onClick={handleToggleOpen}
        >
          {/* Drag handle */}

          <div
            {...dragHandleProps}
            className="flex-shrink-0 cursor-grab active:cursor-grabbing hover:text-gray-600 transition-colors"
          >
            <GripVertical size={14} className="text-gray-400" />
          </div>

          {/* Step icon */}
          <div className={cn(
            "flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-medium transition-all relative",
            typeConfig.color,
            // Status ring styles
            status === 'running' && "ring-2 ring-blue-400/50 ring-offset-1 animate-pulse",
            status === 'passed' && "ring-2 ring-emerald-500/50 ring-offset-1",
            status === 'failed' && "ring-2 ring-red-500/50 ring-offset-1"
          )}>
            <typeConfig.icon size={12} />
          </div>

          {/* Step info */}
          <div className="flex-1 min-w-0">
            {isEditingTitle ? (
              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <input
                  type="text"
                  value={pendingTitle}
                  onChange={(e) => setPendingTitle(e.target.value)}
                  className="flex-1 px-2 py-1 text-sm border rounded focus:outline-none focus:ring-1 focus:ring-blue-500"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      handleSaveTitle();
                    } else if (e.key === 'Escape') {
                      setPendingTitle(step.payload.title || step.payload.description || '');
                      setIsEditingTitle(false);
                    }
                  }}
                />
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-6 w-6"
                  onClick={handleSaveTitle}
                >
                  <Save className="h-3 w-3" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-6 w-6"
                  onClick={() => {
                    setPendingTitle(step.payload.title || step.payload.description || '');
                    setIsEditingTitle(false);
                  }}
                >
                  <X className="h-3 w-3" />
                </Button>
              </div>
            ) : (
              <div
                className="flex items-center gap-2 group/title hover:bg-gray-50 rounded px-1.5 py-0.5 -mx-1.5 cursor-text transition-colors"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsEditingTitle(true);
                  setPendingTitle(step.payload.title || step.payload.description || '');
                }}
              >
                <span className="text-sm font-medium text-gray-700 truncate block flex-1">
                  {generateTitle.isPending ? 'Generating title...' : getStepDisplayTitle(step.type, step.payload)}
                </span>
                <Edit2 className="h-3 w-3 text-gray-400 opacity-0 group-hover/title:opacity-100 transition-opacity flex-shrink-0" />
              </div>
            )}
          </div>

          {/* AI_NL Status Badge */}
          {step.type === StepType.AiNl && (
            <Badge
              variant="outline"
              className={cn(
                "text-xs font-medium",
                !step.payload.cachedSubsteps?.length && !hasRealtimeSubsteps && "border-gray-300 text-gray-600",
                hasRealtimeSubsteps && !step.payload.cachedSubsteps?.length && "border-amber-400 text-amber-700",
                step.payload.cachedSubsteps?.length && step.payload.mode === 'compiled' && "border-green-500 text-green-700",
                step.payload.cachedSubsteps?.length && step.payload.mode !== 'compiled' && "border-blue-500 text-blue-700"
              )}
            >
              {!step.payload.cachedSubsteps?.length && !hasRealtimeSubsteps ? "Not run" : undefined}
              {hasRealtimeSubsteps && !step.payload.cachedSubsteps?.length ? `${step.payload.realtimeSubsteps?.length || 0} to save` : undefined}
              {step.payload.cachedSubsteps?.length && step.payload.mode === 'compiled' ? `${step.payload.cachedSubsteps.length} compiled` : undefined}
              {step.payload.cachedSubsteps?.length && step.payload.mode !== 'compiled' ? `${step.payload.cachedSubsteps.length} saved` : undefined}
            </Badge>
          )}

          {/* Action buttons */}
          <div className="flex items-center gap-1 flex-shrink-0">
            {/* AI_NL specific actions */}
            {step.type === StepType.AiNl && (
              <>
                {hasRealtimeSubsteps && !step.payload.cachedSubsteps?.length && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => {
                          if (onCompileAiNl) {
                            onCompileAiNl();
                          }
                        }}
                      >
                        <Save className="h-3.5 w-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Compile steps</TooltipContent>
                  </Tooltip>
                )}
                {step.payload.cachedSubsteps?.length > 0 && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => {
                          window.dispatchEvent(new CustomEvent('studio:convertAiStep', {
                            detail: { stepId: step.payload.id }
                          }));
                        }}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Convert to regular steps</TooltipContent>
                  </Tooltip>
                )}
              </>
            )}
            {onRun && (
              <Tooltip>
                <TooltipTrigger>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 hover:bg-gray-100 hover:text-gray-700"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (status === 'running' && onPause) {
                        onPause();
                      } else {

                        onRun();
                      }
                    }}
                    disabled={status === 'running' && !onPause}
                  >
                    {status === 'running' ? (
                      <Pause className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {status === 'running' ? 'Pause execution' : 'Run this step'}
                </TooltipContent>
              </Tooltip>
            )}

            <Tooltip>
              <TooltipTrigger>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 hover:bg-red-50 hover:text-red-600"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDelete();
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Delete step
              </TooltipContent>
            </Tooltip>

            <div className="h-7 w-7 flex items-center justify-center text-gray-400">
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 transition-transform duration-200",
                  isOpen && "rotate-180"
                )}
              />
            </div>
          </div>
        </div>

        {/* Editor section with smooth transition */}
        <div
          className={cn(
            "overflow-scroll transition-all duration-300 ease-in-out",
            isOpen ? "max-h-[800px] opacity-100" : "max-h-0 opacity-0"
          )}
        >
          <div className="border-t border-gray-100">
            {/* Action bar - cleaner design with better visual hierarchy */}
            <div className="px-4 py-3 bg-gradient-to-r from-gray-50 to-gray-50/50 border-b border-gray-100">
              <div className="flex items-center justify-between gap-3">
                {/* Primary actions group */}
                <div className="flex items-center gap-3">
                  {/* Step type selector with integrated change functionality */}
                  <Select value={step.type} onValueChange={handleTypeChange}>
                    <SelectTrigger
                      className={cn(
                        "h-auto px-3 py-1.5 text-xs font-medium border transition-all duration-150",
                        "hover:shadow-sm active:scale-95 w-auto",
                        typeConfig.color
                      )}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <SelectValue>
                        <div className="flex items-center gap-2">
                          <typeConfig.icon size={12} />
                          {typeConfig.label}
                        </div>
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(stepTypeConfig).map(([type, config]) => (
                        <SelectItem key={type} value={type} className="text-xs">
                          <div className="flex items-center gap-2">
                            <config.icon size={12} className="text-gray-500" />
                            {config.label}
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {/* Divider */}
                  <div className="h-4 w-px bg-gray-200" />

                  {/* Secondary actions */}
                  <div className="flex items-center gap-2">
                    {/* Use Cached Steps toggle for AI_NL steps */}
                    {step.type === StepType.AiNl && ((step.payload.cachedSubsteps && step.payload.cachedSubsteps.length > 0) || hasRealtimeSubsteps) && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <div className="flex items-center gap-1.5">
                            <Checkbox
                              id={`cached-${step.payload.id}`}
                              checked={step.payload.mode === 'compiled'}
                              onCheckedChange={(checked) => {
                                if (checked) {
                                  // Enable cached steps
                                  if (onCompileAiNl) {
                                    onCompileAiNl();
                                  } else {
                                    handleCompileAiNl();
                                  }
                                } else {
                                  // Show confirmation for disable
                                  setShowDisableConfirm(true);
                                }
                              }}
                              disabled={isCompilingStep}
                              className="h-4 w-4"
                              onClick={(e) => e.stopPropagation()}
                            />
                            <label
                              htmlFor={`cached-${step.payload.id}`}
                              className="text-xs text-gray-600 cursor-pointer select-none"
                              onClick={(e) => e.stopPropagation()}
                            >
                              Use compiled
                            </label>
                            {isCompilingStep && (
                              <span className="block w-3 h-3 border-2 border-gray-400 border-t-transparent rounded-full animate-spin ml-1" />
                            )}
                          </div>
                        </TooltipTrigger>
                        <TooltipContent>
                          {step.payload.mode === 'compiled'
                            ? 'Using compiled steps for faster execution'
                            : 'Compile steps for deterministic runs'
                          }
                        </TooltipContent>
                      </Tooltip>
                    )}

                    {/* Recompile button for AI steps */}
                    {step.type !== ('PENDING' as any) && !step.payload.isRecompiling && step.payload.creationMode === 'natural' && (
                      <Tooltip>
                        <TooltipTrigger>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs hover:bg-white/60"
                            onClick={(e) => {
                              e.stopPropagation();
                              const description = step.payload.title || step.payload.description || '';
                              if (!description.trim()) {
                                window.dispatchEvent(new CustomEvent('studio:showError', {
                                  detail: {
                                    title: 'Cannot Recompile',
                                    message: 'Please add a title or description to recompile this step'
                                  }
                                }));
                                return;
                              }

                              // Dispatch recompile event
                              const event = new CustomEvent('studio:recompileStep', {
                                detail: {
                                  stepId: step.payload.id,
                                  description: description,
                                  originalType: step.type,
                                  originalPayload: step.payload
                                }
                              });
                              window.dispatchEvent(event);
                            }}
                          >
                            <RefreshCw className="h-3 w-3 mr-1" />
                            Recompile
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          Recompile step from title using AI
                        </TooltipContent>
                      </Tooltip>
                    )}

                    {/* Highlight button */}
                    {onHighlight && step.payload.playwright?.locator && (
                      <Tooltip>
                        <TooltipTrigger>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs hover:bg-white/60"
                            onClick={(e) => {
                              e.stopPropagation();
                              onHighlight(step.payload.playwright.locator);
                            }}
                          >
                            <Eye className="h-3 w-3 mr-1" />
                            Highlight
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          Highlight element on page
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                </div>

                {/* Status badges */}
                <div className="flex items-center gap-2">
                  {/* Show recompiling status */}
                  {step.payload.isRecompiling && (
                    <Badge variant="secondary" className="text-xs h-5">
                      <span className="block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                      Recompiling...
                    </Badge>
                  )}

                  {/* AI Generated badge */}
                  {step.payload.creationMode === 'natural' && (
                    <Badge variant="outline" className="text-xs h-5 bg-blue-50/50 border-blue-200 text-blue-700">
                      <Zap className="h-3 w-3 mr-1" />
                      AI Generated
                    </Badge>
                  )}
                </div>
              </div>
            </div>

            {/* Step configuration */}
            <StepEditor step={step} update={update} isLocatingElement={isLocatingElement} hasRealtimeSubsteps={hasRealtimeSubsteps} />

            {/* AI Substeps removed - now rendered in StepsSidebar as separate cards */}
          </div>
        </div>
      </Card>

      <Dialog open={showDisableConfirm} onOpenChange={setShowDisableConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disable Cached Steps?</DialogTitle>
            <DialogDescription>
              Are you sure you want to disable cached steps? This will revert to dynamic AI generation on each run.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDisableConfirm(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                handleRemoveCompilation();
                setShowDisableConfirm(false);
              }}
            >
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Step</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this step? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex justify-end gap-2 sm:justify-end">
            <Button variant="outline" onClick={() => setShowDeleteConfirm(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmDelete}
              className="bg-red-600 hover:bg-red-700"
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </TooltipProvider>
  );
}
