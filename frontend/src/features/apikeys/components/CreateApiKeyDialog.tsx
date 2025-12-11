'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useCreateApiKey } from '../hooks';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/shared/ui/dialog';
import { FormField, FormInput } from '@/shared/ui/form-field';
import { ApiKeyCreatedDisplay } from './ApiKeyCreatedDisplay';
import { ApiKeyCreate, ApiKeyWithSecret } from '@/generated';
import { ApiKeyCreateSchema } from '../models';

interface CreateApiKeyDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CreateApiKeyDialog = ({ isOpen, onClose }: CreateApiKeyDialogProps) => {
  const { register, handleSubmit, reset, formState: { errors } } = useForm<ApiKeyCreate>({
    resolver: zodResolver(ApiKeyCreateSchema),
    defaultValues: {
      name: '',
      expires_at: null,
    },
  });

  const [createdKey, setCreatedKey] = useState<ApiKeyWithSecret | null>(null);
  const { mutateAsync: createKey, isPending } = useCreateApiKey();

  const handleCreateKey = async (data: ApiKeyCreate,) => {
    try {
      const result = await createKey(data);
      setCreatedKey(result);
      reset();
    } catch {
      // Error is handled by the mutation hook
    }
  };

  const handleClose = () => {
    setCreatedKey(null);
    onClose();
    // Reset form after a brief delay to avoid visual glitches
    setTimeout(() => reset(), 300);
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {createdKey ? 'API Key Created' : 'Create New API Key'}
          </DialogTitle>
        </DialogHeader>

        {createdKey ? (
          <ApiKeyCreatedDisplay
            apiKey={createdKey}
            onDone={handleClose}
          />
        ) : (
          <form onSubmit={handleSubmit(handleCreateKey)}>
            <div className="grid gap-4 py-4">
              <FormField label="Key Name">
                <FormInput
                  id="name"
                  placeholder="My API Key"
                  {...register('name')}
                />
                {errors.name && (
                  <p className="mt-1 text-sm text-red-500">{errors.name.message}</p>
                )}
              </FormField>

              {/* Permissions removed */}

              {/* We could add expiration settings here */}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={handleClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? 'Creating...' : 'Create API Key'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};
