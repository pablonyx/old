import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/shared/ui/card";
import { useAcceptInvitation, useCancelInvite } from "../hooks";
import type { InviteRead } from "@/generated";
import { useState } from "react";

interface InviteCardProps {
  invite: InviteRead;
  organizationName?: string;
  inviterName?: string;
  inviterEmail?: string;
  onAccepted?: () => void;
  onRejected?: () => void;
}

export function InviteCard({
  invite,
  organizationName = "Organization",
  inviterName = "Team Member",
  inviterEmail = "",
  onAccepted,
  onRejected
}: InviteCardProps) {
  const [isProcessing, setIsProcessing] = useState(false);

  const acceptMutation = useAcceptInvitation();
  const rejectMutation = useCancelInvite(invite.organization_id);

  const handleAccept = async () => {
    setIsProcessing(true);
    try {
      await acceptMutation.mutateAsync(invite.token);
      onAccepted?.();
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReject = async () => {
    setIsProcessing(true);
    try {
      await rejectMutation.mutateAsync(invite.id);
      onRejected?.();
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <Card className="w-full">
      <CardHeader>
        <h3 className="text-lg font-semibold">Organization Invitation</h3>
        <p className="text-sm text-muted-foreground">
          You have been invited to join {organizationName}
        </p>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          <p className="text-sm">
            <span className="font-semibold">Email:</span> {invite.email}
          </p>
          <p className="text-sm">
            <span className="font-semibold">Role:</span> {invite.role || 'Member'}
          </p>
          {inviterName && (
            <p className="text-sm">
              <span className="font-semibold">From:</span> {inviterName} {inviterEmail ? `(${inviterEmail})` : ''}
            </p>
          )}
          {invite.expires_at && (
            <p className="text-sm text-muted-foreground">
              Expires: {invite.expires_at.toLocaleDateString()}
            </p>
          )}
        </div>
      </CardContent>
      <CardFooter className="flex justify-end gap-2">
        <Button
          variant="outline"
          onClick={handleReject}
          disabled={isProcessing}
        >
          Decline
        </Button>
        <Button
          onClick={handleAccept}
          disabled={isProcessing}
        >
          Accept
        </Button>
      </CardFooter>
    </Card>
  );
}
