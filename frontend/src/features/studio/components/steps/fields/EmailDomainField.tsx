'use client';

import { useState } from 'react';
import { Input } from '@shared/ui/input';
import { Label } from '@shared/ui/label';
import { VariableInput } from '@shared/ui/variable-input';
import { FieldProps } from './BaseField';
import { EMAIL_TEST_DOMAIN } from '@/lib/constants';
import { Info } from 'lucide-react';

interface EmailDomainFieldProps extends FieldProps<string> {
  supportsVariables?: boolean;
}

export const EmailDomainField = ({
  label,
  value,
  onChange,
  required = false,
  disabled = false,
  placeholder = '',
  supportsVariables
}: EmailDomainFieldProps) => {
  const [error, setError] = useState<string | null>(null);

  const validateEmail = (email: string) => {
    // Skip validation for empty values (since field is optional)
    if (!email || email.trim() === '') {
      setError(null);
      return;
    }

    // Skip validation for variable patterns
    if (email.includes('{{') && email.includes('}}')) {
      setError(null);
      return;
    }

    // Check if email ends with the required domain
    const requiredDomain = `@${EMAIL_TEST_DOMAIN}`;
    if (!email.endsWith(requiredDomain)) {
      setError(`Email must use the domain @${EMAIL_TEST_DOMAIN}`);
    } else {
      // Basic email format validation
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        setError('Invalid email format');
      } else {
        setError(null);
      }
    }
  };

  const handleChange = (newValue: string) => {
    onChange(newValue);
    validateEmail(newValue);
  };

  return (
    <div className="space-y-2">
      <Label padded>
        {label}
        {required && <span className="text-red-500 ml-1">*</span>}
      </Label>
      {supportsVariables ? (
        <VariableInput
          value={value || ''}
          onChange={handleChange}
          disabled={disabled}
          placeholder={placeholder || `user@${EMAIL_TEST_DOMAIN}`}
          enableAutocomplete
          showVariableButton
          enableValidation
          showPreview={false}
          className={error ? 'border-red-500 focus:ring-red-500' : ''}
        />
      ) : (
        <Input
          type="email"
          value={value || ''}
          onChange={(e) => handleChange(e.target.value)}
          required={required}
          disabled={disabled}
          placeholder={placeholder || `user@${EMAIL_TEST_DOMAIN}`}
          className={`w-full ${error ? 'border-red-500 focus:ring-red-500' : ''}`}
        />
      )}
      
      {/* Error message */}
      {error && (
        <div className="flex items-start gap-1 mt-1.5">
          <Info size={12} className="text-red-500 mt-0.5 flex-shrink-0" />
          <p className="text-xs text-red-500">{error}</p>
        </div>
      )}
      
      {/* Help text for valid domain */}
      {!error && value && (
        <div className="flex items-start gap-1 mt-1.5">
          <Info size={12} className="text-gray-400 mt-0.5 flex-shrink-0" />
          <p className="text-xs text-gray-500">
            Emails sent to this address will be captured for testing
          </p>
        </div>
      )}
    </div>
  );
};