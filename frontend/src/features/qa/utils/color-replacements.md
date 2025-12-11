# QA Suite Color Replacement Guide

## Overview
This guide provides a systematic approach to replacing green, yellow, and purple colors in the QA suite components with a more cohesive color palette that aligns with the platform's design system.

## Color Replacement Strategy

### 1. Status Indicators

#### Success/Completed States (Currently Green)
**Current**: `text-green-600`, `bg-green-100 text-green-800`
**Replace with**:
- **Primary approach**: Use `text-blue-600` and `bg-blue-50 text-blue-700`
- **Alternative**: Use semantic CSS variables like `text-foreground` with success icons

**Files to update**:
- FlowDetailsPanel.tsx (line 119)
- SwarmRunsTab.tsx (lines 53, 204)
- SwarmExecutionPanel.tsx (line 221)
- ScoutProgress.tsx (lines 58, 123)

#### Warning/Medium Severity (Currently Yellow)
**Current**: `text-yellow-600`, `bg-yellow-100 text-yellow-800`
**Replace with**:
- **Primary approach**: Use `bg-orange-50 text-orange-700` for warnings
- **Alternative**: Use `bg-amber-50 text-amber-700` (if amber is in your palette)

**Files to update**:
- BugDetailsDialog.tsx (line 31)
- VideoBugGrid.tsx (lines 42, 134, 249)
- BugDetailsPanel.tsx (line 57)
- SwarmRunsTab.tsx (lines 57, 206)
- BugsBoard.tsx (line 197)
- BugBoard.tsx (lines 36, 108, 110, 113)

### 2. Persona Colors

#### Careful Reader (Currently Green)
**Current**: `text-green-500`
**Replace with**: `text-blue-500` or `text-slate-600`

**Files to update**:
- SwarmExecutionPanel.tsx (line 45)
- SwarmConfigDialog.tsx (line 70)

#### Chaos User (Currently Purple)
**Current**: `text-purple-500`
**Replace with**: `text-red-500` or `text-orange-600`

**Files to update**:
- SwarmExecutionPanel.tsx (line 46)
- SwarmConfigDialog.tsx (line 77)

### 3. Confidence Score Badges

**Current Pattern**:
- High: `bg-green-100 text-green-800`
- Medium: `bg-yellow-100 text-yellow-800`
- Low: `bg-gray-100 text-gray-800`

**New Pattern**:
- High: `bg-blue-50 text-blue-700`
- Medium: `bg-orange-50 text-orange-700`
- Low: `bg-gray-100 text-gray-700`

**Files to update**:
- FlowList.tsx (lines 259-260)

### 4. Special UI Elements

#### Demo Mode Badge (Currently Purple)
**Current**: `bg-purple-100 text-purple-700`
**Replace with**: `bg-indigo-50 text-indigo-700` or `bg-slate-100 text-slate-700`

**Files to update**:
- VideoBugsDemo.tsx (line 58)

#### Expected/Actual Sections
**Current**: `text-green-700` (Expected)
**Replace with**: `text-blue-700` or `text-slate-700`

**Files to update**:
- VideoBugDetail.tsx (line 362)

## Implementation Code Examples

### 1. Create a centralized color mapping utility:

```typescript
// features/qa/utils/colors.ts
export const qaColors = {
  // Status colors
  success: 'text-blue-600',
  successBg: 'bg-blue-50 text-blue-700',
  warning: 'text-orange-600',
  warningBg: 'bg-orange-50 text-orange-700',
  error: 'text-red-600',
  errorBg: 'bg-red-50 text-red-700',

  // Severity colors
  critical: 'bg-red-100 text-red-800',
  high: 'bg-orange-100 text-orange-800',
  medium: 'bg-orange-50 text-orange-700',
  low: 'bg-gray-100 text-gray-700',

  // Persona colors
  carefulReader: 'text-blue-500',
  chaosUser: 'text-orange-600',
  speedDemon: 'text-red-500',

  // Confidence scores
  highConfidence: 'bg-blue-50 text-blue-700',
  mediumConfidence: 'bg-orange-50 text-orange-700',
  lowConfidence: 'bg-gray-100 text-gray-700',
} as const;

// Helper function for severity
export function getSeverityColors(severity: 'critical' | 'high' | 'medium' | 'low') {
  return qaColors[severity];
}

// Helper function for confidence
export function getConfidenceColors(confidence: number) {
  if (confidence >= 0.8) return qaColors.highConfidence;
  if (confidence >= 0.5) return qaColors.mediumConfidence;
  return qaColors.lowConfidence;
}
```

### 2. Update components to use the centralized colors:

```typescript
// Example: BugDetailsDialog.tsx
import { getSeverityColors } from '../utils/colors';

// Replace:
// <Badge className="bg-yellow-100 text-yellow-800">Medium</Badge>

// With:
<Badge className={getSeverityColors('medium')}>Medium</Badge>
```

### 3. Create consistent icon color patterns:

```typescript
// Example: SwarmRunsTab.tsx
import { qaColors } from '../utils/colors';

// Replace:
// <CheckCircle className="h-4 w-4 text-green-600" />

// With:
<CheckCircle className={`h-4 w-4 ${qaColors.success}`} />
```

## Migration Checklist

1. [ ] Create the centralized color utility file
2. [ ] Update all status indicator colors (success states)
3. [ ] Update all warning/medium severity colors
4. [ ] Update persona-specific colors
5. [ ] Update confidence score badges
6. [ ] Update special UI elements (demo mode, etc.)
7. [ ] Test all components in both light and dark modes
8. [ ] Update any hover states that use these colors
9. [ ] Check for any CSS files that might have these colors
10. [ ] Run visual regression tests if available

## Alternative Monochromatic Approach

If you prefer a more minimal, monochromatic approach:

1. **Success**: Use `text-foreground` with success icons
2. **Warning**: Use `text-muted-foreground` with warning icons
3. **Error**: Use `text-destructive` (already in your system)
4. **Personas**: Use different shades of gray with distinctive icons
5. **Badges**: Use `bg-muted` with different text weights

This approach relies more on iconography and typography for distinction rather than color.
