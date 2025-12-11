# Test Promotion System Design

## Overview

This document outlines a comprehensive system for managing test lifecycle from local development through production deployment. The system clearly demarcates tests that are in development (using localhost URLs) versus production-ready tests.

## Core Concepts

### 1. Test Lifecycle States

- **Draft** (🟡): Test is being developed locally with localhost URLs
- **Review** (🟠): Test is ready for review, localhost URLs need to be replaced
- **Staging** (🔵): Test has been validated with staging URLs
- **Production** (🟢): Test is production-ready with proper base URLs
- **Deprecated** (⚫): Test is no longer active

### 2. Environment Awareness

```typescript
interface TestEnvironmentConfig {
  development: {
    baseUrl: 'http://localhost:3000'
    indicators: ['localhost', '127.0.0.1', '::1']
  }
  staging: {
    baseUrl: 'https://staging.example.com'
    indicators: ['staging', 'stage']
  }
  production: {
    baseUrl: 'https://app.example.com'
    indicators: ['app.', 'www.']
  }
}
```

## Backend Implementation

### 1. Database Schema Changes

```sql
-- Add lifecycle fields to test_cases table
ALTER TABLE test_cases ADD COLUMN lifecycle_state VARCHAR(20) DEFAULT 'draft';
ALTER TABLE test_cases ADD COLUMN promoted_from_id UUID REFERENCES test_cases(id);
ALTER TABLE test_cases ADD COLUMN promoted_at TIMESTAMP;
ALTER TABLE test_cases ADD COLUMN promoted_by_id UUID REFERENCES users(id);
ALTER TABLE test_cases ADD COLUMN development_base_url VARCHAR(255);

-- Add promotion history table
CREATE TABLE test_promotions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  test_case_id UUID REFERENCES test_cases(id),
  from_state VARCHAR(20),
  to_state VARCHAR(20),
  promoted_by_id UUID REFERENCES users(id),
  promoted_at TIMESTAMP DEFAULT NOW(),
  notes TEXT,
  url_mappings JSONB -- Store URL replacements made
);
```

### 2. API Endpoints

```python
# backend/app/features/tests/endpoints.py

@router.post("/tests/{test_id}/promote")
async def promote_test(
    test_id: str,
    promotion: TestPromotionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Promote a test to the next lifecycle stage.
    Automatically replaces localhost URLs with appropriate environment URLs.
    """
    pass

@router.get("/tests/{test_id}/promotion-preview")
async def preview_promotion(
    test_id: str,
    target_state: str,
    db: Session = Depends(get_db)
):
    """
    Preview what changes would be made during promotion.
    Shows URL replacements and other modifications.
    """
    pass
```

### 3. Promotion Logic

```python
# backend/app/features/tests/promotion.py

class TestPromoter:
    def __init__(self, test: TestCase, target_state: str):
        self.test = test
        self.target_state = target_state

    def validate_promotion(self) -> List[str]:
        """Validate if test can be promoted to target state."""
        validations = []

        # Check for localhost URLs
        if self.target_state != 'draft' and self._has_localhost_urls():
            validations.append("Test contains localhost URLs")

        # Check for required fields
        if self.target_state == 'production':
            if not self.test.business_logic_description:
                validations.append("Business logic description required")
            if not self.test.default_tags:
                validations.append("Tags required for production tests")

        return validations

    def promote(self) -> TestCase:
        """Promote test to target state with automatic URL replacement."""
        # Create a copy of the test
        promoted_test = self._duplicate_test()

        # Replace URLs based on target environment
        promoted_test = self._replace_urls(promoted_test)

        # Update lifecycle state
        promoted_test.lifecycle_state = self.target_state
        promoted_test.promoted_from_id = self.test.id

        return promoted_test
```

## Frontend Implementation

### 1. Visual Indicators

#### Test List View
```tsx
// frontend/src/features/tests/components/TestLifecycleIndicator.tsx

export function TestLifecycleIndicator({ state }: { state: string }) {
  const config = {
    draft: { color: 'yellow', icon: '🟡', label: 'Draft' },
    review: { color: 'orange', icon: '🟠', label: 'Review' },
    staging: { color: 'blue', icon: '🔵', label: 'Staging' },
    production: { color: 'green', icon: '🟢', label: 'Production' },
    deprecated: { color: 'gray', icon: '⚫', label: 'Deprecated' }
  };

  const { color, icon, label } = config[state] || config.draft;

  return (
    <Badge
      className={`bg-${color}-100 text-${color}-800`}
      title={`This test is in ${label} state`}
    >
      <span className="mr-1">{icon}</span>
      {label}
    </Badge>
  );
}
```

