export type ActionType = 'CLICK' | 'TYPE' | 'NAVIGATE' | 'WAIT_FOR_URL' | 'ELEMENT_CHECK' | 'AI_ASSERTION' | 'PAGE_CHECK' | 'JS_ASSERT' | 'FILE_UPLOAD' | 'STEP_MODULE' | 'SCROLL';

export type TestStepSchema = TestStepSchema1 & TestStepSchema2;
export type TestStepSchema2 =
  | {
      type: 'CLICK';
      title?: string;
      targetDescription: string;
      pressEnter: boolean;
      selectorMode?: string;
      cache?: string;
      [k: string]: unknown;
    }
  | {
      type: 'TYPE';
      title?: string;
      targetDescription: string;
      value: string;
      delay?: number;
      replaceContent?: boolean;
      pressEnter: boolean;
      selectorMode?: string;
      cache?: string;
      [k: string]: unknown;
    }
  | {
      type: 'NAVIGATE';
      title?: string;
      url: string;
      [k: string]: unknown;
    }
  | {
      type: 'WAIT_FOR_URL';
      title?: string;
      description: string;
      pattern: string;
      matcherType: 'GLOB' | 'REGEX';
      timeout: number;
      [k: string]: unknown;
    }
  | {
      type: 'ELEMENT_CHECK';
      title?: string;
      targetDescription: string;
      assertionType: 'ELEMENT_TEXT' | 'ELEMENT_ATTRIBUTE' | 'ELEMENT_STATE' | 'EXISTS';
      expectedValue?: string;
      attributeName?: string;
      elementState?: 'visible' | 'hidden' | 'enabled' | 'disabled' | 'checked' | 'unchecked' | 'editable';
      selectorMode?: string;
      cache?: string;
      [k: string]: unknown;
    }
  | {
      type: 'AI_ASSERTION';
      title?: string;
      assertion: string;
      [k: string]: unknown;
    }
  | {
      type: 'PAGE_CHECK';
      title?: string;
      value: string;
      caseSensitive: boolean;
      [k: string]: unknown;
    }
  | {
      type: 'JS_ASSERT';
      title?: string;
      description: string;
      code: string;
      inBrowser: boolean;
      [k: string]: unknown;
    }
  | {
      type: 'FILE_UPLOAD';
      title?: string;
      targetDescription: string;
      files: unknown[];
      waitForProcessing: boolean;
      selectorMode?: string;
      cache?: string;
      [k: string]: unknown;
    }
  | {
      type: 'STEP_MODULE';
      title: string;
      moduleSlug: string;
      parameters?: {
        [k: string]: unknown;
      };
      [k: string]: unknown;
    }
  | {
      type: 'SCROLL';
      title?: string;
      targetDescription?: string;
      direction: 'down' | 'up' | 'left' | 'right' | 'top' | 'bottom';
      scrollBy: 'pixels' | 'viewport' | 'end';
      amount?: number;
      behavior: 'instant' | 'smooth';
      waitAfter?: number;
      selectorMode?: string;
      cache?: string;
      [k: string]: unknown;
    };

export interface TestStepSchema1 {
  type?:
    | 'CLICK'
    | 'TYPE'
    | 'NAVIGATE'
    | 'WAIT_FOR_URL'
    | 'ELEMENT_CHECK'
    | 'AI_ASSERTION'
    | 'PAGE_CHECK'
    | 'JS_ASSERT'
    | 'FILE_UPLOAD'
    | 'STEP_MODULE'
    | 'SCROLL';
  [k: string]: unknown;
}
