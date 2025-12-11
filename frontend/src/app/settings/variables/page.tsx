'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Plus, Search, EyeOff, Trash2, Edit2, FileDown, FileUp } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Badge } from '@/shared/ui/badge';
import { toast } from 'sonner';
import { OrganizationsApi, OrganizationVariable } from '@/generated';
import { apiConfig } from '@/shared/api/client';
import { useSessionCtx } from '@/shared/context';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Label } from '@/shared/ui/label';
import { Textarea } from '@/shared/ui/textarea';
import { Checkbox } from '@/shared/ui/checkbox';
import { Switch } from '@/shared/ui/switch';
import { cn } from '@/shared/utils';
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell } from '@shared/ui/table';
import { TableEmptyState } from '@/shared/ui/table-empty-state';
import { Title } from '@/shared/ui/Title';
import { Variable } from 'lucide-react';

interface VariableFormData {
  name: string;
  value: string;
  description: string;
  is_secret: boolean;
}

export default function VariablesSettingsPage() {
  const { currentOrg } = useSessionCtx();
  const [variables, setVariables] = useState<Record<string, OrganizationVariable>>({});
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSecrets, setShowSecrets] = useState(false);
  const [editingVariable, setEditingVariable] = useState<string | null>(null);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deletingVariable, setDeletingVariable] = useState<string | null>(null);
  const [formData, setFormData] = useState<VariableFormData>({
    name: '',
    value: '',
    description: '',
    is_secret: false,
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const orgsApi = useMemo(() => new OrganizationsApi(apiConfig), []);

  const fetchVariables = useCallback(async () => {
    if (!currentOrg?.id) return;

    try {
      setLoading(true);
      const response = await orgsApi.getOrganizationVariablesApiV1OrgsOrgIdVariablesGet({
        orgId: currentOrg.id,
        includeSecrets: showSecrets
      });
      setVariables(response.variables || {});
    } catch (error) {
      console.error('Failed to fetch variables:', error);
      toast.error('Failed to load variables');
    } finally {
      setLoading(false);
    }
  }, [currentOrg?.id, orgsApi, showSecrets]);

  useEffect(() => {
    if (currentOrg?.id) {
      fetchVariables();
    }
  }, [currentOrg?.id, showSecrets, fetchVariables]);

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};

    if (!formData.name) {
      errors.name = 'Variable name is required';
    } else if (!formData.name.match(/^[A-Z][A-Z0-9_]*$/)) {
      errors.name = 'Variable name must be uppercase letters, numbers, and underscores only, starting with a letter';
    }

    if (!formData.value) {
      errors.value = 'Variable value is required';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleAddVariable = async () => {
    if (!currentOrg?.id || !validateForm()) return;

    try {
      await orgsApi.addOrUpdateOrganizationVariableApiV1OrgsOrgIdVariablesVariableNamePost({
        orgId: currentOrg.id,
        variableName: formData.name,
        organizationVariable: {
          name: formData.name,
          value: formData.value,
          description: formData.description || undefined,
          is_secret: formData.is_secret,
        }
      });

      toast.success('Variable added successfully');

      setShowAddDialog(false);
      setFormData({ name: '', value: '', description: '', is_secret: false });
      setFormErrors({});
      fetchVariables();
    } catch (error: any) {
      console.error('Failed to add variable:', error);
      toast.error(error.response?.data?.detail || 'Failed to add variable');
    }
  };

  const handleEditVariable = async () => {
    if (!currentOrg?.id || !editingVariable || !validateForm()) return;

    try {
      await orgsApi.addOrUpdateOrganizationVariableApiV1OrgsOrgIdVariablesVariableNamePost({
        orgId: currentOrg.id,
        variableName: editingVariable,
        organizationVariable: {
          name: formData.name,
          value: formData.value,
          description: formData.description || undefined,
          is_secret: formData.is_secret,
        }
      });

      toast.success('Variable updated successfully');

      setShowEditDialog(false);
      setEditingVariable(null);
      setFormData({ name: '', value: '', description: '', is_secret: false });
      setFormErrors({});
      fetchVariables();
    } catch (error: any) {
      console.error('Failed to update variable:', error);
      toast.error(error.response?.data?.detail || 'Failed to update variable');
    }
  };

  const handleDeleteVariable = async () => {
    if (!currentOrg?.id || !deletingVariable) return;

    try {
      await orgsApi.deleteOrganizationVariableApiV1OrgsOrgIdVariablesVariableNameDelete({
        orgId: currentOrg.id,
        variableName: deletingVariable
      });

      toast.success('Variable deleted successfully');

      setShowDeleteDialog(false);
      setDeletingVariable(null);
      fetchVariables();
    } catch (error: any) {
      console.error('Failed to delete variable:', error);
      toast.error(error.response?.data?.detail || 'Failed to delete variable');
    }
  };

  const handleExport = () => {
    const exportData = Object.entries(variables).map(([name, variable]) => ({
      name,
      value: variable.is_secret ? '***SECRET***' : variable.value,
      description: variable.description,
      is_secret: variable.is_secret,
    }));

    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentOrg?.slug || 'organization'}-variables.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const importData = JSON.parse(e.target?.result as string);

        if (!Array.isArray(importData)) {
          throw new Error('Invalid file format');
        }

        // Quick implementation - import all variables
        let successCount = 0;
        let errorCount = 0;

        for (const variable of importData) {
          try {
            // Validate variable structure
            if (!variable.name || !variable.value) {
              errorCount++;
              continue;
            }

            // Validate variable name format
            if (!variable.name.match(/^[A-Z][A-Z0-9_]*$/)) {
              toast.error(`Invalid variable name: ${variable.name}`);
              errorCount++;
              continue;
            }

            // Import the variable
            await orgsApi.addOrUpdateOrganizationVariableApiV1OrgsOrgIdVariablesVariableNamePost({
              orgId: currentOrg!.id,
              variableName: variable.name,
              organizationVariable: {
                name: variable.name,
                value: variable.value,
                description: variable.description || undefined,
                is_secret: variable.is_secret || false,
              }
            });
            successCount++;
          } catch (error) {
            console.error(`Failed to import variable ${variable.name}:`, error);
            errorCount++;
          }
        }

        // Show results
        if (successCount > 0 && errorCount === 0) {
          toast.success(`Successfully imported ${successCount} variables`);
        } else if (successCount > 0 && errorCount > 0) {
          toast.warning(`Imported ${successCount} variables, ${errorCount} failed`);
        } else {
          toast.error(`Failed to import variables`);
        }

        // Refresh the variables list
        if (successCount > 0) {
          fetchVariables();
        }

        // Reset the file input
        event.target.value = '';
      } catch {
        toast.error('Invalid file format');
      }
    };
    reader.readAsText(file);
  };

  const filteredVariables = Object.entries(variables).filter(([name, variable]) => {
    const query = searchQuery.toLowerCase();
    return (
      name.toLowerCase().includes(query) ||
      variable.description?.toLowerCase().includes(query) ||
      (!variable.is_secret && variable.value.toLowerCase().includes(query))
    );
  });

  const maskValue = (value: string, isSecret: boolean): string => {
    if (!isSecret || showSecrets) return value;
    return '••••••••';
  };

  return (
    <div className="space-y-6">
      <div>
        <Title removeMargin title="Organization Variables" />
      </div>

      <div className="flex justify-between items-center gap-4">
        <div className="flex items-center gap-4 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
            <Input
              placeholder="Search variables..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>
          <div className="flex items-center gap-2">
            <Switch
              id="show-secrets"
              checked={showSecrets}
              onCheckedChange={(checked) => {
                setShowSecrets(checked);
                fetchVariables();
              }}
            />
            <Label htmlFor="show-secrets" className="cursor-pointer">
              Show secrets
            </Label>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExport}
            disabled={Object.keys(variables).length === 0}
          >
            <FileDown className="h-4 w-4 mr-2" />
            Export
          </Button>
          <input
            type="file"
            accept=".json"
            onChange={handleImport}
            className="hidden"
            id="import-file"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => document.getElementById('import-file')?.click()}
          >
            <FileUp className="h-4 w-4 mr-2" />
            Import
          </Button>
          <Button onClick={() => setShowAddDialog(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Add Variable
          </Button>
        </div>
      </div>

      <Table>
        <TableHeader>
          <TableRow isHeader>
            <TableHead>Name</TableHead>
            <TableHead>Value</TableHead>
            <TableHead>Description</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Last Updated</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            <TableRow>
              <TableCell colSpan={6} className="text-center py-8 text-gray-500">
                Loading variables...
              </TableCell>
            </TableRow>
          ) : filteredVariables.length === 0 ? (
            <TableEmptyState
              icon={Variable}
              title="No variables found"
              description={
                searchQuery
                  ? `No variables match "${searchQuery}". Try adjusting your search.`
                  : 'Create organization-wide variables that can be used in all your tests.'
              }
              colSpan={6}
              action={
                !searchQuery
                  ? {
                      label: "Add Variable",
                      onClick: () => setShowAddDialog(true),
                      variant: "outline"
                    }
                  : undefined
              }
            />
          ) : (
            filteredVariables.map(([name, variable]) => (
              <TableRow key={name}>
                <TableCell className="whitespace-nowrap font-mono font-medium">{name}</TableCell>
                <TableCell className="whitespace-nowrap">
                  <code className={cn(
                    "text-sm",
                    variable.is_secret && !showSecrets && "text-gray-400"
                  )}>
                    {maskValue(variable.value, variable.is_secret || false)}
                  </code>
                </TableCell>
                <TableCell className="whitespace-nowrap text-gray-600">
                  {variable.description || '-'}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {variable.is_secret ? (
                    <Badge variant="secondary" className="gap-1">
                      <EyeOff className="h-3 w-3" />
                      Secret
                    </Badge>
                  ) : (
                    <Badge variant="outline">Text</Badge>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap text-gray-600">
                  {variable.updated_at
                    ? new Date(variable.updated_at).toLocaleDateString()
                    : '-'}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingVariable(name);
                        setFormData({
                          name,
                          value: variable.value,
                          description: variable.description || '',
                          is_secret: variable.is_secret || false,
                        });
                        setShowEditDialog(true);
                      }}
                    >
                      <Edit2 className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setDeletingVariable(name);
                        setShowDeleteDialog(true);
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      {/* Add Variable Dialog */}
      <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Variable</DialogTitle>
            <DialogDescription>
              Create a new organization-wide variable that will be available in all tests.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label padded htmlFor="name">Variable Name</Label>
              <Input
                id="name"
                placeholder="API_KEY"
                value={formData.name}
                onChange={(e) => {
                  setFormData({ ...formData, name: e.target.value.toUpperCase() });
                  setFormErrors({ ...formErrors, name: '' });
                }}
                className={formErrors.name ? 'border-destructive' : ''}
              />
              {formErrors.name && (
                <p className="text-sm text-destructive">{formErrors.name}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label padded htmlFor="value">Value</Label>
              <Textarea
                id="value"
                placeholder="Enter the variable value"
                value={formData.value}
                onChange={(e) => {
                  setFormData({ ...formData, value: e.target.value });
                  setFormErrors({ ...formErrors, value: '' });
                }}
                className={formErrors.value ? 'border-destructive' : ''}
                rows={3}
              />
              {formErrors.value && (
                <p className="text-sm text-destructive">{formErrors.value}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label padded htmlFor="description">Description (optional)</Label>
              <Input
                id="description"
                placeholder="Describe what this variable is used for"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              />
            </div>
            <div className="flex items-center space-x-2">
              <Checkbox
                id="is_secret"
                checked={formData.is_secret}
                onCheckedChange={(checked) =>
                  setFormData({ ...formData, is_secret: checked as boolean })
                }
              />
              <Label
                htmlFor="is_secret"
                className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
              >
                Mark as secret (value will be masked in UI)
              </Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAddDialog(false)}>
              Cancel
            </Button>
            <Button onClick={handleAddVariable}>Add Variable</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Variable Dialog */}
      <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Variable</DialogTitle>
            <DialogDescription>
              Update the value and settings for this variable.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label padded htmlFor="edit-name">Variable Name</Label>
              <Input
                id="edit-name"
                value={formData.name}
                disabled
                className="bg-gray-50"
              />
            </div>
            <div className="space-y-2">
              <Label padded htmlFor="edit-value">Value</Label>
              <Textarea
                id="edit-value"
                placeholder="Enter the variable value"
                value={formData.value}
                onChange={(e) => {
                  setFormData({ ...formData, value: e.target.value });
                  setFormErrors({ ...formErrors, value: '' });
                }}
                className={formErrors.value ? 'border-destructive' : ''}
                rows={3}
              />
              {formErrors.value && (
                <p className="text-sm text-destructive">{formErrors.value}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-description">Description (optional)</Label>
              <Input
                id="edit-description"
                placeholder="Describe what this variable is used for"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              />
            </div>
            <div className="flex items-center space-x-2">
              <Checkbox
                id="edit-is_secret"
                checked={formData.is_secret}
                onCheckedChange={(checked) =>
                  setFormData({ ...formData, is_secret: checked as boolean })
                }
              />
              <Label
                htmlFor="edit-is_secret"
                className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
              >
                Mark as secret (value will be masked in UI)
              </Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowEditDialog(false)}>
              Cancel
            </Button>
            <Button onClick={handleEditVariable}>Update Variable</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Variable</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete the variable &quot;{deletingVariable}&quot;? This action
              cannot be undone and may break tests that depend on this variable.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDeleteDialog(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDeleteVariable}>
              Delete Variable
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