#### Test Card Enhancement
```tsx
// frontend/src/features/tests/components/TestCard.tsx

export function TestCard({ test }: { test: Test }) {
  const hasLocalhostUrls = checkForLocalhostUrls(test);

  return (
    <Card className={cn(
      "relative",
      test.lifecycle_state === 'draft' && "border-yellow-300",
      hasLocalhostUrls && "border-dashed"
    )}>
      {/* Localhost warning banner */}
      {hasLocalhostUrls && (
        <div className="absolute top-0 left-0 right-0 bg-yellow-50 px-3 py-1 text-xs text-yellow-800">
          ⚠️ Contains localhost URLs
        </div>
      )}

      <div className="p-4 pt-8">
        <div className="flex justify-between items-start mb-2">
          <h3 className="font-medium">{test.name}</h3>
          <TestLifecycleIndicator state={test.lifecycle_state} />
        </div>

        {/* Visual diff indicator for promoted tests */}
        {test.promoted_from_id && (
          <div className="text-xs text-gray-500 mt-2">
            Promoted from: <Link to={`/tests/${test.promoted_from_id}`}>View original</Link>
          </div>
        )}
      </div>
    </Card>
  );
}
```

### 2. Promotion Workflow UI

#### Promotion Dialog
```tsx
// frontend/src/features/tests/components/TestPromotionDialog.tsx

export function TestPromotionDialog({ test, onClose }: Props) {
  const [targetState, setTargetState] = useState('staging');
  const { data: preview } = usePromotionPreview(test.id, targetState);

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Promote Test: {test.name}</DialogTitle>
        </DialogHeader>

        {/* State selector */}
        <div className="space-y-4">
          <Label>Promote to:</Label>
          <RadioGroup value={targetState} onValueChange={setTargetState}>
            <div className="flex gap-4">
              {['review', 'staging', 'production'].map(state => (
                <Label key={state} className="flex items-center gap-2 cursor-pointer">
                  <RadioGroupItem value={state} />
                  <TestLifecycleIndicator state={state} />
                </Label>
              ))}
            </div>
          </RadioGroup>
        </div>

        {/* URL replacement preview */}
        {preview?.urlReplacements.length > 0 && (
          <div className="mt-6 space-y-2">
            <h4 className="font-medium">URL Replacements:</h4>
            <div className="bg-gray-50 rounded p-3 space-y-1 text-sm">
              {preview.urlReplacements.map((replacement, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="text-red-600 line-through">{replacement.from}</span>
                  <ArrowRight className="w-4 h-4" />
                  <span className="text-green-600">{replacement.to}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Validation warnings */}
        {preview?.validations.length > 0 && (
          <Alert className="mt-4">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              <ul className="list-disc list-inside space-y-1">
                {preview.validations.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handlePromote} disabled={preview?.validations.length > 0}>
            Promote to {targetState}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

### 3. Test List Filtering

```tsx
// frontend/src/features/tests/components/TestFilters.tsx

export function TestFilters() {
  const [filters, setFilters] = useTestFilters();

  return (
    <div className="flex gap-4">
      {/* Lifecycle state filter */}
      <Select
        value={filters.lifecycleState}
        onValueChange={(v) => setFilters({ lifecycleState: v })}
      >
        <SelectTrigger>
          <SelectValue placeholder="All states" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All states</SelectItem>
          <SelectItem value="draft">
            <div className="flex items-center gap-2">
              <span>🟡</span> Draft
            </div>
          </SelectItem>
          <SelectItem value="staging">
            <div className="flex items-center gap-2">
              <span>🔵</span> Staging
            </div>
          </SelectItem>
          <SelectItem value="production">
            <div className="flex items-center gap-2">
              <span>🟢</span> Production
            </div>
          </SelectItem>
        </SelectContent>
      </Select>

      {/* Quick filter for localhost tests */}
      <ToggleGroup type="single" value={filters.hasLocalhost}>
        <ToggleGroupItem value="true" className="gap-1">
          <Globe className="w-4 h-4" />
          Localhost only
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}
```

### 4. Visual Diff View

```tsx
// frontend/src/features/tests/components/TestDiffView.tsx

export function TestDiffView({ originalId, promotedId }: Props) {
  const { data: diff } = useTestDiff(originalId, promotedId);

  return (
    <div className="space-y-4">
      <h3 className="font-medium">Changes from promotion</h3>

      {/* URL changes */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">URL Updates</CardTitle>
        </CardHeader>
        <CardContent>
          {diff?.urlChanges.map((change, i) => (
            <DiffLine key={i} {...change} />
          ))}
        </CardContent>
      </Card>

      {/* Metadata changes */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Metadata</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="flex justify-between">
            <span>State:</span>
            <div className="flex gap-2">
              <TestLifecycleIndicator state={diff?.original.lifecycle_state} />
              <ArrowRight className="w-4 h-4" />
              <TestLifecycleIndicator state={diff?.promoted.lifecycle_state} />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
```

## Benefits

1. **Clear Visual Distinction**: Tests in different lifecycle stages are immediately identifiable
2. **Automated URL Management**: Localhost URLs are automatically replaced during promotion
3. **Audit Trail**: Full history of test promotions and changes
4. **Validation**: Prevents promoting tests with localhost URLs to production
5. **Batch Operations**: Can promote multiple tests at once
6. **Rollback Capability**: Can revert to previous versions if needed

## Migration Strategy

1. Add database columns with defaults
2. Backfill existing tests (mark as 'production' if no localhost URLs)
3. Update UI components progressively
4. Add promotion workflows
5. Enable filtering and sorting by lifecycle state
