# Step Title Examples

This document shows example outputs from the `getStepDisplayTitle` utility function.

## Interaction Steps

### Click
- `Click "Submit button"` - when targetDescription is "Submit button"
- `Click "Login"` - when targetDescription is "Login"
- `Click` - when no targetDescription is provided

### Type
- `Type "john@example.com" in "Email field"` - with value and targetDescription
- `Type "password123" in "Password"` - with value and targetDescription
- `Type "Hello world"` - with value but no targetDescription
- `Type in "Search box"` - with targetDescription but no value

### Hover
- `Hover over "Menu button"` - with targetDescription
- `Hover` - without targetDescription

### Scroll
- `Scroll down to "Footer"` - with direction and targetDescription
- `Scroll up` - with direction only
- `Scroll down` - default direction

## Navigation Steps

### Navigate
- `Go to localhost:3000` - for local development
- `Go to example.com` - for external sites
- `Navigate` - when URL is empty or default

### Browser Navigation
- `Go back` - for BROWSER_BACK
- `Go forward` - for BROWSER_FORWARD
- `Reload page` - for RELOAD

## Form Steps

### Select
- `Select "United States" from "Country"` - dropdown selection
- `Select "#0" from "Options"` - index-based selection
- `Select option` - when no details provided

### File Upload
- `Upload "invoice.pdf"` - single file
- `Upload 3 files` - multiple files
- `Upload file` - no files specified

## Assertion Steps

### Element Check
- `Check "Login button" exists` - existence check
- `Check "Error message" = "Invalid password"` - text assertion
- `Check "Input field" disabled="true"` - attribute check
- `Check "Modal" is visible` - state check

### Page Check
- `Page contains "Welcome back"` - text on page
- `Check page` - no specific text

### AI Assertion
- `Assert: User is logged in successfully` - AI verification
- `AI assertion` - no assertion text

## Wait Steps

### Wait
- `Wait 1s` - simple duration
- `Wait 2.5s` - fractional seconds
- `Wait 500ms` - milliseconds
- `Wait until: page is fully loaded` - AI-based wait

### Wait for URL
- `Wait for URL: /dashboard` - URL pattern
- `Wait for URL` - no pattern specified

## Data Steps

### Copy/Paste
- `Copy "Username" → userVar` - copy to variable
- `Paste userVar → "Username field"` - paste from variable
- `Copy "Text content"` - simple copy
- `Paste into "Input"` - simple paste

### Store
- `Store "test@example.com" → email` - store value
- `Store → tempVar` - store to variable
- `Store value` - no details

## Email Steps

### Email Operations
- `Create inbox "test-inbox"` - create inbox
- `Wait for email: "Password reset"` - wait with subject
- `Extract code → verificationCode` - extract to variable

## Special Cases

### Step Module
- `Run module: login-flow` - module execution
- `Step module` - no module specified

### Pending
- `New step...` - for uncompiled natural language steps

### Unknown Types
- `Custom action` - for unrecognized step types (converts snake_case to Title Case)
