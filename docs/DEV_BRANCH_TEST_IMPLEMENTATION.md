# Development Branch Test Implementation Plan

## Overview

Implement a system where tests can be tied to development branches, with temporary localhost overrides for development while maintaining their target production URLs.

## Database Schema Changes

### 1. Add fields to `test_cases` table

```sql
-- Add development branch support
ALTER TABLE test_cases ADD COLUMN is_dev_branch_test BOOLEAN DEFAULT FALSE;
ALTER TABLE test_cases ADD COLUMN dev_branch_name VARCHAR(255);
ALTER TABLE test_cases ADD COLUMN dev_override_base_url VARCHAR(255);
ALTER TABLE test_cases ADD COLUMN dev_expires_at TIMESTAMP; -- Optional: auto-cleanup
```

### 2. Update Models

```python
# backend/app/features/tests/models.py

class TestCase(Base):
    # ... existing fields ...

    # Development branch fields
    is_dev_branch_test = Column(Boolean, default=False)
    dev_branch_name = Column(String(255), nullable=True)
    dev_override_base_url = Column(String(255), nullable=True)
    dev_expires_at = Column(DateTime, nullable=True)

    @property
    def effective_base_url(self):
        """Get the URL to use based on execution context"""
        # This will be determined at runtime based on context
        pass
```

## Backend Implementation

### 1. Test Execution Context

```python
# backend/app/features/runs/execution_context.py

class TestExecutionContext:
    def __init__(self, test: TestCase, environment: str, git_branch: str = None):
        self.test = test
        self.environment = environment
        self.git_branch = git_branch or self._detect_git_branch()

    def get_base_url(self) -> str:
        """Determine which base URL to use"""
        # If dev branch test and running locally on matching branch
        if (self.test.is_dev_branch_test and
            self.environment == 'local' and
            self.git_branch == self.test.dev_branch_name and
            self.test.dev_override_base_url):
            return self.test.dev_override_base_url

        # Otherwise use the target base URL
        if self.test.base_url:
            return self.test.base_url.url

        # Fallback
        return self.test.organization.default_base_url

    def _detect_git_branch(self) -> str:
        """Detect current git branch if running locally"""
        try:
            import subprocess
            result = subprocess.run(
                ['git', 'rev-parse', '--abbrev-ref', 'HEAD'],
                capture_output=True, text=True
            )
            return result.stdout.strip() if result.returncode == 0 else 'main'
        except:
            return 'main'
```

### 2. API Endpoints

```python
# backend/app/features/tests/endpoints.py

@router.post("/tests/{test_id}/dev-branch")
async def configure_dev_branch(
    test_id: str,
    config: DevBranchConfig,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Configure a test as a development branch test
    """
    test = get_test_by_id(db, test_id, current_user.organization_id)

    test.is_dev_branch_test = True
    test.dev_branch_name = config.branch_name
    test.dev_override_base_url = config.override_url
    test.dev_expires_at = config.expires_at  # Optional

    db.commit()
    return {"status": "configured"}

@router.get("/tests/dev-branch-status")
async def get_dev_branch_status(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get current git branch and list tests tied to it
    """
    current_branch = detect_current_git_branch()

    tests = db.query(TestCase).filter(
        TestCase.organization_id == current_user.organization_id,
        TestCase.is_dev_branch_test == True,
        TestCase.dev_branch_name == current_branch
    ).all()

    return {
        "current_branch": current_branch,
        "tests": tests,
        "count": len(tests)
    }
```

### 3. Runner Integration

```python
# backend/app/features/runs/tasks.py

def execute_test(test_id: str, environment: str = None):
    test = get_test(test_id)

    # Create execution context
    context = TestExecutionContext(
        test=test,
        environment=environment or detect_environment(),
        git_branch=request.headers.get('X-Git-Branch')  # From CLI
    )

    # Get effective base URL
    base_url = context.get_base_url()

    # Replace URLs in test steps
    steps = replace_base_urls(test.steps, test.base_url.url, base_url)

    # Execute with replaced URLs
    run_test_with_steps(steps)
```

## Frontend Implementation

### 1. Test Creation/Edit UI

