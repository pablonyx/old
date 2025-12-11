import React, { useState } from 'react';
import { Building } from 'lucide-react';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@shared/ui/dialog';
import { Button } from '@shared/ui';
import { FormField, FormInput } from '@shared/ui/form-field';
import { ImageUpload } from '@shared/ui/image-upload';
import { createOrganization } from '@/features/organizations';
import { useSessionCtx } from '@/shared/context';
import { switchOrganization } from '@/features/users/api';

interface CreateOrganizationModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateOrganizationModal({
  open,
  onOpenChange,
}: CreateOrganizationModalProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { refreshSession } = useSessionCtx();
  const [formData, setFormData] = useState({
    name: '',
    logo_url: '',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.name.trim()) {
      toast.error('Organization name is required');
      return;
    }

    setIsSubmitting(true);

    try {
      // Create organization
      const newOrg = await createOrganization({
        name: formData.name.trim(),
        // Don't include logo_url in creation, upload after
      });

      // Refresh session to get updated memberships
      await refreshSession();

      // Switch to the new organization
      await switchOrganization(newOrg.id.toString());

      // Clear all cached data
      queryClient.clear();

      // Final session refresh
      await refreshSession();

      toast.success('Organization created successfully');

      // Reset form
      setFormData({ name: '', logo_url: '' });

      // Close modal
      onOpenChange(false);

      // Navigate to suites page of new org
      router.push('/suites');
    } catch (error) {
      console.error('Failed to create organization:', error);
      toast.error('Failed to create organization');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogoUpload = async (dataUrl: string) => {
    // For now, just store the data URL
    // In a real implementation, this would upload to S3
    setFormData(prev => ({ ...prev, logo_url: dataUrl }));
    toast.info('Logo upload will be implemented in the next step');
  };

  const handleLogoRemove = () => {
    setFormData(prev => ({ ...prev, logo_url: '' }));
  };

  // Reset form when modal closes
  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      setFormData({ name: '', logo_url: '' });
    }
    onOpenChange(newOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Create New Organization</DialogTitle>
          <DialogDescription>
            Set up a new workspace for your team.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6 mt-4">
          <div className="flex flex-col items-center">
            <ImageUpload
              currentImage={formData.logo_url || undefined}
              onImageUpload={handleLogoUpload}
              onImageRemove={handleLogoRemove}
              placeholderIcon={<Building size={40} className="text-gray-400" />}
              shape="square"
              size={96}
            />
            <p className="mt-2 text-xs text-gray-500 text-center">
              Organization logo (optional)
            </p>
          </div>

          <FormField label="Organization Name" required>
            <FormInput
              name="name"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="My Team"
              autoFocus
            />
          </FormField>

          <div className="flex justify-end gap-3 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || !formData.name.trim()}
            >
              {isSubmitting ? 'Creating...' : 'Create Organization'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
