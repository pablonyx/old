# AUTO-GENERATED – do not edit
from typing import Any, Dict, List


def compile(action: Dict[str, Any]) -> List[Dict[str, Any]]:
    """
    Compile a high-level step definition into a list of low-level runner commands.
    This is the Python equivalent of the TypeScript compile() function.

    Args:
        action: A dictionary representing a high-level step (e.g. {"type": "CLICK", ...})

    Returns:
        A list of low-level runner commands
    """
    t = action["type"]
    if t == "AI_NL":
        return [
            {
                "type": "ai_nl",
                "objective": action["objective"],
                "mode": action["mode"],
                "timeout": action["timeout"],
                "includeVisualContext": action["includeVisualContext"],
                "verifySuccess": action["verifySuccess"],
                "successOnAllActions": action["successOnAllActions"],
                "lockSuccessPath": action["lockSuccessPath"],
                "cachedSubsteps": action["cachedSubsteps"],
                "cacheMetadata": action["cacheMetadata"],
            }
        ]
    if t == "CLICK":
        return [
            {
                "type": "click",
                "selector": action["targetDescription"],
                "targetType": action["targetType"],
                "x": action["x"],
                "y": action["y"],
                "cache": action["cache"],
            }
        ]
    if t == "TYPE":
        return [
            {
                "type": "type",
                "selector": action["targetDescription"],
                "text": action["value"],
                "delay": action["delay"],
                "replaceContent": action["replaceContent"],
                "pressEnter": action["pressEnter"],
                "cache": action["cache"],
            }
        ]
    if t == "NAVIGATE":
        return [{"type": "goto", "url": action["url"]}]
    if t == "WAIT_FOR_URL":
        return [
            {
                "type": "wait_for_url",
                "pattern": action["pattern"],
                "matcherType": action["matcherType"],
                "timeout": action["timeout"],
            }
        ]
    if t == "WAIT":
        return [
            {
                "type": "wait",
                "waitMode": action["waitMode"],
                "fixedDuration": action["fixedDuration"],
                "maxTimeout": action["maxTimeout"],
                "condition": action["condition"],
                "targetText": action["targetText"],
                "caseSensitive": action["caseSensitive"],
                "partialMatch": action["partialMatch"],
            }
        ]
    if t == "ELEMENT_CHECK":
        return [
            {
                "type": "element_check",
                "selector": action["targetDescription"],
                "assertionType": action["assertionType"],
                "expectedValue": action["expectedValue"],
                "attributeName": action["attributeName"],
                "elementState": action["elementState"],
                "cache": action["cache"],
            }
        ]
    if t == "AI_ASSERTION":
        return [{"type": "ai_assert", "assertion": action["assertion"]}]
    if t == "PAGE_CHECK":
        return [
            {
                "type": "page_check",
                "assertionType": "CONTENT",
                "value": action["value"],
                "caseSensitive": action["caseSensitive"],
                "useRegex": action["useRegex"],
                "searchVisibleOnly": action["searchVisibleOnly"],
            }
        ]
    if t == "JS_ASSERT":
        return [
            {
                "type": "js_assert",
                "code": action["code"],
                "inBrowser": action["inBrowser"],
            }
        ]
    if t == "FILE_UPLOAD":
        return [
            {
                "type": "file_upload",
                "selector": action["targetDescription"],
                "files": action["files"],
                "waitForProcessing": action["waitForProcessing"],
                "cache": action["cache"],
            }
        ]
    if t == "SCROLL":
        return [
            {
                "type": "scroll",
                "selector": action["targetDescription"],
                "direction": action["direction"],
                "scrollBy": action["scrollBy"],
                "amount": action["amount"],
                "behavior": action["behavior"],
                "waitAfter": action["waitAfter"],
                "cache": action["cache"],
            }
        ]
    if t == "HOVER":
        return [
            {
                "type": "hover",
                "selector": action["targetDescription"],
                "duration": action["duration"],
                "offsetX": action["offsetX"],
                "offsetY": action["offsetY"],
                "position": action["position"],
                "cache": action["cache"],
            }
        ]
    if t == "SELECT":
        return [
            {
                "type": "select",
                "selector": action["targetDescription"],
                "selectionMethod": action["selectionMethod"],
                "optionValue": action["optionValue"],
                "optionText": action["optionText"],
                "optionIndex": action["optionIndex"],
                "waitForChange": action["waitForChange"],
                "cache": action["cache"],
            }
        ]
    if t == "FLEXIBLE_SELECT":
        return [
            {
                "type": "flexible_select",
                "selector": action["targetDescription"],
                "optionSelector": action["optionSelector"],
                "selectionMethod": action["selectionMethod"],
                "waitForOptions": action["waitForOptions"],
                "optionContainerSelector": action["optionContainerSelector"],
                "verifyClose": action["verifyClose"],
                "cache": action["cache"],
            }
        ]
    if t == "COPY":
        return [
            {
                "type": "copy",
                "selector": action["targetDescription"],
                "method": action["copyMethod"],
                "storeAs": action["storeAs"],
                "cache": action["cache"],
            }
        ]
    if t == "PASTE":
        return [
            {
                "type": "paste",
                "selector": action["targetDescription"],
                "method": action["pasteMethod"],
                "clearFirst": action["clearFirst"],
                "fromVariable": action["fromVariable"],
                "cache": action["cache"],
            }
        ]
    if t == "COPY_TO_CLIPBOARD":
        return [
            {
                "type": "copyToClipboard",
                "text": action["text"],
                "fromVariable": action["fromVariable"],
                "template": action["template"],
            }
        ]
    if t == "SIMULATE_MICROPHONE":
        return [
            {
                "type": "simulate_microphone",
                "action": action["action"],
                "audioUrl": action["audioUrl"],
                "loop": action["loop"],
                "volume": action["volume"],
            }
        ]
    if t == "STORE":
        return [
            {
                "type": "store",
                "variableName": action["variableName"],
                "extractionMethod": action["extractionMethod"],
                "javascriptCode": action["javascriptCode"],
                "aiPrompt": action["aiPrompt"],
                "transformation": action["transformation"],
                "fallbackValue": action["fallbackValue"],
            }
        ]
    if t == "RELOAD":
        return [
            {
                "type": "reload",
                "hardReload": action["hardReload"],
                "waitUntil": action["waitUntil"],
                "timeout": action["timeout"],
            }
        ]
    if t == "BROWSER_BACK":
        return [{"type": "browser_back", "timeout": action["timeout"]}]
    if t == "BROWSER_FORWARD":
        return [{"type": "browser_forward", "timeout": action["timeout"]}]
    if t == "GET_PAGE_TEXT":
        return [
            {
                "type": "get_page_text",
                "includeHeadings": action["includeHeadings"],
                "includeLinks": action["includeLinks"],
                "includeAltText": action["includeAltText"],
                "maxLength": action["maxLength"],
                "selector": action["selector"],
                "storeAs": action["storeAs"],
            }
        ]
    if t == "EMAIL_CREATE_INBOX":
        return [
            {
                "type": "email_create_inbox",
                "inboxName": action["inboxName"],
                "email": action["email"],
                "storeAs": action["storeAs"],
            }
        ]
    if t == "WAIT_FOR_EMAIL":
        return [
            {
                "type": "wait_for_email",
                "inbox": action["inbox"],
                "timeout": action["timeout"],
                "from": action["fromAddress"],
                "subject": action["subject"],
                "storeAs": action["storeAs"],
            }
        ]
    if t == "EMAIL_EXTRACT":
        return [
            {
                "type": "email_extract",
                "emailVariable": action["emailVariable"],
                "extractType": action["extractType"],
                "pattern": action["pattern"],
                "linkText": action["linkText"],
                "storeAs": action["storeAs"],
            }
        ]
    if t == "NL_AGENT_VERDICT":
        return [
            {
                "type": "nl_agent_verdict",
                "verdict": action["verdict"],
                "description": action["description"],
            }
        ]
    if t == "COOKIE":
        return [
            {
                "type": "cookie",
                "action": action["action"],
                "name": action["name"],
                "value": action["value"],
                "domain": action["domain"],
                "path": action["path"],
                "secure": action["secure"],
                "httpOnly": action["httpOnly"],
                "sameSite": action["sameSite"],
                "storeVariable": action["storeVariable"],
            }
        ]
    raise ValueError(f"Unknown verb {t}")
