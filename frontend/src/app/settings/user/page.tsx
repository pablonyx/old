'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { User as UserIcon } from 'lucide-react';
import { Button } from '@shared/ui/button';
import { ImageUpload } from '@shared/ui/image-upload';
import { FormField, FormInput } from '@shared/ui/form-field';
import { toast } from 'sonner';
import { useSessionCtx } from '@/shared/context';
import type { UserUpdate } from '@/generated';
import {
  useUpdateUserProfile,
  useUploadProfileImage,
} from '@/features/organizations/hooks';

export default function UserPage() {
  const router = useRouter();
  const { user, isLoading } = useSessionCtx();

  const [formData, setFormData] = useState<UserUpdate>({
    first_name: '',
    last_name: '',
    profile_picture_url: '',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Initialize mutations
  const { mutateAsync: updateUser } = useUpdateUserProfile();
  const { mutateAsync: uploadImage } = useUploadProfileImage();

  // Populate form when user data is loaded
  useEffect(() => {
    if (user) {
      setFormData({
        first_name: user.first_name || '',
        last_name: user.last_name || '',
        profile_picture_url: user.profile_picture_url || '',
      });
    }
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      await updateUser(formData);
      toast.success('Profile updated successfully');
    } catch (error) {
      console.error('Failed to update profile:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  // Handle image upload
  const handleImageUpload = async (imageDataUrl: string) => {
    try {
      const { url } = await uploadImage(imageDataUrl);

      // Update the user profile with the new image URL
      await updateUser({ ...formData, profile_picture_url: url });
      setFormData(prev => ({ ...prev, profile_picture_url: url }));

      // Profile is already updated on the server after upload
      toast.success('Profile picture updated successfully');
    } catch (error) {
      console.error('Failed to upload image:', error);
      toast.error('Failed to upload image. Please try again.');
    }
  };

  // Handle image removal
  const handleImageRemove = async () => {
    try {
      setFormData(prev => ({ ...prev, profile_picture_url: '' }));

      // Automatically update the profile to remove the image
      const updatedData = { ...formData, profile_picture_url: '' };
      await updateUser(updatedData);
      toast.success('Profile picture removed successfully');
    } catch (error) {
      console.error('Failed to remove image:', error);
      toast.error('Failed to remove image. Please try again.');
    }
  };

  if (isLoading && !user) {
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-12 w-48 rounded bg-gray-200"></div>
        <div className="h-64 rounded bg-gray-200"></div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="py-12 text-center">
        <p>You need to be logged in to view this page.</p>
        <Button onClick={() => router.push('/login')} className="mt-4">
          Log In
        </Button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[100%] items-start justify-start gap-6 px-2 text-zinc-800">
      <form onSubmit={handleSubmit}>
        <div className="mb-6">
          <ImageUpload
            currentImage={formData.profile_picture_url || undefined}
            onImageUpload={handleImageUpload}
            onImageRemove={handleImageRemove}
            shape="circle"
            size={96}
            placeholderIcon={<UserIcon size={40} className="text-gray-400" />}
            label="Profile Picture"
            description="JPG, GIF or PNG. Max 1MB."
          />
        </div>

        <div className="grid grid-cols-[100%] gap-6">
          <FormField label="First Name" required>
            <FormInput
              value={formData.first_name || ""}
              name="first_name"
              onChange={handleChange}
              placeholder="First Name"
              type="text"
            />
          </FormField>

          <FormField label="Last Name" required>
            <FormInput
              value={formData.last_name || ""}
              name="last_name"
              onChange={handleChange}
              placeholder="Last Name"
              type="text"
            />
          </FormField>

          <FormField
            label="Email Address"
            required
            disabled
            description="Email is managed by your authentication provider and cannot be changed here."
          >
            <FormInput value={user.email} disabled placeholder="Email Address" type="text" />
          </FormField>

          <div className="mt-4 flex justify-end border-t border-gray-200 pt-4">
            <Button type="submit" disabled={isSubmitting}>
              Save Changes
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
