'use client';

import { useState, useEffect } from 'react';
import { Shield, Info, ChevronDown, X } from 'lucide-react';
import { Label } from '@/shared/ui/label';
import { Switch } from '@/shared/ui/switch';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { useTests } from '@/features/tests/hooks';

interface AuthModuleSelectorProps {
  suiteId?: number;
  value: {
    default_auth_module_id?: number | null;
    enable_auth_module_reuse?: boolean;
    auth_module_variables?: Record<string, any> | null;
  };
  onChange: (value: AuthModuleSelectorProps['value']) => void;
}

export function AuthModuleSelector({ suiteId, value, onChange }: AuthModuleSelectorProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [variables, setVariables] = useState<Record<string, string>>(
    value.auth_module_variables || {}
  );

  // Fetch all tests and filter for auth modules
  const { data: allTests = [] } = useTests({
    // If we have a suiteId, only show tests from the same organization
    suite_id: suiteId,
  });

  // Filter for auth modules (tests with is_auth_module=true)
  const authModules = allTests.filter((test: any) => test.is_auth_module);

  // Update local variables when value changes
  useEffect(() => {
    setVariables(value.auth_module_variables || {});
  }, [value.auth_module_variables]);

  const handleToggle = (checked: boolean) => {
    onChange({
      ...value,
      enable_auth_module_reuse: checked,
    });
  };

  const handleAuthModuleChange = (authModuleId: string) => {
    onChange({
      ...value,
      default_auth_module_id: authModuleId === 'none' ? null : parseInt(authModuleId),
    });
  };

  const handleVariableChange = (key: string, newValue: string) => {
    const newVariables = { ...variables, [key]: newValue };
    setVariables(newVariables);
    onChange({
      ...value,
      auth_module_variables: newVariables,
    });
  };

  const handleAddVariable = () => {
    const key = prompt('Enter variable name (e.g., USERNAME):');
    if (key && key.trim()) {
      const upperKey = key.trim().toUpperCase();
      if (!variables[upperKey]) {
        handleVariableChange(upperKey, '');
      }
    }
  };

  const handleRemoveVariable = (key: string) => {
    const newVariables = { ...variables };
    delete newVariables[key];
    setVariables(newVariables);
    onChange({
      ...value,
      auth_module_variables: Object.keys(newVariables).length > 0 ? newVariables : null,
    });
  };

  const selectedAuthModule = authModules.find(
    (test) => test.id === String(value.default_auth_module_id)
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-muted-foreground" />
          <Label htmlFor="auth-reuse">Enable Auth Module Reuse</Label>
        </div>
        <Switch
          id="auth-reuse"
          checked={value.enable_auth_module_reuse ?? true}
          onCheckedChange={handleToggle}
        />
      </div>

      {value.enable_auth_module_reuse && (
        <div className="space-y-4 pl-6">
          <div className="space-y-2">
            <Label htmlFor="auth-module">Default Auth Module</Label>
            <Select
              value={value.default_auth_module_id?.toString() || 'none'}
              onValueChange={handleAuthModuleChange}
            >
              <SelectTrigger id="auth-module">
                <SelectValue placeholder="Select an auth module" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                {authModules.map((test) => (
                  <SelectItem key={test.id} value={test.id}>
                    {test.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedAuthModule && (
              <p className="text-sm text-muted-foreground">
                This auth module will run before each test in the suite to handle authentication
              </p>
            )}
          </div>

          {selectedAuthModule && (
            <Collapsible open={isExpanded} onOpenChange={setIsExpanded}>
              <CollapsibleTrigger asChild>
                <Button variant="outline" size="sm" className="w-full justify-between">
                  <span>Auth Variables</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${
                      isExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2 space-y-3">
                <div className="rounded-md bg-muted/50 p-3">
                  <div className="flex items-start gap-2">
                    <Info className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <p className="text-sm text-muted-foreground">
                      Define variables that will be available to the auth module. These can be used
                      for credentials, API keys, or other authentication data.
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  {Object.entries(variables).map(([key, value]) => (
                    <div key={key} className="flex items-center gap-2">
                      <div className="flex-1 grid grid-cols-2 gap-2">
                        <Input value={key} disabled className="font-mono text-sm" />
                        <Input
                          value={value}
                          onChange={(e) => handleVariableChange(key, e.target.value)}
                          placeholder="Variable value"
                          className="font-mono text-sm"
                        />
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleRemoveVariable(key)}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleAddVariable}
                  className="w-full"
                >
                  Add Variable
                </Button>
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
      )}
    </div>
  );
}
