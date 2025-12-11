'use client';

import { Input } from '@shared/ui/input';
import { Label } from '@shared/ui/label';
import { FormData } from './FormTypes';

interface NavigateFormProps {
  formData: FormData;
  handleInputChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => void;
}

export default function NavigateForm({ formData, handleInputChange }: NavigateFormProps) {
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor="url">URL <span className="text-red-500">*</span></Label>
        <div className="flex">
          <Input
            id="url"
            name="url"
            value={formData.url || ''}
            onChange={handleInputChange}
            placeholder="https://example.com"
            required
            className="flex-1"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="timeout">Timeout (ms)</Label>
        <Input
          id="timeout"
          name="timeout"
          type="number"
          value={formData.timeout || ''}
          onChange={handleInputChange}
          placeholder="30000"
        />
      </div>
    </>
  );
}
