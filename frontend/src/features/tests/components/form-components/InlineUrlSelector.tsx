import { useMemo } from 'react';
import { Combobox, type ComboboxOption } from '@/shared/ui/combobox';
import { formatUrl, isValidUrl } from '@/shared/utils/url';
import { BackendAppFeaturesTestsSchemasBaseUrlRead as BaseUrlRead } from '@/generated';



interface InlineUrlSelectorProps {
  value: string;
  onChange: (value: string) => void;
  baseUrls: BaseUrlRead[];
  placeholder?: string;
  required?: boolean;
}

export function InlineUrlSelector({
  value,
  onChange,
  baseUrls,
  placeholder = 'Select or enter a URL',
}: InlineUrlSelectorProps) {
  // Convert base URLs to combobox options, filtering out empty ones
  const options: ComboboxOption[] = useMemo(() => {
    return baseUrls
      .filter(url => url.url && url.url.trim() !== '') // Filter out empty URLs
      .map(url => ({
        value: url.url,
        label: url.url,
        id: url.id,
      }));
  }, [baseUrls]);

  // Handle value change - format URL if it's a new one
  const handleValueChange = (newValue: string) => {
    // If it's a new URL being typed, format it
    const isExistingUrl = options.some(opt => opt.value === newValue);
    if (!isExistingUrl && newValue && isValidUrl(newValue)) {
      onChange(formatUrl(newValue));
    } else {
      onChange(newValue);
    }
  };

  // Create label for new URLs
  const createLabel = (inputValue: string) => {
    const formatted = formatUrl(inputValue);
    return `Use "${formatted}"`;
  };

  return (
    <Combobox
      value={value}
      onValueChange={handleValueChange}
      options={options}
      placeholder={placeholder}
      searchPlaceholder="Search or enter a URL..."
      emptyMessage="No matching URLs"
      allowCreate={true}
      onCreateNew={(inputValue) => {
        const formatted = formatUrl(inputValue);
        onChange(formatted);
      }}
      createLabel={createLabel}
      disabled={false}
    />
  );
}
