'use client';

import { Input } from '@shared/ui/input';
import { Label } from '@shared/ui/label';
import { Button } from '@shared/ui/button';
import { Checkbox } from '@shared/ui/checkbox';
import { MousePointer } from 'lucide-react';
import { FormProps } from './FormTypes';

export default function ClickForm({
  formData,
  handleInputChange,
  handleCheckboxChange = () => {},
  handleSelectOnPage = () => {},
  handleAIFind = () => {},
  isAIFindLoading = false
}: FormProps) {
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="humanDescription">What should this step do? <span className="text-red-500">*</span></Label>
        <div className="flex mt-1">
          <Input
            id="humanDescription"
            name="humanDescription"
            value={formData.humanDescription || ''}
            onChange={handleInputChange}
            placeholder='e.g. "Click Sign In button"'
            className="flex-1"
          />
        </div>
      </div>

      <div>
        <Label htmlFor="targetDescription">Target Selector <span className="text-red-500">*</span></Label>
        <div className="flex mt-1 items-center space-x-2">
          <Input
            id="targetDescription"
            name="targetDescription"
            value={formData.targetDescription || ''}
            onChange={handleInputChange}
            placeholder="CSS selector or element description"
            className="flex-1"
          />
          <Button
            size="sm"
            type="button"
            onClick={handleSelectOnPage}
            variant="outline"
            title="Pick element on page"
          >
            <MousePointer className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            type="button"
            onClick={handleAIFind}
            variant="outline"
            className="whitespace-nowrap"
            disabled={isAIFindLoading || !(formData.targetDescription || formData.humanDescription)}
            title="Find element using AI"
          >
            {isAIFindLoading ? 'Finding...' : 'AI Find'}
          </Button>
        </div>
      </div>

      <div className="pt-4 space-y-2">
        <div className="flex items-center space-x-2">
          <Checkbox
            id="useVision"
            checked={formData.useVision || false}
            onCheckedChange={(checked) => handleCheckboxChange('useVision', checked === true)}
          />
          <Label htmlFor="useVision">Use Vision</Label>
        </div>
        <div className="flex items-center space-x-2">
          <Checkbox
            id="force"
            checked={formData.force || false}
            onCheckedChange={(checked) => handleCheckboxChange('force', checked === true)}
          />
          <Label htmlFor="force">Force</Label>
        </div>
      </div>
    </div>
  );
}
