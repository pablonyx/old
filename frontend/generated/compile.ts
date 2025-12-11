
  // AUTO-GENERATED – do not edit
  /* eslint-disable */
  import type { Action } from './commandTypes';

  export function compile(action: Action): any[] {
    switch (action.type) {
    case 'AI_NL':
      return [
  {
    "type": "ai_nl",
    "objective": action.objective,
    "mode": action.mode,
    "timeout": action.timeout,
    "includeVisualContext": action.includeVisualContext,
    "verifySuccess": action.verifySuccess,
    "successOnAllActions": action.successOnAllActions,
    "lockSuccessPath": action.lockSuccessPath,
    "cachedSubsteps": action.cachedSubsteps,
    "cacheMetadata": action.cacheMetadata
  }
];
    case 'CLICK':
      return [
  {
    "type": "click",
    "selector": action.targetDescription,
    "targetType": action.targetType,
    "x": action.x,
    "y": action.y,
    "cache": action.cache
  }
];
    case 'TYPE':
      return [
  {
    "type": "type",
    "selector": action.targetDescription,
    "text": action.value,
    "delay": action.delay,
    "replaceContent": action.replaceContent,
    "pressEnter": action.pressEnter,
    "cache": action.cache
  }
];
    case 'NAVIGATE':
      return [
  {
    "type": "goto",
    "url": action.url
  }
];
    case 'WAIT_FOR_URL':
      return [
  {
    "type": "wait_for_url",
    "pattern": action.pattern,
    "matcherType": action.matcherType,
    "timeout": action.timeout
  }
];
    case 'WAIT':
      return [
  {
    "type": "wait",
    "waitMode": action.waitMode,
    "fixedDuration": action.fixedDuration,
    "maxTimeout": action.maxTimeout,
    "condition": action.condition,
    "targetText": action.targetText,
    "caseSensitive": action.caseSensitive,
    "partialMatch": action.partialMatch
  }
];
    case 'ELEMENT_CHECK':
      return [
  {
    "type": "element_check",
    "selector": action.targetDescription,
    "assertionType": action.assertionType,
    "expectedValue": action.expectedValue,
    "attributeName": action.attributeName,
    "elementState": action.elementState,
    "cache": action.cache
  }
];
    case 'AI_ASSERTION':
      return [
  {
    "type": "ai_assert",
    "assertion": action.assertion
  }
];
    case 'PAGE_CHECK':
      return [
  {
    "type": "page_check",
    "assertionType": "CONTENT",
    "value": action.value,
    "caseSensitive": action.caseSensitive,
    "useRegex": action.useRegex,
    "searchVisibleOnly": action.searchVisibleOnly
  }
];
    case 'JS_ASSERT':
      return [
  {
    "type": "js_assert",
    "code": action.code,
    "inBrowser": action.inBrowser
  }
];
    case 'FILE_UPLOAD':
      return [
  {
    "type": "file_upload",
    "selector": action.targetDescription,
    "files": action.files,
    "waitForProcessing": action.waitForProcessing,
    "cache": action.cache
  }
];
    case 'SCROLL':
      return [
  {
    "type": "scroll",
    "selector": action.targetDescription,
    "direction": action.direction,
    "scrollBy": action.scrollBy,
    "amount": action.amount,
    "behavior": action.behavior,
    "waitAfter": action.waitAfter,
    "cache": action.cache
  }
];
    case 'HOVER':
      return [
  {
    "type": "hover",
    "selector": action.targetDescription,
    "duration": action.duration,
    "offsetX": action.offsetX,
    "offsetY": action.offsetY,
    "position": action.position,
    "cache": action.cache
  }
];
    case 'SELECT':
      return [
  {
    "type": "select",
    "selector": action.targetDescription,
    "selectionMethod": action.selectionMethod,
    "optionValue": action.optionValue,
    "optionText": action.optionText,
    "optionIndex": action.optionIndex,
    "waitForChange": action.waitForChange,
    "cache": action.cache
  }
];
    case 'FLEXIBLE_SELECT':
      return [
  {
    "type": "flexible_select",
    "selector": action.targetDescription,
    "optionSelector": action.optionSelector,
    "selectionMethod": action.selectionMethod,
    "waitForOptions": action.waitForOptions,
    "optionContainerSelector": action.optionContainerSelector,
    "verifyClose": action.verifyClose,
    "cache": action.cache
  }
];
    case 'COPY':
      return [
  {
    "type": "copy",
    "selector": action.targetDescription,
    "method": action.copyMethod,
    "storeAs": action.storeAs,
    "cache": action.cache
  }
];
    case 'PASTE':
      return [
  {
    "type": "paste",
    "selector": action.targetDescription,
    "method": action.pasteMethod,
    "clearFirst": action.clearFirst,
    "fromVariable": action.fromVariable,
    "cache": action.cache
  }
];
    case 'COPY_TO_CLIPBOARD':
      return [
  {
    "type": "copyToClipboard",
    "text": action.text,
    "fromVariable": action.fromVariable,
    "template": action.template
  }
];
    case 'SIMULATE_MICROPHONE':
      return [
  {
    "type": "simulate_microphone",
    "action": action.action,
    "audioUrl": action.audioUrl,
    "loop": action.loop,
    "volume": action.volume
  }
];
    case 'STORE':
      return [
  {
    "type": "store",
    "variableName": action.variableName,
    "extractionMethod": action.extractionMethod,
    "javascriptCode": action.javascriptCode,
    "aiPrompt": action.aiPrompt,
    "transformation": action.transformation,
    "fallbackValue": action.fallbackValue
  }
];
    case 'RELOAD':
      return [
  {
    "type": "reload",
    "hardReload": action.hardReload,
    "waitUntil": action.waitUntil,
    "timeout": action.timeout
  }
];
    case 'BROWSER_BACK':
      return [
  {
    "type": "browser_back",
    "timeout": action.timeout
  }
];
    case 'BROWSER_FORWARD':
      return [
  {
    "type": "browser_forward",
    "timeout": action.timeout
  }
];
    case 'GET_PAGE_TEXT':
      return [
  {
    "type": "get_page_text",
    "includeHeadings": action.includeHeadings,
    "includeLinks": action.includeLinks,
    "includeAltText": action.includeAltText,
    "maxLength": action.maxLength,
    "selector": action.selector,
    "storeAs": action.storeAs
  }
];
    case 'EMAIL_CREATE_INBOX':
      return [
  {
    "type": "email_create_inbox",
    "inboxName": action.inboxName,
    "email": action.email,
    "storeAs": action.storeAs
  }
];
    case 'WAIT_FOR_EMAIL':
      return [
  {
    "type": "wait_for_email",
    "inbox": action.inbox,
    "timeout": action.timeout,
    "from": action.fromAddress,
    "subject": action.subject,
    "storeAs": action.storeAs
  }
];
    case 'EMAIL_EXTRACT':
      return [
  {
    "type": "email_extract",
    "emailVariable": action.emailVariable,
    "extractType": action.extractType,
    "pattern": action.pattern,
    "linkText": action.linkText,
    "storeAs": action.storeAs
  }
];
    case 'NL_AGENT_VERDICT':
      return [
  {
    "type": "nl_agent_verdict",
    "verdict": action.verdict,
    "description": action.description
  }
];
    case 'COOKIE':
      return [
  {
    "type": "cookie",
    "action": action.action,
    "name": action.name,
    "value": action.value,
    "domain": action.domain,
    "path": action.path,
    "secure": action.secure,
    "httpOnly": action.httpOnly,
    "sameSite": action.sameSite,
    "storeVariable": action.storeVariable
  }
];
      default:
        throw new Error(`Unknown verb ${action}`);
    }
  }
