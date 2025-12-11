import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@shared/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@shared/ui/tabs';
import { UserSettingsPanel } from './UserSettingsPanel';
import { OrganizationSettingsPanel } from './OrganizationSettingsPanel';
import { MembersPanel } from './MembersPanel';

interface ManageOrganizationModalProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}

export function ManageOrganizationModal({
  open,
  onOpenChange,
}: ManageOrganizationModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-full max-w-3xl overflow-y-auto">
        <DialogHeader className="mb-4">
          <DialogTitle>Organization Settings</DialogTitle>
          <DialogDescription>
            Manage your profile, organization details, and members—all in one place.
          </DialogDescription>
        </DialogHeader>

        {/* tabs */}
        <Tabs
          defaultValue="user"
          className="flex flex-col h-[50vh] max-h-[800px] w-full"
        >
          <TabsList className="flex w-fit">
            <TabsTrigger value="user">User</TabsTrigger>
            <TabsTrigger value="organization">Organization</TabsTrigger>
            <TabsTrigger value="members">Invites & Members</TabsTrigger>
          </TabsList>

          <TabsContent value="user" className="flex-1 overflow-y-hidden pt-6">
            <UserSettingsPanel />
          </TabsContent>

          <TabsContent value="organization" className="flex-1 overflow-y-hidden pt-6">
            <OrganizationSettingsPanel />
          </TabsContent>

          <TabsContent value="members" className="flex-1 overflow-y-hidden pt-6">
            <MembersPanel />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
