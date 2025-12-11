# AI Failover UX Design

## Overview
This document outlines the comprehensive UX design for the AI failover feature, ensuring users are clearly informed when failover is happening and can easily access the regenerated tests.

## 1. Real-Time Failover Status Indicators

### A. Run Result Page - Live Status Updates
When a test fails and AI failover is triggered:

```tsx
// New component: FailoverStatus.tsx
interface FailoverStatusProps {
  run: RunRead;
  regenerationRunId?: string;
}

// Shows animated status during regeneration
<div className="bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded-lg p-4 mt-4">
  <div className="flex items-center gap-3">
    <RotateCw className="w-5 h-5 text-blue-600 animate-spin" />
    <div className="flex-1">
      <h4 className="font-medium text-blue-900 dark:text-blue-100">
        AI is automatically fixing this test...
      </h4>
      <p className="text-sm text-blue-700 dark:text-blue-300 mt-1">
        We're analyzing the failure and creating an improved version
      </p>
    </div>
    <Badge variant="outline" className="bg-blue-100 dark:bg-blue-900">
      Regenerating
    </Badge>
  </div>

  {/* Progress indicator */}
  <div className="mt-3 space-y-2">
    <div className="flex items-center gap-2 text-sm">
      <CheckCircle2 className="w-4 h-4 text-green-600" />
      <span className="text-muted-foreground">Failure analysis complete</span>
    </div>
    <div className="flex items-center gap-2 text-sm">
      <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
      <span className="font-medium">Generating improved test...</span>
    </div>
    <div className="flex items-center gap-2 text-sm opacity-50">
      <Circle className="w-4 h-4" />
      <span className="text-muted-foreground">Running new test</span>
    </div>
  </div>
</div>
```

### B. Toast Notifications
Real-time notifications using a toast system:

```tsx
// When failover starts
toast({
  title: "AI Failover Activated",
  description: "We're automatically creating an improved version of your test",
  icon: <RotateCw className="w-4 h-4" />,
  variant: "info",
});

// When failover succeeds
toast({
  title: "Test Successfully Regenerated!",
  description: "Your test has been fixed and is now passing",
  icon: <CheckCircle2 className="w-4 h-4" />,
  variant: "success",
  action: {
    label: "View Results",
    onClick: () => navigate(`/results/runs/${newRunId}/debug`),
  },
});

// When failover fails
toast({
  title: "AI Failover Failed",
  description: "We couldn't automatically fix this test",
  icon: <XCircle className="w-4 h-4" />,
  variant: "error",
  action: {
    label: "View Details",
    onClick: () => navigate(`/results/runs/${failedRunId}/debug`),
  },
});
```

## 2. Results List Enhancement

### A. Results Table - Add Regeneration Column
```tsx
// In ResultsPage.tsx table columns
{
  header: "Status",
  cell: ({ row }) => {
    const run = row.original;
    return (
      <div className="flex items-center gap-2">
        <StatusBadge status={run.status} />
        {run.is_regeneration && (
          <Badge
            variant="outline"
            className="bg-blue-50 text-xs flex items-center gap-1"
          >
            <RotateCw className="w-3 h-3" />
            AI Fixed
          </Badge>
        )}
        {/* Show if this run has a regeneration in progress */}
        {run.has_active_regeneration && (
          <Badge
            variant="outline"
            className="bg-amber-50 text-xs animate-pulse"
          >
            Fixing...
          </Badge>
        )}
      </div>
    );
  },
}
```

### B. Expandable Row Details
Show the failover relationship in an expandable row:

```tsx
// When row is expanded, show failover details
{run.is_regeneration && (
  <div className="p-4 bg-blue-50/50 dark:bg-blue-950/20 rounded-lg">
    <h4 className="font-medium text-sm mb-2 flex items-center gap-2">
      <RotateCw className="w-4 h-4" />
      AI Failover Details
    </h4>
    <div className="grid grid-cols-2 gap-4 text-sm">
      <div>
        <span className="text-muted-foreground">Original Failed Run:</span>
        <a
          href={`/results/runs/${run.parent_run_id}/debug`}
          className="ml-2 text-blue-600 hover:underline"
        >
          View Original →
        </a>
      </div>
      <div>
        <span className="text-muted-foreground">Improvements Made:</span>
        <span className="ml-2">Updated selectors, enhanced stability</span>
      </div>
    </div>
  </div>
)}
```

