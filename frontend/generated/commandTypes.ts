// AUTO-GENERATED – do not edit
/* eslint-disable */
export interface AI_NLAction {
  type: 'AI_NL';
  title: string;
  objective: string;
  mode: string;
  timeout: string;
  includeVisualContext: boolean;
  verifySuccess: boolean;
  successOnAllActions: boolean;
  lockSuccessPath: boolean;
  cachedSubsteps: string;
  cacheMetadata: string;
}

export interface CLICKAction {
  type: 'CLICK';
  title: string;
  targetDescription: string;
  targetType: string;
  x: string;
  y: string;
  pressEnter: boolean;
  selectorMode: string;
  cache: string;
  disableAiRecovery: boolean;
}

export interface TYPEAction {
  type: 'TYPE';
  title: string;
  targetDescription: string;
  value: string;
  delay: string;
  replaceContent: boolean;
  pressEnter: boolean;
  selectorMode: string;
  cache: string;
  disableAiRecovery: boolean;
}

export interface NAVIGATEAction {
  type: 'NAVIGATE';
  title: string;
  url: string;
}

export interface WAIT_FOR_URLAction {
  type: 'WAIT_FOR_URL';
  title: string;
  pattern: string;
  matcherType: string;
  timeout: string;
}

export interface WAITAction {
  type: 'WAIT';
  title: string;
  waitMode: string;
  fixedDuration: string;
  maxTimeout: string;
  condition: string;
  targetText: string;
  caseSensitive: boolean;
  partialMatch: boolean;
}

export interface ELEMENT_CHECKAction {
  type: 'ELEMENT_CHECK';
  title: string;
  targetDescription: string;
  assertionType: string;
  expectedValue: string;
  attributeName: string;
  elementState: string;
  selectorMode: string;
  cache: string;
  disableAiRecovery: boolean;
}

export interface AI_ASSERTIONAction {
  type: 'AI_ASSERTION';
  title: string;
  assertion: string;
}

export interface PAGE_CHECKAction {
  type: 'PAGE_CHECK';
  title: string;
  value: string;
  caseSensitive: boolean;
  useRegex: boolean;
  searchVisibleOnly: boolean;
}

export interface JS_ASSERTAction {
  type: 'JS_ASSERT';
  title: string;
  description: string;
  code: string;
  inBrowser: boolean;
}

export interface FILE_UPLOADAction {
  type: 'FILE_UPLOAD';
  title: string;
  targetDescription: string;
  files: string;
  waitForProcessing: boolean;
  selectorMode: string;
  cache: string;
  disableAiRecovery: boolean;
}

export interface STEP_MODULEAction {
  type: 'STEP_MODULE';
  title: string;
  moduleSlug: string;
  parameters: string;
}

export interface SCROLLAction {
  type: 'SCROLL';
  title: string;
  targetDescription: string;
  direction: string;
  scrollBy: string;
  amount: string;
  behavior: string;
  waitAfter: string;
  selectorMode: string;
  cache: string;
  disableAiRecovery: boolean;
}

export interface HOVERAction {
  type: 'HOVER';
  title: string;
  targetDescription: string;
  duration: string;
  offsetX: string;
  offsetY: string;
  position: string;
  selectorMode: string;
  cache: string;
  disableAiRecovery: boolean;
}

export interface SELECTAction {
  type: 'SELECT';
  title: string;
  targetDescription: string;
  selectionMethod: string;
  optionValue: string;
  optionText: string;
  optionIndex: string;
  waitForChange: boolean;
  selectorMode: string;
  cache: string;
  disableAiRecovery: boolean;
}

export interface FLEXIBLE_SELECTAction {
  type: 'FLEXIBLE_SELECT';
  title: string;
  targetDescription: string;
  optionSelector: string;
  selectionMethod: string;
  waitForOptions: boolean;
  optionContainerSelector: string;
  verifyClose: boolean;
  selectorMode: string;
  cache: string;
  disableAiRecovery: boolean;
}

