import React, { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { useSessionCtx } from '@/shared/context';
import { useUpdateUserProfile, useUploadProfileImage } from '@/features/organizations/hooks';
import { Button } from '@shared/ui';
import { FormField, FormInput } from '@shared/ui/form-field';
import { ImageUpload } from '@shared/ui/image-upload';
import type { UserUpdate } from '@/generated';
import { logout } from '@/features/default';
// import { redirect } from 'next/navigation';
// import { logout } from '@/features/default';
export function UserSettingsPanel() {
  const { user } = useSessionCtx();
  const [formData, setFormData] = useState<UserUpdate>({
    first_name: '',
    last_name: '',
    profile_picture_url: '',
  });
  const [busy, setBusy] = useState(false);
  const { mutateAsync: updateUser } = useUpdateUserProfile();
  const { mutateAsync: uploadImage } = useUploadProfileImage();
  // const { mutateAsync: logout } = useLogout();
  useEffect(() => {
    if (user) {
      setFormData({
        first_name: user.first_name ?? '',
        last_name: user.last_name ?? '',
        profile_picture_url: user.profile_picture_url ?? '',
      });
    }
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setBusy(true);
      await updateUser(formData);
      toast.success('Profile updated');
    } catch (err) {
      console.error(err);
      toast.error('Update failed');
    } finally {
      setBusy(false);
    }
  };

  const handleImageUpload = async (dataUrl: string) => {
    try {
      const { url } = await uploadImage(dataUrl);
      await updateUser({ ...formData, profile_picture_url: url });
      setFormData(prev => ({ ...prev, profile_picture_url: url }));
      toast.success('Image uploaded');
    } catch {
      toast.error('Upload failed');
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col h-full">
      {/* scrollable content */}
      <div className="flex-1 space-y-6 overflow-y-auto">
        <ImageUpload
          currentImage={formData.profile_picture_url || undefined}
          onImageUpload={handleImageUpload}
          onImageRemove={() => handleImageUpload('')}
          shape="circle"
          size={96}
        />
        <div className="grid gap-6 sm:grid-cols-2">
          <FormField label="First Name" required>
            <FormInput
              name="first_name"
              value={formData.first_name!}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, first_name: e.target.value })}
            />
          </FormField>
          <FormField label="Last Name" required>
            <FormInput
              name="last_name"
              value={formData.last_name!}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFormData({ ...formData, last_name: e.target.value })}
            />
          </FormField>
          <FormField label="Email" disabled>
            <FormInput value={user?.email ?? ''} disabled />
          </FormField>

        </div>

      </div>

      {/* sticky footer */}
      <div className="flex justify-end gap-x-4 border-t border-neutral-200 pt-4 mt-4">
        <Button variant="destructive" onClick={async () => {
          try {
            // Call logout API endpoint (clears server-side cookies)
            await logout();

            // Clear any client-side storage
            // Clear localStorage
            localStorage.clear();

            // Clear sessionStorage
            sessionStorage.clear();

            // Clear all cookies accessible from JavaScript
            document.cookie.split(";").forEach((c) => {
              document.cookie = c.replace(/^ +/, "").replace(/=.*/, "=;expires=" + new Date().toUTCString() + ";path=/");
            });

            // Force hard navigation to ensure clean state
            window.location.href = "/login";
          } catch (error) {
            console.error('Logout error:', error);
            // Even if logout fails, still redirect to login
            window.location.href = "/login";
          }
        }}>
          Logout
        </Button>
        <Button type="submit" disabled={busy}>
          Save Changes
        </Button>

      </div>
    </form >
  );
}