## 3. Run Debug View Enhancements

### A. Failover Timeline
Add a visual timeline showing the failover process:

```tsx
// New component: FailoverTimeline.tsx
<div className="border-l-2 border-blue-200 pl-4 ml-2 space-y-4">
  <div className="relative">
    <div className="absolute -left-6 w-4 h-4 bg-red-500 rounded-full" />
    <div>
      <p className="font-medium">Original Test Failed</p>
      <p className="text-sm text-muted-foreground">
        Failed at: "Click Submit Button" - Element not found
      </p>
      <time className="text-xs text-muted-foreground">2 minutes ago</time>
    </div>
  </div>

  <div className="relative">
    <div className="absolute -left-6 w-4 h-4 bg-blue-500 rounded-full animate-pulse" />
    <div>
      <p className="font-medium">AI Failover Triggered</p>
      <p className="text-sm text-muted-foreground">
        Analyzing failure and generating improved test...
      </p>
      <time className="text-xs text-muted-foreground">1 minute ago</time>
    </div>
  </div>

  <div className="relative">
    <div className="absolute -left-6 w-4 h-4 bg-green-500 rounded-full" />
    <div>
      <p className="font-medium">Test Successfully Regenerated</p>
      <p className="text-sm text-muted-foreground">
        New test uses more robust selectors
      </p>
      <time className="text-xs text-muted-foreground">Just now</time>
    </div>
  </div>
</div>
```

### B. Side-by-Side Comparison
Show what changed between the original and regenerated test:

```tsx
// New component: TestComparison.tsx
<div className="grid grid-cols-2 gap-4">
  <div className="border rounded-lg p-4">
    <h4 className="font-medium mb-2 text-red-600">Original Test (Failed)</h4>
    <div className="space-y-2">
      {originalSteps.map((step, i) => (
        <div
          key={i}
          className={step.failed ? "bg-red-50 p-2 rounded" : "p-2"}
        >
          <span className="text-sm">{step.description}</span>
          {step.failed && (
            <p className="text-xs text-red-600 mt-1">
              ❌ {step.error}
            </p>
          )}
        </div>
      ))}
    </div>
  </div>

  <div className="border rounded-lg p-4">
    <h4 className="font-medium mb-2 text-green-600">Regenerated Test (Passed)</h4>
    <div className="space-y-2">
      {newSteps.map((step, i) => (
        <div
          key={i}
          className={step.changed ? "bg-green-50 p-2 rounded" : "p-2"}
        >
          <span className="text-sm">{step.description}</span>
          {step.changed && (
            <p className="text-xs text-green-600 mt-1">
              ✓ Improved: {step.improvement}
            </p>
          )}
        </div>
      ))}
    </div>
  </div>
</div>
```

## 4. WebSocket Integration for Real-Time Updates

### A. WebSocket Events
```typescript
// New WebSocket event types
interface FailoverStartedEvent {
  type: 'failover_started';
  failed_run_id: string;
  test_id: string;
  attempt_number: number;
}

interface FailoverProgressEvent {
  type: 'failover_progress';
  failed_run_id: string;
  stage: 'analyzing' | 'generating' | 'running' | 'complete';
  message: string;
}

interface FailoverCompleteEvent {
  type: 'failover_complete';
  failed_run_id: string;
  new_run_id: string;
  success: boolean;
  error?: string;
}
```

### B. Hook for Failover Status
```typescript
// useFailoverStatus.ts
export function useFailoverStatus(runId: string) {
  const [failoverStatus, setFailoverStatus] = useState<FailoverStatus | null>(null);

  useEffect(() => {
    const ws = getWebSocket();

    const handleMessage = (event: MessageEvent) => {
      const data = JSON.parse(event.data);

      if (data.type === 'failover_started' && data.failed_run_id === runId) {
        setFailoverStatus({
          stage: 'started',
          message: 'AI failover initiated...',
          attemptNumber: data.attempt_number,
        });
      }
      // ... handle other events
    };

    ws.addEventListener('message', handleMessage);
    return () => ws.removeEventListener('message', handleMessage);
  }, [runId]);

  return failoverStatus;
}
```

## 5. User Controls

