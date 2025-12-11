import { useState, useMemo } from 'react';
import { ChevronDown, Layers, ArrowUp, ArrowDown } from 'lucide-react';
import { Checkbox } from '@/shared/ui/checkbox';
import { Textarea } from '@/shared/ui/textarea';
import { Label } from '@/shared/ui/label';
import { Input } from '@/shared/ui/input';
import { cn } from '@/lib/utils';
import { SingleSelect } from './SingleSelect';
import { CheckboxList } from './CheckboxList';
import { FileChips } from './FileChips';
import { FileSelectorModal } from './FileSelectorModal';
import { useTests } from '../../hooks';
import { useOrgFiles } from '@/features/files/hooks/index';
import { useScenarioTables } from '@/features/scenario-tables/hooks';
import type { TestType } from './TestTypeSelector';

interface TestConfigurationSectionProps {
  // Auth module fields
  startFromLoggedInState: boolean;
  onStartFromLoggedInStateChange: (checked: boolean) => void;
  authModuleId?: number | null;
  onAuthModuleChange: (authModuleId: number | null) => void;

  // Save login state fields (makes it an auth module)
  saveLoginState: boolean;
  onSaveLoginStateChange: (checked: boolean) => void;
  loginStartUrl?: string;
  onLoginStartUrlChange: (url: string) => void;
  postLoginUrl?: string;
  onPostLoginUrlChange: (url: string) => void;

  // Files
  includeFiles: boolean;
  onIncludeFilesChange: (checked: boolean) => void;
  files: any[];
  onFilesChange: (files: any[]) => void;

  // Dependencies
  runOtherTests: boolean;
  onRunOtherTestsChange: (checked: boolean) => void;
  dependencies: number[];
  onDependenciesChange: (dependencies: number[]) => void;

  // Scenario tables
  runVariousScenarios: boolean;
  onRunVariousScenariosChange: (checked: boolean) => void;
  scenarioTableId?: number | null;
  onScenarioTableChange: (scenarioTableId: number | null) => void;

  // Business logic
  businessLogic?: string;
  onBusinessLogicChange: (businessLogic: string) => void;

  // Special test types
  isStepModule: boolean;
  onIsStepModuleChange: (checked: boolean) => void;
  isSetupModule: boolean;
  onIsSetupModuleChange: (checked: boolean) => void;
  isTeardownModule: boolean;
  onIsTeardownModuleChange: (checked: boolean) => void;

  // Constraints
  disabled?: boolean;
  suiteId: number;
}

