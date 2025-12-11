'use client';

import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { useMyInvitations, useAcceptInvitation } from '../hooks';
import { Button } from '@/shared/ui/button';
import { CheckCircle2, XCircle } from 'lucide-react';
import { BasicLoader } from '@/shared/ui/loader';
import * as api from '../api';

export function InvitesModal() {
  const [open, setOpen] = useState(false);
  const { data, isLoading, error, refetch } = useMyInvitations();
  const [processingId, setProcessingId] = useState<number | null>(null);

  const acceptMutation = useAcceptInvitation();

  // Check for invitations and show modal if there are any
  useEffect(() => {
    if (data && data.length > 0) {
      setOpen(true);
    }
  }, [data]);

  // Close modal if no more invites
  useEffect(() => {
    if (data && data.length === 0 && open) {
      setOpen(false);
    }
  }, [data, open]);

  const handleAccept = async (inviteId: number, token: string) => {
    setProcessingId(inviteId);
    try {
      await acceptMutation.mutateAsync(token);
    } finally {
      setProcessingId(null);
      refetch();
    }
  };

  const handleReject = async (inviteId: number, orgId: number) => {
    setProcessingId(inviteId);
    try {
      await api.cancelInvite(orgId, inviteId);
      refetch();
    } catch (error) {
      console.error('Failed to cancel invite:', error);
    } finally {
      setProcessingId(null);
    }
  };

  if (!data || data.length === 0) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-center text-xl">
            {data.length > 1 ? 'Pending Invitations' : 'Organization Invitation'}
          </DialogTitle>
        </DialogHeader>

        <div className="max-h-[60vh] overflow-auto py-4">
          {isLoading ? (
            <div className="flex justify-center items-center p-6">
              <BasicLoader size={24} color="currentColor" className="text-muted-foreground" />
            </div>
          ) : error ? (
            <div className="p-4 border border-destructive bg-destructive/10 text-destructive rounded-md">
              <p className="font-medium">Failed to load invitations</p>
              <p className="text-sm mt-1">Please try again later</p>
            </div>
          ) : (
            <div className="space-y-6">
              {data.map((invite) => (
                <div
                  key={invite.id}
                  className="p-4 border-b last:border-b-0"
                >
                  <div className="mb-3">
                    <h3 className="font-medium">
                      You&apos;ve been invited to join an organization
                    </h3>
                    <p className="text-sm text-muted-foreground mt-1">
                      Organization #{invite.organization_id}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-sm mb-4">
                    <div>
                      <span className="font-semibold">Email:</span>
                      <span className="ml-1">{invite.email}</span>
                    </div>
                    <div>
                      <span className="font-semibold">Role:</span>
                      <span className="ml-1">{invite.role || 'Member'}</span>
                    </div>
                    {invite.expires_at && (
                      <div className="col-span-2">
                        <span className="font-semibold">Expires:</span>
                        <span className="ml-1 text-muted-foreground">
                          {invite.expires_at.toLocaleDateString()}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end gap-3">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleReject(invite.id, invite.organization_id)}
                      disabled={processingId === invite.id}
                      className="flex items-center gap-1"
                    >
                      <XCircle className="h-4 w-4" />
                      Decline
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleAccept(invite.id, invite.token)}
                      disabled={processingId === invite.id}
                      className="flex items-center gap-1"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Accept
                    </Button>
                  </div>

                  {processingId === invite.id && (
                    <div className="mt-2 flex justify-center">
                      <BasicLoader size={16} color="currentColor" className="text-muted-foreground inline-block" />
                      <span className="ml-2 text-xs text-muted-foreground">Processing...</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-center">
          <Button
            variant="outline"
            onClick={() => setOpen(false)}
          >
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
