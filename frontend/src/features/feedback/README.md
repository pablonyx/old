# Feedback Widget Feature

A floating feedback/bug report widget that allows authenticated users to submit feedback with automatic screenshot capture.

## Features

- **Floating Button**: Fixed position at bottom-right corner
- **Bug/Feedback Toggle**: Users can categorize their submission
- **Auto Screenshot**: Captures page state when opened (optional)
- **Context Collection**: Automatically collects:
  - Current URL
  - Browser info (User Agent)
  - Viewport dimensions
  - Console errors (last 10)
  - Timestamp
- **Email Notifications**: Sends formatted emails to admin with all context

## Architecture

### Frontend
- Uses generated OpenAPI types from `@/generated`
- Follows feature-based structure with `api/`, `components/`, `hooks/`
- Integrates with existing toast notification system (Sonner)
- Screenshot capture via `html2canvas`

### Backend
- RESTful API endpoint at `/api/v1/feedback`
- Email integration using existing Resend service
- Structured logging with categories
- Full TypeScript/Python type safety

## Usage

The widget is automatically included in all authenticated pages via `DashboardLayout`.

```tsx
// Automatically included in authenticated pages
<DashboardLayout>
  {/* Your page content */}
</DashboardLayout>
```

## Configuration

Set the admin email in your environment:
```bash
ADMIN_EMAIL=your-email@example.com
```

Default: `pablo@withkeystone.com`

## Development

### Regenerate Types
```bash
npm run openapi:generate
```

### Test Locally
1. Start backend: `cd backend && uvicorn app.main:app --reload`
2. Start frontend: `cd frontend && npm run dev`
3. Click the "Help" button and submit feedback
