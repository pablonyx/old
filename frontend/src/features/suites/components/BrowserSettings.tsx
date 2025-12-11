import { useState, useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@shared/ui/card';
import { Label } from '@shared/ui/label';
import { Input } from '@shared/ui/input';
import { Button } from '@shared/ui/button';
import { Switch } from '@shared/ui/switch';
import { Alert, AlertDescription } from '@shared/ui/alert';
import { InfoIcon, Plus, Trash2, Save, AlertCircle } from 'lucide-react';
import { useSuite, useUpdateSuite } from '@/features/suites/hooks';
import { VariableInput } from '@shared/ui/variable-input';
// Define BrowserSettings type locally until generated types are updated
interface BrowserSettingsType {
  enabled?: boolean;
  userAgent?: string;
  httpHeaders?: Record<string, string>;
  chromeFlags?: string[];
}

interface BrowserSettingsProps {
  suiteId: number;
}

interface HttpHeader {
  key: string;
  value: string;
}

interface ChromeFlag {
  value: string;
}

export function BrowserSettings({ suiteId }: BrowserSettingsProps) {
  const { data: suite, isLoading } = useSuite(suiteId);
  const updateSuite = useUpdateSuite(suiteId);

  // State for form fields
  const [enabled, setEnabled] = useState(false);
  const [userAgent, setUserAgent] = useState('');
  const [httpHeaders, setHttpHeaders] = useState<HttpHeader[]>([{ key: '', value: '' }]);
  const [chromeFlags, setChromeFlags] = useState<ChromeFlag[]>([{ value: '' }]);
  const [hasChanges, setHasChanges] = useState(false);

  // Load current settings when suite data is available
  useEffect(() => {
    if (suite?.browser_settings) {
      const settings = suite.browser_settings as BrowserSettingsType;
      setEnabled(settings.enabled ?? false);
      setUserAgent(settings.userAgent || '');

      // Convert httpHeaders object to array
      if (settings.httpHeaders && Object.keys(settings.httpHeaders).length > 0) {
        const headerArray = Object.entries(settings.httpHeaders).map(([key, value]) => ({
          key,
          value: value as string
        }));
        setHttpHeaders(headerArray);
      } else {
        setHttpHeaders([{ key: '', value: '' }]);
      }

      // Convert chromeFlags array
      if (settings.chromeFlags && settings.chromeFlags.length > 0) {
        setChromeFlags(settings.chromeFlags.map(flag => ({ value: flag })));
      } else {
        setChromeFlags([{ value: '' }]);
      }
    }
  }, [suite]);

  // Track changes
  useEffect(() => {
    if (suite?.base_url) {
      const settings = suite.browser_settings as BrowserSettingsType;
      const currentHttpHeaders: Record<string, string> = {};
      httpHeaders.forEach(h => {
        if (h.key && h.value) {
          currentHttpHeaders[h.key] = h.value;
        }
      });

      const currentChromeFlags = chromeFlags.filter(f => f.value).map(f => f.value);

      const hasHeaderChanges = JSON.stringify(settings.httpHeaders || {}) !== JSON.stringify(currentHttpHeaders);
      const hasFlagChanges = JSON.stringify(settings.chromeFlags || []) !== JSON.stringify(currentChromeFlags);
      const hasUserAgentChange = (settings.userAgent || '') !== userAgent;
      const hasEnabledChange = (settings.enabled ?? false) !== enabled;

      setHasChanges(hasHeaderChanges || hasFlagChanges || hasUserAgentChange || hasEnabledChange);
    }
  }, [enabled, userAgent, httpHeaders, chromeFlags, suite]);

  // Handle adding/removing headers
  const addHeader = () => {
    setHttpHeaders([...httpHeaders, { key: '', value: '' }]);
  };

  const removeHeader = (index: number) => {
    setHttpHeaders(httpHeaders.filter((_, i) => i !== index));
  };

  const updateHeader = (index: number, field: 'key' | 'value', value: string) => {
    const updated = [...httpHeaders];
    updated[index] = { ...updated[index], [field]: value };
    setHttpHeaders(updated);
  };

  // Handle adding/removing chrome flags
  const addChromeFlag = () => {
    setChromeFlags([...chromeFlags, { value: '' }]);
  };

  const removeChromeFlag = (index: number) => {
    setChromeFlags(chromeFlags.filter((_, i) => i !== index));
  };

  const updateChromeFlag = (index: number, value: string) => {
    const updated = [...chromeFlags];
    updated[index] = { ...updated[index], value };
    setChromeFlags(updated);
  };

  // Handle save
  const handleSave = async () => {
    try {
      // Convert arrays to the expected format
      const httpHeadersObject: Record<string, string> = {};
      httpHeaders.forEach(header => {
        if (header.key && header.value) {
          httpHeadersObject[header.key] = header.value;
        }
      });

      const chromeFlagsArray = chromeFlags
        .filter(flag => flag.value)
        .map(flag => flag.value);

      const browserSettings: BrowserSettingsType = {
        enabled,
        userAgent: userAgent || undefined,
        httpHeaders: Object.keys(httpHeadersObject).length > 0 ? httpHeadersObject : undefined,
        chromeFlags: chromeFlagsArray.length > 0 ? chromeFlagsArray : undefined,
      };

      await updateSuite.mutateAsync({
        browser_settings: browserSettings
      });

      setHasChanges(false);
    } catch (error) {
      console.error('Failed to save browser settings:', error);
    }
  };

  if (isLoading) {
    return <div>Loading...</div>;
  }

  return (
    <div className="space-y-6">
      <Card className='border border-neutral-200'>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Bot Detection Prevention</CardTitle>
              <CardDescription>
                Configure browser settings to bypass bot detection mechanisms like Cloudflare and Clerk
              </CardDescription>
            </div>
            <Switch
              checked={enabled}
              onCheckedChange={setEnabled}
            />
          </div>
        </CardHeader>
        <CardContent className={`pt-4 ${!enabled ? 'opacity-50' : ''}`}>
          <div className="space-y-6">
            {/* User Agent */}
            <div>
              <Label htmlFor="userAgent">Custom User Agent</Label>
              <Input
                id="userAgent"
                value={userAgent}
                onChange={(e) => setUserAgent(e.target.value)}
                placeholder="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36..."
                disabled={!enabled}
                className="mt-1"
              />
              <p className="text-sm text-muted-foreground mt-1">
                Override the default browser User-Agent string
              </p>
            </div>

            {/* HTTP Headers */}
            <div>
              <Label>Custom HTTP Headers</Label>
              <p className="text-sm text-muted-foreground mb-3">
                Add custom headers to all HTTP requests. Supports variables like {'{{API_TOKEN}}'}
              </p>
              <div className="space-y-2">
                {httpHeaders.map((header, index) => (
                  <div key={`header-${index}`} className="flex gap-2">
                    <Input
                      value={header.key || ''}
                      onChange={(e) => updateHeader(index, 'key', e.target.value)}
                      placeholder="Header name"
                      disabled={!enabled}
                      className="flex-1"
                    />
                    <VariableInput
                      value={header.value || ''}
                      onChange={(value) => updateHeader(index, 'value', value)}
                      placeholder="Header value"
                      disabled={!enabled}
                      className="flex-1"
                      showVariableButton={true}
                      enableAutocomplete={true}
                      enableValidation={true}
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => removeHeader(index)}
                      disabled={!enabled || httpHeaders.length === 1}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={addHeader}
                  disabled={!enabled}
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Add Header
                </Button>
              </div>
            </div>

            {/* Chrome Flags */}
            <div>
              <Label>Chrome Flags</Label>
              <p className="text-sm text-muted-foreground mb-3">
                Additional Chrome command-line flags (applied at container startup)
              </p>
              <div className="space-y-2">
                {chromeFlags.map((flag, index) => (
                  <div key={`flag-${index}`} className="flex gap-2">
                    <Input
                      value={flag.value || ''}
                      onChange={(e) => updateChromeFlag(index, e.target.value)}
                      placeholder="--flag-name=value"
                      disabled={!enabled}
                      className="flex-1"
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => removeChromeFlag(index)}
                      disabled={!enabled || chromeFlags.length === 1}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={addChromeFlag}
                  disabled={!enabled}
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Add Flag
                </Button>
              </div>
            </div>

            {/* Info Alert */}
            <Alert>
              <InfoIcon className="h-4 w-4" />
              <AlertDescription>
                <div className="space-y-2">
                  <p>
                    These settings help bypass bot detection by customizing browser fingerprints.
                    Common flags include:
                  </p>
                  <ul className="list-disc list-inside text-sm space-y-1">
                    <li><code>--disable-blink-features=AutomationControlled</code> - Hide automation indicators</li>
                    <li><code>--disable-dev-shm-usage</code> - Prevent shared memory issues</li>
                    <li><code>--no-sandbox</code> - Disable sandbox (use with caution)</li>
                  </ul>

                </div>
              </AlertDescription>
            </Alert>

            {/* Save Button */}
            <div className="flex justify-end">
              <Button
                onClick={handleSave}
                disabled={!hasChanges || updateSuite.isPending}
              >

                <Save className="h-4 w-4 mr-2" />
                {updateSuite.isPending ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>

            {updateSuite.isError && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                  Failed to save browser settings. Please try again.
                </AlertDescription>
              </Alert>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
