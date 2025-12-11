import { useEffect, useState } from 'react';
import {
  Credenza,
  CredenzaContent,
  CredenzaHeader,
  CredenzaTitle,
  CredenzaFooter,
} from '@shared/ui/credenza';
import { Button } from '@shared/ui/button';
import { Input } from '@shared/ui/input';
import { Label } from '@shared/ui/label';
import { Textarea } from '@shared/ui/textarea';
import { AlertCircle } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@shared/ui/tabs';
import {
  useCreateSuite,
  useUpdateSuite
} from '@/features/suites/hooks';
import { useBaseUrls, useCreateBaseUrl } from '@/features/tests/hooks';
import { InlineUrlSelector } from '@/features/tests/components/form-components';
import { validateAndFormatUrl, validateTestUrl } from '@/shared/utils/url';
// import { AuthModuleSelector } from './AuthModuleSelector';
import type { Suite, SuiteForm } from '@/features/suites/models';
import type { SuiteCreate, SuiteWithInfo, NotificationTriggerEnum } from '@/generated';

interface SuiteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  existingSuite?: Suite | SuiteWithInfo;
}

export function SuiteModal({ isOpen, onClose, onSuccess, existingSuite }: SuiteModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedBaseUrl, setSelectedBaseUrl] = useState<string>('');
  const [activeTab, setActiveTab] = useState('details');
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [notificationTrigger, setNotificationTrigger] = useState<NotificationTriggerEnum>('on_failure' as NotificationTriggerEnum);
  const [authSettings, setAuthSettings] = useState({
    default_auth_module_id: null as number | null,
    enable_auth_module_reuse: true,
    auth_module_variables: null as Record<string, any> | null,
  });
  const [error, setError] = useState<string | null>(null);

  // Fetch base URLs
  const { data: baseUrls = [] } = useBaseUrls();
  const createBaseUrlMutation = useCreateBaseUrl();

  // Use the mutation hooks
  const createSuiteMutation = useCreateSuite();
  const updateSuiteMutation = useUpdateSuite(existingSuite?.id ? Number(existingSuite.id) : 0);

  const loading = createSuiteMutation.isPending || updateSuiteMutation.isPending;

  // Reset form when the modal opens/closes or when an existing suite is provided
  useEffect(() => {
    if (isOpen) {
      if (existingSuite) {
        setName(existingSuite.name);
        setDescription(existingSuite.description || '');
        // Set the base URL from the existing suite
        setSelectedBaseUrl((existingSuite.base_url || '') as string);
        setNotificationsEnabled(existingSuite.notifications_enabled || false);
        setNotificationTrigger(('notification_trigger' in existingSuite && existingSuite.notification_trigger) || ('on_failure' as NotificationTriggerEnum));
        setAuthSettings({
          default_auth_module_id: 'default_auth_module_id' in existingSuite ? existingSuite.default_auth_module_id || null : null,
          enable_auth_module_reuse: 'enable_auth_module_reuse' in existingSuite ? existingSuite.enable_auth_module_reuse ?? true : true,
          auth_module_variables: 'auth_module_variables' in existingSuite ? existingSuite.auth_module_variables || null : null,
        });
      } else {
        // Reset form for creating a new suite
        setName('');
        setDescription('');
        setSelectedBaseUrl('');
        setNotificationsEnabled(false);
        setNotificationTrigger('on_failure' as NotificationTriggerEnum);
        setAuthSettings({
          default_auth_module_id: null,
          enable_auth_module_reuse: true,
          auth_module_variables: null,
        });
      }

      // Reset to the details tab
      setActiveTab('details');
    }
  }, [isOpen, existingSuite?.id]);


  // Handle form submission
  const handleSubmit = async () => {
    if (!name.trim()) {
      setError('Suite name is required');
      return;
    }

    if (!selectedBaseUrl.trim()) {
      setError('Base URL is required');
      return;
    }

    // Validate the URL
    const testUrlValidation = validateTestUrl(selectedBaseUrl.trim());
    if (!testUrlValidation.isValid) {
      setError(testUrlValidation.error || 'Please enter a valid URL');
      return;
    }

    // Format the URL
    const formattedUrl = validateAndFormatUrl(selectedBaseUrl.trim());
    if (!formattedUrl) {
      setError('Please enter a valid URL');
      return;
    }

    // Get or create base URL
    let finalBaseUrlId: number | undefined;
    const existingBaseUrl = baseUrls.find(bu => bu.url === formattedUrl);

    if (existingBaseUrl) {
      finalBaseUrlId = existingBaseUrl.id;
    } else {
      try {
        const newBaseUrl = await createBaseUrlMutation.mutateAsync({ url: formattedUrl });
        finalBaseUrlId = newBaseUrl.id;
      } catch {
        setError('Failed to create base URL');
        return;
      }
    }

    try {
      setError(null);

      if (existingSuite) {
        // Update existing suite
        const suiteData: SuiteForm = {
          name: name.trim(),
          description: description.trim() || undefined,
          base_url_id: finalBaseUrlId,
          notifications_enabled: notificationsEnabled,
          notification_trigger: notificationTrigger,
          default_auth_module_id: authSettings.default_auth_module_id,
          enable_auth_module_reuse: authSettings.enable_auth_module_reuse,
          auth_module_variables: authSettings.auth_module_variables,
          tags: [] // Include tags if your form supports them
        };

        await updateSuiteMutation.mutateAsync(suiteData);
      } else {
        // Create new suite
        const suiteData: SuiteCreate & { base_url_id?: number } = {
          name: name.trim(),
          description: description.trim() || undefined,
          base_url_id: finalBaseUrlId,
          notifications_enabled: notificationsEnabled,
          notification_trigger: notificationTrigger,
          default_auth_module_id: authSettings.default_auth_module_id,
          enable_auth_module_reuse: authSettings.enable_auth_module_reuse,
          auth_module_variables: authSettings.auth_module_variables
        };

        await createSuiteMutation.mutateAsync(suiteData);
      }

      onSuccess();
    } catch (err) {
      console.error('Error saving suite:', err);
      setError(err instanceof Error ? err.message : 'Failed to save suite');
    }
  };

  return (
    <Credenza open={isOpen} onOpenChange={(open: boolean) => !open && onClose()}>
      <CredenzaContent className="p-6 sm:max-w-xl md:max-w-2xl">
        <CredenzaHeader>
          <CredenzaTitle>
            {existingSuite ? `Edit Suite: ${existingSuite.name}` : 'Create New Suite'}
          </CredenzaTitle>
        </CredenzaHeader>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="mb-4 grid grid-cols-2">
            <TabsTrigger value="details">Details</TabsTrigger>
            <TabsTrigger value="notifications">Notifications</TabsTrigger>
          </TabsList>

          {/* Details Tab */}
          <TabsContent value="details" className="space-y-4">
            <div className="space-y-2">
              <Label padded htmlFor="name">Suite Name *</Label>
              <Input
                id="name"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="Enter suite name"
              />
            </div>
            <div className="space-y-2">
              <Label padded htmlFor="base-url">Base URL *</Label>
              <InlineUrlSelector
                value={selectedBaseUrl}
                onChange={(value) => {
                  setSelectedBaseUrl(value);
                  setError('');
                }}
                baseUrls={baseUrls}
                placeholder="Select or enter a base URL"
                required
              />
              <p className="text-sm text-muted-foreground">
                All tests in this suite will use this base URL
              </p>
            </div>
            <div className="space-y-2">
              <Label padded htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="Enter suite description"
                rows={4}
              />
            </div>
          </TabsContent>


          {/* Notifications Tab */}
          <TabsContent value="notifications" className="space-y-4">
            <div className="space-y-4">
              <div className="rounded-lg border p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-medium">Failure Notifications</h4>
                    <p className="text-sm text-gray-500 mt-1">
                      Receive notifications when suite runs fail
                    </p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      className="sr-only peer"
                      checked={notificationsEnabled}
                      onChange={() => setNotificationsEnabled(!notificationsEnabled)}
                    />
                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-blue-300 dark:peer-focus:ring-blue-800 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-blue-600"></div>
                  </label>
                </div>
              </div>

              {notificationsEnabled && (
                <>
                  <div className="rounded-lg border p-4">
                    <h4 className="font-medium mb-3">When to send notifications</h4>
                    <div className="space-y-2">
                      <label className="flex items-center space-x-3">
                        <input
                          type="radio"
                          name="notificationTrigger"
                          value="on_failure"
                          checked={notificationTrigger === 'on_failure'}
                          onChange={() => setNotificationTrigger('on_failure' as NotificationTriggerEnum)}
                          className="form-radio h-4 w-4 text-blue-600"
                        />
                        <div>
                          <span className="font-medium">On failure only</span>
                          <p className="text-sm text-gray-500">Receive notifications only when tests fail</p>
                        </div>
                      </label>
                      <label className="flex items-center space-x-3">
                        <input
                          type="radio"
                          name="notificationTrigger"
                          value="always"
                          checked={notificationTrigger === 'always'}
                          onChange={() => setNotificationTrigger('always' as NotificationTriggerEnum)}
                          className="form-radio h-4 w-4 text-blue-600"
                        />
                        <div>
                          <span className="font-medium">Always</span>
                          <p className="text-sm text-gray-500">Receive notifications for both successful and failed runs</p>
                        </div>
                      </label>
                    </div>
                  </div>

                  <div className="rounded-lg bg-blue-50 p-4">
                    <p className="text-sm text-blue-800">
                      You&apos;ll receive notifications through your configured integrations (Slack, Email) when:
                    </p>
                    <ul className="mt-2 list-disc list-inside text-sm text-blue-700">
                      {notificationTrigger === 'on_failure' ? (
                        <>
                          <li>Any test in the suite fails</li>
                          <li>Suite runs encounter errors</li>
                          <li>Scheduled suite runs fail</li>
                        </>
                      ) : (
                        <>
                          <li>Suite runs complete successfully</li>
                          <li>Any test in the suite fails</li>
                          <li>Suite runs encounter errors</li>
                        </>
                      )}
                    </ul>
                  </div>
                </>
              )}
            </div>
          </TabsContent>
        </Tabs>

        {/* Error message */}
        {error && (
          <div className="mt-4 flex items-start rounded bg-red-50 p-3 text-red-800">
            <AlertCircle className="mr-2 h-5 w-5 flex-shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        <CredenzaFooter className="space-x-2 border-t pt-4">
          <Button variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? 'Saving...' : existingSuite ? 'Update Suite' : 'Create Suite'}
          </Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}
