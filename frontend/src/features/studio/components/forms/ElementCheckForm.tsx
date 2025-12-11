'use client';

import { Input } from '@shared/ui/input';
import { Label } from '@shared/ui/label';
import { Button } from '@shared/ui/button';
import { MousePointer } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@shared/ui/select';
import { FormProps } from './FormTypes';

export default function ElementCheckForm({
  formData,
  handleInputChange,
  handleSelectChange = () => {},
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
            placeholder='e.g. "Check if login button exists"'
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

      <div className="space-y-2">
        <Label htmlFor="assertionType">Assertion Type <span className="text-red-500">*</span></Label>
        <Select
          value={formData.assertionType || 'EXISTS'}
          onValueChange={(value) => handleSelectChange('assertionType', value)}
        >
          <SelectTrigger>
            <SelectValue placeholder="Select Assertion Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="EXISTS">Element Exists</SelectItem>
            <SelectItem value="ELEMENT_TEXT">Element Text</SelectItem>
            <SelectItem value="ELEMENT_ATTRIBUTE">Element Attribute</SelectItem>
            <SelectItem value="ELEMENT_STATE">Element State</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {formData.assertionType === 'ELEMENT_TEXT' && (
        <div className="space-y-2">
          <Label htmlFor="expectedValue">Expected Text</Label>
          <Input
            id="expectedValue"
            name="expectedValue"
            value={formData.expectedValue || ''}
            onChange={handleInputChange}
            placeholder="Expected text content"
          />
        </div>
      )}

      {formData.assertionType === 'ELEMENT_ATTRIBUTE' && (
        <>
          <div className="space-y-2">
            <Label htmlFor="attributeName">Attribute Name</Label>
            <Input
              id="attributeName"
              name="attributeName"
              value={formData.attributeName || ''}
              onChange={handleInputChange}
              placeholder="e.g. class, href, data-testid"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="expectedValue">Expected Value</Label>
            <Input
              id="expectedValue"
              name="expectedValue"
              value={formData.expectedValue || ''}
              onChange={handleInputChange}
              placeholder="Expected attribute value"
            />
          </div>
        </>
      )}

      {formData.assertionType === 'ELEMENT_STATE' && (
        <div className="space-y-2">
          <Label htmlFor="elementState">Element State</Label>
          <Select
            value={formData.elementState || 'visible'}
            onValueChange={(value) => handleSelectChange('elementState', value)}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select Element State" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="visible">Visible</SelectItem>
              <SelectItem value="hidden">Hidden</SelectItem>
              <SelectItem value="enabled">Enabled</SelectItem>
              <SelectItem value="disabled">Disabled</SelectItem>
              <SelectItem value="checked">Checked</SelectItem>
              <SelectItem value="unchecked">Unchecked</SelectItem>
              <SelectItem value="editable">Editable</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
}
