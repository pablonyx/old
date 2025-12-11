"""
Exporter for converting internal test step formats to Playwright TypeScript code.
"""

import json
from typing import Any, Dict, List, Optional


def to_playwright_ts(steps: List[Dict[str, Any]], meta: Dict[str, Any]) -> str:
    """
    Convert StepPayloadV1 steps to Playwright TypeScript test code.

    Args:
        steps: List of step payloads in StepPayloadV1 format
        meta: Test metadata including name, description, etc.

    Returns:
        String containing the Playwright TypeScript code for the test
    """
    lines = []

    # Add imports
    lines += ["import { test, expect } from '@playwright/test';", ""]

    # Handle custom assertions - add our helper import if needed
    if any(s.get("type") == "AI_ASSERTION" for s in steps) or any(
        s.get("type") == "JS_ASSERT" for s in steps
    ):
        lines.append("import { aiAssert, runCustomAssert } from './helpers';")
        lines.append("")

    # Add base_url comment if provided
    if meta.get("base_url"):
        lines.append(f"// Base URL: {meta.get('base_url')}")
        lines.append("")

    # Start test declaration
    test_name = meta.get("name", "Unnamed Test")
    lines.append(f"test('{test_name}', async ({{ page }}) => {{")

    # Add steps
    for step in steps:
        step_type = step.get("type")

        # Get playwright details
        step.get("playwright", {}).get("command", "")
        locator = step.get("playwright", {}).get("locator", "")
        options = step.get("playwright", {}).get("options", {})
        description = step.get("description", "")

        # Add comment for step description
        if description:
            lines.append(f"  // {description}")

        # Handle different step types
        if step_type == "NAVIGATE":
            lines.append(f"  await page.goto('{locator}');")

        elif step_type == "CLICK":
            force = "true" if options and options.get("force") else "false"
            lines.append(
                f"  await page.locator({json.dumps(locator)}).click({{ force: {force} }});"
            )

        elif step_type == "TYPE":
            text = options.get("text", "")
            delay = options.get("delay")

            # Replace any variable references
            text = text.replace("{{", "${process.env.")
            text = text.replace("}}", "}")

            if options.get("replaceContent", False):
                lines.append(
                    f"  await page.locator({json.dumps(locator)}).fill({json.dumps(text)});"
                )
            else:
                delay_option = f", {{ delay: {delay} }}" if delay else ""
                lines.append(
                    f"  await page.locator({json.dumps(locator)}).type({json.dumps(text)}{delay_option});"
                )

            if options.get("pressEnter", False):
                lines.append(
                    f"  await page.locator({json.dumps(locator)}).press('Enter');"
                )

        elif step_type == "ELEMENT_CHECK":
            assertion = options.get("assertion")

            if assertion == "EXISTS" or not assertion:
                lines.append(
                    f"  await expect(page.locator({json.dumps(locator)})).toBeVisible();"
                )

            elif assertion == "ELEMENT_TEXT":
                expected_value = options.get("expectedValue", "")
                lines.append(
                    f"  await expect(page.locator({json.dumps(locator)})).toHaveText({json.dumps(expected_value)});"
                )

            elif assertion == "ELEMENT_ATTRIBUTE":
                attr_name = options.get("attributeName", "")
                expected_value = options.get("expectedValue", "")
                lines.append(
                    f"  await expect(page.locator({json.dumps(locator)})).toHaveAttribute({json.dumps(attr_name)}, {json.dumps(expected_value)});"
                )

            elif assertion == "ELEMENT_STATE":
                state = options.get("elementState")
                if state == "visible":
                    lines.append(
                        f"  await expect(page.locator({json.dumps(locator)})).toBeVisible();"
                    )
                elif state == "enabled":
                    lines.append(
                        f"  await expect(page.locator({json.dumps(locator)})).toBeEnabled();"
                    )
                elif state == "editable":
                    lines.append(
                        f"  await expect(page.locator({json.dumps(locator)})).toBeEditable();"
                    )

        elif step_type == "AI_ASSERTION":
            assertion_text = options.get("assertion", "")
            context_type = options.get("contextType", "TEXT")
            lines.append(
                f"  await aiAssert(page, {json.dumps(assertion_text)}, '{context_type}');"
            )

        elif step_type == "PAGE_CHECK":
            if options.get("assertionType") == "CONTENT":
                value = options.get("value", "")
                lines.append(
                    f"  await expect(page.getByText({json.dumps(value)})).toBeVisible();"
                )

        elif step_type == "WAIT_FOR_URL":
            pattern = locator
            timeout = options.get("timeout", 30) * 1000  # Convert to ms
            lines.append(
                f"  await page.waitForURL({json.dumps(pattern)}, {{ timeout: {timeout} }});"
            )

        elif step_type == "JS_ASSERT":
            code = options.get("code", "")
            in_browser = options.get("inBrowser", True)

            if locator and in_browser:
                lines.append(
                    f"  await runCustomAssert(page, {json.dumps(locator)}, {json.dumps(code)});"
                )
            elif in_browser:
                lines.append(f"  await page.evaluate({json.dumps(code)});")
            else:
                # For Node.js context
                lines.append(
                    f"  {{\n    // Custom Node.js assertion\n    const assert = {code}\n    if (!assert) throw new Error('Assertion failed');\n  }}"
                )

        lines.append("")

    # Close test function
    lines.append("});")

    return "\n".join(lines)