```tsx
// frontend/src/features/tests/components/DevBranchConfig.tsx

export function DevBranchConfig({ test, onSave }: Props) {
  const [isDevBranchTest, setIsDevBranchTest] = useState(test.is_dev_branch_test);
  const [branchName, setBranchName] = useState(test.dev_branch_name || '');
  const [overrideUrl, setOverrideUrl] = useState(test.dev_override_base_url || '');

  // Auto-detect current git branch
  const { data: gitStatus } = useGitBranchStatus();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Development Branch Configuration</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <div className="flex items-center space-x-2">
            <Switch
              checked={isDevBranchTest}
              onCheckedChange={setIsDevBranchTest}
            />
            <Label>This is a development branch test</Label>
          </div>

          {isDevBranchTest && (
            <>
              <div>
                <Label>Git Branch</Label>
                <Select value={branchName} onValueChange={setBranchName}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select branch" />
                  </SelectTrigger>
                  <SelectContent>
                    {gitStatus?.branches.map(branch => (
                      <SelectItem key={branch} value={branch}>
                        {branch} {branch === gitStatus.current && '(current)'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label>Development Override URL</Label>
                <Input
                  value={overrideUrl}
                  onChange={(e) => setOverrideUrl(e.target.value)}
                  placeholder="http://localhost:3000"
                />
                <p className="text-sm text-gray-500 mt-1">
                  Used when running locally on branch: {branchName}
                </p>
              </div>

              <Alert>
                <AlertDescription>
                  Target URL: {test.base_url?.url || 'Not set'}
                  <br />
                  This URL will be used in CI/CD and production
                </AlertDescription>
              </Alert>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
```

### 2. Visual Indicators

```tsx
// frontend/src/features/tests/components/TestCard.tsx

export function TestCard({ test }: { test: Test }) {
  const { data: gitStatus } = useGitBranchStatus();
  const isOnDevBranch = test.dev_branch_name === gitStatus?.current;

  return (
    <Card className={test.is_dev_branch_test ? "border-dashed" : ""}>
      <CardContent>
        <div className="flex justify-between items-start">
          <div>
            <h3 className="font-medium">{test.name}</h3>
            {test.is_dev_branch_test && (
              <div className="flex items-center gap-2 text-sm text-gray-600 mt-1">
                <GitBranch className="w-4 h-4" />
                <span>{test.dev_branch_name}</span>
                {isOnDevBranch && (
                  <Badge variant="outline" className="text-xs">
                    Active on current branch
                  </Badge>
                )}
              </div>
            )}
          </div>
        </div>

        {/* URL indicator */}
        <div className="text-xs text-gray-500 mt-2">
          {test.is_dev_branch_test && isOnDevBranch ? (
            <span>Running against: {test.dev_override_base_url}</span>
          ) : (
            <span>Target: {test.base_url?.url}</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
```

### 3. Studio Integration

```tsx
// frontend/src/features/studio/hooks/useTestExecution.ts

export function useTestExecution(test: Test) {
  const { data: gitStatus } = useGitBranchStatus();

  const getExecutionUrl = () => {
    // If dev branch test and on matching branch
    if (test.is_dev_branch_test &&
        test.dev_branch_name === gitStatus?.current &&
        test.dev_override_base_url) {
      return test.dev_override_base_url;
    }
    return test.base_url?.url;
  };

  const runTest = async () => {
    const baseUrl = getExecutionUrl();

    // Send current branch info to backend
    return api.runs.create({
      test_id: test.id,
      headers: {
        'X-Git-Branch': gitStatus?.current
      }
    });
  };

  return { runTest, effectiveUrl: getExecutionUrl() };
}
```

## CLI Integration

```typescript
// cli/src/commands/run.ts

export async function runTest(testId: string, options: RunOptions) {
  // Detect current git branch
  const gitBranch = await detectGitBranch();

  // Send branch info to backend
  const response = await api.post(`/tests/${testId}/run`, {
    environment: options.environment || 'local',
    headers: {
      'X-Git-Branch': gitBranch
    }
  });

  console.log(`Running test on branch: ${gitBranch}`);
  console.log(`Using base URL: ${response.data.base_url}`);
}
```

## Git Hook Integration (Optional)

```bash
#!/bin/bash
# .git/hooks/post-checkout

# Notify Keystone of branch change
CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD)
curl -X POST http://localhost:8000/api/git/branch-changed \
  -H "Authorization: Bearer $KEYSTONE_API_KEY" \
  -d "branch=$CURRENT_BRANCH"
```

## Benefits

1. **Clear Intent**: Tests explicitly declare they're for development
2. **Branch Awareness**: Tests only use localhost when on their branch
3. **No Manual Changes**: URLs switch automatically based on context
4. **CI/CD Ready**: Always uses production URLs in CI/CD
5. **Visual Clarity**: UI shows which tests are dev branch tests
6. **Easy Cleanup**: Can expire or remove dev config when branch merges

## Migration Path

1. Add database columns with defaults (non-breaking)
2. Update backend to respect new fields
3. Add UI for configuring dev branch tests
4. Update CLI to send branch information
5. Add visual indicators to test lists
