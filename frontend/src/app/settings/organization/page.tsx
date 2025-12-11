'use client';

import { useState, useEffect } from 'react';
import { Building } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@shared/ui/button';
import { ImageUpload } from '@shared/ui/image-upload';
import { FormField, FormInput } from '@shared/ui/form-field';
import { useSessionCtx } from '@shared/context';
import {
  useUpdateOrganization,
  useUploadOrganizationLogo
} from '@/features/organizations/hooks';
import {  OrganizationUpdate } from '@/generated';

export default function OrganizationPage() {
  const { currentOrg, isLoading, refreshSession } = useSessionCtx();

  const [formData, setFormData] = useState<Partial<OrganizationUpdate>>({
    name: '',
    logo_url: '',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const updateOrgMutation = useUpdateOrganization(currentOrg?.id || 0);
  const uploadLogoMutation = useUploadOrganizationLogo(currentOrg?.id || 0);

  // Populate form when org data is loaded
  useEffect(() => {
    if (currentOrg) {
      setFormData({
        name: currentOrg.name || '',
        logo_url: currentOrg.logo_url || '',
      });
    }
  }, [currentOrg]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentOrg) return;

    setIsSubmitting(true);

    try {
      await updateOrgMutation.mutateAsync({
        name: formData.name,
        logo_url: formData.logo_url,
      });

      await refreshSession();
      // Toast is handled by the mutation
    } catch (error) {
      console.error('Failed to update organization:', error);
      // Error toast is handled by the mutation
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  // Handle logo upload
  const handleLogoUpload = async (imageDataUrl: string) => {
    try {
      if (!currentOrg) return;

      const { url } = await uploadLogoMutation.mutateAsync(imageDataUrl);

      // Update the organization with the new logo URL
      await updateOrgMutation.mutateAsync({
        ...formData,
        logo_url: url
      });

      setFormData(prev => ({ ...prev, logo_url: url }));
      await refreshSession();
      toast.success('Organization logo updated successfully');
    } catch (error) {
      console.error('Failed to upload logo:', error);
      toast.error('Failed to upload logo. Please try again.');
    }
  };

  // Handle logo removal
  const handleLogoRemove = async () => {
    try {
      setFormData(prev => ({ ...prev, logo_url: '' }));

      // Automatically update the organization to remove the logo
      if (currentOrg) {
        await updateOrgMutation.mutateAsync({
          ...formData,
          logo_url: ''
        });
        await refreshSession();
      }
    } catch (error) {
      console.error('Failed to remove logo:', error);
      // Error toast is handled by the mutation
    }
  };

  if (isLoading && !currentOrg) {
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-12 w-48 rounded bg-gray-200"></div>
        <div className="h-64 rounded bg-gray-200"></div>
      </div>
    );
  }

  if (!currentOrg) {
    return (
      <div className="py-12 text-center">
        <p>No organization selected.</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[100%] items-start justify-start gap-6 px-2 text-zinc-800">

      <form onSubmit={handleSubmit}>
        <div className="mb-6">
          <ImageUpload
            currentImage={formData.logo_url || undefined}
            onImageUpload={handleLogoUpload}
            onImageRemove={handleLogoRemove}
            shape="square"
            size={96}
            placeholderIcon={<Building size={40} className="text-gray-400" />}
            label="Organization Logo"
            description="PNG or JPG, square aspect ratio recommended."
          />
        </div>

        <div className="grid grid-cols-[100%] gap-6">
          <FormField label="Organization Name" required>
            <FormInput
              id="name"
              name="name"
              value={formData.name || ''}
              onChange={handleChange}
              placeholder="Organization Name"
              type="text"
              required
            />
          </FormField>

          <FormField
            label="Organization Slug"
            description="The slug is used in URLs and cannot be changed after creation."
            disabled
          >
            <FormInput value={currentOrg.slug || ''} disabled type="text" />
          </FormField>

          <div className="mt-4 flex justify-end space-x-4 border-t border-gray-200 pt-4">
            <Button
              type="submit"
              disabled={isSubmitting || updateOrgMutation.isPending}
            >
              Save Changes
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