export function TestConfigurationSection({
  startFromLoggedInState,
  onStartFromLoggedInStateChange,
  authModuleId,
  onAuthModuleChange,
  saveLoginState,
  onSaveLoginStateChange,
  loginStartUrl,
  onLoginStartUrlChange,
  postLoginUrl,
  onPostLoginUrlChange,
  includeFiles,
  onIncludeFilesChange,
  files,
  onFilesChange,
  runOtherTests,
  onRunOtherTestsChange,
  dependencies,
  onDependenciesChange,
  runVariousScenarios,
  onRunVariousScenariosChange,
  scenarioTableId,
  onScenarioTableChange,
  businessLogic,
  onBusinessLogicChange,
  isStepModule,
  onIsStepModuleChange,
  isSetupModule,
  onIsSetupModuleChange,
  isTeardownModule,
  onIsTeardownModuleChange,
  disabled = false,
  suiteId,
}: TestConfigurationSectionProps) {
  const [isMainSectionOpen, setIsMainSectionOpen] = useState(true);
  const [isSpecialTypesOpen, setIsSpecialTypesOpen] = useState(false);
  const [isBusinessLogicOpen, setIsBusinessLogicOpen] = useState(false);
  const [showFileSelector, setShowFileSelector] = useState(false);

  // Fetch data
  const { data: allTests = [] } = useTests();
  const { data: orgFiles = [] } = useOrgFiles();
  const { data: scenarioTables = [] } = useScenarioTables();

  // Prepare options for selectors
  const authModuleOptions = useMemo(() =>
    allTests
      .filter(test => test.is_auth_module && (!suiteId || test.suite?.id === suiteId))
      .map(test => ({
        value: test.id,
        label: test.name,
      })),
    [allTests, suiteId]
  );

  const dependencyOptions = useMemo(() =>
    allTests
      .filter(test => !authModuleId || Number(test.id) !== authModuleId)
      .map(test => ({
        value: test.id,
        label: test.name,
        description: test.description || undefined,
      })),
    [allTests, authModuleId]
  );

  const scenarioTableOptions = useMemo(() =>
    scenarioTables.map(table => ({
      value: table.id.toString(),
      label: table.name,
      description: table.description || `${table.scenario_count || 0} scenarios`,
    })),
    [scenarioTables]
  );

  // Convert file IDs to file objects for display
  const selectedFiles = useMemo(() => {
    if (Array.isArray(files) && files.length > 0 && typeof files[0] === 'object') {
      return files; // Already file objects
    }
    return orgFiles.filter(file => files.includes(file.id));
  }, [files, orgFiles]);

  // Determine current test type based on state
  const currentTestType: TestType =
    saveLoginState ? 'auth' :
      isStepModule ? 'step' :
        isSetupModule ? 'setup' :
          isTeardownModule ? 'teardown' :
            'regular';

  // Setup/teardown modules cannot have dependencies
  const canHaveDependencies = currentTestType !== 'auth';

  // Auth modules cannot use other auth modules
  const canUseAuthModule = currentTestType !== 'auth';

  // Auth modules have additional restrictions
  const isAuthModule = currentTestType === 'auth';
  const canHaveFiles = !isAuthModule;
  const canHaveScenarios = !isAuthModule;
  const canBeSpecialType = !isAuthModule;

  // Handle special test type changes (ensure only one is selected)
  const handleSetupModuleChange = (checked: boolean) => {
    if (checked) {
      onIsStepModuleChange(false);
      onIsTeardownModuleChange(false);
      // onRunOtherTestsChange(false); // Clear dependencies
    }
    onIsSetupModuleChange(checked);
  };

  const handleTeardownModuleChange = (checked: boolean) => {
    if (checked) {
      onIsStepModuleChange(false);
      onIsSetupModuleChange(false);
      onRunOtherTestsChange(false); // Clear dependencies
    }
    onIsTeardownModuleChange(checked);
  };

  const handleStepModuleChange = (checked: boolean) => {
    if (checked) {
      onIsSetupModuleChange(false);
      onIsTeardownModuleChange(false);
    }
    onIsStepModuleChange(checked);
  };

  // Handle auth module type change
  const handleSaveLoginStateChange = (checked: boolean) => {
    if (checked) {
      onStartFromLoggedInStateChange(false); // Cannot use auth module if it IS an auth module
    }
    onSaveLoginStateChange(checked);
  };

  // Handle dependency vs auth module exclusivity
  const handleStartFromLoggedInStateChange = (checked: boolean) => {
    if (checked && runOtherTests) {
      onRunOtherTestsChange(false);
    }
    onStartFromLoggedInStateChange(checked);
  };

  const handleRunOtherTestsChange = (checked: boolean) => {
    onRunOtherTestsChange(checked);
  };

  return (
    <div className="space-y-6">
      {/* Main Configuration Section */}
      <div className="border rounded-lg">
        <button
          type="button"
          onClick={() => setIsMainSectionOpen(!isMainSectionOpen)}
          className="flex w-full items-center justify-between p-4 text-left hover:bg-gray-50 transition-colors"
          disabled={disabled}
        >
          <div className="flex items-center gap-2">
            <h3 className="font-medium">Let&apos;s make sure that you are all set!</h3>
          </div>
          <ChevronDown
            className={cn(
              "h-5 w-5 text-gray-500 transition-transform",
              isMainSectionOpen && "rotate-180"
            )}
          />
        </button>

        {isMainSectionOpen && (
          <div className="px-4 pb-4 space-y-4">
            <p className="text-sm text-gray-600">Check all that apply</p>

            {/* Start from logged-in state */}
            {canUseAuthModule && (
              <div className="space-y-3">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="start-logged-in"
                    checked={startFromLoggedInState}
                    onCheckedChange={handleStartFromLoggedInStateChange}
                    disabled={disabled}
                  />
                  <Label htmlFor="start-logged-in" className="text-base cursor-pointer">
                    Start from logged-in state
                  </Label>
                </div>
                {startFromLoggedInState && (
                  <div className="ml-6">
                    <SingleSelect
                      value={authModuleId?.toString()}
                      onChange={(value) => onAuthModuleChange(value ? Number(value) : null)}
                      options={authModuleOptions}
                      placeholder="Select a login test"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Save login state (makes this an auth module) */}
            <div className="text-xs space-y-3">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="save-login-state"
                  checked={saveLoginState}
                  onCheckedChange={handleSaveLoginStateChange}
                  disabled={disabled}
                />
                <Label htmlFor="save-login-state" className="text-base cursor-pointer">
                  Save login state for other tests
                </Label>
              </div>
              {saveLoginState && (
                <div className="ml-6 space-y-3">
                  <p className="text-sm text-gray-500">(Makes this an auth module)</p>
                  <div>
                    <Label>Login Start URL</Label>
                    <Input
                      value={loginStartUrl || ''}
                      onChange={(e) => onLoginStartUrlChange(e.target.value)}
                      placeholder="/login (optional - defaults to base URL)"
                      disabled={disabled}
                      className="mt-1.5"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      The page where users start the login process. Leave empty to use the base URL.
                    </p>
                  </div>
                  <div>
                    <Label>Post-Login URL</Label>
                    <Input
                      value={postLoginUrl || ''}
                      onChange={(e) => onPostLoginUrlChange(e.target.value)}
                      placeholder="/dashboard or /home"
                      disabled={disabled}
                      className="mt-1.5"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      The page users are redirected to after successful login. Used to validate cached authentication.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Include files for upload */}
            {canHaveFiles && (
              <div className="space-y-3">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="include-files"
                    checked={includeFiles}
                    onCheckedChange={onIncludeFilesChange}
                    disabled={disabled || isAuthModule}
                  />
                  <Label htmlFor="include-files" className="text-base cursor-pointer">
                    Include files for upload
                  </Label>
                </div>
                {includeFiles && (
                  <div className="ml-6">
                    <FileChips
                      files={selectedFiles}
                      onRemove={(fileId) => {
                        const updatedFiles = files.filter(f =>
                          (typeof f === 'object' ? f.id : f) !== fileId
                        );
                        onFilesChange(updatedFiles);
                      }}
                      onAdd={() => setShowFileSelector(true)}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Run other tests before this one */}
            {canHaveDependencies && (
              <div className="space-y-3">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="run-other-tests"
                    checked={runOtherTests}
                    onCheckedChange={handleRunOtherTestsChange}
                    disabled={disabled}
                  />
                  <Label htmlFor="run-other-tests" className="text-base cursor-pointer">
                    Run other tests before this one
                  </Label>
                </div>
                {runOtherTests && (
                  <div className="ml-6">
                    <CheckboxList
                      options={dependencyOptions}
                      selectedValues={dependencies.map(d => d.toString())}
                      onChange={(values) => onDependenciesChange(values.map(v => Number(v)))}
                      placeholder="Search tests..."
                      emptyMessage="No tests available"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Run various scenarios */}
            {canHaveScenarios && (
              <div className="space-y-3">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="run-scenarios"
                    checked={runVariousScenarios}
                    onCheckedChange={onRunVariousScenariosChange}
                    disabled={disabled || isAuthModule}
                  />
                  <Label htmlFor="run-scenarios" className="text-base cursor-pointer">
                    Run various scenarios
                  </Label>
                </div>
                {runVariousScenarios && (
                  <div className="ml-6">
                    <SingleSelect
                      value={scenarioTableId?.toString()}
                      onChange={(value) => onScenarioTableChange(value ? Number(value) : null)}
                      options={scenarioTableOptions}
                      placeholder="Select scenario table"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Business Logic & AI Section */}
      <div className="border rounded-lg">
        <button
          type="button"
          onClick={() => setIsBusinessLogicOpen(!isBusinessLogicOpen)}
          className="flex w-full items-center justify-between p-4 text-left hover:bg-gray-50 transition-colors"
          disabled={disabled}
        >
          <div className="flex items-center gap-2">
            <h3 className="font-medium">Business Logic & AI Fallback</h3>
          </div>
          <ChevronDown
            className={cn(
              "h-5 w-5 text-gray-500 transition-transform",
              isBusinessLogicOpen && "rotate-180"
            )}
          />
        </button>

        {isBusinessLogicOpen && (
          <div className="px-4 pb-4 space-y-4">
            <div>
              <Label htmlFor="business-logic">Business Logic Description</Label>
              <div className="bg-blue-50 border border-blue-200 rounded-md p-3 mb-3 mt-2">
                <p className="text-sm text-blue-800">
                  <strong>AI Fallback Context:</strong> This description helps our AI understand what your test validates when automatic step generation fails or needs enhancement.
                </p>
              </div>
              <Textarea
                id="business-logic"
                value={businessLogic || ''}
                onChange={(e) => onBusinessLogicChange(e.target.value)}
                placeholder="Describe what this test validates (e.g., 'Ensures login flow works with valid credentials and redirects to dashboard'). This helps AI understand the test's purpose for fallback assistance."
                className="min-h-[100px]"
                disabled={disabled}
              />
              <p className="text-xs text-muted-foreground mt-1">
                This description serves as context for AI-powered test assistance when automatic step generation needs guidance or fails.
              </p>
            </div>

          </div>
        )}
      </div>

      {/* Special Test Types Section */}
      {canBeSpecialType && (
        <div className="border rounded-lg">
          <button
            type="button"
            onClick={() => setIsSpecialTypesOpen(!isSpecialTypesOpen)}
            className="flex w-full items-center justify-between p-4 text-left hover:bg-gray-50 transition-colors"
            disabled={disabled || isAuthModule}
          >
            <div className="flex items-center gap-2">
              <h3 className="font-medium">Special Test Types</h3>
            </div>
            <ChevronDown
              className={cn(
                "h-5 w-5 text-gray-500 transition-transform",
                isSpecialTypesOpen && "rotate-180"
              )}
            />
          </button>

          {isSpecialTypesOpen && (
            <div className="px-4 pb-4 space-y-3">
              <div className="space-y-2">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="step-module"
                    checked={isStepModule}
                    onCheckedChange={handleStepModuleChange}
                    disabled={disabled}
                  />
                  <Label htmlFor="step-module" className="text-base cursor-pointer flex items-center gap-2">
                    <Layers className="h-4 w-4 text-gray-500" />
                    Make this a reusable step module
                    <span className="text-sm text-gray-500">(Can be included in other tests)</span>
                  </Label>
                </div>

                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="setup-module"
                    checked={isSetupModule}
                    onCheckedChange={handleSetupModuleChange}
                    disabled={disabled}
                  />
                  <Label htmlFor="setup-module" className="cursor-pointer text-base flex items-center gap-2">
                    <ArrowUp className="h-4 w-4 text-gray-500" />
                    Run as setup module
                    <span className="text-sm text-gray-500">(Runs at the start of the test suite)</span>
                  </Label>
                </div>

                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="teardown-module"
                    checked={isTeardownModule}
                    onCheckedChange={handleTeardownModuleChange}
                    disabled={disabled}
                  />
                  <Label htmlFor="teardown-module" className="cursor-pointer text-base flex items-center gap-2">
                    <ArrowDown className="h-4 w-4 text-gray-500" />
                    Run as teardown module
                    <span className="text-sm text-gray-500">(Runs at the end of the test suite)</span>
                  </Label>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <FileSelectorModal
        isOpen={showFileSelector}
        onClose={() => setShowFileSelector(false)}
        files={orgFiles}
        selectedFileIds={selectedFiles.map(f => f.id)}
        onSelectFiles={(fileIds) => {
          const newFiles = orgFiles.filter(f => fileIds.includes(f.id));
          onFilesChange(newFiles);
          setShowFileSelector(false);
        }}
      />
    </div>
  );
}
