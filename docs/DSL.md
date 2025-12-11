# Platform Test DSL

This document describes the Domain-Specific Language (DSL) used for defining automated tests in our platform.

## Overview

The Test DSL is a YAML-based format that allows you to define a sequence of steps to be executed in a browser. The DSL is designed to be readable, maintainable, and expressive, enabling both engineers and non-technical users to create effective tests.

## Test Structure

Each test is defined as a YAML file with the following structure:

```yaml
name: Test Name
description: A human-readable description of what this test verifies
rootUrl: https://example.com
steps:
  - id: step1
    schema: "1.0.0"
    type: NAVIGATE
    description: Navigate to login page
    # Additional fields specific to step type
```

### Test Properties

| Property | Type | Description |
|----------|------|-------------|
| `name` | String | Name of the test |
| `description` | String | Human-readable description of the test |
| `rootUrl` | String | Base URL for the test |
| `steps` | Array | Array of step objects to execute |

## Step Structure

Each step must include the following common properties:

| Property | Type | Required | Description |
|----------|------|----------|-------------|
| `id` | String | Yes | Unique identifier for the step |
| `type` | String | Yes | Type of step (e.g., CLICK, TYPE) |
| `schema` | String | Yes | Schema version, currently "1.0.0" |
| `description` | String | Yes | Human-readable description of the step |

Each step type may have additional required and optional properties as defined below.

## Step Types

### NAVIGATE

Navigates to a specified URL.

```yaml
- id: step1
  schema: "1.0.0"
  type: NAVIGATE
  description: Navigate to login page
  url: https://example.com/login
```

| Property | Type | Required | Default | Description |
|----------|------|----------|---------|-------------|
| `url` | String | Yes | - | URL to navigate to |
| `timeout` | Integer | No | 30000 | Timeout in milliseconds |

### CLICK

Clicks on an element on the page.

```yaml
- id: step2
  schema: "1.0.0"
  type: CLICK
  description: Click login button
  targetType: description
  targetDescription: button[type='submit']
```

| Property | Type | Required | Default | Description |
|----------|------|----------|---------|-------------|
| `targetType` | String | Yes | - | Either "description" or "coordinates" |
| `targetDescription` | String | No | - | CSS selector or element description (required if targetType is "description") |
| `x` | Integer | No | - | X coordinate (required if targetType is "coordinates") |
| `y` | Integer | No | - | Y coordinate (required if targetType is "coordinates") |
| `useVision` | Boolean | No | false | Whether to use vision-based targeting |
| `force` | Boolean | No | false | Whether to force the click |

### TYPE

Types text into an input field.

```yaml
- id: step3
  schema: "1.0.0"
  type: TYPE
  description: Enter username
  targetType: description
  targetDescription: input[name='username']
  value: user@example.com
```

| Property | Type | Required | Default | Description |
|----------|------|----------|---------|-------------|
| `targetType` | String | Yes | - | Either "description" or "coordinates" |
| `targetDescription` | String | No | - | CSS selector or element description (required if targetType is "description") |
| `x` | Integer | No | - | X coordinate (required if targetType is "coordinates") |
| `y` | Integer | No | - | Y coordinate (required if targetType is "coordinates") |
| `value` | String | Yes | - | Text to type |
| `delay` | Integer | No | 0 | Delay between keystrokes in milliseconds |
| `useVision` | Boolean | No | false | Whether to use vision-based targeting |
| `force` | Boolean | No | false | Whether to force typing |
| `replaceContent` | Boolean | No | false | Whether to replace existing content |
| `pressEnter` | Boolean | No | false | Whether to press Enter after typing |
| `pressKeysSequentially` | Boolean | No | true | Whether to press keys one by one |

### ELEMENT_CHECK

Asserts properties of an element.

```yaml
- id: step4
  schema: "1.0.0"
  type: ELEMENT_CHECK
  description: Verify error message
  targetType: description
  targetDescription: .error-message
  assertionType: ELEMENT_TEXT
  expectedValue: Invalid credentials
```

| Property | Type | Required | Default | Description |
|----------|------|----------|---------|-------------|
| `targetType` | String | Yes | - | Either "description" or "coordinates" |
| `targetDescription` | String | No | - | CSS selector or element description (required if targetType is "description") |
| `x` | Integer | No | - | X coordinate (required if targetType is "coordinates") |
| `y` | Integer | No | - | Y coordinate (required if targetType is "coordinates") |
| `assertionType` | String | Yes | - | One of "ELEMENT_TEXT", "ELEMENT_ATTRIBUTE", "ELEMENT_STATE", "EXISTS" |
| `attributeName` | String | No | - | Name of attribute (required if assertionType is "ELEMENT_ATTRIBUTE") |
| `elementState` | String | No | - | One of "visible", "enabled", "editable" (required if assertionType is "ELEMENT_STATE") |
| `expectedValue` | String | No | - | Expected value |

