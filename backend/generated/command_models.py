# AUTO-GENERATED – do not edit
from typing import Literal

from pydantic import BaseModel


class AI_NLCommand(BaseModel):
    type: Literal["AI_NL"]
    title: str
    objective: str
    mode: str
    timeout: str
    includeVisualContext: bool
    verifySuccess: bool
    successOnAllActions: bool
    lockSuccessPath: bool
    cachedSubsteps: str
    cacheMetadata: str


class CLICKCommand(BaseModel):
    type: Literal["CLICK"]
    title: str
    targetDescription: str
    targetType: str
    x: str
    y: str
    pressEnter: bool
    selectorMode: str
    cache: str
    disableAiRecovery: bool


class TYPECommand(BaseModel):
    type: Literal["TYPE"]
    title: str
    targetDescription: str
    value: str
    delay: str
    replaceContent: bool
    pressEnter: bool
    selectorMode: str
    cache: str
    disableAiRecovery: bool


class NAVIGATECommand(BaseModel):
    type: Literal["NAVIGATE"]
    title: str
    url: str


class WAIT_FOR_URLCommand(BaseModel):
    type: Literal["WAIT_FOR_URL"]
    title: str
    pattern: str
    matcherType: str
    timeout: str


class WAITCommand(BaseModel):
    type: Literal["WAIT"]
    title: str
    waitMode: str
    fixedDuration: str
    maxTimeout: str
    condition: str
    targetText: str
    caseSensitive: bool
    partialMatch: bool


class ELEMENT_CHECKCommand(BaseModel):
    type: Literal["ELEMENT_CHECK"]
    title: str
    targetDescription: str
    assertionType: str
    expectedValue: str
    attributeName: str
    elementState: str
    selectorMode: str
    cache: str
    disableAiRecovery: bool


class AI_ASSERTIONCommand(BaseModel):
    type: Literal["AI_ASSERTION"]
    title: str
    assertion: str


class PAGE_CHECKCommand(BaseModel):
    type: Literal["PAGE_CHECK"]
    title: str
    value: str
    caseSensitive: bool
    useRegex: bool
    searchVisibleOnly: bool


class JS_ASSERTCommand(BaseModel):
    type: Literal["JS_ASSERT"]
    title: str
    description: str
    code: str
    inBrowser: bool


class FILE_UPLOADCommand(BaseModel):
    type: Literal["FILE_UPLOAD"]
    title: str
    targetDescription: str
    files: str
    waitForProcessing: bool
    selectorMode: str
    cache: str
    disableAiRecovery: bool


class STEP_MODULECommand(BaseModel):
    type: Literal["STEP_MODULE"]
    title: str
    moduleSlug: str
    parameters: str


class SCROLLCommand(BaseModel):
    type: Literal["SCROLL"]
    title: str
    targetDescription: str
    direction: str
    scrollBy: str
    amount: str
    behavior: str
    waitAfter: str
    selectorMode: str
    cache: str
    disableAiRecovery: bool


class HOVERCommand(BaseModel):
    type: Literal["HOVER"]
    title: str
    targetDescription: str
    duration: str
    offsetX: str
    offsetY: str
    position: str
    selectorMode: str
    cache: str
    disableAiRecovery: bool


class SELECTCommand(BaseModel):
    type: Literal["SELECT"]
    title: str
    targetDescription: str
    selectionMethod: str
    optionValue: str
    optionText: str
    optionIndex: str
    waitForChange: bool
    selectorMode: str
    cache: str
    disableAiRecovery: bool


class FLEXIBLE_SELECTCommand(BaseModel):
    type: Literal["FLEXIBLE_SELECT"]
    title: str
    targetDescription: str
    optionSelector: str
    selectionMethod: str
    waitForOptions: bool
    optionContainerSelector: str
    verifyClose: bool
    selectorMode: str
    cache: str
    disableAiRecovery: bool


class COPYCommand(BaseModel):
    type: Literal["COPY"]
    title: str
    targetDescription: str
    copyMethod: str
    storeAs: str
    selectorMode: str
    cache: str
    disableAiRecovery: bool


class PASTECommand(BaseModel):
    type: Literal["PASTE"]
    title: str
    targetDescription: str
    pasteMethod: str
    clearFirst: bool
    fromVariable: str
    selectorMode: str
    cache: str
    disableAiRecovery: bool


class COPY_TO_CLIPBOARDCommand(BaseModel):
    type: Literal["COPY_TO_CLIPBOARD"]
    title: str
    inputMethod: str
    text: str
    fromVariable: str
    template: str


class SIMULATE_MICROPHONECommand(BaseModel):
    type: Literal["SIMULATE_MICROPHONE"]
    title: str
    action: str
    audioUrl: str
    loop: bool
    volume: str


class STORECommand(BaseModel):
    type: Literal["STORE"]
    title: str
    variableName: str
    extractionMethod: str
    javascriptCode: str
    aiPrompt: str
    transformation: str
    fallbackValue: str


class RELOADCommand(BaseModel):
    type: Literal["RELOAD"]
    title: str
    hardReload: bool
    waitUntil: str
    timeout: str


class BROWSER_BACKCommand(BaseModel):
    type: Literal["BROWSER_BACK"]
    title: str
    timeout: str


class BROWSER_FORWARDCommand(BaseModel):
    type: Literal["BROWSER_FORWARD"]
    title: str
    timeout: str


class GET_PAGE_TEXTCommand(BaseModel):
    type: Literal["GET_PAGE_TEXT"]
    title: str
    includeHeadings: bool
    includeLinks: bool
    includeAltText: bool
    maxLength: str
    selector: str
    storeAs: str


class EMAIL_CREATE_INBOXCommand(BaseModel):
    type: Literal["EMAIL_CREATE_INBOX"]
    title: str
    inboxName: str
    email: str
    storeAs: str


class WAIT_FOR_EMAILCommand(BaseModel):
    type: Literal["WAIT_FOR_EMAIL"]
    title: str
    inbox: str
    timeout: str
    fromAddress: str
    subject: str
    storeAs: str


class EMAIL_EXTRACTCommand(BaseModel):
    type: Literal["EMAIL_EXTRACT"]
    title: str
    emailVariable: str
    extractType: str
    pattern: str
    linkText: str
    storeAs: str


class NL_AGENT_VERDICTCommand(BaseModel):
    type: Literal["NL_AGENT_VERDICT"]
    title: str
    description: str
    verdict: str


class COOKIECommand(BaseModel):
    type: Literal["COOKIE"]
    title: str
    action: str
    name: str
    value: str
    domain: str
    path: str
    secure: bool
    httpOnly: bool
    sameSite: str
    storeVariable: str
