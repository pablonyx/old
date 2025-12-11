# Runner-v2 Handler Fixes Summary

This document summarizes the fixes applied to runner-v2 handlers to align them with the step specifications defined in `spec/steps_spec.yaml`.

## Issues Fixed

### 1. SELECT Handler - Field Name Mismatch (Critical) ✅
**Problem**: The spec defines fields as `optionValue`, `optionText`, and `optionIndex`, but the handler expected `value`, `text`, and `index`.
**Fix**: Updated the handler to accept the correct field names from the spec.
**Impact**: SELECT steps will now work correctly when called from the UI.

### 2. PASTE Handler - Missing Fields and Variable Support ✅
**Problem**:
- Missing fields: `pasteMethod`, `fromVariable`
- No support for pasting from variables
- Field mismatch with spec
**Fix**:
- Added `pasteMethod` (keyboard/direct/replace) support
- Added `fromVariable` field with variable interpolation
- Implemented all three paste methods with proper variable support
**Impact**: PASTE steps can now paste content from variables and support different paste methods.

### 3. CLICK Handler - Missing pressEnter Option ✅
**Problem**: The spec defines a `pressEnter` option that should press Enter after clicking.
**Fix**: Added logic to press Enter key after clicking if `pressEnter` is true.
**Impact**: CLICK steps can now press Enter after clicking, useful for form submissions.

### 4. Variable Interpolation Added ✅
**Problem**: Many handlers weren't interpolating variables in their text fields.
**Fixes Applied to**:
- **ELEMENT_CHECK**: Now interpolates `text`, `textContains`, and `attribute.value`
- **PAGE_CHECK**: Now interpolates `title`, `titleContains`, `url`, `urlContains`, `content`, `contentContains`, `metaTag.content`, `cookie.value`, and `localStorage.value`
**Impact**: These handlers now properly support variable substitution in their check values.

### 5. Already Working Correctly ✅
- **TYPE**: Properly supports all options (`replaceContent`, `delay`, `pressEnter`, `value` with variables)
- **AI_ASSERTION**: Already interpolates variables in `assertion` and `context` fields

## Remaining Issues Not Fixed

### 1. Common Fields Ignored
These fields are defined in the spec but not used by any handler:
- `selectorMode`: Present in many steps but never read
- `cache`: Field exists but handlers don't read it from args
- `disableAiRecovery`: Defined but not implemented
- `title`: Optional title field ignored in most handlers

### 2. Handler/Spec Structure Mismatches
- **ELEMENT_CHECK**: Handler uses a different structure (`checks` object) than spec defines
- **PAGE_CHECK**: Similar structure mismatch with spec
- **STORE**: Handler has more extraction methods than spec defines

### 3. Extra Handler Features Not in Spec
Several handlers have additional features not defined in the spec:
- **CLICK**: `button`, `clickCount`, `modifiers`, `position`, `force`, `waitForNavigation`
- **AI_ASSERTION**: `context`, `includeScreenshot`, `includeDOM`, `confidence`

## Recommendations

1. **Implement or Remove Ignored Fields**: Either implement the common fields (selectorMode, cache, disableAiRecovery) or remove them from the spec.

2. **Align Handler/Spec Structure**: Update either the handlers or the spec to match structures, especially for ELEMENT_CHECK and PAGE_CHECK.

3. **Document Extra Features**: Either add the extra handler features to the spec or document them as implementation-specific extensions.

4. **Add Validation Layer**: Consider adding a runtime validation layer that checks if the args match what the handler expects.

5. **Consistent Variable Support**: Ensure all text-accepting fields in all handlers use `ctx.interpolateString()` for variable support.

## Testing Recommendations

After these fixes, test the following scenarios:
1. SELECT step with all three selection methods
2. PASTE step with variables and different paste methods
3. CLICK step with pressEnter option
4. Variable interpolation in ELEMENT_CHECK and PAGE_CHECK
5. Edge cases like missing variables or invalid field values
