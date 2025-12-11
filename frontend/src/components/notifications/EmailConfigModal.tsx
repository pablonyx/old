import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@shared/ui/dialog';
import { Button } from '@shared/ui/button';
import { Label } from '@shared/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/ui/select';
import { Switch } from '@shared/ui/switch';
import { Separator } from '@shared/ui/separator';
import { toast } from 'sonner';
import { BasicLoader } from '@/shared/ui/loader';
import { useOrganizationMembers } from '@/features/organizations/hooks';
import { useUpdateGmailIntegration } from '@/features/integrations/hooks';

interface EmailConfigModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: number;
  currentConfig: any;
}

export function EmailConfigModal({
  open,
  onOpenChange,
  orgId,
  currentConfig,
}: EmailConfigModalProps) {
  // const { data: organization } = useOrganization(orgId);
  const updateMutation = useUpdateGmailIntegration(orgId);

  const [enabled, setEnabled] = useState(false);
  const [userId, setUserId] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  // Initialize state from current config
  useEffect(() => {
    if (currentConfig) {
      setEnabled(currentConfig.enabled || false);
      setUserId(currentConfig.user_id?.toString() || '');
    }
  }, [currentConfig]);

  const handleSave = async () => {
    if (enabled && !userId) {
      toast.error('Please select a recipient for email notifications');
      return;
    }

    setIsSaving(true);
    try {
      await updateMutation.mutateAsync({
        user_id: userId ? parseInt(userId) : 0,
        enabled,
      });

      toast.success(enabled ? 'Email notifications enabled' : 'Email notifications updated');
      onOpenChange(false);
    } catch {
      toast.error('Failed to save email configuration');
    } finally {
      setIsSaving(false);
    }
  };

  const { data: members = [] } = useOrganizationMembers(orgId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>Email Notifications</DialogTitle>
          <DialogDescription>
            Configure email notifications for test failures and results
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Enable/Disable Toggle */}
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label className='mb-2' htmlFor="email-enabled">Enable email notifications</Label>
              <p className="text-sm text-gray-500">
                Receive notifications via email when tests fail
              </p>
            </div>
            <Switch
              id="email-enabled"
              checked={enabled}
              onCheckedChange={setEnabled}
            />
          </div>

          <Separator />

          {/* Recipient Selection */}
          <div className="space-y-2">
            <Label className='mb-2' htmlFor="recipient">
              Notification recipient {enabled && <span className="text-red-500">*</span>}
            </Label>
            <Select value={userId} onValueChange={setUserId} disabled={!enabled}>
              <SelectTrigger id="recipient">
                <SelectValue placeholder="Select a team member" />
              </SelectTrigger>
              <SelectContent>
                {members.map((member: any) => (
                  <SelectItem key={member.id} value={member.id.toString()}>
                    {member.first_name && member.last_name
                      ? `${member.first_name} ${member.last_name} (${member.email})`
                      : member.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-sm text-gray-500">
              This user will receive all email notifications for test failures
            </p>
          </div>


        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={isSaving}>
            {isSaving ? (
              <>
                <BasicLoader size={16} color="currentColor" className="inline-block mr-2" />
                Saving...
              </>
            ) : (
              'Save changes'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