export interface COPYAction {
  type: 'COPY';
  title: string;
  targetDescription: string;
  copyMethod: string;
  storeAs: string;
  selectorMode: string;
  cache: string;
  disableAiRecovery: boolean;
}

export interface PASTEAction {
  type: 'PASTE';
  title: string;
  targetDescription: string;
  pasteMethod: string;
  clearFirst: boolean;
  fromVariable: string;
  selectorMode: string;
  cache: string;
  disableAiRecovery: boolean;
}

export interface COPY_TO_CLIPBOARDAction {
  type: 'COPY_TO_CLIPBOARD';
  title: string;
  inputMethod: string;
  text: string;
  fromVariable: string;
  template: string;
}

export interface SIMULATE_MICROPHONEAction {
  type: 'SIMULATE_MICROPHONE';
  title: string;
  action: string;
  audioUrl: string;
  loop: boolean;
  volume: string;
}

export interface STOREAction {
  type: 'STORE';
  title: string;
  variableName: string;
  extractionMethod: string;
  javascriptCode: string;
  aiPrompt: string;
  transformation: string;
  fallbackValue: string;
}

export interface RELOADAction {
  type: 'RELOAD';
  title: string;
  hardReload: boolean;
  waitUntil: string;
  timeout: string;
}

export interface BROWSER_BACKAction {
  type: 'BROWSER_BACK';
  title: string;
  timeout: string;
}

export interface BROWSER_FORWARDAction {
  type: 'BROWSER_FORWARD';
  title: string;
  timeout: string;
}

export interface GET_PAGE_TEXTAction {
  type: 'GET_PAGE_TEXT';
  title: string;
  includeHeadings: boolean;
  includeLinks: boolean;
  includeAltText: boolean;
  maxLength: string;
  selector: string;
  storeAs: string;
}

export interface EMAIL_CREATE_INBOXAction {
  type: 'EMAIL_CREATE_INBOX';
  title: string;
  inboxName: string;
  email: string;
  storeAs: string;
}

export interface WAIT_FOR_EMAILAction {
  type: 'WAIT_FOR_EMAIL';
  title: string;
  inbox: string;
  timeout: string;
  fromAddress: string;
  subject: string;
  storeAs: string;
}

export interface EMAIL_EXTRACTAction {
  type: 'EMAIL_EXTRACT';
  title: string;
  emailVariable: string;
  extractType: string;
  pattern: string;
  linkText: string;
  storeAs: string;
}

export interface NL_AGENT_VERDICTAction {
  type: 'NL_AGENT_VERDICT';
  title: string;
  description: string;
  verdict: string;
}

export interface COOKIEAction {
  type: 'COOKIE';
  title: string;
  action: string;
  name: string;
  value: string;
  domain: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string;
  storeVariable: string;
}

export type Action =
  | AI_NLAction
  | CLICKAction
  | TYPEAction
  | NAVIGATEAction
  | WAIT_FOR_URLAction
  | WAITAction
  | ELEMENT_CHECKAction
  | AI_ASSERTIONAction
  | PAGE_CHECKAction
  | JS_ASSERTAction
  | FILE_UPLOADAction
  | STEP_MODULEAction
  | SCROLLAction
  | HOVERAction
  | SELECTAction
  | FLEXIBLE_SELECTAction
  | COPYAction
  | PASTEAction
  | COPY_TO_CLIPBOARDAction
  | SIMULATE_MICROPHONEAction
  | STOREAction
  | RELOADAction
  | BROWSER_BACKAction
  | BROWSER_FORWARDAction
  | GET_PAGE_TEXTAction
  | EMAIL_CREATE_INBOXAction
  | WAIT_FOR_EMAILAction
  | EMAIL_EXTRACTAction
  | NL_AGENT_VERDICTAction
  | COOKIEAction