### AI_ASSERTION

Uses AI to evaluate a natural language assertion.

```yaml
- id: step5
  schema: "1.0.0"
  type: AI_ASSERTION
  description: Verify page layout
  assertion: The page has a navigation bar at the top with a logo on the left
  contextType: MULTIMODAL
```

| Property | Type | Required | Default | Description |
|----------|------|----------|---------|-------------|
| `assertion` | String | Yes | - | Natural language assertion to evaluate |
| `contextType` | String | Yes | "MULTIMODAL" | One of "TEXT", "MULTIMODAL" |

### PAGE_CHECK

Checks for content on the page.

```yaml
- id: step6
  schema: "1.0.0"
  type: PAGE_CHECK
  description: Verify page contains welcome message
  assertionType: CONTENT
  value: Welcome to our platform
```

| Property | Type | Required | Default | Description |
|----------|------|----------|---------|-------------|
| `assertionType` | String | Yes | - | Currently only "CONTENT" is supported |
| `value` | String | Yes | - | Text to check for |
| `caseSensitive` | Boolean | No | false | Whether the check is case-sensitive |

### WAIT_FOR_URL

Waits for the URL to match a pattern.

```yaml
- id: step7
  schema: "1.0.0"
  type: WAIT_FOR_URL
  description: Wait for dashboard page
  matcherType: GLOB
  pattern: https://example.com/dashboard*
```

| Property | Type | Required | Default | Description |
|----------|------|----------|---------|-------------|
| `matcherType` | String | Yes | - | One of "GLOB", "REGEX" |
| `pattern` | String | Yes | - | Pattern to match against the URL |
| `timeout` | Integer | No | 10000 | Timeout in milliseconds |

### JS_ASSERT

Executes JavaScript code and passes if the result is truthy.

```yaml
- id: step8
  schema: "1.0.0"
  type: JS_ASSERT
  description: Check if local storage has auth token
  code: localStorage.getItem('authToken') !== null
```

| Property | Type | Required | Default | Description |
|----------|------|----------|---------|-------------|
| `code` | String | Yes | - | JavaScript code to execute |
| `inBrowser` | Boolean | No | true | Whether to run code in browser context |
| `targetDescription` | String | No | - | Element to target (optional) |
| `targetType` | String | No | - | Must be "description" if targetDescription is specified |

### BROWSER_BACK

Navigates back to the previous page.

```yaml
- id: step9
  schema: "1.0.0"
  type: BROWSER_BACK
  description: Go back to previous page
```

| Property | Type | Required | Default | Description |
|----------|------|----------|---------|-------------|
| `timeout` | Integer | No | 10000 | Timeout in milliseconds |

### BROWSER_FORWARD

Navigates forward to the next page.

```yaml
- id: step10
  schema: "1.0.0"
  type: BROWSER_FORWARD
  description: Go forward to next page
```

| Property | Type | Required | Default | Description |
|----------|------|----------|---------|-------------|
| `timeout` | Integer | No | 10000 | Timeout in milliseconds |

## Variables

You can use variables in your step values using the syntax `{{VARIABLE_NAME}}`. These will be replaced at runtime with values from the test environment.

```yaml
- id: step1
  schema: "1.0.0"
  type: TYPE
  description: Enter password
  targetType: description
  targetDescription: input[name='password']
  value: "{{PASSWORD}}"
```

## Complete Example

Here's a complete example of a login test:

```yaml
name: Login Test
description: Verifies that a user can log in successfully
rootUrl: https://example.com
steps:
  - id: step1
    schema: "1.0.0"
    type: NAVIGATE
    description: Navigate to login page
    url: https://example.com/login

  - id: step2
    schema: "1.0.0"
    type: CLICK
    description: Click username field
    targetType: description
    targetDescription: input[name='username']

  - id: step3
    schema: "1.0.0"
    type: TYPE
    description: Enter username
    targetType: description
    targetDescription: input[name='username']
    value: testuser@example.com

  - id: step4
    schema: "1.0.0"
    type: CLICK
    description: Click password field
    targetType: description
    targetDescription: input[name='password']

  - id: step5
    schema: "1.0.0"
    type: TYPE
    description: Enter password
    targetType: description
    targetDescription: input[name='password']
    value: "{{PASSWORD}}"

  - id: step6
    schema: "1.0.0"
    type: CLICK
    description: Click login button
    targetType: description
    targetDescription: button[type='submit']

  - id: step7
    schema: "1.0.0"
    type: WAIT_FOR_URL
    description: Wait for dashboard
    matcherType: GLOB
    pattern: "https://example.com/dashboard*"

  - id: step8
    schema: "1.0.0"
    type: ELEMENT_CHECK
    description: Verify welcome message
    targetType: description
    targetDescription: .welcome-message
    assertionType: ELEMENT_TEXT
    expectedValue: Welcome, testuser!
```
