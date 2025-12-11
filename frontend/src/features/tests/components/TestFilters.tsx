import React from 'react';
import { TagFilterDropdown, TagOption } from '@/shared/ui/tag-filter-dropdown';
import { FilterState } from '../models';

interface TestFiltersProps {
  filters: FilterState;
  setFilters: (filters: FilterState) => void;
}

export function TestFilters({ filters, setFilters }: TestFiltersProps) {
  // Mock tag options - TODO: in a real implementation these would come from API data
  const tagOptions: TagOption[] = [
    { value: 'frontend', label: 'Frontend' },
    { value: 'backend', label: 'Backend' },
    { value: 'api', label: 'API' },
    { value: 'regression', label: 'Regression' },
    { value: 'smoke', label: 'Smoke' },
  ];

  const handleTagChange = (value: string) => {
    setFilters({
      ...filters,
      tags: value ? [value] : [],
    });
  };

  return (
    <div className="mb-4 flex flex-wrap gap-2">
      <TagFilterDropdown
        value={filters.tags[0] || ''}
        onChange={handleTagChange}
        options={tagOptions}
        getCount={() => 0} // This would be replaced with actual count logic
        placeholder="Filter by tag"
        className="min-w-[180px]"
      />
    </div>
  );
}
