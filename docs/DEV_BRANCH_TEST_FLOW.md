# Development Branch Test Flow

## User Flow

```
1. Create Test
   ├─ Name: "New Checkout Flow"
   ├─ Base URL: https://app.example.com (production target)
   └─ ✓ Mark as Development Branch Test
       ├─ Branch: feature/new-checkout
       └─ Override URL: http://localhost:3000

2. Local Development (on feature/new-checkout branch)
   └─ Test runs against: http://localhost:3000 ✓

3. CI/CD Pipeline
   └─ Test runs against: https://app.example.com ✓

4. After Merge to Main
   └─ Test always uses: https://app.example.com ✓
   └─ Dev branch config can be removed
```

## Technical Flow

```
┌─────────────────────────────────────────────────────────┐
│                    Test Configuration                    │
├─────────────────────────────────────────────────────────┤
│ is_dev_branch_test: true                                │
│ dev_branch_name: "feature/new-checkout"                 │
│ dev_override_base_url: "http://localhost:3000"          │
│ base_url: "https://app.example.com" (target)            │
└─────────────────────────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────┐
│                  Execution Context                       │
├─────────────────────────────────────────────────────────┤
│ IF environment = 'local'                                 │
│ AND current_git_branch = test.dev_branch_name          │
│ AND test.dev_override_base_url exists                   │
│ THEN use dev_override_base_url                          │
│ ELSE use base_url                                       │
└─────────────────────────────────────────────────────────┘
```

## URL Resolution Examples

### Scenario 1: Local Development
```
Current Branch: feature/new-checkout
Test Branch: feature/new-checkout
Environment: local
Result: Uses http://localhost:3000 ✓
```

### Scenario 2: Wrong Branch
```
Current Branch: main
Test Branch: feature/new-checkout
Environment: local
Result: Uses https://app.example.com (target URL)
```

### Scenario 3: CI/CD
```
Current Branch: feature/new-checkout
Test Branch: feature/new-checkout
Environment: ci
Result: Uses https://app.example.com (target URL)
```

### Scenario 4: Production
```
Current Branch: main
Test Branch: N/A (dev config removed)
Environment: production
Result: Uses https://app.example.com
```

## Implementation Steps

1. **Backend Changes**
   ```
   ├─ Add database columns
   ├─ Update TestCase model
   ├─ Add execution context logic
   └─ Create API endpoints
   ```

2. **Frontend Changes**
   ```
   ├─ Add dev branch configuration UI
   ├─ Show branch indicators on test cards
   ├─ Display effective URL in Studio
   └─ Add git branch detection
   ```

3. **CLI Updates**
   ```
   ├─ Detect current git branch
   ├─ Send branch info to backend
   └─ Show which URL is being used
   ```

## Key Advantages

1. **No URL Replacement Logic**: The test knows both URLs upfront
2. **Branch-Scoped**: Only affects the specific development branch
3. **Automatic Switching**: No manual intervention needed
4. **Clear Visual Feedback**: Always know which URL is active
5. **Clean Merges**: Production URL is already configured
