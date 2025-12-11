export type ActionType =
  | 'NAVIGATE'
  | 'CLICK'
  | 'TYPE'
  | 'ELEMENT_CHECK'
  | 'AI_ASSERTION'
  | 'PAGE_CHECK'
  | 'WAIT_FOR_URL'
  | 'JS_ASSERT'
  | 'BROWSER_BACK'
  | 'BROWSER_FORWARD';

// Base interface for all actions
export interface BaseAction {
  id: string;
  type: ActionType;
  description: string; // Human-readable description of what the action does
}

// Navigate action
export interface NavigateAction extends BaseAction {
  type: 'NAVIGATE';
  url: string;
  timeout?: number;
}

// Click action
export interface ClickAction extends BaseAction {
  type: 'CLICK';
  targetType: 'description' | 'coordinates';
  targetDescription?: string;
  x?: number;
  y?: number;
  useVision?: boolean;
  force?: boolean;
}

// Type action
export interface TypeAction extends BaseAction {
  type: 'TYPE';
  targetType: 'description' | 'coordinates';
  targetDescription?: string;
  x?: number;
  y?: number;
  value: string;
  delay?: number;
  useVision?: boolean;
  force?: boolean;
  replaceContent?: boolean;
  pressEnter?: boolean;
  pressKeysSequentially?: boolean;
}

// Element check action
export interface ElementCheckAction extends BaseAction {
  type: 'ELEMENT_CHECK';
  targetType: 'description' | 'coordinates';
  targetDescription?: string;
  x?: number;
  y?: number;
  assertionType: 'ELEMENT_TEXT' | 'ELEMENT_ATTRIBUTE' | 'ELEMENT_STATE' | 'EXISTS';
  attributeName?: string;
  elementState?: 'visible' | 'enabled' | 'editable';
  expectedValue?: string;
}

// AI assertion action
export interface AIAssertionAction extends BaseAction {
  type: 'AI_ASSERTION';
  assertion: string;
  contextType: 'TEXT' | 'MULTIMODAL';
}

// Page content check action
export interface PageCheckAction extends BaseAction {
  type: 'PAGE_CHECK';
  assertionType: 'CONTENT';
  value: string;
  caseSensitive?: boolean;
}

// Wait for URL action
export interface WaitForUrlAction extends BaseAction {
  type: 'WAIT_FOR_URL';
  matcherType: 'GLOB' | 'REGEX';
  pattern: string;
  timeout: number;
}

// JavaScript assertion action
export interface JSAssertAction extends BaseAction {
  type: 'JS_ASSERT';
  code: string;
  inBrowser?: boolean;
  targetDescription?: string;
  targetType?: 'description';
}

// Browser Back navigation action
export interface BrowserBackAction extends BaseAction {
  type: 'BROWSER_BACK';
  timeout?: number;
}

// Browser Forward navigation action
export interface BrowserForwardAction extends BaseAction {
  type: 'BROWSER_FORWARD';
  timeout?: number;
}

export type AnyAction =
  | NavigateAction
  | ClickAction
  | TypeAction
  | ElementCheckAction
  | AIAssertionAction
  | PageCheckAction
  | WaitForUrlAction
  | JSAssertAction
  | BrowserBackAction
  | BrowserForwardAction;

// Helper to guarantee every action has a stable ID
export function withId(action: AnyAction): AnyAction {
  if (action.id) return action;
  return {
    ...action,
    id: crypto.randomUUID()
  };
}

export interface EnrichedActionType {
  id: string;
  type: ActionType;
  title: string;
  description: string;
  category: string;
}

export const actionTypes: EnrichedActionType[] = [
  {
    id: "click",
    title: "Click",
    description: "Click on an element",
    type: "CLICK",
    category: "action"
  },
  {
    id: "type",
    title: "Type",
    description: "Type text into an input field",
    type: "TYPE",
    category: "action"
  },
  {
    id: "navigate",
    title: "Navigate",
    description: "Navigate to a URL",
    type: "NAVIGATE",
    category: "action"
  },
  {
    id: "wait",
    title: "Wait",
    description: "Wait for a specified amount of time",
    type: "WAIT_FOR_URL",
    category: "action"
  },
  {
    id: "browser-back",
    title: "Go Back",
    description: "Navigate back to the previous page",
    type: "BROWSER_BACK",
    category: "navigation"
  },
  {
    id: "browser-forward",
    title: "Go Forward",
    description: "Navigate forward to the next page",
    type: "BROWSER_FORWARD",
    category: "navigation"
  },
  {
    id: "assert-text",
    title: "Assert Text",
    description: "Assert that an element contains specific text",
      type: "ELEMENT_CHECK",
    category: "assertion"
  },
  {
    id: "assert-visible",
    title: "Assert Visible",
    description: "Assert that an element is visible",
      type: "ELEMENT_CHECK",
    category: "assertion"
  },
  {
    id: "ai-assertion",
    title: "AI Assertion",
    description: "Use AI to assert a condition in natural language",
    type: "AI_ASSERTION",
    category: "assertion"
  },
  {
    id: "js-assert",
    title: "JavaScript Assertion",
    description: "Run custom JS code; pass if result is truthy",
    type: "JS_ASSERT",
    category: "assertion"
  }
]
