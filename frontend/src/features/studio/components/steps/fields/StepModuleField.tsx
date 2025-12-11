'use client';

import { useState, useEffect, useCallback } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/ui/select';
import { Label } from '@shared/ui/label';
import { Input } from '@shared/ui/input';
import { Button } from '@shared/ui/button';
import { Plus, X } from 'lucide-react';
import { useStepModules } from '@/features/tests/hooks';

interface StepModuleFieldProps {
  value: {
    moduleSlug?: string;
    parameters?: Record<string, string>;
  };
  onChange: (value: any) => void;
}

export function StepModuleField({ value, onChange }: StepModuleFieldProps) {
  const { data: stepModules, isLoading } = useStepModules();
  const [parameters, setParameters] = useState<Array<{ key: string; value: string }>>(
    Object.entries(value.parameters || {}).map(([key, val]) => ({ key, value: val }))
  );

  // Update parent when parameters change
  const updateParent = useCallback(() => {
    const paramObj = parameters.reduce((acc, param) => {
      if (param.key) {
        acc[param.key] = param.value;
      }
      return acc;
    }, {} as Record<string, string>);

    onChange({
      ...value,
      parameters: paramObj
    });
  }, [parameters, onChange, value]); // Removed value.moduleSlug as it's part of value

  useEffect(() => {
    updateParent();
  }, [parameters, updateParent]);

  const addParameter = () => {
    setParameters([...parameters, { key: '', value: '' }]);
  };

  const removeParameter = (index: number) => {
    setParameters(parameters.filter((_, i) => i !== index));
  };

  const updateParameter = (index: number, field: 'key' | 'value', val: string) => {
    const updated = [...parameters];
    updated[index][field] = val;
    setParameters(updated);
  };

  return (
    <div className="space-y-4">
      {/* Module Selection */}
      <div>
        <Label htmlFor="module-select">Select Step Module</Label>
        <Select
          value={value.moduleSlug || ''}
          onValueChange={(slug) => onChange({ ...value, moduleSlug: slug })}
        >
          <SelectTrigger id="module-select">
            <SelectValue placeholder={isLoading ? 'Loading modules...' : 'Choose a step module'} />
          </SelectTrigger>
          <SelectContent>
            {stepModules?.map((module) => (
              <SelectItem key={module.id} value={module.slug || ''}>
                <div>
                  <div className="font-medium">{module.name}</div>
                  {module.description && (
                    <div className="text-xs text-gray-500">{module.description}</div>
                  )}
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Parameters Configuration */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <Label>Parameters</Label>
          <Button
            size="sm"
            variant="outline"
            onClick={addParameter}
            className="h-7 text-xs"
          >
            <Plus className="h-3 w-3 mr-1" />
            Add Parameter
          </Button>
        </div>

        <div className="space-y-2">
          {parameters.map((param, index) => (
            <div key={index} className="flex gap-2">
              <Input
                placeholder="Parameter name"
                value={param.key}
                onChange={(e) => updateParameter(index, 'key', e.target.value)}
                className="flex-1"
              />
              <Input
                placeholder="Value"
                value={param.value}
                onChange={(e) => updateParameter(index, 'value', e.target.value)}
                className="flex-1"
              />
              <Button
                size="icon"
                variant="ghost"
                onClick={() => removeParameter(index)}
                className="h-9 w-9"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}

          {parameters.length === 0 && (
            <div className="text-sm text-gray-500 text-center py-4 border border-dashed rounded">
              No parameters configured. Click &quot;Add Parameter&quot; to add input values.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
