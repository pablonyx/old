import { useState } from 'react';
import { ChannelCard } from './ChannelCard';
import { EmailConfigModal } from './EmailConfigModal';
import { SlackConfigModal } from './SlackConfigModal';
import { Mail, MessageSquare } from 'lucide-react';
import { useOrganization } from '@/features/organizations/hooks';
import { useSession } from '@/features/default';
import {
  useGmailIntegration,
  useSlackIntegration,
} from '@/features/integrations/hooks';

export function NotificationChannels() {
  const { data: session } = useSession();
  const { data: organization } = useOrganization(session?.user?.default_org_id || 0);
  const orgId = organization?.id;

  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [slackModalOpen, setSlackModalOpen] = useState(false);

  // Fetch integration data
  const { data: gmailData } = useGmailIntegration(orgId ?? 0, { enabled: !!orgId });
  const { data: slackData } = useSlackIntegration(orgId ?? 0, { enabled: !!orgId });

  // Email channel status
  const emailStatus = gmailData?.enabled ? 'active' : gmailData ? 'inactive' : 'not-configured';
  const emailRecipient = gmailData?.primary_email || 'Not configured';

  // Slack channel status
  const slackStatus = slackData?.enabled ? 'active' : slackData ? 'inactive' : 'not-configured';
  const slackDestination = slackData?.channel_name
    ? `#${slackData.channel_name}`
    : slackData?.user_names?.length
    ? `${slackData.user_names.length} users`
    : 'Not configured';

  return (
    <>
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-2 xl:grid-cols-2 max-w-5xl auto-rows-fr">
        <ChannelCard
          icon={<Mail className="h-5 w-5" />}
          title="Email Notifications"
          status={emailStatus}
          statusText={
            emailStatus === 'active'
              ? 'Active'
              : emailStatus === 'inactive'
              ? 'Disabled'
              : 'Not Set Up'
          }
          description={emailStatus !== 'not-configured' ? `Recipient: ${emailRecipient}` : undefined}
          onConfigure={() => setEmailModalOpen(true)}
          configureText={emailStatus === 'not-configured' ? 'Set Up' : 'Configure'}
        />

        <ChannelCard
          icon={<MessageSquare className="h-5 w-5" />}
          title="Slack Notifications"
          status={slackStatus}
          statusText={
            slackStatus === 'active'
              ? 'Active'
              : slackStatus === 'inactive'
              ? 'Disabled'
              : 'Not Connected'
          }
          description={
            slackStatus !== 'not-configured'
              ? slackData?.workspace_name
                ? `${slackData.workspace_name} • ${slackDestination}`
                : slackDestination
              : undefined
          }
          onConfigure={() => setSlackModalOpen(true)}
          configureText={slackStatus === 'not-configured' ? 'Connect Slack' : 'Configure'}
        />
      </div>

      {/* Modals */}
      <EmailConfigModal
        open={emailModalOpen}
        onOpenChange={setEmailModalOpen}
        orgId={orgId || 0}
        currentConfig={gmailData}
      />

      <SlackConfigModal
        open={slackModalOpen}
        onOpenChange={setSlackModalOpen}
        orgId={orgId || 0}
        currentConfig={slackData}
      />
    </>
  );
}