### A. Manual Failover Trigger
Add a button to manually trigger failover for failed tests:

```tsx
// In RunDebugView for failed tests without active failover
{run.status === 'failed' && !run.has_active_regeneration && (
  <Button
    variant="outline"
    size="sm"
    onClick={handleTriggerFailover}
    className="gap-2"
  >
    <RotateCw className="w-4 h-4" />
    Try AI Fix
  </Button>
)}
```

### B. Failover Settings
Add user preferences for AI failover:

```tsx
// In test settings
<div className="space-y-4">
  <h3 className="font-medium">AI Failover Settings</h3>

  <Switch
    label="Enable automatic AI failover"
    description="Automatically regenerate tests when they fail"
    checked={settings.enableAIFailover}
    onCheckedChange={updateSetting('enableAIFailover')}
  />

  <Select
    label="Maximum retry attempts"
    value={settings.maxFailoverAttempts}
    onValueChange={updateSetting('maxFailoverAttempts')}
  >
    <SelectItem value="1">1 attempt</SelectItem>
    <SelectItem value="2">2 attempts</SelectItem>
    <SelectItem value="3">3 attempts</SelectItem>
  </Select>

  <Switch
    label="Notify on failover"
    description="Show notifications when AI failover is triggered"
    checked={settings.notifyOnFailover}
    onCheckedChange={updateSetting('notifyOnFailover')}
  />
</div>
```

## 6. Suite Run View Integration

### A. Failover Summary Card
For suite runs, show a summary of AI failovers:

```tsx
// In SuiteRunDetails
{suiteRun.failover_summary && (
  <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2">
        <RotateCw className="w-5 h-5" />
        AI Failover Summary
      </CardTitle>
    </CardHeader>
    <CardContent>
      <div className="grid grid-cols-3 gap-4 text-center">
        <div>
          <p className="text-2xl font-bold text-blue-600">
            {suiteRun.failover_summary.triggered}
          </p>
          <p className="text-sm text-muted-foreground">Triggered</p>
        </div>
        <div>
          <p className="text-2xl font-bold text-green-600">
            {suiteRun.failover_summary.successful}
          </p>
          <p className="text-sm text-muted-foreground">Fixed</p>
        </div>
        <div>
          <p className="text-2xl font-bold text-red-600">
            {suiteRun.failover_summary.failed}
          </p>
          <p className="text-sm text-muted-foreground">Still Failing</p>
        </div>
      </div>

      {suiteRun.failover_summary.details.length > 0 && (
        <div className="mt-4 space-y-2">
          <h4 className="text-sm font-medium">Recent Failovers:</h4>
          {suiteRun.failover_summary.details.map((detail) => (
            <div key={detail.test_id} className="flex items-center justify-between text-sm">
              <span>{detail.test_name}</span>
              <Badge variant={detail.success ? "success" : "destructive"} className="text-xs">
                {detail.success ? "Fixed" : "Failed"}
              </Badge>
            </div>
          ))}
        </div>
      )}
    </CardContent>
  </Card>
)}
```

## 7. Implementation Priority

1. **Phase 1 - Core Status Display** (High Priority)
   - Update generated TypeScript models
   - Add failover status to RunDebugView
   - Implement basic toast notifications

2. **Phase 2 - Real-Time Updates** (High Priority)
   - Implement WebSocket events for failover
   - Create useFailoverStatus hook
   - Add live progress indicators

3. **Phase 3 - Enhanced Visualizations** (Medium Priority)
   - Implement failover timeline
   - Add test comparison view
   - Create failover summary cards

4. **Phase 4 - User Controls** (Low Priority)
   - Add manual failover trigger
   - Implement user preferences
   - Add failover analytics

## 8. Visual Design System

### Color Palette for Failover States
- **In Progress**: Blue (blue-500) with pulsing animation
- **Successful**: Green (green-500) with check icon
- **Failed**: Red (red-500) with X icon
- **Pending**: Amber (amber-500) with clock icon

### Animation Guidelines
- Use `animate-spin` for active regeneration
- Use `animate-pulse` for pending states
- Smooth transitions between states (300ms)
- Subtle scale animations on state changes

### Icon System
- RotateCw: Primary failover icon
- CheckCircle2: Success state
- XCircle: Failure state
- Loader2: Loading/processing
- AlertCircle: Warning/info states
