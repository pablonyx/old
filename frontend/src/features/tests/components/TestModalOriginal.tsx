'use client';

import { useState, useEffect } from 'react';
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
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/shared/ui/tabs';
import { Checkbox } from '@/shared/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';
import {
  useUpdateTestMetadata,
  useTest,
  useBaseUrls,
  useCreateBaseUrl,
} from '../hooks';
import {
  useTestScenarioLinks,
  useLinkScenarioTable,
  useUnlinkScenarioTable,
} from '@/features/scenario-tables/hooks';
import { validateAndFormatUrl, validateTestUrl } from '@/shared/utils/url';
import type { BackendAppFeaturesTestsSchemasBaseUrlRead as BaseUrlRead, TestListItem } from '@/generated';
import { ExecutionMode } from '@/generated';
import {
  InlineUrlSelector,
  TestConfigurationSection,
  type TestType
} from './form-components';

export interface TestModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'create' | 'edit';
  test?: TestListItem; // Required for edit mode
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
  ) => void; // For create mode
  defaultSuiteId?: number; // For create mode
  hideBaseUrlSelector?: boolean; // For create mode
  defaultBaseUrlId?: number; // For create mode
}

export function TestModal({
  isOpen,
  onClose,
  mode,
  test,
  onSubmit,
  defaultSuiteId,
  hideBaseUrlSelector = false,
  defaultBaseUrlId,
}: TestModalProps) {
  // Common state
  const [name, setName] = useState('');
  const [testDescription, setTestDescription] = useState('');
  const [businessLogicDescription, setBusinessLogicDescription] = useState('');
  const [error, setError] = useState('');
  const [selectedBaseUrl, setSelectedBaseUrl] = useState<string>('');
  const [isDevBranchTest, setIsDevBranchTest] = useState(false);
  const [generateWithAI, setGenerateWithAI] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Configuration state
  const [startFromLoggedInState, setStartFromLoggedInState] = useState(false);
  const [authModuleId, setAuthModuleId] = useState<number | null>(null);
  const [saveLoginState, setSaveLoginState] = useState(false);
  const [loginStartUrl, setLoginStartUrl] = useState<string>('');
  const [postLoginUrl, setPostLoginUrl] = useState<string>('');
  const [includeFiles, setIncludeFiles] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<any[]>([]);
  const [runOtherTests, setRunOtherTests] = useState(false);
  const [dependencies, setDependencies] = useState<number[]>([]);
  const [runVariousScenarios, setRunVariousScenarios] = useState(false);
  const [scenarioTableId, setScenarioTableId] = useState<number | null>(null);
  const [isStepModule, setIsStepModule] = useState(false);
  const [isSetupModule, setIsSetupModule] = useState(false);
  const [isTeardownModule, setIsTeardownModule] = useState(false);
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('steps');

  // Scenario table tracking for edit mode
  const [originalScenarioTableIds, setOriginalScenarioTableIds] = useState<number[]>([]);

  // Hooks
  const { data: baseUrls = [] } = useBaseUrls();
  const createBaseUrlMutation = useCreateBaseUrl();
  const updateTestMutation = useUpdateTestMetadata();
  const linkScenarioTableMutation = useLinkScenarioTable();
  const unlinkScenarioTableMutation = useUnlinkScenarioTable();

  // Edit mode specific hooks
  const { data: testDetails } = useTest(mode === 'edit' && test?.slug ? test.slug : '');
  const { data: testScenarioLinks = [] } = useTestScenarioLinks(
    mode === 'edit' && test ? Number(test.id) : 0
  );

  // Derived test type
  const testType: TestType =
    saveLoginState ? 'auth' :
    isStepModule ? 'step' :
    isSetupModule ? 'setup' :
    isTeardownModule ? 'teardown' :
    'regular';

  // Reset conflicting options when auth module is selected
  useEffect(() => {
    if (saveLoginState) {
      // Auth modules cannot have these features
      setStartFromLoggedInState(false);
      setAuthModuleId(null);
      setIncludeFiles(false);
      setSelectedFiles([]);
      setRunOtherTests(false);
      setDependencies([]);
      setRunVariousScenarios(false);
      setScenarioTableId(null);
      setIsStepModule(false);
      setIsSetupModule(false);
      setIsTeardownModule(false);
    }
  }, [saveLoginState]);

  // Initialize form for edit mode
  useEffect(() => {
    if (mode === 'edit' && test) {
      setName(test.name);
      setTestDescription(test.description || '');
      setBusinessLogicDescription(test.business_logic_description || '');
      setIsDevBranchTest(test.is_dev_branch_test || false);

      // Set test type flags
      setSaveLoginState(test.is_auth_module || false);
      setIsStepModule(test.is_step_module || false);
      setIsSetupModule(test.is_setup_module || false);
      setIsTeardownModule(test.is_teardown_module || false);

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

      // Set base URL for edit mode
      if (test.base_url) {
        setSelectedBaseUrl(test.base_url.url);
      }

      // Set execution mode
      if (test.execution_mode) {
        setExecutionMode(test.execution_mode);
      } else {
        setExecutionMode('steps');
      }
    }
  }, [mode, test]);

  // Load additional test details for edit mode
  useEffect(() => {
    if (mode === 'edit' && testDetails?.test) {
      const testData = testDetails.test as any;

      // Set auth module
      if (testData.auth_module_id) {
        setStartFromLoggedInState(true);
        setAuthModuleId(testData.auth_module_id);
      }

      // Set auth URLs if it's an auth module
      if (testData.is_auth_module) {
        setLoginStartUrl(testData.login_start_url || '');
        setPostLoginUrl(testData.expected_redirect_url || '');
      }
    }
  }, [mode, testDetails]);

  // Load scenario tables for edit mode
  useEffect(() => {
    if (mode === 'edit' && testScenarioLinks.length > 0) {
      const tableIds = testScenarioLinks.map(link => link.scenario_table_id);
      setOriginalScenarioTableIds(tableIds);
      if (tableIds.length > 0) {
        setRunVariousScenarios(true);
        setScenarioTableId(tableIds[0]); // For now, just take the first one
      }
    }
  }, [mode, testScenarioLinks]);

  // Reset form when closed
  useEffect(() => {
    if (!isOpen && mode === 'create') {
      setName('');
      setTestDescription('');
      setBusinessLogicDescription('');
      setError('');
      setSelectedBaseUrl('');
      setIsDevBranchTest(false);
      setGenerateWithAI(false);
      // Reset configuration
      setStartFromLoggedInState(false);
      setAuthModuleId(null);
      setSaveLoginState(false);
      setLoginStartUrl('');
      setPostLoginUrl('');
      setIncludeFiles(false);
      setSelectedFiles([]);
      setRunOtherTests(false);
      setDependencies([]);
      setRunVariousScenarios(false);
      setScenarioTableId(null);
      setIsStepModule(false);
      setIsSetupModule(false);
      setIsTeardownModule(false);
      setExecutionMode('steps');
    }
  }, [isOpen, mode]);

  // Set default base URL
  useEffect(() => {
    if (mode === 'create' && defaultBaseUrlId && baseUrls.length > 0) {
      const defaultUrl = baseUrls.find(bu => bu.id === defaultBaseUrlId);
      if (defaultUrl) {
        setSelectedBaseUrl(defaultUrl.url);
      }
    }
  }, [mode, defaultBaseUrlId, baseUrls]);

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


    // Validate auth module constraints
    if (testType === 'auth') {
      if (dependencies.length > 0) {
        setError('Auth modules cannot have dependencies');
        setIsLoading(false);
        return;
      }
      if (authModuleId !== null) {
        setError('Auth modules cannot start from logged in state');
        setIsLoading(false);
        return;
      }
      if (selectedFiles.length > 0) {
        setError('Auth modules cannot include files');
        setIsLoading(false);
        return;
      }
      if (scenarioTableId !== null) {
        setError('Auth modules cannot have scenario tables');
        setIsLoading(false);
        return;
      }
      if (isStepModule || isSetupModule || isTeardownModule) {
        setError('Auth modules cannot be step, setup, or teardown modules');
        setIsLoading(false);
        return;
      }
    }

    try {
      if (mode === 'create') {
        // Create mode logic
        if (!hideBaseUrlSelector && !selectedBaseUrl.trim()) {
          setError('Base URL is required');
          setIsLoading(false);
          return;
        }

        let formattedUrl = '';
        if (!hideBaseUrlSelector) {
          const testUrlValidation = validateTestUrl(selectedBaseUrl.trim());
          if (!testUrlValidation.isValid) {
            setError(testUrlValidation.error || 'Please enter a valid URL');
            setIsLoading(false);
            return;
          }

          const formatted = validateAndFormatUrl(selectedBaseUrl.trim());
          if (!formatted) {
            setError('Please enter a valid URL');
            setIsLoading(false);
            return;
          }
          formattedUrl = formatted;
        } else if (defaultBaseUrlId && baseUrls.length > 0) {
          const suiteBaseUrl = baseUrls.find(bu => bu.id === defaultBaseUrlId);
          if (suiteBaseUrl) {
            formattedUrl = suiteBaseUrl.url;
          }
        }

        let finalBaseUrlId: number | undefined;
        const existingBaseUrl = baseUrls.find((bu: BaseUrlRead) => bu.url === formattedUrl);

        if (existingBaseUrl) {
          finalBaseUrlId = existingBaseUrl.id;
        } else {
          try {
            const newBaseUrl = await createBaseUrlMutation.mutateAsync({ url: formattedUrl });
            finalBaseUrlId = newBaseUrl.id;
          } catch {
            setError('Failed to create base URL');
            setIsLoading(false);
            return;
          }
        }

        // Convert file objects to file IDs
        const fileIds = selectedFiles.map(file => file.id);

        if (onSubmit) {
          onSubmit(
            name.trim(),
            formattedUrl,
            testDescription.trim(),
            authModuleId || undefined,
            finalBaseUrlId,
            fileIds,
            testType === 'auth',
            dependencies,
            businessLogicDescription.trim() || undefined,
            isDevBranchTest,
            testType === 'auth' ? postLoginUrl.trim() || undefined : undefined,
            defaultSuiteId,
            generateWithAI,
            isStepModule,
            isSetupModule,
            isTeardownModule,
            testType === 'auth' ? loginStartUrl.trim() || undefined : undefined,
            executionMode,
          );
        }
      } else {
        // Edit mode logic
        if (!test) return;

        const fileIds = selectedFiles.map(file =>
          typeof file === 'string' ? file : file.id
        );

        const updatePayload = {
          name: name.trim(),
          description: testDescription.trim() || undefined,
          business_logic_description: businessLogicDescription.trim() || undefined,
          is_auth_module: testType === 'auth',
          is_step_module: isStepModule,
          is_setup_module: isSetupModule,
          is_teardown_module: isTeardownModule,
          auth_module_id: authModuleId || undefined,
          dependency_ids: dependencies,
          file_ids: fileIds,
          expected_redirect_url: testType === 'auth' ? postLoginUrl.trim() || undefined : undefined,
          execution_mode: executionMode,
          // login_start_url is not yet supported in TestCaseUpdate type
        };

        await updateTestMutation.mutateAsync({
          testId: Number(test.id),
          body: updatePayload
        });

        // Handle scenario table changes
        if (scenarioTableId && !originalScenarioTableIds.includes(scenarioTableId)) {
          await linkScenarioTableMutation.mutateAsync({
            testId: Number(test.id),
            body: {
              scenario_table_id: scenarioTableId,
              enabled: true
            }
          });
        }

        // Unlink removed scenario tables
        for (const originalId of originalScenarioTableIds) {
          if (originalId !== scenarioTableId) {
            await unlinkScenarioTableMutation.mutateAsync({
              testId: Number(test.id),
              scenarioTableId: originalId
            });
          }
        }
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

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit}>
          <Tabs defaultValue="essentials" className="w-full">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="essentials">Essentials</TabsTrigger>
              <TabsTrigger value="configuration">Configuration</TabsTrigger>
            </TabsList>

            <TabsContent value="essentials" className="space-y-4 mt-6">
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
                        setAuthModuleId(null);
                        setError('');
                      }}
                      baseUrls={baseUrls}
                      required
                    />
                  </div>
                </div>
              )}

              {mode === 'edit' && test?.base_url && (
                <div>
                  <Label>Suite / Base URL</Label>
                  <div className="mt-1.5 p-2 bg-gray-50 rounded-md">
                    <div className="text-sm">
                      <span className="font-medium">{test.suite?.name || 'No Suite'}</span>
                      {test.base_url && (
                        <>
                          <span className="text-gray-500 mx-2">•</span>
                          <span className="text-gray-600">{test.base_url.url}</span>
                        </>
                      )}
                    </div>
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

              <div>
                <Label>Execution Mode</Label>
                <RadioGroup
                  value={executionMode}
                  onValueChange={(value) => {
                    setExecutionMode(value as ExecutionMode);
                  }}
                  className="mt-1.5"
                >
                  <label className="flex items-start space-x-2 cursor-pointer">
                    <RadioGroupItem value="steps" id="mode-steps" className="mt-1" />
                    <div className="flex-1">
                      <div className="font-normal">Step-based execution</div>
                      <div className="text-sm text-gray-500">
                        Define test steps that will be executed sequentially
                      </div>
                    </div>
                  </label>
                  <label className="flex items-start space-x-2 mt-3 cursor-pointer">
                    <RadioGroupItem value="natural_language" id="mode-nl" className="mt-1" />
                    <div className="flex-1">
                      <div className="font-normal">Natural language execution</div>
                      <div className="text-sm text-gray-500">
                        Describe the test behavior in plain English
                      </div>
                    </div>
                  </label>
                </RadioGroup>
              </div>

              {executionMode === 'natural_language' && (
                <div>
                  <Label htmlFor="businessLogic">Test Description *</Label>
                  <textarea
                    id="businessLogic"
                    placeholder="Describe what this test should do in plain English..."
                    value={businessLogicDescription}
                    onChange={(e) => setBusinessLogicDescription(e.target.value)}
                    className="mt-1.5 w-full p-2 border rounded-md min-h-[100px]"
                    required={executionMode === 'natural_language'}
                  />
                  <p className="text-sm text-gray-500 mt-1">
                    Example: &quot;Navigate to the login page, enter valid credentials, and verify that the user is redirected to the dashboard&quot;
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
                  <Label
                    htmlFor="isDevBranchTest"
                    className="text-sm font-normal cursor-pointer"
                  >
                    This is a development branch test
                  </Label>
                </div>
              )}
            </TabsContent>

            <TabsContent value="configuration" className="mt-6">
              <TestConfigurationSection
                // Auth module fields
                startFromLoggedInState={startFromLoggedInState}
                onStartFromLoggedInStateChange={setStartFromLoggedInState}
                authModuleId={authModuleId}
                onAuthModuleChange={setAuthModuleId}

                // Save login state fields
                saveLoginState={saveLoginState}
                onSaveLoginStateChange={setSaveLoginState}
                loginStartUrl={loginStartUrl}
                onLoginStartUrlChange={setLoginStartUrl}
                postLoginUrl={postLoginUrl}
                onPostLoginUrlChange={setPostLoginUrl}

                // Files
                includeFiles={includeFiles}
                onIncludeFilesChange={setIncludeFiles}
                files={selectedFiles}
                onFilesChange={setSelectedFiles}

                // Dependencies
                runOtherTests={runOtherTests}
                onRunOtherTestsChange={setRunOtherTests}
                dependencies={dependencies}
                onDependenciesChange={setDependencies}

                // Scenario tables
                runVariousScenarios={runVariousScenarios}
                onRunVariousScenariosChange={setRunVariousScenarios}
                scenarioTableId={scenarioTableId}
                onScenarioTableChange={setScenarioTableId}

                // Business logic
                businessLogic={businessLogicDescription}
                onBusinessLogicChange={setBusinessLogicDescription}

                // Special test types
                isStepModule={isStepModule}
                onIsStepModuleChange={setIsStepModule}
                isSetupModule={isSetupModule}
                onIsSetupModuleChange={setIsSetupModule}
                isTeardownModule={isTeardownModule}
                onIsTeardownModuleChange={setIsTeardownModule}

                // Constraints
                disabled={isLoading}
                suiteId={defaultSuiteId || (mode === 'edit' && test?.suite?.id) || 0}
              />
            </TabsContent>
          </Tabs>

          {error && (
            <div className="text-sm text-red-600 bg-red-50 p-3 rounded-md mt-4">
              {error}
            </div>
          )}

          <DialogFooter className="flex items-center justify-between pt-6 mt-6 border-t">
            <p className="text-sm text-gray-500">* Required fields</p>
            <div className="flex gap-3">
              <Button type="button" variant="outline" onClick={onClose} disabled={isLoading}>
                Cancel
              </Button>
              <Button type="submit" disabled={isLoading}>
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
        </form>
      </DialogContent>
    </Dialog>
  );
}
