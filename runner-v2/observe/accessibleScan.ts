import type { Page } from "playwright";

export interface AccessibleNode {
  role: string;
  name: string;
  selector?: string;
  bbox?: { x: number; y: number; width: number; height: number };
  visible: boolean;
  enabled: boolean;
}

/**
 * Scan the page for accessible elements using Playwright's accessibility API
 */
export async function scanAccessibilityTree(page: Page): Promise<AccessibleNode[]> {
  try {
    // Starting accessibility tree scan

    // Get accessibility tree snapshot
    const snapshot = await page.accessibility.snapshot({ interestingOnly: true });
    if (!snapshot) {
      // No accessibility snapshot available
      return [];
    }

    // Got accessibility snapshot

    const nodes: AccessibleNode[] = [];

    // Walk the accessibility tree
    function walk(node: any, parentPath: string = "", depth: number = 0) {
      if (!node) return;

      // Build a path for this node
      const nodePath = parentPath
        ? `${parentPath} > ${node.role || 'element'}`
        : node.role || 'element';

      // Log interesting nodes at shallow depth
      if (depth < 3 && node.role && node.name) {
        // Logging node info
      }

      // Only include nodes with meaningful roles
      if (node.role && node.name) {
        nodes.push({
          role: node.role,
          name: node.name,
          selector: nodePath, // This is a pseudo-selector for debugging
          bbox: node.boundingBox,
          visible: !node.hidden && !node.disabled,
          enabled: !node.disabled
        });
      }

      // Recursively process children
      if (node.children) {
        for (const child of node.children) {
          walk(child, nodePath, depth + 1);
        }
      }
    }

    walk(snapshot);

    // Found accessible nodes

    // Log some interesting nodes
    const buttons = nodes.filter(n => n.role === 'button');

    // Summary of found elements

    if (buttons.length > 0) {
      // Sample buttons logged
    }

    return nodes;

  } catch (error) {
    console.warn("[A11Y] Failed to scan accessibility tree:", error);
    return [];
  }
}

/**
 * Convert accessibility nodes to element candidates format
 */
export function accessibleNodesToElements(nodes: AccessibleNode[]): any[] {
  // Converting nodes to element candidates

  return nodes.map(node => {
    // Try to create a better selector based on role and name
    let selector = '';

    // For buttons, try to use the text content
    if (node.role === 'button' && node.name) {
      // Use exact text match for buttons
      selector = `button:has-text("${node.name}")`;
    } else if (node.role === 'link' && node.name) {
      selector = `a:has-text("${node.name}")`;
    } else if (node.role === 'textbox' && node.name) {
      // For textboxes, try aria-label or placeholder
      selector = `input[aria-label="${node.name}"], input[placeholder="${node.name}"]`;
    } else if (node.role === 'heading' && node.name) {
      // For headings, use text content
      selector = `h1:has-text("${node.name}"), h2:has-text("${node.name}"), h3:has-text("${node.name}"), h4:has-text("${node.name}"), h5:has-text("${node.name}"), h6:has-text("${node.name}")`;
    } else if (node.name) {
      // Generic fallback with text content
      selector = `*:has-text("${node.name}")`;
    } else {
      // Last resort - role selector
      selector = `[role="${node.role}"]`;
    }

    const candidate = {
      role: node.role,
      name: node.name,
      text: node.name,
      selector: selector,
      tagName: node.role.toLowerCase(),
      attributes: {
        role: node.role,
        'aria-label': node.name
      },
      boundingBox: node.bbox,
      visible: node.visible,
      enabled: node.enabled,
      confidence: 0.7, // Base confidence for accessibility nodes
      isAccessibilityNode: true
    };

    return candidate;
  });
}
