// Result kind constants for different tool result types
export const RESULT_KINDS = {
  PAGE_INFO: 'page_info',
  ELEMENT_CANDIDATES: 'element_candidates',
  CLICKABLE_ELEMENTS: 'clickable_elements',
  SCREENSHOT: 'screenshot',
  TEST_STEP_RESULT: 'test_step_result',
  GENERIC: 'generic',
} as const;

export type ResultKind = typeof RESULT_KINDS[keyof typeof RESULT_KINDS];

// Define payload shapes for each result kind
export interface PageInfoPayload {
  url: string;
  title: string;
  viewport?: {
    width: number;
    height: number;
  };
  domSnapshot?: {
    forms: any[];
    inputs: any[];
    buttons: any[];
    links: any[];
  };
}

export interface ElementCandidatesPayload {
  pattern: string;
  elements: Array<{
    selector: string;
    text?: string;
    type?: string;
    description?: string;
    confidence?: number;
    attributes?: Record<string, any>;
    boundingBox?: number[];
  }>;
}

export interface ClickableElementsPayload {
  elements: Array<{
    selector: string;
    tagName: string;
    text?: string;
    type?: string;
    role?: string;
    href?: string;
    confidence?: number;
  }>;
}

export interface ScreenshotPayload {
  screenshot: string; // base64
  timestamp: string;
}

export interface TestStepResultPayload {
  step: any;
  execution_result?: any;
}

export type ResultPayload =
  | PageInfoPayload
  | ElementCandidatesPayload
  | ClickableElementsPayload
  | ScreenshotPayload
  | TestStepResultPayload
  | Record<string, any>;
