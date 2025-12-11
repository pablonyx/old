'use client';

import { useState, useEffect, useRef } from 'react';
import { Input } from '@shared/ui/input';
import { Label } from '@shared/ui/label';
import { Button } from '@shared/ui/button';
import { MousePointer, Search, Check, CheckCircle, AlertCircle, Code } from 'lucide-react';
import  { BasicLoader } from '@/shared/ui/loader';
import { FieldProps } from './BaseField';
import { generateElementDescription, extractDescriptionFromSelector } from '../../../utils/elementDescription';


interface SelectorFieldProps extends FieldProps<string> {
  onPick?: () => void;
  onFind?: (text: string) => Promise<void>;
  stepId?: string;
  cache?: any; // Element cache from validation
  elementDescription?: string; // Human-readable description
  isLocatingElement?: boolean; // Global loading state from AI locate
}

export const SelectorField = ({
  label,
  value,
  onChange,
  onPick,
  onFind,
  required = false,
  disabled = false,
  stepId,
  cache,
  elementDescription: providedDescription,
  isLocatingElement = false,
}: SelectorFieldProps) => {
  const [isValidating, setIsValidating] = useState(false);
  const [validationStatus, setValidationStatus] = useState<'valid' | 'invalid' | null>(null);

  const [description, setDescription] = useState('');
  const [isEditingDescription, setIsEditingDescription] = useState(false);
  const [inputMode, setInputMode] = useState<'description' | 'css'>('description');
  const [cssSelector, setCssSelector] = useState('');
  const isChangingSelection = useRef(false);

  // Generate or use provided description
  useEffect(() => {
    if (providedDescription) {
      setDescription(providedDescription);
    } else if (cache) {
      setDescription(generateElementDescription(cache));
    } else if (value) {
      // Try to extract description from selector
      const extracted = extractDescriptionFromSelector(value);
      setDescription(extracted || '');
      // If we have a CSS selector, show it in CSS mode
      if (value.startsWith('#') || value.startsWith('.') || value.includes('[') || value.includes('>')) {
        setCssSelector(value);
      }
    }
  }, [cache, providedDescription, value]);

  // Set validation status based on cache
  useEffect(() => {
    // If we have cache with a valid selector that matches current value
    if (cache && cache.selector && cache.selector === value) {
      // Cache is valid and matches current value
      setValidationStatus('valid');
      return; // Don't re-validate
    }

    // If cache exists but doesn't match current value, it's stale
    if (cache && cache.selector && value && cache.selector !== value) {
      // Cache is stale, clear validation and continue to revalidate below
      setValidationStatus(null);
      // Don't return - continue to validation logic
    }

    // If value is empty but we have a selector in cache, populate it
    // UNLESS the user is intentionally changing the selection
    if (!value && cache && cache.selector && !isChangingSelection.current) {
      onChange(cache.selector);
      setValidationStatus('valid');
      return;
    }

    // If cache is null/empty and value is empty, set validation to null
    if (!cache && !value) {
      setValidationStatus(null);
      return;
    }

    // Reset the changing flag after processing
    if (isChangingSelection.current && !value) {
      isChangingSelection.current = false;
    }

    // Only validate if we have a value but no cache
    if (value && !cache) {
      // Trigger validation if we have a value but no cache
      if (value?.trim() && stepId) {
        setIsValidating(true);
        // Dispatch validation event
        const event = new CustomEvent('studio:validateSelector', {
          detail: {
            stepId,
            selector: value.trim(),
            onResult: (isValid: boolean, cacheData?: any) => {
              setValidationStatus(isValid ? 'valid' : 'invalid');
              setIsValidating(false);
              // Update description from cache if available
              if (isValid && cacheData && !providedDescription) {
                setDescription(generateElementDescription(cacheData));
              }
            }
          }
        });
        window.dispatchEvent(event);
      }
    }
  }, [cache, value, stepId, providedDescription, onChange]);

  const handleDescriptionSave = () => {
    setIsEditingDescription(false);
    // Optionally trigger AI find if description changed significantly
    if (onFind && description && !value) {
      handleAIFind();
    }
  };

  const handleAIFind = async () => {

    if (!onFind || !description) {
      return;
    }

    try {
      // Don't set local loading state, we're using the global one
      setValidationStatus(null);
      await onFind(description);
      // After AI finds element, validation will be triggered automatically
    } finally {
      // Don't clear loading state here, it's managed globally
    }
  };

  const handleChangeSelection = () => {
    // Mark that we're intentionally changing the selection
    isChangingSelection.current = true;
    // Reset state for new selection
    setValidationStatus(null);
    setDescription('');
    setCssSelector('');
    onChange(''); // Clear the selector

    // Reset the flag after a delay to allow next cache updates to work
    setTimeout(() => {
      isChangingSelection.current = false;
    }, 500);

    // Focus on description input or trigger picker
    if (!onPick) {
      setIsEditingDescription(true);
    }
  };

  const handleCssSelectorSave = () => {
    if (cssSelector.trim()) {
      onChange(cssSelector.trim());
      setIsEditingDescription(false);
    }
  };

  return (
    <div className="space-y-2">
      {/* Header with label */}
      <div className="flex items-center justify-between">
        <Label padded>
          {label}
          {required && <span className="text-red-500 ml-1">*</span>}
        </Label>
      </div>

      {/* Element selection UI */}
      {validationStatus === 'valid' ? (
        /* Element is selected and valid */
        <div className="space-y-2">
          <div className="flex items-center gap-2 p-3 bg-green-50 border border-green-200 rounded-md">
            <CheckCircle className="h-4 w-4 text-green-600 flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium text-green-900">
                Element selected
              </div>
              {description && (
                <div className="text-sm text-green-700 truncate">
                  {description}
                </div>
              )}
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleChangeSelection}
              disabled={disabled}
              className="text-green-700 hover:text-green-800 hover:bg-green-100"
            >
              Change
            </Button>
          </div>
        </div>
      ) : validationStatus === 'invalid' && value ? (
        /* Element selector is invalid */
        <div className="space-y-2">
          <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-md">
            <AlertCircle className="h-4 w-4 text-red-600 flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium text-red-900">
                Element not found
              </div>
              {description && (
                <div className="text-sm text-red-700 truncate">
                  {description}
                </div>
              )}
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleChangeSelection}
              disabled={disabled}
              className="text-red-700 hover:text-red-800 hover:bg-red-100"
            >
              Fix selection
            </Button>
          </div>
        </div>
      ) : (
        /* No element selected yet */
        <div className="space-y-2">
          {/* Mode selector buttons */}
          <div className="flex gap-1 p-1 bg-gray-100 rounded-md">
            <Button
              type="button"
              size="sm"
              variant={inputMode === 'description' ? 'default' : 'ghost'}
              onClick={() => setInputMode('description')}
              className="flex-1"
            >
              <Search className="h-3.5 w-3.5 mr-1" />
              Describe
            </Button>
            <Button
              type="button"
              size="sm"
              variant={inputMode === 'css' ? 'default' : 'ghost'}
              onClick={() => setInputMode('css')}
              className="flex-1"
            >
              <Code className="h-3.5 w-3.5 mr-1" />
              CSS Selector
            </Button>
          </div>

          {isEditingDescription ? (
            /* Editing mode */
            <div className="space-y-2">
              {inputMode === 'description' ? (
                <>
                  <div className="flex gap-2">
                    <Input
                      autoFocus
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleDescriptionSave();
                        } else if (e.key === 'Escape') {
                          setIsEditingDescription(false);
                          setDescription('');
                        }
                      }}
                      placeholder="Describe the element (e.g., 'Submit button', 'Email field')"
                      className="flex-1"
                      disabled={disabled || isLocatingElement}
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      onClick={handleDescriptionSave}
                      disabled={disabled || isLocatingElement}
                    >
                      <Check className="h-4 w-4" />
                    </Button>
                  </div>
                  {onFind && description && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleAIFind}
                      disabled={disabled || isLocatingElement || !description.trim()}
                      className="w-full"
                    >
                      {isLocatingElement ? (
                        <BasicLoader size={4} className="mr-1" />
                      ) : (
                        <Search className="h-3.5 w-3.5 mr-1" />
                      )}
                      Find element
                    </Button>
                  )}
                </>
              ) : (
                /* CSS Selector input */
                <div className="flex gap-2">
                  <Input
                    autoFocus
                    type="text"
                    value={cssSelector}
                    onChange={(e) => setCssSelector(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleCssSelectorSave();
                      } else if (e.key === 'Escape') {
                        setIsEditingDescription(false);
                        setCssSelector('');
                      }
                    }}
                    placeholder="Enter CSS selector (e.g., #submit-btn, .primary-button)"
                    className="flex-1 font-mono text-sm"
                    disabled={disabled}
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    onClick={handleCssSelectorSave}
                    disabled={disabled || !cssSelector.trim()}
                  >
                    <Check className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>
          ) : (
            /* Default state - show input and picker button */
            <div className="flex gap-2">
              {inputMode === 'description' ? (
                <>
                  <Input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    onFocus={() => setIsEditingDescription(true)}
                    placeholder="Describe the element or use picker"
                    className="flex-1"
                    disabled={disabled}
                  />
                  {onPick && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={onPick}
                      disabled={disabled || isLocatingElement}
                      title="Pick element from page"
                    >
                      <MousePointer className="h-4 w-4 mr-1" />
                      Pick from page
                    </Button>
                  )}
                </>
              ) : (
                <Input
                  type="text"
                  value={cssSelector}
                  onChange={(e) => setCssSelector(e.target.value)}
                  onFocus={() => setIsEditingDescription(true)}
                  placeholder="Enter CSS selector"
                  className="flex-1 font-mono text-sm"
                  disabled={disabled}
                />
              )}
            </div>
          )}

          {/* Loading state */}
          {isValidating && (
            <div className="flex items-center gap-2 text-sm text-gray-600">
              <BasicLoader size={16} />
              Validating element...
            </div>
          )}
        </div>
      )}
    </div>
  );
};
