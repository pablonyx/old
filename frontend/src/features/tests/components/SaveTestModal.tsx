'use client';

import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { Checkbox } from '@/shared/ui/checkbox';
import { BasicLoader } from '@/shared/ui/loader';

export interface SaveTestModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: {
    name: string;
    description: string;
    businessLogicDescription: string;
    enableAiFallback: boolean;
  }) => Promise<void>;
  initialName: string;
  initialDescription?: string;
  initialBusinessLogicDescription?: string;
  isGenerating?: boolean;
  isFirstSave?: boolean;
}

export function SaveTestModal({
  isOpen,
  onClose,
  onSave,
  initialName,
  initialDescription = '',
  initialBusinessLogicDescription,
  isGenerating = false,
  isFirstSave = false,
}: SaveTestModalProps) {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [businessLogicDescription, setBusinessLogicDescription] = useState(initialBusinessLogicDescription || '');
  const [enableAiFallback, setEnableAiFallback] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');


  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim()) {
      setError('Test name is required');
      return;
    }

    // Business logic description is only required on first save when AI fallback is enabled
    if (isFirstSave && enableAiFallback && !businessLogicDescription.trim()) {
      setError('Business logic description is required when AI fallback is enabled');
      return;
    }

    setIsSaving(true);
    setError('');

    try {
      await onSave({
        name: name.trim(),
        description: description.trim(),
        businessLogicDescription: businessLogicDescription.trim(),
        enableAiFallback,
      });
    } catch {
      setError('Failed to save test. Please try again.');
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isFirstSave ? 'Save Test for First Time' : 'Save Test'}</DialogTitle>
          <DialogDescription>
            {isFirstSave
              ? 'Provide details about your test. The business logic description helps others understand what this test validates.'
              : 'Update test details and save your changes.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="name">Test Name *</Label>
              <Input
                id="name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError('');
                }}
                placeholder="e.g., User Login Flow"
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="description">Description (optional)</Label>
              <Input
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief description of the test"
              />
            </div>

            <div className="grid gap-2">
              <div className="flex items-center space-x-2 mb-3">
                <Checkbox
                  id="enableAiFallback"
                  checked={enableAiFallback}
                  onCheckedChange={(checked) => setEnableAiFallback(checked === true)}
                />
                <Label htmlFor="enableAiFallback" className="text-sm font-medium cursor-pointer">
                  Enable AI Fallback Assistance
                </Label>
              </div>

              <Label htmlFor="businessLogic">
                Business Logic Description (AI Fallback Context) {isFirstSave && enableAiFallback && '*'}
              </Label>


              <div className="bg-amber-50 border border-amber-200 rounded-md p-3 mb-3">
                <p className="text-sm text-amber-800">
                  <strong>AI Fallback:</strong> If AI Fallback is enabled, this description helps our AI understand your test&apos;s purpose when providing automated assistance or recovering from failures.
                </p>
              </div>


              <Textarea
                id="businessLogic"
                value={businessLogicDescription}
                onChange={(e) => {
                  setBusinessLogicDescription(e.target.value);
                  setError('');
                }}
                placeholder={"e.g., 'Validates that user login works correctly with valid credentials, displays appropriate error messages for invalid credentials, and properly redirects to the dashboard upon success.' This context helps AI understand your test's purpose."
                }
                className="min-h-[100px]"
              />

              <p className="text-xs text-gray-500">
                {enableAiFallback ?
                  "This description provides essential context for AI-powered test assistance, helping it understand what functionality is being validated and under what conditions." :
                  "Documentation only - AI assistance is disabled for this test."
                }
              </p>
            </div>

            {error && <p className="text-sm text-red-500">{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving || isGenerating}>
              {isSaving ? (
                <>
                  <BasicLoader size={16} color="currentColor" className="inline-block mr-2" />
                  Saving...
                </>
              ) : (
                'Save Test'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
