from enum import Enum


class StepType(str, Enum):
    """Step types supported by the platform."""

    NAVIGATE = "NAVIGATE"
    CLICK = "CLICK"
    TYPE = "TYPE"
    ELEMENT_CHECK = "ELEMENT_CHECK"
    GOTO = "GOTO"
    AI_ASSERTION = "AI_ASSERTION"
    PAGE_CHECK = "PAGE_CHECK"
    WAIT = "WAIT"
    WAIT_FOR_URL = "WAIT_FOR_URL"
    JS_ASSERT = "JS_ASSERT"
    BROWSER_BACK = "BROWSER_BACK"
    BROWSER_FORWARD = "BROWSER_FORWARD"
    FILE_UPLOAD = "FILE_UPLOAD"
    PENDING = "PENDING"  # For uncompiled natural language steps
    NATURAL_LANGUAGE = "NATURAL_LANGUAGE"
    STEP_MODULE = "STEP_MODULE"  # For executing another test as a step
    SCROLL = "SCROLL"  # For scrolling actions
    HOVER = "HOVER"  # For hover actions
    SELECT = "SELECT"  # For selecting options from HTML select elements
    FLEXIBLE_SELECT = (
        "FLEXIBLE_SELECT"  # For selecting options from any dropdown (native or custom)
    )
    COPY = "COPY"  # For copying text from elements or selections
    PASTE = "PASTE"  # For pasting text into input fields
    COPY_TO_CLIPBOARD = "COPY_TO_CLIPBOARD"  # For copying text/variables to clipboard
    STORE = "STORE"  # For storing variables with extracted data
    RELOAD = "RELOAD"  # For reloading the current page
    EMAIL_CREATE_INBOX = "EMAIL_CREATE_INBOX"  # For creating test email inboxes
    WAIT_FOR_EMAIL = "WAIT_FOR_EMAIL"  # For waiting for emails to arrive
    EMAIL_EXTRACT = "EMAIL_EXTRACT"  # For extracting data from received emails
    NL_AGENT_VERDICT = (
        "NL_AGENT_VERDICT"  # Synthetic step for natural language test results
    )
    JS_SCRIPT = "JS_SCRIPT"  # For executing JavaScript code
    ACT_NL = "ACT_NL"  # For natural language actions
    GET_PAGE_TEXT = "GET_PAGE_TEXT"
    GET_PAGE_INFO = "GET_PAGE_INFO"
    FIND_ELEMENTS = "FIND_ELEMENTS"
    GET_CLICKABLE_ELEMENTS = "GET_CLICKABLE_ELEMENTS"
    AI_NL = "AI_NL"  # AI Natural Language step for executing objectives using AI
    AUTH_VALIDATE = "AUTH_VALIDATE"  # Validate cached auth context
    AUTH_SAVE_CONTEXT = "AUTH_SAVE_CONTEXT"  # Save browser context for auth modules
    COOKIE = "COOKIE"  # Manage browser cookies
    SIMULATE_MICROPHONE = "SIMULATE_MICROPHONE"  # Simulate microphone input


class StepStatus(str, Enum):
    PASSED = "passed"
    FAILED = "failed"
    SKIPPED = "skipped"
    RUNNING = "running"
    failed = "failed"
    passed = "passed"
    skipped = "skipped"
    running = "running"
    # Add other statuses as needed
