import type { Page } from "playwright";

export interface AccessibilityNode {
  role: string;
  name?: string;
  value?: string;
  description?: string;
  disabled?: boolean;
  expanded?: boolean;
  focused?: boolean;
  modal?: boolean;
  multiline?: boolean;
  multiselectable?: boolean;
  readonly?: boolean;
  required?: boolean;
  selected?: boolean;
  checked?: boolean | "mixed";
  pressed?: boolean | "mixed";
  level?: number;
  valuemin?: number;
  valuemax?: number;
  autocomplete?: string;
  haspopup?: string;
  invalid?: string;
  orientation?: string;
  children?: AccessibilityNode[];
}

/**
 * Get the full accessibility tree from the page
 */
export async function getAccessibilityTree(page: Page): Promise<AccessibilityNode> {
  const snapshot = await page.accessibility.snapshot({ interestingOnly: true });
  if (!snapshot) {
    throw new Error("Failed to get accessibility snapshot");
  }
  return snapshot as AccessibilityNode;
}

/**
 * Build a map of accessibility nodes to their XPath selectors
 */
export async function buildXPathMap(
  _page: Page,
  tree: AccessibilityNode,
): Promise<Map<AccessibilityNode, string>> {
  const xpathMap = new Map<AccessibilityNode, string>();

  async function traverse(
    node: AccessibilityNode,
    parentPath: string = "",
    index: number = 1,
  ): Promise<void> {
    // Build XPath for current node
    let xpath = parentPath;
    if (node.role && node.role !== "generic") {
      xpath += `//*[@role="${node.role}"]`;
      if (index > 1) {
        xpath += `[${index}]`;
      }
    } else if (node.name) {
      // Try to find by accessible name
      xpath += `//*[@aria-label="${node.name}"]`;
    }

    if (xpath) {
      xpathMap.set(node, xpath);
    }

    // Traverse children
    if (node.children) {
      const roleCount = new Map<string, number>();
      for (const child of node.children) {
        const childRole = child.role || "generic";
        const count = (roleCount.get(childRole) || 0) + 1;
        roleCount.set(childRole, count);
        await traverse(child, xpath, count);
      }
    }
  }

  await traverse(tree);
  return xpathMap;
}

/**
 * Format accessibility tree as a text representation
 */
export function formatAccessibilityTree(node: AccessibilityNode, indent: number = 0): string {
  const lines: string[] = [];
  const prefix = "  ".repeat(indent);

  // Build node description
  let nodeText = prefix;
  if (node.role) nodeText += `[${node.role}]`;
  if (node.name) nodeText += ` "${node.name}"`;
  if (node.value) nodeText += ` value="${node.value}"`;
  if (node.description) nodeText += ` (${node.description})`;

  // Add state information
  const states: string[] = [];
  if (node.disabled) states.push("disabled");
  if (node.expanded !== undefined) states.push(node.expanded ? "expanded" : "collapsed");
  if (node.selected) states.push("selected");
  if (node.checked === true) states.push("checked");
  if (node.checked === "mixed") states.push("mixed");
  if (node.pressed === true) states.push("pressed");
  if (node.focused) states.push("focused");
  if (node.required) states.push("required");
  if (node.readonly) states.push("readonly");

  if (states.length > 0) {
    nodeText += ` [${states.join(", ")}]`;
  }

  lines.push(nodeText);

  // Recursively format children
  if (node.children) {
    for (const child of node.children) {
      lines.push(formatAccessibilityTree(child, indent + 1));
    }
  }

  return lines.join("\n");
}

/**
 * Find elements by their accessibility properties
 */
export async function findByAccessibility(
  page: Page,
  criteria: {
    role?: string;
    name?: string;
    description?: string;
    includeHidden?: boolean;
  },
): Promise<string[]> {
  const selectors: string[] = [];

  // Build selector based on criteria
  if (criteria.role && criteria.name) {
    selectors.push(`[role="${criteria.role}"][aria-label="${criteria.name}"]`);
    selectors.push(`${criteria.role}:has-text("${criteria.name}")`);
  } else if (criteria.role) {
    selectors.push(`[role="${criteria.role}"]`);
  } else if (criteria.name) {
    selectors.push(`[aria-label="${criteria.name}"]`);
    selectors.push(`text="${criteria.name}"`);
  }

  // Test each selector and return those that match
  const validSelectors: string[] = [];
  for (const selector of selectors) {
    try {
      const elements = await page.$$(selector);
      if (elements.length > 0) {
        // Check visibility if required
        if (!criteria.includeHidden) {
          for (const element of elements) {
            const isVisible = await element.isVisible();
            if (isVisible) {
              validSelectors.push(selector);
              break;
            }
          }
        } else {
          validSelectors.push(selector);
        }
      }
    } catch {
      // Selector syntax might be invalid, skip it
    }
  }

  return validSelectors;
}

/**
 * Get a concise element description for the LLM
 */
export async function getElementDescription(
  page: Page,
  selector: string,
): Promise<string | null> {
  try {
    const element = await page.$(selector);
    if (!element) return null;

    const description = await element.evaluate((el) => {
      const parts: string[] = [];

      // Tag and type
      parts.push(el.tagName.toLowerCase());
      if (el instanceof HTMLInputElement) {
        parts.push(`[type=${el.type}]`);
      }

      // Text content
      const text = el.textContent?.trim();
      if (text && text.length < 50) {
        parts.push(`"${text}"`);
      }

      // Key attributes
      if (el.id) parts.push(`#${el.id}`);
      if (el.className && typeof el.className === 'string') {
        parts.push(`.${el.className.split(" ").join(".")}`);
      }
      if (el.getAttribute("aria-label")) {
        parts.push(`[aria-label="${el.getAttribute("aria-label")}"]`);
      }
      if (el.getAttribute("placeholder")) {
        parts.push(`[placeholder="${el.getAttribute("placeholder")}"]`);
      }

      return parts.join(" ");
    });

    return description;
  } catch {
    return null;
  }
}
