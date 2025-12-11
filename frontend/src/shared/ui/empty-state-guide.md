# Empty State Design Guide

## Overview
Empty states are crucial for user experience when no data is available. This guide outlines best practices for implementing empty states across the Keystone platform.

## Available Components

### 1. EmptyState Component
The main empty state component with multiple variants:

```tsx
import { EmptyState } from '@/shared/ui/empty-state';

<EmptyState
  icon={FileSearch}
  title="No results found"
  description="Try adjusting your filters"
  action={{
    label: "Clear filters",
    onClick: handleClearFilters
  }}
  variant="subtle"  // Options: 'card' | 'minimal' | 'subtle' | 'centered' | 'dashed'
  size="md"         // Options: 'sm' | 'md' | 'lg'
/>
```

### 2. TableEmptyState Component
Specifically designed for empty tables:

```tsx
import { TableEmptyState } from '@/shared/ui/table-empty-state';

<TableEmptyState
  icon={Users}
  title="No users found"
  description="Invite team members to get started"
  action={{
    label: "Invite User",
    onClick: () => setInviteModalOpen(true)
  }}
  colSpan={5}  // Number of table columns
/>
```

## Variant Guidelines

### `subtle` (Default - Recommended)
- **Use for**: Most empty states across the platform
- **Appearance**: Light background with no border
- **When**: Standard pages like API Keys, Settings, etc.

### `minimal`
- **Use for**: Sections within a page
- **Appearance**: No background or border
- **When**: Nested content areas, tabs, or small sections

### `centered`
- **Use for**: Full-page empty states
- **Appearance**: Centered with minimum height
- **When**: Dashboard widgets, main content areas

### `dashed`
- **Use for**: Interactive/droppable areas
- **Appearance**: Dashed border
- **When**: File upload zones, drag-and-drop areas

### `card`
- **Use for**: Legacy or when elevation is needed
- **Appearance**: Card with shadow
- **When**: Rarely - only when emphasis is critical

## Best Practices

### 1. Contextual Messages
Always differentiate between search/filter states and truly empty data:

```tsx
title={searchTerm ? 'No results match your search' : 'No items yet'}
description={searchTerm
  ? 'Try adjusting your search terms'
  : 'Get started by creating your first item'
}
```

### 2. Loading and Error States
Always handle loading and error states:

```tsx
{isLoading ? (
  <div className="flex items-center justify-center py-12">
    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
  </div>
) : error ? (
  <EmptyState
    icon={AlertCircle}
    title="Error loading data"
    description={error.message}
    variant="minimal"
  />
) : data.length === 0 ? (
  <EmptyState ... />
) : (
  <DataComponent />
)}
```

### 3. Appropriate Icons
Use meaningful icons from lucide-react:
- `Key` - API Keys
- `FileText` - Documents/Tests
- `Users` - Team members
- `Calendar` - Schedules
- `Package` - Suites/Collections
- `Search` - Search results
- `AlertCircle` - Errors
- `FileQuestion` - Unknown/404

### 4. Size Guidelines
- **Small (`sm`)**: For compact areas like sidebar widgets
- **Medium (`md`)**: Default for most use cases
- **Large (`lg`)**: For prominent full-page empty states

### 5. Action Buttons
- Include CTAs when users can take action
- Use appropriate button variants:
  - `default`: Primary actions (Create, Add)
  - `outline`: Secondary actions (Import, Learn More)
  - `ghost`: Tertiary actions (Dismiss, Skip)

## Examples

### List Page Empty State
```tsx
<EmptyState
  icon={TestTube2}
  title={filters.length > 0 ? 'No tests match your filters' : 'No tests created yet'}
  description={filters.length > 0
    ? 'Try removing some filters to see more results'
    : 'Tests help you ensure your application works as expected'
  }
  action={filters.length === 0 ? {
    label: 'Create Test',
    onClick: () => router.push('/tests/new')
  } : undefined}
  variant="subtle"
/>
```

### Table Empty State
```tsx
{data.length === 0 ? (
  <TableEmptyState
    icon={Variable}
    title="No variables defined"
    description="Variables help you reuse values across tests"
    action={{
      label: "Add Variable",
      onClick: () => setAddVariableOpen(true),
      variant: "outline"
    }}
    colSpan={4}
  />
) : (
  data.map(item => <TableRow>...</TableRow>)
)}
```

### Error State
```tsx
<EmptyState
  icon={AlertCircle}
  title="Failed to load data"
  description="Please check your connection and try again"
  action={{
    label: "Retry",
    onClick: () => refetch(),
    variant: "outline"
  }}
  variant="minimal"
  size="sm"
/>
```

## Migration Checklist
When updating an empty state:
1. ✓ Replace card-based empty states with `variant="subtle"`
2. ✓ Use `TableEmptyState` for table-specific cases
3. ✓ Add proper loading states
4. ✓ Include contextual messages for search/filter states
5. ✓ Add meaningful icons
6. ✓ Include CTAs where appropriate
7. ✓ Test responsive behavior
8. ✓ Verify accessibility (keyboard navigation, screen readers)
