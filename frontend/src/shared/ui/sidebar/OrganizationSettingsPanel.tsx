import React, { useState, useEffect } from 'react';
import { Building, LinkIcon, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { useSessionCtx } from '@/shared/context';
import {
  useUpdateOrganization,
  useUploadOrganizationLogo,
  useOrganizationPreferences,
  useUpdateOrganizationPreferences,
  useLinearIntegration,
  useLinearTeams,
  useUpdateLinearIntegration
} from '@/features/organizations/hooks';
// import { initiateLinearAuth } from '@/features/organizations/api';
import { Button } from '@shared/ui';
import { FormField, FormInput } from '@shared/ui/form-field';
import { ImageUpload } from '@shared/ui/image-upload';
import { Switch } from '@shared/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/ui/select';
import { Label } from '@shared/ui/label';
import type { OrganizationUpdate, OrganizationPreferences } from '@/generated';

export function OrganizationSettingsPanel() {
  const { currentOrg, refreshSession } = useSessionCtx();
  const [formData, setFormData] = useState<Partial<OrganizationUpdate>>({
    name: '',
    logo_url: '',
  });

  // Organization mutations
  const updateOrg = useUpdateOrganization(currentOrg?.id ?? 0);
  const uploadLogo = useUploadOrganizationLogo(currentOrg?.id ?? 0);

  // Preferences queries and mutations
  const { data: preferences } = useOrganizationPreferences(currentOrg?.id ?? 0);
  const updatePreferences = useUpdateOrganizationPreferences(currentOrg?.id ?? 0);

  // Linear integration queries and mutations
  const { data: linearIntegration, error: linearError } = useLinearIntegration(currentOrg?.id ?? 0);
  // const disconnectLinear = useDisconnectLinear(currentOrg?.id ?? 0);
  const updateLinearIntegration = useUpdateLinearIntegration(currentOrg?.id ?? 0);

  // Linear teams query
  const isLinearConnected = !!(linearIntegration && !linearError);
  const { data: linearTeams = [], isLoading: isLoadingTeams } = useLinearTeams(
    currentOrg?.id ?? 0,
    isLinearConnected
  );

  const [selectedTeamId, setSelectedTeamId] = useState<string>(linearIntegration?.default_team_id || '');

  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (currentOrg) {
      setFormData({ name: currentOrg.name, logo_url: currentOrg.logo_url });
    }
  }, [currentOrg]);

  // Update selected team when integration data changes
  useEffect(() => {
    if (linearIntegration) {
      setSelectedTeamId(linearIntegration.default_team_id || '');
    }
  }, [linearIntegration]);

  if (!currentOrg) return null;

  // Handle team selection
  const handleTeamSelection = async (teamId: string) => {
    try {
      setSelectedTeamId(teamId);
      await updateLinearIntegration.mutateAsync(teamId);
    } catch (error) {
      console.error('Failed to update default team:', error);
      // Revert selection on error
      setSelectedTeamId(linearIntegration?.default_team_id || '');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setBusy(true);
      await updateOrg.mutateAsync({ name: formData.name, logo_url: formData.logo_url });
      await refreshSession();
      toast.success('Organization updated');
    } catch (err) {
      console.error(err);
      toast.error('Update failed');
    } finally {
      setBusy(false);
    }
  };

  const upload = async (dataUrl: string) => {
    try {
      const { url } = await uploadLogo.mutateAsync(dataUrl);

      // Update the organization with the new logo URL
      await updateOrg.mutateAsync({
        ...formData,
        logo_url: url
      });

      setFormData(prev => ({ ...prev, logo_url: url }));
      await refreshSession();
      toast.success('Logo updated');
    } catch {
      toast.error('Upload failed');
    }
  };

  const handlePreferenceChange = async (key: keyof OrganizationPreferences, value: any) => {
    const currentPrefs = preferences || { raw_code: false };
    const updatedPrefs = { ...currentPrefs, [key]: value };
    await updatePreferences.mutateAsync(updatedPrefs);
    await refreshSession(); // Refresh to update preferences in session
  };

  // const handleLinearConnect = () => {
  //   if (currentOrg?.id) {
  //     initiateLinearAuth(currentOrg.id);
  //   }
  // };

  // const handleLinearDisconnect = async () => {
  //   try {
  //     await disconnectLinear.mutateAsync();
  //   } catch (err) {
  //     console.error('Failed to disconnect Linear:', err);
  //   }
  // };

  return (
    <form onSubmit={submit} className="flex flex-col h-full">
      {/* scrollable section */}
      <div className="flex-1 space-y-8 overflow-y-auto">

        {/* Organization Details */}
        <div className="space-y-6">
          <div className="flex items-center gap-2 text-lg font-semibold text-gray-900">
            <Building size={20} />
            Organization Details
          </div>

          <ImageUpload
            currentImage={formData.logo_url || undefined}
            onImageUpload={upload}
            onImageRemove={() => upload('')}
            placeholderIcon={<Building size={40} className="text-gray-400" />}
            shape="square"
            size={96}
          />

          <FormField label="Organization Name" required>
            <FormInput
              name="name"
              value={formData.name || ''}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setFormData({ ...formData, name: e.target.value })
              }
            />
          </FormField>

          <FormField label="Organization Slug" disabled>
            <FormInput value={currentOrg.slug || ''} disabled />
          </FormField>
        </div>

        {/* Organization Preferences */}
        <div className="space-y-6">

          <FormField
            label="Access by default the raw actions"
            description="When enabled, raw code actions will be accessible by default in test creation"
          >
            <Switch
              checked={preferences?.raw_code ?? false}
              onCheckedChange={(checked) => handlePreferenceChange('raw_code', checked)}
              disabled={updatePreferences.isPending}
            />
          </FormField>
        </div>

        {/* Integrations */}
        <div className="space-y-6">
          <div className="flex items-center gap-2 text-lg font-semibold text-gray-900">
            <LinkIcon size={20} />
            Integrations
          </div>

          {/* Linear Integration */}
          <div className="border rounded-lg p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-blue-100 rounded flex items-center justify-center">
                  <ExternalLink size={16} className="text-blue-600" />
                </div>
                <div>
                  <h3 className="font-medium">Linear</h3>
                  <p className="text-sm text-gray-500">
                    Connect your Linear workspace to create issues from test results
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {/* {isLinearConnected ? (
                  <>
                    <span className="text-xs bg-green-100 text-green-700 px-2 py-1 rounded-full">
                      Connected
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleLinearDisconnect}
                      disabled={disconnectLinear.isPending}
                      className="text-red-600 border-red-200 hover:bg-red-50"
                    >
                      <Unlink size={14} className="mr-1" />
                      Disconnect
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleLinearConnect}
                  >
                    <LinkIcon size={14} className="mr-1" />
                    Connect
                  </Button>
                )} */}
              </div>
            </div>

            {isLinearConnected && linearIntegration && (
              <div className="space-y-4">
                <div className="text-sm text-gray-600 bg-gray-50 rounded p-3">
                  <div>Workspace: {linearIntegration.workspace_id}</div>
                  <div>Connected by: User ID {linearIntegration.user_id}</div>
                  {linearIntegration.scopes && (
                    <div>Permissions: {linearIntegration.scopes.join(', ')}</div>
                  )}
                </div>

                {/* Default Team Selection */}
                <div className="space-y-2">
                  <Label htmlFor="linear-team" className="text-sm font-medium">
                    Default Team for Issue Creation
                  </Label>
                  <Select
                    value={selectedTeamId}
                    onValueChange={handleTeamSelection}
                    disabled={isLoadingTeams}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder={isLoadingTeams ? "Loading teams..." : "Select a team"} />
                    </SelectTrigger>
                    <SelectContent>
                      {linearTeams.map((team: any) => (
                        <SelectItem key={team.id} value={team.id}>
                          {team.name} ({team.key})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-gray-500">
                    This team will be pre-selected when creating Linear issues from failed tests
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* sticky footer */}
      <div className="flex justify-end border-t border-neutral-200 pt-4 mt-4">
        <Button type="submit" disabled={busy || updateOrg.isPending}>
          Save Changes
        </Button>
      </div>
    </form>
  );
}
