import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { MoreHorizontal, Plus, AlertTriangle, Variable } from 'lucide-react';
import { http } from '@/shared/api/client';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { EmptyState } from '@/shared/ui/empty-state';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { Textarea } from '@/shared/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Alert, AlertDescription, AlertTitle } from '@/shared/ui/alert';

interface SuiteVariablesTabProps {
  suiteId: string;
}

interface VariableConfig {
  value: any;
  type: 'string' | 'number' | 'boolean';
  description?: string;
}

interface VariableUsageLocation {
  test_id: number;
  test_name: string;
  step_index: number;
  step_type: string;
  field?: string;
  action: 'set' | 'use';
}

interface EditVariableDialog {
  open: boolean;
  name: string;
  config: VariableConfig;
}

export function SuiteVariablesTab({ suiteId }: SuiteVariablesTabProps) {
  const queryClient = useQueryClient();
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showUsageDialog, setShowUsageDialog] = useState<string | null>(null);
  const [editDialog, setEditDialog] = useState<EditVariableDialog>({
    open: false,
    name: '',
    config: { value: '', type: 'string' }
  });

  // Form state for new/edit variable
  const [varName, setVarName] = useState('');
  const [varValue, setVarValue] = useState('');
  const [varType, setVarType] = useState<'string' | 'number' | 'boolean'>('string');
  const [varDescription, setVarDescription] = useState('');

  // Get suite variables
  const { data: variablesData, isLoading } = useQuery({
    queryKey: ['suite-variables', suiteId],
    queryFn: async () => {
      const response = await http.get(`/api/v1/suites/${suiteId}/variables`);
      return response.data;
    },
    refetchInterval: 60000 // Refresh every minute
  });

  // Create/update variable mutation
  const upsertVariable = useMutation({
    mutationFn: async (params: { name: string, config: VariableConfig }) => {
      await http.post(`/api/v1/suites/${suiteId}/variables`, params);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['suite-variables', suiteId] });
      queryClient.invalidateQueries({ queryKey: ['variables', suiteId] });
      toast.success('Variable saved successfully');
      setShowAddDialog(false);
      setEditDialog({ ...editDialog, open: false });
      resetForm();
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.detail || 'Failed to save variable');
    }
  });

  // Delete variable mutation
  const deleteVariable = useMutation({
    mutationFn: async (varName: string) => {
      await http.delete(`/api/v1/suites/${suiteId}/variables/${varName}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['suite-variables', suiteId] });
      queryClient.invalidateQueries({ queryKey: ['variables', suiteId] });
      toast.success('Variable deleted successfully');
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.detail || 'Failed to delete variable');
    }
  });

  const resetForm = () => {
    setVarName('');
    setVarValue('');
    setVarType('string');
    setVarDescription('');
  };

  const handleEdit = (name: string, config: VariableConfig) => {
    setVarName(name);
    setVarValue(String(config.value));
    setVarType(config.type);
    setVarDescription(config.description || '');
    setEditDialog({ open: true, name, config });
  };

  const handleDelete = (name: string) => {
    if (confirm(`Are you sure you want to delete the variable ${name}?`)) {
      deleteVariable.mutate(name);
    }
  };

  const handleSave = () => {
    const parsedValue = varType === 'number'
      ? Number(varValue)
      : varType === 'boolean'
        ? varValue === 'true'
        : varValue;

    const config: VariableConfig = {
      value: parsedValue,
      type: varType,
      ...(varDescription && { description: varDescription })
    };

    upsertVariable.mutate({ name: varName, config });
  };

  const getVariableUsageCount = (varName: string) => {
    return variablesData?.usage?.[varName]?.length || 0;
  };

  const renderUsageDialog = () => {
    if (!showUsageDialog) return null;

    const usageLocations = variablesData?.usage?.[showUsageDialog] || [];

    return (
      <Dialog open={!!showUsageDialog} onOpenChange={() => setShowUsageDialog(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Usage of {showUsageDialog}</DialogTitle>
            <DialogDescription>
              This variable is referenced in {usageLocations.length} location(s)
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-96 overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Test</TableHead>
                  <TableHead>Step</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Field</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {usageLocations.map((location: VariableUsageLocation, idx: number) => (
                  <TableRow key={idx}>
                    <TableCell>{location.test_name}</TableCell>
                    <TableCell>
                      Step {location.step_index + 1} ({location.step_type})
                    </TableCell>
                    <TableCell>
                      <Badge variant={location.action === 'set' ? 'default' : 'secondary'}>
                        {location.action}
                      </Badge>
                    </TableCell>
                    <TableCell>{location.field || '-'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>
    );
  };

  if (isLoading) {
    return <div>Loading variables...</div>;
  }

  // Find undefined variables (used but not defined)
  const undefinedVariables = Object.entries(variablesData?.usage || {})
    .filter(([varName]) =>
      !variablesData.defined?.[varName] && !variablesData.inherited?.[varName]
    );

  // Check if we have any variables (defined or inherited)
  const hasVariables =
    Object.keys(variablesData?.defined || {}).length > 0 ||
    Object.keys(variablesData?.inherited || {}).length > 0;

  return (
    <>


      {/* Undefined variables warning */}
      {undefinedVariables.map(([varName, locations]) => (
        <Alert key={varName} variant="default" className="border-orange-200 bg-orange-50 mb-4">
          <AlertTriangle className="h-4 w-4 text-orange-600" />
          <AlertTitle>Undefined Variable: {varName}</AlertTitle>
          <AlertDescription>
            Used in {(locations as any[]).length} location(s) but not defined.
            <Button
              size="sm"
              variant="outline"
              className="ml-2"
              onClick={() => {
                setVarName(varName);
                setShowAddDialog(true);
              }}
            >
              Create Variable
            </Button>
          </AlertDescription>
        </Alert>
      ))}

      {!hasVariables && undefinedVariables.length === 0 ? (
        <div className="p-6">
          <EmptyState
            icon={Variable}
            title="No variables defined"
            description="Variables help you reuse values across test steps and scenarios"
            action={{
              label: 'Add Variable',
              onClick: () => setShowAddDialog(true),
            }}
            variant="subtle"
            size="md"
          />
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow isHeader>
              <TableHead>Variable</TableHead>
              <TableHead>Value</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Usage</TableHead>
              <TableHead>Source</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {/* Suite-defined variables */}
            {Object.entries(variablesData?.defined || {}).map(([name, config]: [string, any]) => (
              <TableRow key={name}>
                <TableCell className="font-mono font-medium">{name}</TableCell>
                <TableCell className="max-w-[200px] truncate">
                  {config.value || <span className="text-muted-foreground">(empty)</span>}
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{config.type}</Badge>
                </TableCell>
                <TableCell>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowUsageDialog(name)}
                    disabled={!getVariableUsageCount(name)}
                  >
                    {getVariableUsageCount(name)} references
                  </Button>
                </TableCell>
                <TableCell>
                  <Badge>Suite</Badge>
                </TableCell>
                <TableCell className="text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => handleEdit(name, config)}>
                        Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => handleDelete(name)}
                        className="text-destructive"
                      >
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}

            {/* Organization variables */}
            {Object.entries(variablesData?.inherited || {}).map(([name, value]) => (
              <TableRow key={`org-${name}`} className="opacity-75">
                <TableCell className="font-mono font-medium">{name}</TableCell>
                <TableCell className="max-w-[200px] truncate">{String(value)}</TableCell>
                <TableCell>
                  <Badge variant="outline">string</Badge>
                </TableCell>
                <TableCell>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowUsageDialog(name)}
                    disabled={!getVariableUsageCount(name)}
                  >
                    {getVariableUsageCount(name)} references
                  </Button>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">Organization</Badge>
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setVarName(name);
                      setVarValue(String(value));
                      setVarType('string');
                      setShowAddDialog(true);
                    }}
                  >
                    Override
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {/* Add/Edit Variable Dialog */}
      <Dialog open={showAddDialog || editDialog.open} onOpenChange={(open) => {
        if (!open) {
          setShowAddDialog(false);
          setEditDialog({ ...editDialog, open: false });
          resetForm();
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editDialog.open ? 'Edit Variable' : 'Add Variable'}
            </DialogTitle>
            <DialogDescription>
              Variables can be used in test steps with {`{{VARIABLE_NAME}}`} syntax
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <Label padded htmlFor="var-name">Variable Name</Label>
              <Input
                id="var-name"
                value={varName}
                onChange={(e) => setVarName(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))}
                placeholder="EXAMPLE_VARIABLE"
                disabled={editDialog.open}
              />
              <p className="text-xs text-muted-foreground mt-1">
                Must be UPPERCASE_WITH_UNDERSCORES
              </p>
            </div>

            <div>
              <Label padded htmlFor="var-type">Type</Label>
              <Select value={varType} onValueChange={(v: any) => setVarType(v)}>
                <SelectTrigger id="var-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="string">String</SelectItem>
                  <SelectItem value="number">Number</SelectItem>
                  <SelectItem value="boolean">Boolean</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label padded htmlFor="var-value">Default Value</Label>
              {varType === 'boolean' ? (
                <Select value={varValue} onValueChange={setVarValue}>
                  <SelectTrigger id="var-value">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="true">true</SelectItem>
                    <SelectItem value="false">false</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id="var-value"
                  value={varValue}
                  onChange={(e) => setVarValue(e.target.value)}
                  placeholder={varType === 'number' ? '123' : 'Example value'}
                  type={varType === 'number' ? 'number' : 'text'}
                />
              )}
            </div>

            <div>
              <Label padded htmlFor="var-description">Description (optional)</Label>
              <Textarea
                id="var-description"
                value={varDescription}
                onChange={(e) => setVarDescription(e.target.value)}
                placeholder="What is this variable used for?"
                rows={2}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setShowAddDialog(false);
              setEditDialog({ ...editDialog, open: false });
              resetForm();
            }}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={!varName || varValue === ''}>
              {editDialog.open ? 'Update' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Button className="mt-4" onClick={() => setShowAddDialog(true)}>
        <Plus className="mr-2 h-4 w-4" />
        Add Variable
      </Button>

      {/* Usage Dialog */}
      {renderUsageDialog()}
    </>
  );
}
