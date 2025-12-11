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
import { RadioGroup, RadioGroupItem } from '@shared/ui/radio-group';
import { Separator } from '@shared/ui/separator';
import { Checkbox } from '@shared/ui/checkbox';
import { toast } from 'sonner';
import { MessageSquare, AlertCircle } from 'lucide-react';
import { BasicLoader } from '@/shared/ui/loader';
import { Alert, AlertDescription } from '@shared/ui/alert';
import {
  useSlackChannels,
  useSlackUsers,
  useUpdateSlackIntegration,
  useDeleteSlackIntegration,
  useSendSlackTestNotification,
} from '@/features/integrations/hooks';

interface SlackConfigModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: number;
  currentConfig: any;
}

export function SlackConfigModal({
  open,
  onOpenChange,
  orgId,
  currentConfig,
}: SlackConfigModalProps) {
  const [enabled, setEnabled] = useState(false);
  const [notificationType, setNotificationType] = useState<'channel' | 'users'>('channel');
  const [channelId, setChannelId] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  const { data: channels, isLoading: channelsLoading } = useSlackChannels(orgId, {
    enabled: !!currentConfig && open,
  });
  const { data: users, isLoading: usersLoading } = useSlackUsers(orgId, {
    enabled: !!currentConfig && open && notificationType === 'users',
  });

  const updateMutation = useUpdateSlackIntegration(orgId);
  const deleteMutation = useDeleteSlackIntegration(orgId);
  const sendTestMutation = useSendSlackTestNotification(orgId);

  // Initialize state from current config
  useEffect(() => {
    if (currentConfig) {
      setEnabled(currentConfig.enabled || false);
      setNotificationType(currentConfig.notification_type || 'channel');
      setChannelId(currentConfig.channel_id || '');
      setSelectedUserIds(currentConfig.user_ids || []);
    }
  }, [currentConfig]);

  const handleConnect = () => {
    window.location.href = `/api/api/v1/auth/slack/login?org_id=${orgId}`;
  };

  const handleSave = async () => {
    if (enabled) {
      if (notificationType === 'channel' && !channelId) {
        toast.error('Please select a channel for notifications');
        return;
      }
      if (notificationType === 'users' && selectedUserIds.length === 0) {
        toast.error('Please select at least one user for notifications');
        return;
      }
    }

    setIsSaving(true);
    try {
      const selectedChannel = channels?.find(c => c.id === channelId);
      const selectedUsers = users?.filter(u => selectedUserIds.includes(u.id)) || [];

      await updateMutation.mutateAsync({
        enabled,
        notification_type: notificationType,
        channel_id: notificationType === 'channel' ? channelId : undefined,
        channel_name: notificationType === 'channel' ? selectedChannel?.name : undefined,
        user_ids: notificationType === 'users' ? selectedUserIds : undefined,
        user_names: notificationType === 'users' ? selectedUsers.map(u => u.name) : undefined,
      });

      toast.success(enabled ? 'Slack notifications enabled' : 'Slack notifications updated');
      onOpenChange(false);
    } catch {
      toast.error('Failed to save Slack configuration');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      await deleteMutation.mutateAsync();
      toast.success('Slack disconnected successfully');
      onOpenChange(false);
    } catch {
      toast.error('Failed to disconnect Slack');
    }
  };

  const handleTestNotification = async () => {
    try {
      await sendTestMutation.mutateAsync({
        message: 'This is a test notification from Keystone 🚀',
      });
      toast.success('Test notification sent!');
    } catch {
      toast.error('Failed to send test notification');
    }
  };

  const selectedChannel = channels?.find(c => c.id === channelId);
  const showChannelWarning = selectedChannel && !selectedChannel.is_member;

  if (!currentConfig) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[450px]">
          <DialogHeader>
            <DialogTitle>Connect to Slack</DialogTitle>
            <DialogDescription>
              Connect your Slack workspace to receive test notifications
            </DialogDescription>
          </DialogHeader>

          <div className="py-8 text-center space-y-4">
            <MessageSquare className="h-12 w-12 mx-auto text-gray-400" />
            <p className="text-sm text-gray-600">
              Get notified about test failures directly in your Slack channels or via direct messages
            </p>
            <Button onClick={handleConnect} className="gap-2">
              <MessageSquare className="h-4 w-4" />
              Connect Slack Workspace
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[550px]">
        <DialogHeader>
          <DialogTitle>Slack Notifications</DialogTitle>
          <DialogDescription>
            Configure Slack notifications for {currentConfig.workspace_name}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Enable/Disable Toggle */}
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label className='mb-2' htmlFor="slack-enabled">Enable Slack notifications</Label>
              <p className="text-sm text-gray-500">
                Receive notifications in Slack when tests fail
              </p>
            </div>
            <Switch
              id="slack-enabled"
              checked={enabled}
              onCheckedChange={setEnabled}
            />
          </div>

          <Separator />

          {/* Notification Type */}
          <div className="space-y-3">
            <Label className='mb-2' >Send notifications to</Label>
            <RadioGroup
              value={notificationType}
              onValueChange={(value: 'channel' | 'users') => {
                setNotificationType(value);
                setChannelId('');
                setSelectedUserIds([]);
              }}
              disabled={!enabled}
            >
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="channel" id="channel" />
                <Label className="font-normal cursor-pointer" htmlFor="channel">
                  Slack channel
                </Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="users" id="users" />
                <Label className="font-normal cursor-pointer" htmlFor="users">
                  Direct messages to users
                </Label>
              </div>
            </RadioGroup>
          </div>

          {/* Channel Selection */}
          {notificationType === 'channel' && (
            <div className="space-y-2">
              <Label className="mb-2" htmlFor="channel-select">
                Select channel {enabled && <span className="text-red-500">*</span>}
              </Label>
              {channelsLoading ? (
                <div className="flex items-center gap-2 text-gray-600 p-2">
                  <BasicLoader size={16} color="currentColor" className="inline-block" />
                  Loading channels...
                </div>
              ) : (
                <>
                  <Select value={channelId} onValueChange={setChannelId} disabled={!enabled}>
                    <SelectTrigger id="channel-select">
                      <SelectValue placeholder="Select a channel" />
                    </SelectTrigger>
                    <SelectContent>
                      {channels?.map((channel) => (
                        <SelectItem key={channel.id} value={channel.id}>
                          #{channel.name}
                          {channel.is_private && ' (private)'}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {showChannelWarning && (
                    <Alert className="mt-2">
                      <AlertCircle className="h-4 w-4" />
                      <AlertDescription>
                        The Keystone bot needs to be added to this channel to send messages.
                        Invite @keystone to #{selectedChannel.name} to enable notifications.
                      </AlertDescription>
                    </Alert>
                  )}
                </>
              )}
            </div>
          )}

          {/* User Selection */}
          {notificationType === 'users' && (
            <div className="space-y-2">
              <Label>
                Select users {enabled && <span className="text-red-500">*</span>}
              </Label>
              {usersLoading ? (
                <div className="flex items-center gap-2 text-gray-600 p-2">
                  <BasicLoader size={16} color="currentColor" className="inline-block" />
                  Loading users...
                </div>
              ) : (
                <div className="border rounded-md max-h-48 overflow-y-auto">
                  {users?.map((user) => (
                    <label
                      key={user.id}
                      className="flex items-center gap-3 p-3 hover:bg-gray-50 cursor-pointer"
                    >
                      <Checkbox
                        checked={selectedUserIds.includes(user.id)}
                        onCheckedChange={(checked) => {
                          if (checked) {
                            setSelectedUserIds([...selectedUserIds, user.id]);
                          } else {
                            setSelectedUserIds(selectedUserIds.filter(id => id !== user.id));
                          }
                        }}
                        disabled={!enabled}
                      />
                      <span className="text-sm">
                        {user.real_name || user.name}
                        {user.email && (
                          <span className="text-gray-500 ml-1">({user.email})</span>
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              )}
              {selectedUserIds.length > 0 && (
                <p className="text-sm text-gray-600">
                  Selected {selectedUserIds.length} user{selectedUserIds.length !== 1 ? 's' : ''}
                </p>
              )}
            </div>
          )}

          {/* Test Notification */}
          {enabled && (channelId || selectedUserIds.length > 0) && (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription className="flex items-center justify-between">
                <span>Test your configuration</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleTestNotification}
                  disabled={sendTestMutation.isPending}
                >
                  {sendTestMutation.isPending ? (
                    <>
                      <BasicLoader size={12} color="currentColor" className="inline-block mr-2" />
                      Sending...
                    </>
                  ) : (
                    'Send test'
                  )}
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </div>

        <div className="flex items-center justify-between gap-4 pt-4">
          <Button
            variant="destructive"
            onClick={handleDisconnect}
            disabled={deleteMutation.isPending}
          >
            Disconnect
          </Button>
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
