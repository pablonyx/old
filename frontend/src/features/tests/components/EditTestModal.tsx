'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { BasicLoader } from '@/shared/ui/loader';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/shared/ui/tabs';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/shared/ui/accordion';
import { Badge } from '@/shared/ui/badge';
import { Settings2, Play, Shield, GitBranch, Table2, FileText, Brain } from 'lucide-react';
import { useTests, useUpdateTestMetadata, useTest } from '../hooks';
import { useOrgFiles } from '@/features/files/hooks/index';
import {
  useScenarioTables,
  useTestScenarioLinks,
  useLinkScenarioTable,
  useUnlinkScenarioTable
} from '@/features/scenario-tables/hooks';
import type { TestListItem } from '@/generated';
import {
  TestTypeSelector,
  CheckboxList,
  FileChips,
  SingleSelect,
  type TestType
} from './form-components';
import { FileSelectorModal } from './form-components/FileSelectorModal';

export interface EditTestModalProps {
  isOpen: boolean;
  onClose: () => void;
  test: TestListItem;
}

export function EditTestModal({
  isOpen,
  onClose,
  test,
}: EditTestModalProps) {
  const [name, setName] = useState(test.name);
  const [description, setDescription] = useState(test.description || '');
  const [businessLogicDescription, setBusinessLogicDescription] = useState(test.business_logic_description || '');
  const [authModuleId, setAuthModuleId] = useState<string | undefined>(undefined);
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>(
    test.files?.map(f => f.id) || []
  );
  const [testType, setTestType] = useState<TestType>('regular');
  const [dependencyIds, setDependencyIds] = useState<string[]>(test.dependency_ids?.map(id => id.toString()) || []);
  const [error, setError] = useState('');
  const [showFileSelector, setShowFileSelector] = useState(false);
  const [expectedRedirectUrl, setExpectedRedirectUrl] = useState<string>('');
  const [loginStartUrl, setLoginStartUrl] = useState<string>('');
  const [selectedScenarioTableIds, setSelectedScenarioTableIds] = useState<string[]>([]);
  const [originalScenarioTableIds, setOriginalScenarioTableIds] = useState<string[]>([]);

  const { data: allTests = [] } = useTests();
  const { data: orgFiles = [] } = useOrgFiles();
  const { data: testDetails } = useTest(test.slug || '');
  const { data: scenarioTables = [] } = useScenarioTables();
  const { data: testScenarioLinks = [] } = useTestScenarioLinks(Number(test.id));
  const updateTestMutation = useUpdateTestMetadata();
  const linkScenarioTableMutation = useLinkScenarioTable();
  const unlinkScenarioTableMutation = useUnlinkScenarioTable();

  // Determine test type from the test data
  useEffect(() => {
    if (testDetails?.test) {
      const testData = testDetails.test as any;
      if (test.is_auth_module) {
        setTestType('auth');
      } else if (test.is_step_module) {
        setTestType('step');
      } else if (test.is_setup_module) {
        setTestType('setup');
      } else if (test.is_teardown_module) {
        setTestType('teardown');
      } else {
        setTestType('regular');
      }

      setAuthModuleId(testData.auth_module_id?.toString());

      if (testData.business_logic_description) {
        setBusinessLogicDescription(testData.business_logic_description);
      }

      if (testData.dependencies && Array.isArray(testData.dependencies)) {
        setDependencyIds(testData.dependencies.map((dep: any) => dep.id.toString()));
      }

      if (test.expected_redirect_url) {
        setExpectedRedirectUrl(test.expected_redirect_url);
      }

      if ((test as any).login_start_url) {
        setLoginStartUrl((test as any).login_start_url);
      }
    }
  }, [testDetails, test.is_auth_module, test.is_step_module, test.expected_redirect_url, test]);

  // Load currently linked scenario tables
  useEffect(() => {
    if (testScenarioLinks && testScenarioLinks.length > 0) {
      const linkedIds = testScenarioLinks.map(link => link.scenario_table_id.toString());
      setSelectedScenarioTableIds(linkedIds);
      setOriginalScenarioTableIds(linkedIds);
    }
  }, [testScenarioLinks]);

  // Derived states
  const isAuthModule = testType === 'auth';
  const isStepModule = testType === 'step';
  const isSetupModule = testType === 'setup';
  const isTeardownModule = testType === 'teardown';
  const currentBaseUrl = test.base_url;  // This comes from the test's suite

  // Clear invalid selections when test type changes
  useEffect(() => {
    if (isAuthModule || isSetupModule || isTeardownModule) {
      setDependencyIds([]);
      setAuthModuleId(undefined);
    }
  }, [isAuthModule, isSetupModule, isTeardownModule]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim()) {
      setError('Test name is required');
      return;
    }

    if (isAuthModule && dependencyIds.length > 0) {
      setError('Auth modules cannot have dependencies');
      return;
    }

    try {
      await updateTestMutation.mutateAsync({
        testId: Number(test.id),
        body: {
          name: name.trim(),
          description: description.trim(),
          business_logic_description: businessLogicDescription.trim(),
          auth_module_id: authModuleId ? Number(authModuleId) : undefined,
          file_ids: selectedFileIds,
          is_auth_module: isAuthModule,
          is_step_module: isStepModule,
          is_setup_module: isSetupModule,
          is_teardown_module: isTeardownModule,
          dependency_ids: dependencyIds.map(id => Number(id)),
          expected_redirect_url: isAuthModule ? expectedRedirectUrl || undefined : undefined,
          login_start_url: isAuthModule ? loginStartUrl || undefined : undefined,
        } as any,
      });

      // Handle scenario table link/unlink operations
      const testIdNum = Number(test.id);
      const tablesToUnlink = originalScenarioTableIds.filter(
        id => !selectedScenarioTableIds.includes(id)
      );
      const tablesToLink = selectedScenarioTableIds.filter(
        id => !originalScenarioTableIds.includes(id)
      );

      // Unlink removed tables
      for (const tableId of tablesToUnlink) {
        await unlinkScenarioTableMutation.mutateAsync({
          testId: testIdNum,
          scenarioTableId: Number(tableId),
        });
      }

      // Link new tables
      for (const tableId of tablesToLink) {
        await linkScenarioTableMutation.mutateAsync({
          testId: testIdNum,
          body: {
            scenario_table_id: Number(tableId),
          },
        });
      }

      onClose();
    } catch {
      setError('Failed to update test. Please try again.');
    }
  };

  // Prepare options for various selectors
  const authModuleOptions = useMemo(() =>
    allTests
      .filter(t => t.id !== test.id && t.suite?.id === test.suite?.id && t.is_auth_module)
      .map(t => ({
        value: t.id.toString(),
        label: t.name,
      })),
    [allTests, test.id, test.suite]
  );

  const dependencyOptions = useMemo(() =>
    allTests
      .filter(t => t.id !== test.id)
      .map(t => ({
        value: t.id.toString(),
        label: t.name,
        description: t.description || undefined,
      })),
    [allTests, test.id]
  );

  const selectedFiles = useMemo(() =>
    orgFiles.filter(file => selectedFileIds.includes(file.id)),
    [orgFiles, selectedFileIds]
  );

  return (
    <>
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Test Details</DialogTitle>
            <p className="text-sm text-gray-500">
              Update the test information and configuration
            </p>

          </DialogHeader>

          <form onSubmit={handleSubmit}>
            <Tabs defaultValue="essentials" className="w-full">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="essentials">Essentials</TabsTrigger>
                <TabsTrigger value="configuration">Configuration</TabsTrigger>
                <TabsTrigger value="advanced">Advanced</TabsTrigger>
              </TabsList>

              <TabsContent value="essentials" className="space-y-4 mt-6">
                <div>
                  <Label htmlFor="name">Test Name *</Label>
                  <Input
                    id="name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setError('');
                    }}
                    placeholder="e.g., User Login Flow"
                    className="mt-1.5"
                  />
                </div>

                <div>
                  <Label>Suite</Label>
                  <Input
                    value={test.suite?.name || 'No suite'}
                    disabled
                    className="mt-1.5 bg-gray-50"
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Base URL: {currentBaseUrl?.url || 'Inherited from suite'}
                  </p>
                </div>

                <div>
                  <Label htmlFor="description">Description</Label>
                  <Input
                    id="description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Brief description of what this test does"
                    className="mt-1.5"
                  />
                </div>
              </TabsContent>

              <TabsContent value="configuration" className="mt-6">
                <Accordion type="multiple" defaultValue={['test-type']} className="w-full space-y-2">
                  {/* Test Type Section */}
                  <AccordionItem value="test-type" className="border rounded-lg px-4">
                    <AccordionTrigger className="hover:no-underline">
                      <div className="flex items-center gap-3">
                        <Settings2 className="h-4 w-4 text-gray-500" />
                        <span className="font-medium">Test Type</span>
                        <Badge variant="secondary" className="ml-2">
                          {testType === 'auth' ? 'Auth Module' :
                           testType === 'step' ? 'Step Module' :
                           testType === 'setup' ? 'Setup Module' :
                           testType === 'teardown' ? 'Teardown Module' :
                           'Regular Test'}
                        </Badge>
                      </div>
                    </AccordionTrigger>
                    <AccordionContent>
                      <div className="pt-2">
                        <TestTypeSelector
                          value={testType}
                          onChange={setTestType}
                        />
                      </div>
                    </AccordionContent>
                  </AccordionItem>

                  {/* Auth Module Configuration */}
                  {isAuthModule && (
                    <AccordionItem value="auth-config" className="border rounded-lg px-4">
                      <AccordionTrigger className="hover:no-underline">
                        <div className="flex items-center gap-3">
                          <Shield className="h-4 w-4 text-gray-500" />
                          <span className="font-medium">Auth Module Configuration</span>
                        </div>
                      </AccordionTrigger>
                      <AccordionContent>
                        <div className="pt-2 space-y-4">
                          <div>
                            <Label>Login Start URL</Label>
                            <Input
                              value={loginStartUrl || ''}
                              onChange={(e) => setLoginStartUrl(e.target.value)}
                              placeholder="/login (optional - defaults to base URL)"
                              className="mt-1.5"
                            />
                            <p className="text-xs text-muted-foreground mt-1">
                              The page where users start the login process. Leave empty to use the base URL.
                            </p>
                          </div>

                          <div>
                            <Label>Post-Login URL</Label>
                            <Input
                              value={expectedRedirectUrl || ''}
                              onChange={(e) => setExpectedRedirectUrl(e.target.value)}
                              placeholder="/dashboard or /home"
                              className="mt-1.5"
                            />
                            <p className="text-xs text-muted-foreground mt-1">
                              The page users are redirected to after successful login. Used to validate cached authentication.
                            </p>
                          </div>
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  )}

                  {/* Test Execution (Dependencies) */}
                  {!isAuthModule && !isSetupModule && !isTeardownModule && (
                    <AccordionItem value="execution" className="border rounded-lg px-4">
                      <AccordionTrigger className="hover:no-underline">
                        <div className="flex items-center gap-3">
                          <Play className="h-4 w-4 text-gray-500" />
                          <span className="font-medium">Test Execution</span>
                          <div className="flex items-center gap-2 ml-2">
                            {authModuleId && (
                              <Badge variant="outline" className="text-xs">
                                <Shield className="h-3 w-3 mr-1" />
                                1 auth module
                              </Badge>
                            )}
                            {!authModuleId && dependencyIds.length > 0 && (
                              <Badge variant="outline" className="text-xs">
                                <GitBranch className="h-3 w-3 mr-1" />
                                {dependencyIds.length} {dependencyIds.length === 1 ? 'dependency' : 'dependencies'}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </AccordionTrigger>
                      <AccordionContent>
                        <div className="pt-2 space-y-6">
                          <div>
                            <Label className="flex items-center gap-2">
                              <Shield className="h-3 w-3" />
                              Authentication Module
                            </Label>
                            <div className="mt-1.5">
                              <SingleSelect
                                value={authModuleId}
                                onChange={(value) => {
                                  setAuthModuleId(value);
                                  if (value) {
                                    setDependencyIds([]);
                                  }
                                }}
                                options={authModuleOptions}
                                placeholder="None selected"
                              />
                            </div>
                            <p className="text-xs text-muted-foreground mt-1">
                              Run an auth test before this test to establish a session
                            </p>
                          </div>

                          {!authModuleId && (
                            <>
                              <div className="relative">
                                <div className="absolute inset-0 flex items-center">
                                  <span className="w-full border-t" />
                                </div>
                                <div className="relative flex justify-center text-xs uppercase">
                                  <span className="bg-white px-2 text-muted-foreground">or</span>
                                </div>
                              </div>

                              <div>
                                <Label className="flex items-center gap-2">
                                  <GitBranch className="h-3 w-3" />
                                  Test Dependencies
                                </Label>
                                <div className="mt-1.5">
                                  <CheckboxList
                                    options={dependencyOptions}
                                    selectedValues={dependencyIds}
                                    onChange={setDependencyIds}
                                    placeholder="Search tests..."
                                    emptyMessage="No tests available"
                                  />
                                </div>
                                <p className="text-xs text-muted-foreground mt-1">
                                  Tests that must run successfully before this test
                                </p>
                              </div>
                            </>
                          )}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  )}

                  {/* Data & Parameterization */}
                  <AccordionItem value="data" className="border rounded-lg px-4">
                    <AccordionTrigger className="hover:no-underline">
                      <div className="flex items-center gap-3">
                        <Table2 className="h-4 w-4 text-gray-500" />
                        <span className="font-medium">Data & Parameterization</span>
                        {selectedScenarioTableIds.length > 0 && (
                          <Badge variant="outline" className="ml-2 text-xs">
                            {selectedScenarioTableIds.length} {selectedScenarioTableIds.length === 1 ? 'table' : 'tables'}
                          </Badge>
                        )}
                      </div>
                    </AccordionTrigger>
                    <AccordionContent>
                      <div className="pt-2">
                        <Label className="flex items-center gap-2 mb-2">
                          <Table2 className="h-3 w-3" />
                          Scenario Tables
                        </Label>
                        <p className="text-sm text-muted-foreground mb-3">
                          Link scenario tables to parameterize this test with different data sets
                        </p>
                        <CheckboxList
                          options={scenarioTables.map(table => ({
                            value: table.id.toString(),
                            label: table.name,
                            description: table.description || undefined,
                          }))}
                          selectedValues={selectedScenarioTableIds}
                          onChange={setSelectedScenarioTableIds}
                          placeholder="Search scenario tables..."
                          emptyMessage="No scenario tables available"
                        />
                        <p className="text-xs text-muted-foreground mt-2">
                          Each linked table will create a separate test run with its data
                        </p>
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
              </TabsContent>

              <TabsContent value="advanced" className="mt-6">
                <Accordion type="multiple" defaultValue={[]} className="w-full space-y-2">
                  {/* Files */}
                  <AccordionItem value="files" className="border rounded-lg px-4">
                    <AccordionTrigger className="hover:no-underline">
                      <div className="flex items-center gap-3">
                        <FileText className="h-4 w-4 text-gray-500" />
                        <span className="font-medium">File Attachments</span>
                        {selectedFiles.length > 0 && (
                          <Badge variant="outline" className="ml-2 text-xs">
                            {selectedFiles.length} {selectedFiles.length === 1 ? 'file' : 'files'}
                          </Badge>
                        )}
                      </div>
                    </AccordionTrigger>
                    <AccordionContent>
                      <div className="pt-2">
                        <p className="text-sm text-muted-foreground mb-3">
                          Attach files that may be needed during test execution
                        </p>
                        <FileChips
                          files={selectedFiles}
                          onRemove={(fileId) => {
                            setSelectedFileIds(prev => prev.filter(id => id !== fileId));
                          }}
                          onAdd={() => setShowFileSelector(true)}
                        />
                      </div>
                    </AccordionContent>
                  </AccordionItem>

                  {/* Business Logic */}
                  <AccordionItem value="business-logic" className="border rounded-lg px-4">
                    <AccordionTrigger className="hover:no-underline">
                      <div className="flex items-center gap-3">
                        <Brain className="h-4 w-4 text-gray-500" />
                        <span className="font-medium">Business Logic</span>
                        {businessLogicDescription && (
                          <Badge variant="outline" className="ml-2 text-xs">Defined</Badge>
                        )}
                      </div>
                    </AccordionTrigger>
                    <AccordionContent>
                      <div className="pt-2">
                        <Label htmlFor="businessLogic">Business Logic Description</Label>
                        <Textarea
                          id="businessLogic"
                          value={businessLogicDescription}
                          onChange={(e) => setBusinessLogicDescription(e.target.value)}
                          placeholder="What functionality does this test validate from a business perspective?"
                          rows={3}
                          className="mt-1.5"
                        />
                        <p className="text-xs text-muted-foreground mt-1">
                          Helps maintain context about the test&apos;s purpose and expected behavior
                        </p>
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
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
                <Button
                  type="button"
                  variant="outline"
                  onClick={onClose}
                  disabled={updateTestMutation.isPending}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={updateTestMutation.isPending}>
                  {updateTestMutation.isPending ? (
                    <>
                      <BasicLoader size={16} color="currentColor" className="inline-block mr-2" />
                      Updating...
                    </>
                  ) : (
                    'Update Test'
                  )}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <FileSelectorModal
        isOpen={showFileSelector}
        onClose={() => setShowFileSelector(false)}
        files={orgFiles}
        selectedFileIds={selectedFileIds}
        onSelectFiles={setSelectedFileIds}
      />
    </>
  );
}
