'use client';

import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { BasicLoader } from '@/shared/ui/loader';
import { Checkbox } from '@/shared/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';
import { Textarea } from '@/shared/ui/textarea';
import {
  Shield,
  Layers,
  ArrowUp,
  ArrowDown,
  FileCode,
  ChevronDown,
  Info
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  useTests,
  useBaseUrls,
  useUpdateTestMetadata,
} from '../hooks';
import { useOrgFiles } from '@/features/files/hooks/useOrgFiles';
import { useScenarioTables } from '@/features/scenario-tables/hooks';
import type { TestListItem, TestCaseUpdate } from '@/generated';
import { ExecutionMode } from '@/generated';
import {
  InlineUrlSelector,
  type TestType,
  SingleSelect,
  CheckboxList,
  FileChips,
  FileSelectorModal
} from './form-components';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/shared/ui/collapsible';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/shared/ui/tooltip';

export interface TestModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'create' | 'edit';
  test?: TestListItem;
  onSubmit?: (
    name: string,
    url: string,
    description: string,
    authModuleId?: number,
    baseUrlId?: number,
    fileIds?: string[],
    isAuthModule?: boolean,
    dependencyIds?: number[],
    businessLogicDescription?: string,
    isDevBranchTest?: boolean,
    expectedRedirectUrl?: string,
    suiteId?: number,
    generateWithAI?: boolean,
    isStepModule?: boolean,
    isSetupModule?: boolean,
    isTeardownModule?: boolean,
    loginStartUrl?: string,
    executionMode?: ExecutionMode,
  ) => void;
  defaultSuiteId?: number;
  hideBaseUrlSelector?: boolean;
}

interface TestTypeCard {
  type: TestType;
  icon: React.ReactNode;
  title: string;
  description: string;
  disabled?: boolean;
  showDescription?: boolean;
}

const testTypeCards: TestTypeCard[] = [

  {
    type: 'auth',
    icon: <Shield />,
    title: 'Auth Module',
    description: 'Handles login/authentication flow that other tests can use to start from a logged-in state',
  },
  {
    type: 'step',
    icon: <Layers />,
    title: 'Step Module',
    description: 'Reusable set of steps that can be included in other tests to avoid duplication',
  },
  {
    type: 'regular',
    icon: <FileCode />,
    title: 'Regular Test',
    description: 'Standard test that can run independently or as part of a suite',
  },
  {
    type: 'setup',
    icon: <ArrowUp />,
    title: 'Setup',
    description: 'Runs before other tests to prepare the environment (e.g., create test data)',
  },
  {
    type: 'teardown',
    icon: <ArrowDown />,
    title: 'Teardown',
    description: 'Runs after other tests to clean up (e.g., delete test data, reset state)',
  },
];

