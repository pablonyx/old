# Test Promotion UI/UX Mockup

## Test List View

```
┌─────────────────────────────────────────────────────────────────────┐
│ Tests                                              [+ Create Test]   │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│ Filter: [All States ▼] [🌐 Localhost only] Search: [_____________] │
│                                                                     │
│ ┌─────────────────────────────────────────────────────────────┐   │
│ │ ⚠️ Contains localhost URLs                                    │   │
│ │ ┌─────────────────────────────────────────────────────────┐ │   │
│ │ │ Login Flow Test                              🟡 Draft   │ │   │
│ │ │ Tests user authentication with 2FA                      │ │   │
│ │ │ Base URL: http://localhost:3000                        │ │   │
│ │ │ Last run: 2 hours ago ✓                               │ │   │
│ │ │                                                        │ │   │
│ │ │ [▶️ Run] [📝 Edit] [📤 Promote]                        │ │   │
│ │ └─────────────────────────────────────────────────────────┘ │   │
│ └─────────────────────────────────────────────────────────────┘   │
│                                                                     │
│ ┌─────────────────────────────────────────────────────────────┐   │
│ │ Checkout Process Test                         🔵 Staging   │   │
│ │ End-to-end test for checkout flow                         │   │
│ │ Base URL: https://staging.example.com                     │   │
│ │ Last run: 1 hour ago ✓                                   │   │
│ │ Promoted from: Login Flow Test (view)                     │   │
│ │                                                           │   │
│ │ [▶️ Run] [📝 Edit] [📤 Promote] [🔄 Sync]                 │   │
│ └─────────────────────────────────────────────────────────────┘   │
│                                                                     │
│ ┌─────────────────────────────────────────────────────────────┐   │
│ │ User Dashboard Test                       🟢 Production   │   │
│ │ Validates core dashboard functionality                     │   │
│ │ Base URL: https://app.example.com                         │   │
│ │ Last run: 30 min ago ✓ | Runs daily at 9 AM             │   │
│ │                                                           │   │
│ │ [▶️ Run] [📝 Edit] [📊 Analytics]                        │   │
│ └─────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
```

## Promotion Dialog

```
┌─────────────────────────────────────────────────────────────────────┐
│ Promote Test: Login Flow Test                                   [X] │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│ Current State: 🟡 Draft                                            │
│                                                                     │
│ Promote to:                                                         │
│ ○ 🟠 Review    ○ 🔵 Staging    ○ 🟢 Production                   │
│                                                                     │
│ ┌─────────────────────────────────────────────────────────────┐   │
│ │ URL Replacements Preview:                                   │   │
│ │                                                             │   │
│ │ http://localhost:3000 → https://staging.example.com        │   │
│ │ http://localhost:3001/api → https://api.staging.example.com│   │
│ │                                                             │   │
│ │ 2 URLs will be updated                                      │   │
│ └─────────────────────────────────────────────────────────────┘   │
│                                                                     │
│ ⚠️ Validation Notes:                                               │
│ • Test will be duplicated (original kept as backup)                │
│ • Scheduled runs will not be copied                                │
│ • You can sync changes back to draft version later                 │
│                                                                     │
│ Notes (optional):                                                   │
│ ┌─────────────────────────────────────────────────────────────┐   │
│ │ Ready for staging after fixing auth module...               │   │
│ └─────────────────────────────────────────────────────────────┘   │
│                                                                     │
│                                    [Cancel] [Promote to Staging]    │
└─────────────────────────────────────────────────────────────────────┘
```

## Test Detail View with Lifecycle

```
┌─────────────────────────────────────────────────────────────────────┐
│ ← Back to Tests                                                     │
│                                                                     │
│ Login Flow Test                                      🔵 Staging    │
│                                                                     │
│ ┌─────────────────────┬─────────────────────────────────────────┐ │
│ │ Lifecycle History   │ Test Details                            │ │
│ │                     │                                         │ │
│ │ 🟢 Production       │ Base URL: https://staging.example.com   │ │
│ │  ↑                  │ Created: Jan 15, 2024                   │ │
│ │ 🔵 Staging (current)│ Author: john@example.com                │ │
│ │  ↑ Jan 20, 2024     │ Tags: #auth #critical #2fa              │ │
│ │ 🟡 Draft            │                                         │ │
│ │    Jan 15, 2024     │ Dependencies:                           │ │
│ │                     │ • Setup Test Data (auth module)         │ │
│ │ [View Differences]  │                                         │ │
│ └─────────────────────┴─────────────────────────────────────────┘ │
│                                                                     │
│ Steps:                                                              │
│ 1. Navigate to login page                                           │
│ 2. Enter username "testuser@example.com"                           │
│ 3. Enter password                                                   │
│ 4. Complete 2FA challenge                                           │
│ 5. Assert dashboard visible                                         │
│                                                                     │
│ [▶️ Run Test] [📝 Edit] [📤 Promote to Production] [🔄 Sync]       │
└─────────────────────────────────────────────────────────────────────┘
```

## Visual Indicators Guide

```
┌─────────────────────────────────────────────────────────────────────┐
│ Test Lifecycle States                                               │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│ 🟡 Draft       - In development, may contain localhost URLs         │
│ 🟠 Review      - Ready for review, pending URL updates              │
│ 🔵 Staging     - Validated in staging environment                   │
│ 🟢 Production  - Active in production                               │
│ ⚫ Deprecated  - No longer maintained                               │
│                                                                     │
│ Special Indicators:                                                 │
│ ⚠️  Contains localhost URLs                                         │
│ 🔄 Has newer version available                                      │
│ 📅 Scheduled test                                                   │
│ 🔗 Has dependencies                                                 │
└─────────────────────────────────────────────────────────────────────┘
```

## Key UX Principles

1. **Visual Hierarchy**: Lifecycle state is always visible and color-coded
2. **Warning Visibility**: Localhost URLs trigger clear warnings
3. **Promotion Path**: Clear progression from draft → production
4. **History Tracking**: See full lifecycle history and changes
5. **Bulk Operations**: Select multiple tests to promote together
6. **Undo/Rollback**: Can always go back to previous versions
7. **Diff View**: See exactly what changed between versions

## Mobile Responsive View

```
┌─────────────────────┐
│ Tests          [+] │
├─────────────────────┤
│ [All States ▼] [🔍]│
│                     │
│ ┌─────────────────┐ │
│ │ Login Test      │ │
│ │ 🟡 Draft        │ │
│ │ ⚠️ localhost    │ │
│ │                 │ │
│ │ [▶️] [📝] [📤]  │ │
│ └─────────────────┘ │
│                     │
│ ┌─────────────────┐ │
│ │ Checkout Test   │ │
│ │ 🔵 Staging      │ │
│ │                 │ │
│ │ [▶️] [📝] [📤]  │ │
│ └─────────────────┘ │
└─────────────────────┘
```
