import { useMyInvitations } from "../hooks";
import { InviteCard } from "./InviteCard";
import { BasicLoader } from '@/shared/ui/loader';
import { EmptyState } from '@/shared/ui/empty-state';
import { Mail } from 'lucide-react';

interface OrganizationInfo {
  [orgId: number]: {
    name: string;
  };
}

// This component would normally fetch this data from the API
// For this example, we're using a mock
const mockOrganizationInfo: OrganizationInfo = {};

export function InvitesList() {
  const { data, isLoading, error } = useMyInvitations();

  if (isLoading) {
    return (
      <div className="flex justify-center items-center p-6">
        <BasicLoader size={24} color="hsl(var(--muted-foreground))" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 mb-4 border border-destructive bg-destructive/10 text-destructive rounded-md">
        <p className="font-medium">Failed to load invitations</p>
        <p className="text-sm mt-1">Please try again later</p>
      </div>
    );
  }

  if (!data?.length) {
    return (
      <EmptyState
        icon={Mail}
        title="No pending invitations"
        description="You'll see organization invitations here when someone invites you to join their team"
        variant="subtle"
        size="sm"
      />
    );
  }

  return (
    <div className="space-y-4">
      {data.map((invite) => (
        <InviteCard
          key={invite.id}
          invite={invite}
          organizationName={mockOrganizationInfo[invite.organization_id]?.name || `Organization #${invite.organization_id}`}
        />
      ))}
    </div>
  );
}
