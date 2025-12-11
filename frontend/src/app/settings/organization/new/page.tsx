'use client';

import { useState } from 'react';
import { useSession } from '@/features/default';
import { useRouter } from 'next/navigation';
import { Building, Camera } from 'lucide-react';
import Image from 'next/image';
import { createOrganization } from '@/features/organizations';

export default function NewOrganizationPage() {
  const router = useRouter();
  const { refreshSession } = useSession();

  const [formData, setFormData] = useState<{
    name: string;
    logo_url?: string;
  }>({
    name: '',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMessage('');

    try {
      await createOrganization({
        name: formData.name,
        logo_url: formData.logo_url,
      });

      await refreshSession();

      // Redirect to the new organization's settings page
      router.push(`/settings/organization`);
    } catch (error: Error | unknown) {
      console.error('Failed to create organization:', error);
      const errorMsg =
        error instanceof Error ? error.message : 'Failed to create organization. Please try again.';
      setErrorMessage(errorMsg);
      setIsSubmitting(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  // Placeholder for logo upload
  const handleLogoUpload = () => {
    // In a real implementation, this would handle file upload to a storage service TODO
    // and then update the logo_url
    alert('Logo upload would be implemented here');
  };

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6">
        <h2 className="mb-1 text-xl font-semibold">Create New Organization</h2>
        <p className="text-gray-500">Set up a new workspace for your team.</p>
      </div>

      {errorMessage && (
        <div className="mb-6 rounded border border-red-200 bg-red-50 p-3 text-red-700">
          {errorMessage}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="flex items-center space-x-6">
          <div className="relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-lg border bg-gray-100">
            {formData.logo_url ? (
              <Image
                src={formData.logo_url}
                alt="Organization Logo"
                width={96}
                height={96}
                className="h-full w-full object-cover"
              />
            ) : (
              <Building size={40} className="text-gray-400" />
            )}
            <button
              type="button"
              onClick={handleLogoUpload}
              className="absolute right-0 bottom-0 rounded-full bg-white p-1.5 shadow-md hover:bg-gray-50"
            >
              <Camera size={16} className="text-gray-700" />
            </button>
          </div>
          <div>
            <h3 className="font-medium">Organization Logo</h3>
            <p className="mt-1 text-sm text-gray-500">
              PNG or JPG, square aspect ratio recommended.
            </p>
            <button
              type="button"
              onClick={handleLogoUpload}
              className="mt-2 text-sm text-blue-600 hover:text-blue-800"
            >
              Upload logo
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="name" className="mb-1 block text-sm font-medium text-gray-700">
            Organization Name *
          </label>
          <input
            type="text"
            id="name"
            name="name"
            value={formData.name}
            onChange={handleChange}
            placeholder="My Team"
            className="block w-full rounded-md border border-gray-300 px-3 py-2 shadow-sm focus:border-blue-500 focus:ring-blue-500"
            required
          />
          <p className="mt-1 text-xs text-gray-500">
            This name will be used throughout the platform and be visible to all members.
          </p>
        </div>

        <div className="flex justify-end space-x-4 border-t border-gray-200 pt-4">
          <button
            type="button"
            className="rounded border border-gray-300 px-4 py-2 text-gray-700 hover:bg-gray-50"
            onClick={() => router.push('/settings/organization')}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? 'Creating...' : 'Create Organization'}
          </button>
        </div>
      </form>
    </div>
  );
}