export function TestModal({
  isOpen,
  onClose,
  mode,
  test,
  onSubmit,
  defaultSuiteId,
  hideBaseUrlSelector = false,
}: TestModalProps) {
  // Core state
  const [testType, setTestType] = useState<TestType>('regular');
  const [name, setName] = useState('');
  const [testDescription, setTestDescription] = useState('');
  const [businessLogicDescription, setBusinessLogicDescription] = useState('');
  const [error, setError] = useState('');
  const [selectedBaseUrl, setSelectedBaseUrl] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('steps');

  // Advanced options state
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isDevBranchTest, setIsDevBranchTest] = useState(false);
  const [generateWithAI, setGenerateWithAI] = useState(false);

  // Configuration state
  const [startFromLoggedInState, setStartFromLoggedInState] = useState(false);
  const [authModuleId, setAuthModuleId] = useState<number | null>(null);
  const [loginStartUrl, setLoginStartUrl] = useState<string>('');
  const [postLoginUrl, setPostLoginUrl] = useState<string>('');
  const [includeFiles, setIncludeFiles] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<any[]>([]);
  const [runOtherTests, setRunOtherTests] = useState(false);
  const [dependencies, setDependencies] = useState<number[]>([]);
  const [runVariousScenarios, setRunVariousScenarios] = useState(false);
  const [scenarioTableId, setScenarioTableId] = useState<number | null>(null);

  // State for file selector modal
  const [showFileSelector, setShowFileSelector] = useState(false);

  // Hooks
  const { data: baseUrls = [] } = useBaseUrls();
  const { data: allTests = [] } = useTests();
  const { data: orgFiles = [] } = useOrgFiles();
  const { data: scenarioTables = [] } = useScenarioTables();
  const updateTestMutation = useUpdateTestMetadata();

  // Prepare options for selectors
  const authModuleOptions = React.useMemo(() =>
    allTests
      .filter(test => test.is_auth_module && (!defaultSuiteId || test.suite?.id === defaultSuiteId))
      .map(test => ({
        value: test.id.toString(),
        label: test.name,
      })),
    [allTests, defaultSuiteId]
  );

  const dependencyOptions = React.useMemo(() =>
    allTests
      .filter(test => !authModuleId || Number(test.id) !== authModuleId)
      .map(test => ({
        value: test.id.toString(),
        label: test.name,
        description: test.description || undefined,
      })),
    [allTests, authModuleId]
  );

  const scenarioTableOptions = React.useMemo(() =>
    scenarioTables.map(table => ({
      value: table.id.toString(),
      label: table.name,
      description: table.description || `${table.scenario_count || 0} scenarios`,
    })),
    [scenarioTables]
  );

  // Initialize form for edit mode
  useEffect(() => {
    if (mode === 'edit' && test) {
      setName(test.name);
      setTestDescription(test.description || '');
      setBusinessLogicDescription(test.business_logic_description || '');
      setIsDevBranchTest(test.is_dev_branch_test || false);

      // Set test type
      if (test.is_auth_module) setTestType('auth');
      else if (test.is_step_module) setTestType('step');
      else if (test.is_setup_module) setTestType('setup');
      else if (test.is_teardown_module) setTestType('teardown');
      else setTestType('regular');

      // Set execution mode
      if (test.execution_mode) {
        setExecutionMode(test.execution_mode);
      }

      // Set auth related fields
      // Note: auth_module_id might need to be loaded separately
      // For now, we'll skip this in edit mode initialization

      if (test.is_auth_module) {
        setLoginStartUrl(test.login_start_url || '');
        setPostLoginUrl(test.expected_redirect_url || '');
      }

      // Set dependencies
      if (test.dependency_ids && test.dependency_ids.length > 0) {
        setRunOtherTests(true);
        setDependencies(test.dependency_ids);
      }

      // Set files
      if (test.files && test.files.length > 0) {
        setIncludeFiles(true);
        setSelectedFiles(test.files);
      }
    }
  }, [mode, test]);

  // Reset form when closed
  useEffect(() => {
    if (!isOpen && mode === 'create') {
      setTestType('regular');
      setName('');
      setTestDescription('');
      setBusinessLogicDescription('');
      setError('');
      setSelectedBaseUrl('');
      setExecutionMode('steps');
      setShowAdvanced(false);
      // Reset other fields...
    }
  }, [isOpen, mode]);

  const handleTestTypeChange = (newType: TestType) => {
    setTestType(newType);

    // Reset incompatible options
    if (newType === 'auth') {
      setStartFromLoggedInState(false);
      setAuthModuleId(null);
      setIncludeFiles(false);
      setSelectedFiles([]);
      setRunOtherTests(false);
      setDependencies([]);
      setRunVariousScenarios(false);
      setScenarioTableId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    if (!name.trim()) {
      setError('Name is required');
      setIsLoading(false);
      return;
    }

    if (executionMode === 'natural_language' && !businessLogicDescription.trim()) {
      setError('Test description is required for natural language tests');
      setIsLoading(false);
      return;
    }

    try {
      if (mode === 'create') {
        // Create mode logic
        if (onSubmit) {
          onSubmit(
            name.trim(),
            selectedBaseUrl, // Will be processed in parent
            testDescription.trim(),
            authModuleId || undefined,
            undefined, // baseUrlId will be handled by parent
            selectedFiles.map(f => f.id),
            testType === 'auth',
            dependencies,
            businessLogicDescription.trim() || undefined,
            isDevBranchTest,
            testType === 'auth' ? postLoginUrl.trim() || undefined : undefined,
            defaultSuiteId,
            generateWithAI,
            testType === 'step',
            testType === 'setup',
            testType === 'teardown',
            testType === 'auth' ? loginStartUrl.trim() || undefined : undefined,
            executionMode,
          );
        }
      } else {
        // Edit mode logic
        if (!test) {
          setError('No test data available for editing');
          setIsLoading(false);
          return;
        }

        const fileIds = selectedFiles.map(file =>
          typeof file === 'string' ? file : file.id
        );

        const updatePayload: TestCaseUpdate = {
          name: name.trim(),
          description: testDescription.trim() || undefined,
          business_logic_description: businessLogicDescription.trim() || undefined,
          is_auth_module: testType === 'auth',
          is_step_module: testType === 'step',
          is_setup_module: testType === 'setup',
          is_teardown_module: testType === 'teardown',
          auth_module_id: authModuleId || undefined,
          dependency_ids: dependencies,
          file_ids: fileIds,
          expected_redirect_url: testType === 'auth' ? postLoginUrl.trim() || undefined : undefined,
          execution_mode: executionMode,
          // Note: login_start_url may need to be added to TestCaseUpdate type if needed
        };

        await updateTestMutation.mutateAsync({
          testId: Number(test.id),
          body: updatePayload
        });
      }

      onClose();
    } catch (err) {
      console.error('Error saving test:', err);
      setError('Failed to save test');
    } finally {
      setIsLoading(false);
    }
  };

  const title = mode === 'create' ? 'Create New Test' : 'Edit Test';
  const submitLabel = mode === 'create' ? 'Create Test' : 'Save Changes';

  // Show/hide certain sections based on test type
  const showAuthConfig = testType === 'auth';
  const showDependencies = testType === 'regular' || testType === 'step';
  const showScenarios = testType === 'regular';
  const showFiles = testType === 'regular' || testType === 'step';

  return (
    <>
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-hidden flex flex-col p-0" onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader className="sticky top-0 bg-white z-10 px-6 py-4 border-b">
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>

          <TooltipProvider delayDuration={700} skipDelayDuration={0}>
            <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto flex-1 px-6 pt-4 pb-6">
              {/* Test Type Selection */}
              <section className="space-y-2">
                <h3 className="text-sm font-medium text-gray-700">Test Type</h3>
                <div className="inline-flex p-1 bg-gray-100 rounded-lg">
                  {testTypeCards.map((card, index) => (
                    <Tooltip key={card.type} defaultOpen={false}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => handleTestTypeChange(card.type)}
                          disabled={card.disabled}
                          className={cn(
                            "relative inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-all",
                            "focus:outline-none focus:z-10",
                            testType === card.type
                              ? "bg-white text-gray-900 shadow-sm"
                              : "text-gray-500 hover:text-gray-700",
                            card.disabled && "opacity-50 cursor-not-allowed",
                            index === 0 && "rounded-l-md",
                            index === testTypeCards.length - 1 && "rounded-r-md"
                          )}
                        >
                          <span className={cn(
                            "[&>svg]:w-3.5 [&>svg]:h-3.5",
                            testType === card.type ? "text-gray-700" : "text-gray-400"
                          )}>
                            {card.icon}
                          </span>
                          <span>{card.title}</span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent
                        side="bottom"
                        align="center"
                        sideOffset={5}
                        collisionPadding={20}
                        avoidCollisions={true}
                        collisionBoundary={null}
                      >
                        <p className="max-w-xs">{card.description}</p>
                      </TooltipContent>
                    </Tooltip>
                  ))}
                </div>
              </section>

              <div className="border-t" />

              {/* Basic Information */}
              <section className="space-y-3">
                <div>
                  <Label htmlFor="name">Test Name *</Label>
                  <Input
                    id="name"
                    placeholder="e.g., User Login Flow"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setError('');
                    }}
                    className="mt-1.5"
                  />
                </div>

                {mode === 'create' && !hideBaseUrlSelector && (
                  <div>
                    <Label htmlFor="baseUrl">Base URL *</Label>
                    <div className="mt-1.5">
                      <InlineUrlSelector
                        value={selectedBaseUrl}
                        onChange={(value) => {
                          setSelectedBaseUrl(value);
                          setError('');
                        }}
                        baseUrls={baseUrls}
                        required
                      />
                    </div>
                  </div>
                )}

                <div>
                  <Label htmlFor="description">Description</Label>
                  <Input
                    id="description"
                    placeholder="Brief description of what this test does"
                    value={testDescription}
                    onChange={(e) => setTestDescription(e.target.value)}
                    className="mt-1.5"
                  />
                </div>
              </section>

              <div className="border-t" />

              {/* Execution Mode */}
              <section className="space-y-3">
                <h3 className="text-sm font-medium text-gray-700">Execution Mode</h3>
                <RadioGroup
                  value={executionMode}
                  onValueChange={(value) => setExecutionMode(value as ExecutionMode)}
                  className="flex gap-4"
                >
                  <label className="flex items-center space-x-2 cursor-pointer">
                    <RadioGroupItem value="steps" id="mode-steps" />
                    <span className="text-sm">Step-based execution</span>
                  </label>
                  <label className="flex items-center space-x-2 cursor-pointer">
                    <RadioGroupItem value="natural_language" id="mode-nl" />
                    <span className="text-sm">Natural language</span>
                  </label>
                </RadioGroup>

                {executionMode === 'natural_language' && (
                  <div>
                    <Label htmlFor="businessLogic">Test Description *</Label>
                    <Textarea
                      id="businessLogic"
                      placeholder="Describe what this test should do in plain English..."
                      value={businessLogicDescription}
                      onChange={(e) => setBusinessLogicDescription(e.target.value)}
                      className="mt-1.5 min-h-[100px]"
                      required={executionMode === 'natural_language'}
                    />
                    <p className="text-sm text-gray-500 mt-1">
                      Example: &quot;Navigate to the login page, enter valid credentials, and verify that the user is redirected to the dashboard&quot;
                    </p>
                  </div>
                )}
              </section>

              {/* Auth Module Configuration */}
              {showAuthConfig && (
                <>
                  <div className="border-t" />
                  <section className="space-y-3">
                    <h3 className="text-sm font-medium text-gray-700 flex items-center gap-2">
                      <Shield className="h-4 w-4" />
                      Auth Module Configuration
                    </h3>
                    <div>
                      <Label>Login Start URL</Label>
                      <Input
                        value={loginStartUrl}
                        onChange={(e) => setLoginStartUrl(e.target.value)}
                        placeholder="/login (optional - defaults to base URL)"
                        className="mt-1.5"
                      />
                      <p className="text-xs text-gray-500 mt-1">
                        The page where users start the login process
                      </p>
                    </div>
                    <div>
                      <Label>Post-Login URL</Label>
                      <Input
                        value={postLoginUrl}
                        onChange={(e) => setPostLoginUrl(e.target.value)}
                        placeholder="/dashboard or /home"
                        className="mt-1.5"
                      />
                      <p className="text-xs text-gray-500 mt-1">
                        Where users land after successful login
                      </p>
                    </div>
                  </section>
                </>
              )}

              {/* Test Configuration - Only show for relevant test types */}
              {(showDependencies || showFiles || showScenarios) && (
                <>
                  <div className="border-t" />
                  <section className="space-y-3">
                    <h3 className="text-sm font-medium text-gray-700">Test Configuration</h3>

                    {showDependencies && (
                      <div className="space-y-2">
                        <div className="flex items-center space-x-2">
                          <Checkbox
                            id="start-logged-in"
                            checked={startFromLoggedInState}
                            onCheckedChange={(checked) => setStartFromLoggedInState(checked === true)}
                          />
                          <Label htmlFor="start-logged-in" className="cursor-pointer text-sm font-normal">
                            Start from logged-in state
                          </Label>
                        </div>
                        {startFromLoggedInState && (
                          <div className="ml-6">
                            <SingleSelect
                              className='!text-sm'
                              value={authModuleId?.toString()}
                              onChange={(value) => setAuthModuleId(value ? Number(value) : null)}
                              options={authModuleOptions}
                              placeholder="Select a login test"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {showDependencies && (
                      <div className="space-y-2">
                        <div className="flex items-center space-x-2">
                          <Checkbox
                            id="run-other-tests"
                            checked={runOtherTests}
                            onCheckedChange={(checked) => setRunOtherTests(checked === true)}
                          />
                          <Label htmlFor="run-other-tests" className="cursor-pointer text-sm font-normal">
                            Run other tests before this one
                          </Label>
                        </div>
                        {runOtherTests && (
                          <div className="ml-6">
                            <CheckboxList
                              options={dependencyOptions}
                              selectedValues={dependencies.map(d => d.toString())}
                              onChange={(values) => setDependencies(values.map(v => Number(v)))}
                              placeholder="Search tests..."
                              emptyMessage="No tests available"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {showFiles && (
                      <div className="space-y-2">
                        <div className="flex items-center space-x-2">
                          <Checkbox
                            id="include-files"
                            checked={includeFiles}
                            onCheckedChange={(checked) => setIncludeFiles(checked === true)}
                          />
                          <Label htmlFor="include-files" className="cursor-pointer text-sm font-normal">
                            Include files for upload
                          </Label>
                        </div>
                        {includeFiles && (
                          <div className="ml-6">
                            <FileChips
                              files={selectedFiles}
                              onRemove={(fileId) => {
                                const updatedFiles = selectedFiles.filter(f =>
                                  (typeof f === 'object' ? f.id : f) !== fileId
                                );
                                setSelectedFiles(updatedFiles);
                              }}
                              onAdd={() => setShowFileSelector(true)}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {showScenarios && (
                      <div className="space-y-2">
                        <div className="flex items-center space-x-2">
                          <Checkbox
                            id="run-scenarios"
                            checked={runVariousScenarios}
                            onCheckedChange={(checked) => setRunVariousScenarios(checked === true)}
                          />
                          <Label htmlFor="run-scenarios" className="cursor-pointer text-sm font-normal">
                            Run various scenarios
                          </Label>
                        </div>
                        {runVariousScenarios && (
                          <div className="ml-6">
                            <SingleSelect
                              value={scenarioTableId?.toString()}
                              onChange={(value) => setScenarioTableId(value ? Number(value) : null)}
                              options={scenarioTableOptions}
                              placeholder="Select scenario table"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                </>
              )}

              {/* Advanced Options - Collapsible */}
              <div className="border-t" />
              <Collapsible open={showAdvanced} onOpenChange={setShowAdvanced}>
                <CollapsibleTrigger className="flex items-center justify-between w-full py-2 text-left">
                  <span className="text-base font-medium">Advanced Options</span>
                  <ChevronDown className={cn(
                    "h-4 w-4 transition-transform",
                    showAdvanced && "rotate-180"
                  )} />
                </CollapsibleTrigger>
                <CollapsibleContent className="space-y-4 pt-4">
                  {executionMode === 'steps' && (
                    <div>
                      <Label htmlFor="businessLogicAdv">Business Logic Description</Label>
                      <Textarea
                        id="businessLogicAdv"
                        placeholder="What functionality does this test validate?"
                        value={businessLogicDescription}
                        onChange={(e) => setBusinessLogicDescription(e.target.value)}
                        className="mt-1.5 min-h-[80px]"
                      />
                      <p className="text-xs text-gray-500 mt-1 flex items-start gap-1">
                        <Info className="h-3 w-3 mt-0.5 flex-shrink-0" />
                        Helps AI understand test purpose for fallback assistance
                      </p>
                    </div>
                  )}

                  {mode === 'create' && (
                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="isDevBranchTest"
                        checked={isDevBranchTest}
                        onCheckedChange={(value) => setIsDevBranchTest(value === true)}
                      />
                      <Label htmlFor="isDevBranchTest" className="cursor-pointer">
                        This is a development branch test
                      </Label>
                    </div>
                  )}

                  {mode === 'create' && executionMode === 'steps' && (
                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="generateWithAI"
                        checked={generateWithAI}
                        onCheckedChange={(value) => setGenerateWithAI(value === true)}
                      />
                      <Label htmlFor="generateWithAI" className="cursor-pointer">
                        Generate initial steps with AI
                      </Label>
                    </div>
                  )}
                </CollapsibleContent>
              </Collapsible>

              {error && (
                <div className="text-sm text-red-600 bg-red-50 p-3 rounded-md">
                  {error}
                </div>
              )}
            </form>

            <DialogFooter className="sticky bottom-0 bg-white border-t px-6 py-4 flex items-center justify-between">
              <p className="text-sm text-gray-500">* Required fields</p>
              <div className="flex gap-3">
                <Button type="button" variant="outline" onClick={onClose} disabled={isLoading}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isLoading}
                  onClick={handleSubmit}
                >
                  {isLoading ? (
                    <>
                      <BasicLoader className="mr-2" />
                      Saving...
                    </>
                  ) : (
                    submitLabel
                  )}
                </Button>
              </div>
            </DialogFooter>
          </TooltipProvider>
        </DialogContent>
      </Dialog>

      <FileSelectorModal
        isOpen={showFileSelector}
        onClose={() => setShowFileSelector(false)}
        files={orgFiles}
        selectedFileIds={selectedFiles.map(f => typeof f === 'object' ? f.id : f)}
        onSelectFiles={(fileIds) => {
          const newFiles = orgFiles.filter(f => fileIds.includes(f.id));
          setSelectedFiles(newFiles);
          setShowFileSelector(false);
        }}
      />
    </>
  );
}