def generate_helper_file() -> str:
    """
    Generate the helper file with utility functions for handling
    AI assertions and custom JavaScript assertions.

    Returns:
        String containing the helper TypeScript file content
    """
    return """// helpers.ts - Utility functions for Playwright tests

import { Page, expect } from '@playwright/test';

/**
 * Execute AI-powered assertions against page content
 */
export async function aiAssert(
  page: Page,
  assertion: string,
  contextType: 'TEXT' | 'MULTIMODAL' = 'TEXT'
): Promise<void> {
  // Get the HTML content
  const html = await page.content();

  // For visual assertions, also capture a screenshot
  let screenshot = undefined;
  if (contextType === 'MULTIMODAL') {
    screenshot = await page.screenshot({ type: 'jpeg', quality: 80 });
  }

  // TODO: If using in CI, replace with API call to your assertion service
  console.log(`[AI Assertion] ${assertion}`);

  // Simple fallback logic for common assertions when no API is available
  if (assertion.toLowerCase().includes('should see') ||
      assertion.toLowerCase().includes('should contain') ||
      assertion.toLowerCase().includes('should display')) {

    // Extract text in quotes if present
    const match = assertion.match(/"([^"]+)"|'([^']+)'/);
    if (match) {
      const text = match[1] || match[2];
      await expect(page.getByText(text, { exact: false })).toBeVisible();
      return;
    }
  }

  // If we can't handle it locally, log it as a manual check
  console.log('AI assertion needs manual verification');
}

/**
 * Execute custom JavaScript against an element or the page
 */
export async function runCustomAssert(
  page: Page,
  selector: string,
  code: string
): Promise<void> {
  try {
    if (selector) {
      // Execute in context of the element
      const result = await page.locator(selector).evaluate((el, code) => {
        // We need to use Function to execute the code in the browser context
        return new Function('el', `return (${code})`)(el);
      }, code);

      // If the result is falsy, throw an error
      if (!result) {
        throw new Error(`Custom assertion failed on element ${selector}`);
      }
    } else {
      // Execute in page context
      const result = await page.evaluate((code) => {
        return new Function(`return (${code})`)();
      }, code);

      // If the result is falsy, throw an error
      if (!result) {
        throw new Error('Custom assertion failed');
      }
    }
  } catch (error) {
    throw new Error(`JavaScript assertion failed: ${error.message}`);
  }
}
"""


def generate_playwright_config(base_url: Optional[str] = None) -> str:
    """
    Generate a standard Playwright configuration file.

    Args:
        base_url: Optional base URL to set in the config

    Returns:
        String containing the Playwright config
    """
    # Use the provided base_url or a default placeholder
    default_url = "https://your-site.com"
    base_url_value = base_url if base_url else default_url

    return f"""// playwright.config.ts
import {{ defineConfig, devices }} from '@playwright/test';

export default defineConfig({{
  testDir: './tests',
  timeout: 60 * 1000,
  expect: {{
    timeout: 10 * 1000,
  }},
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['html', {{ open: 'never' }}]],
  use: {{
    baseURL: process.env.BASE_URL || '{base_url_value}',
    trace: 'on-first-retry',
    video: 'on-first-retry',
    screenshot: 'only-on-failure',
  }},
  projects: [
    {{
      name: 'chromium',
      use: {{ ...devices['Desktop Chrome'] }},
    }},
  ],
}});
"""


def generate_github_workflow() -> str:
    """
    Generate a GitHub Actions workflow for running Playwright tests.

    Returns:
        String containing the GitHub workflow YAML
    """
    return """# .github/workflows/playwright.yml
name: Playwright Tests

on:
  push:
    branches: [ main ]
  pull_request:
    branches: [ main ]
  workflow_dispatch:

jobs:
  test:
    name: Run Playwright Tests
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v3

      - name: Set up Node.js
        uses: actions/setup-node@v3
        with:
          node-version: 18
          cache: 'npm'

      - name: Install dependencies
        run: npm ci

      - name: Install Playwright browsers
        run: npx playwright install --with-deps

      - name: Run tests
        run: npx playwright test
        env:
          BASE_URL: ${{ secrets.BASE_URL }}
          EMAIL: ${{ secrets.TEST_EMAIL }}
          PASSWORD: ${{ secrets.TEST_PASSWORD }}

      - name: Upload test results
        if: always()
        uses: actions/upload-artifact@v3
        with:
          name: playwright-report
          path: playwright-report/
          retention-days: 30
"""
