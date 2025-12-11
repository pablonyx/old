// AUTO-GENERATED
export const stepsMeta = [
  {
    "id": "ai_nl",
    "type": "AI_NL",
    "title": "AI Natural Language",
    "description": "Execute complex objectives using AI",
    "category": "action",
    "icon": "lucide:sparkles",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "objective",
        "label": "Natural Language Objective",
        "kind": "textarea",
        "required": true
      },
      {
        "name": "mode",
        "label": "Execution Mode",
        "kind": "enum",
        "required": true,
        "options": [
          "ai",
          "compiled"
        ]
      },
      {
        "name": "timeout",
        "label": "Timeout (ms)",
        "kind": "number",
        "required": true
      },
      {
        "name": "includeVisualContext",
        "label": "Include Screenshots",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "verifySuccess",
        "label": "Verify Objective Success",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "successOnAllActions",
        "label": "Pass When All Actions Succeed",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "lockSuccessPath",
        "label": "Lock Successful Path",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "cachedSubsteps",
        "label": "Cached Substeps",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "cacheMetadata",
        "label": "Cache Metadata",
        "kind": "hidden",
        "required": false
      }
    ]
  },
  {
    "id": "click",
    "type": "CLICK",
    "title": "Click",
    "description": "Click on an element",
    "category": "action",
    "icon": "lucide:mouse-pointer",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "targetDescription",
        "label": "Element Selector",
        "kind": "selector",
        "required": false
      },
      {
        "name": "targetType",
        "label": "Target Type",
        "kind": "enum",
        "required": false,
        "options": [
          "description",
          "coordinates"
        ]
      },
      {
        "name": "x",
        "label": "X Coordinate",
        "kind": "number",
        "required": false
      },
      {
        "name": "y",
        "label": "Y Coordinate",
        "kind": "number",
        "required": false
      },
      {
        "name": "pressEnter",
        "label": "Press Enter Afterwards",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "selectorMode",
        "label": "Selector Mode",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "cache",
        "label": "Element Cache",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "disableAiRecovery",
        "label": "Disable AI Recovery",
        "kind": "boolean",
        "required": false
      }
    ]
  },
  {
    "id": "type",
    "type": "TYPE",
    "title": "Type",
    "description": "Type text into an input field",
    "category": "action",
    "icon": "lucide:type",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "targetDescription",
        "label": "Element Selector",
        "kind": "selector",
        "required": true
      },
      {
        "name": "value",
        "label": "Text to Type",
        "kind": "string",
        "required": true
      },
      {
        "name": "delay",
        "label": "Delay (ms)",
        "kind": "number",
        "required": false
      },
      {
        "name": "replaceContent",
        "label": "Replace Existing Content",
        "kind": "boolean",
        "required": false
      },
      {
        "name": "pressEnter",
        "label": "Press Enter Afterwards",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "selectorMode",
        "label": "Selector Mode",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "cache",
        "label": "Element Cache",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "disableAiRecovery",
        "label": "Disable AI Recovery",
        "kind": "boolean",
        "required": false
      }
    ]
  },
  {
    "id": "navigate",
    "type": "NAVIGATE",
    "title": "Navigate",
    "description": "Navigate to a URL",
    "category": "action",
    "icon": "lucide:globe",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "url",
        "label": "URL",
        "kind": "string",
        "required": true
      }
    ]
  },
  {
    "id": "wait_for_url",
    "type": "WAIT_FOR_URL",
    "title": "Wait for URL",
    "description": "Wait until URL matches a pattern",
    "category": "wait",
    "icon": "lucide:clock",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "pattern",
        "label": "URL Pattern",
        "kind": "string",
        "required": true
      },
      {
        "name": "matcherType",
        "label": "Matcher Type",
        "kind": "enum",
        "required": true,
        "options": [
          "GLOB",
          "REGEX"
        ]
      },
      {
        "name": "timeout",
        "label": "Timeout (ms)",
        "kind": "number",
        "required": true
      }
    ]
  },
  {
    "id": "wait",
    "type": "WAIT",
    "title": "Wait",
    "description": "Wait for a specific period of time",
    "category": "wait",
    "icon": "lucide:timer",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "waitMode",
        "label": "Wait Mode",
        "kind": "enum",
        "required": true,
        "options": [
          "fixed",
          "ai",
          "text"
        ]
      },
      {
        "name": "fixedDuration",
        "label": "Duration (ms)",
        "kind": "number",
        "required": true,
        "showWhen": {
          "waitMode": "fixed"
        }
      },
      {
        "name": "maxTimeout",
        "label": "Maximum Timeout (ms)",
        "kind": "number",
        "required": true,
        "showWhen": {
          "waitMode": "ai,text"
        }
      },
      {
        "name": "condition",
        "label": "Wait Condition",
        "kind": "textarea",
        "required": true,
        "showWhen": {
          "waitMode": "ai"
        }
      },
      {
        "name": "targetText",
        "label": "Text to Wait For",
        "kind": "string",
        "required": true,
        "showWhen": {
          "waitMode": "text"
        }
      },
      {
        "name": "caseSensitive",
        "label": "Case Sensitive",
        "kind": "boolean",
        "required": true,
        "showWhen": {
          "waitMode": "text"
        }
      },
      {
        "name": "partialMatch",
        "label": "Allow Partial Match",
        "kind": "boolean",
        "required": true,
        "showWhen": {
          "waitMode": "text"
        }
      }
    ]
  },
  {
    "id": "element_check",
    "type": "ELEMENT_CHECK",
    "title": "Check element",
    "description": "Verify element properties",
    "category": "assertion",
    "icon": "lucide:check-circle",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "targetDescription",
        "label": "Element Selector",
        "kind": "selector",
        "required": true
      },
      {
        "name": "assertionType",
        "label": "Assertion Type",
        "kind": "enum",
        "required": true,
        "options": [
          "ELEMENT_TEXT",
          "ELEMENT_ATTRIBUTE",
          "ELEMENT_STATE",
          "EXISTS"
        ]
      },
      {
        "name": "expectedValue",
        "label": "Expected Value",
        "kind": "string",
        "required": false,
        "showWhen": {
          "assertionType": [
            "ELEMENT_TEXT",
            "ELEMENT_ATTRIBUTE"
          ]
        }
      },
      {
        "name": "attributeName",
        "label": "Attribute Name",
        "kind": "string",
        "required": false,
        "showWhen": {
          "assertionType": "ELEMENT_ATTRIBUTE"
        }
      },
      {
        "name": "elementState",
        "label": "Element State",
        "kind": "enum",
        "required": false,
        "options": [
          "visible",
          "hidden",
          "enabled",
          "disabled",
          "checked",
          "unchecked",
          "editable"
        ],
        "showWhen": {
          "assertionType": "ELEMENT_STATE"
        }
      },
      {
        "name": "selectorMode",
        "label": "Selector Mode",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "cache",
        "label": "Element Cache",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "disableAiRecovery",
        "label": "Disable AI Recovery",
        "kind": "boolean",
        "required": false
      }
    ]
  },
  {
    "id": "ai_assertion",
    "type": "AI_ASSERTION",
    "title": "AI assertion",
    "description": "Use AI to verify page content",
    "category": "assertion",
    "icon": "lucide:zap",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "assertion",
        "label": "Assertion",
        "kind": "textarea",
        "required": true
      }
    ]
  },
  {
    "id": "page_check",
    "type": "PAGE_CHECK",
    "title": "Check page",
    "description": "Verify page content",
    "category": "assertion",
    "icon": "lucide:file-text",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "value",
        "label": "Value",
        "kind": "string",
        "required": true
      },
      {
        "name": "caseSensitive",
        "label": "Case-sensitive",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "useRegex",
        "label": "Use Regular Expression",
        "kind": "boolean",
        "required": false
      },
      {
        "name": "searchVisibleOnly",
        "label": "Search Visible Text Only",
        "kind": "boolean",
        "required": false
      }
    ]
  },
  {
    "id": "js_assert",
    "type": "JS_ASSERT",
    "title": "JavaScript assertion",
    "description": "Run JavaScript and expect a truthy result",
    "category": "assertion",
    "icon": "lucide:code",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "description",
        "label": "Description",
        "kind": "string",
        "required": true
      },
      {
        "name": "code",
        "label": "JavaScript Code",
        "kind": "textarea",
        "required": true
      },
      {
        "name": "inBrowser",
        "label": "Run in Browser",
        "kind": "boolean",
        "required": true
      }
    ]
  },
  {
    "id": "file_upload",
    "type": "FILE_UPLOAD",
    "title": "Upload Files",
    "description": "Upload files to a file input element",
    "category": "action",
    "icon": "lucide:upload",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "targetDescription",
        "label": "File Input Element",
        "kind": "selector",
        "required": true
      },
      {
        "name": "files",
        "label": "Files to Upload",
        "kind": "file_library",
        "required": true
      },
      {
        "name": "waitForProcessing",
        "label": "Wait for Upload to Complete",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "selectorMode",
        "label": "Selector Mode",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "cache",
        "label": "Element Cache",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "disableAiRecovery",
        "label": "Disable AI Recovery",
        "kind": "boolean",
        "required": false
      }
    ]
  },
  {
    "id": "step_module",
    "type": "STEP_MODULE",
    "title": "Step Module",
    "description": "Reusable test module",
    "category": "module",
    "icon": "lucide:package",
    "fields": [
      {
        "name": "title",
        "label": "Module Title",
        "kind": "string",
        "required": true
      },
      {
        "name": "moduleSlug",
        "label": "Module Test",
        "kind": "step_module",
        "required": true
      },
      {
        "name": "parameters",
        "label": "Parameters",
        "kind": "hidden",
        "required": false
      }
    ]
  },
  {
    "id": "scroll",
    "type": "SCROLL",
    "title": "Scroll",
    "description": "Scroll the page or within an element",
    "category": "action",
    "icon": "lucide:arrow-down",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "targetDescription",
        "label": "Container Element (optional)",
        "kind": "selector",
        "required": false,
        "placeholder": "Leave empty to scroll the page"
      },
      {
        "name": "direction",
        "label": "Direction",
        "kind": "enum",
        "required": true,
        "options": [
          "down",
          "up",
          "left",
          "right",
          "top",
          "bottom"
        ]
      },
      {
        "name": "scrollBy",
        "label": "Scroll By",
        "kind": "enum",
        "required": true,
        "options": [
          "pixels",
          "viewport",
          "end"
        ]
      },
      {
        "name": "amount",
        "label": "Amount (pixels)",
        "kind": "number",
        "required": false,
        "showWhen": {
          "scrollBy": "pixels"
        }
      },
      {
        "name": "behavior",
        "label": "Behavior",
        "kind": "enum",
        "required": true,
        "options": [
          "instant",
          "smooth"
        ]
      },
      {
        "name": "waitAfter",
        "label": "Wait After Scroll (ms)",
        "kind": "number",
        "required": false
      },
      {
        "name": "selectorMode",
        "label": "Selector Mode",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "cache",
        "label": "Element Cache",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "disableAiRecovery",
        "label": "Disable AI Recovery",
        "kind": "boolean",
        "required": false
      }
    ]
  },
  {
    "id": "hover",
    "type": "HOVER",
    "title": "Hover",
    "description": "Hover over an element",
    "category": "action",
    "icon": "lucide:mouse-pointer-2",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "targetDescription",
        "label": "Element Selector",
        "kind": "selector",
        "required": true
      },
      {
        "name": "duration",
        "label": "Hover Duration (ms)",
        "kind": "number",
        "required": false
      },
      {
        "name": "offsetX",
        "label": "X Offset (pixels)",
        "kind": "number",
        "required": false,
        "showWhen": {
          "position": "center"
        }
      },
      {
        "name": "offsetY",
        "label": "Y Offset (pixels)",
        "kind": "number",
        "required": false,
        "showWhen": {
          "position": "center"
        }
      },
      {
        "name": "position",
        "label": "Hover Position",
        "kind": "enum",
        "required": true,
        "options": [
          "center",
          "topLeft",
          "topRight",
          "bottomLeft",
          "bottomRight"
        ]
      },
      {
        "name": "selectorMode",
        "label": "Selector Mode",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "cache",
        "label": "Element Cache",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "disableAiRecovery",
        "label": "Disable AI Recovery",
        "kind": "boolean",
        "required": false
      }
    ]
  },
  {
    "id": "select",
    "type": "SELECT",
    "title": "Select",
    "description": "Select an option from a native HTML select element",
    "category": "action",
    "icon": "lucide:chevron-down-square",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "targetDescription",
        "label": "Select Element",
        "kind": "selector",
        "required": true
      },
      {
        "name": "selectionMethod",
        "label": "Selection Method",
        "kind": "enum",
        "required": true,
        "options": [
          "value",
          "text",
          "index"
        ]
      },
      {
        "name": "optionValue",
        "label": "Option Value",
        "kind": "string",
        "required": false,
        "showWhen": {
          "selectionMethod": "value"
        }
      },
      {
        "name": "optionText",
        "label": "Option Text",
        "kind": "string",
        "required": false,
        "showWhen": {
          "selectionMethod": "text"
        }
      },
      {
        "name": "optionIndex",
        "label": "Option Index",
        "kind": "number",
        "required": false,
        "showWhen": {
          "selectionMethod": "index"
        }
      },
      {
        "name": "waitForChange",
        "label": "Wait for Change Event",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "selectorMode",
        "label": "Selector Mode",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "cache",
        "label": "Element Cache",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "disableAiRecovery",
        "label": "Disable AI Recovery",
        "kind": "boolean",
        "required": false
      }
    ]
  },
  {
    "id": "flexible_select",
    "type": "FLEXIBLE_SELECT",
    "title": "Flexible Select",
    "description": "Select an option from any dropdown (native or custom)",
    "category": "action",
    "icon": "lucide:list-collapse",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "targetDescription",
        "label": "Dropdown Trigger",
        "kind": "selector",
        "required": true
      },
      {
        "name": "optionSelector",
        "label": "Option to Select",
        "kind": "string",
        "required": true
      },
      {
        "name": "selectionMethod",
        "label": "Selection Method",
        "kind": "enum",
        "required": true,
        "options": [
          "auto",
          "text",
          "value",
          "selector",
          "contains"
        ]
      },
      {
        "name": "waitForOptions",
        "label": "Wait for Options",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "optionContainerSelector",
        "label": "Options Container (Advanced)",
        "kind": "string",
        "required": false
      },
      {
        "name": "verifyClose",
        "label": "Verify Dropdown Closes",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "selectorMode",
        "label": "Selector Mode",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "cache",
        "label": "Element Cache",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "disableAiRecovery",
        "label": "Disable AI Recovery",
        "kind": "boolean",
        "required": false
      }
    ]
  },
  {
    "id": "copy",
    "type": "COPY",
    "title": "Copy",
    "description": "Copy text content from an element or current selection",
    "category": "action",
    "icon": "lucide:copy",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "targetDescription",
        "label": "Element to Copy From",
        "kind": "selector",
        "required": false,
        "showWhen": {
          "copyMethod": "element"
        }
      },
      {
        "name": "copyMethod",
        "label": "Copy Method",
        "kind": "enum",
        "required": true,
        "options": [
          "element",
          "selection",
          "all"
        ]
      },
      {
        "name": "storeAs",
        "label": "Store Result As (Variable Name)",
        "kind": "string",
        "required": false
      },
      {
        "name": "selectorMode",
        "label": "Selector Mode",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "cache",
        "label": "Element Cache",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "disableAiRecovery",
        "label": "Disable AI Recovery",
        "kind": "boolean",
        "required": false
      }
    ]
  },
  {
    "id": "paste",
    "type": "PASTE",
    "title": "Paste",
    "description": "Paste text from clipboard into an input field",
    "category": "action",
    "icon": "lucide:clipboard-paste",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "targetDescription",
        "label": "Target Element",
        "kind": "selector",
        "required": true
      },
      {
        "name": "pasteMethod",
        "label": "Paste Method",
        "kind": "enum",
        "required": true,
        "options": [
          "keyboard",
          "direct",
          "replace"
        ]
      },
      {
        "name": "clearFirst",
        "label": "Clear Field First",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "fromVariable",
        "label": "Paste From Variable (Optional)",
        "kind": "string",
        "required": false
      },
      {
        "name": "selectorMode",
        "label": "Selector Mode",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "cache",
        "label": "Element Cache",
        "kind": "hidden",
        "required": false
      },
      {
        "name": "disableAiRecovery",
        "label": "Disable AI Recovery",
        "kind": "boolean",
        "required": false
      }
    ]
  },
  {
    "id": "copy_to_clipboard",
    "type": "COPY_TO_CLIPBOARD",
    "title": "Copy to Clipboard",
    "description": "Copy text or variable value to clipboard",
    "category": "action",
    "icon": "lucide:clipboard-copy",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "inputMethod",
        "label": "Input Method",
        "kind": "enum",
        "required": true,
        "options": [
          "text",
          "variable",
          "template"
        ]
      },
      {
        "name": "text",
        "label": "Text to Copy",
        "kind": "string",
        "required": false,
        "showWhen": {
          "inputMethod": "text"
        }
      },
      {
        "name": "fromVariable",
        "label": "Copy From Variable",
        "kind": "string",
        "required": false,
        "showWhen": {
          "inputMethod": "variable"
        }
      },
      {
        "name": "template",
        "label": "Template",
        "kind": "string",
        "required": false,
        "showWhen": {
          "inputMethod": "template"
        }
      }
    ]
  },
  {
    "id": "simulate_microphone",
    "type": "SIMULATE_MICROPHONE",
    "title": "Simulate Microphone",
    "description": "Simulate microphone input with an audio file",
    "category": "action",
    "icon": "lucide:mic",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "action",
        "label": "Action",
        "kind": "enum",
        "required": true,
        "options": [
          "start",
          "stop"
        ]
      },
      {
        "name": "audioUrl",
        "label": "Audio File URL",
        "kind": "file-upload",
        "required": false,
        "showWhen": {
          "action": "start"
        }
      },
      {
        "name": "loop",
        "label": "Loop Audio",
        "kind": "boolean",
        "required": true,
        "showWhen": {
          "action": "start"
        }
      },
      {
        "name": "volume",
        "label": "Volume (0-1)",
        "kind": "number",
        "required": true,
        "showWhen": {
          "action": "start"
        }
      }
    ]
  },
  {
    "id": "store",
    "type": "STORE",
    "title": "Store Variable",
    "description": "Extract data from page and store in a variable",
    "category": "action",
    "icon": "lucide:database",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "variableName",
        "label": "Variable Name",
        "kind": "variable-dropdown",
        "required": true
      },
      {
        "name": "extractionMethod",
        "label": "Extraction Method",
        "kind": "enum",
        "required": true,
        "options": [
          "javascript",
          "ai"
        ]
      },
      {
        "name": "javascriptCode",
        "label": "JavaScript Code",
        "kind": "textarea",
        "required": false,
        "showWhen": {
          "extractionMethod": "javascript"
        }
      },
      {
        "name": "aiPrompt",
        "label": "AI Prompt",
        "kind": "textarea",
        "required": false,
        "showWhen": {
          "extractionMethod": "ai"
        }
      },
      {
        "name": "transformation",
        "label": "Transform Value",
        "kind": "enum",
        "required": false,
        "options": [
          "none",
          "uppercase",
          "lowercase",
          "number",
          "trim"
        ]
      },
      {
        "name": "fallbackValue",
        "label": "Fallback Value (if extraction fails)",
        "kind": "string",
        "required": false
      }
    ]
  },
  {
    "id": "reload",
    "type": "RELOAD",
    "title": "Reload Page",
    "description": "Reload the current page",
    "category": "action",
    "icon": "lucide:refresh-cw",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "hardReload",
        "label": "Hard Reload (bypass cache)",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "waitUntil",
        "label": "Wait Until",
        "kind": "enum",
        "required": true,
        "options": [
          "load",
          "domcontentloaded",
          "networkidle0",
          "networkidle2"
        ]
      },
      {
        "name": "timeout",
        "label": "Timeout (ms)",
        "kind": "number",
        "required": true
      }
    ]
  },
  {
    "id": "browser_back",
    "type": "BROWSER_BACK",
    "title": "Go Back",
    "description": "Navigate to the previous page in browser history",
    "category": "action",
    "icon": "lucide:arrow-left",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "timeout",
        "label": "Timeout (ms)",
        "kind": "number",
        "required": true
      }
    ]
  },
  {
    "id": "browser_forward",
    "type": "BROWSER_FORWARD",
    "title": "Go Forward",
    "description": "Navigate to the next page in browser history",
    "category": "action",
    "icon": "lucide:arrow-right",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "timeout",
        "label": "Timeout (ms)",
        "kind": "number",
        "required": true
      }
    ]
  },
  {
    "id": "get_page_text",
    "type": "GET_PAGE_TEXT",
    "title": "Get Page Text",
    "description": "Extract structured text content from the current page",
    "category": "extraction",
    "icon": "lucide:file-text",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "includeHeadings",
        "label": "Include Heading Structure",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "includeLinks",
        "label": "Include Link Text",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "includeAltText",
        "label": "Include Image Alt Text",
        "kind": "boolean",
        "required": true
      },
      {
        "name": "maxLength",
        "label": "Max Text Length (0 = unlimited)",
        "kind": "number",
        "required": false
      },
      {
        "name": "selector",
        "label": "Container Selector (optional)",
        "kind": "selector",
        "required": false,
        "placeholder": "Leave empty to get entire page"
      },
      {
        "name": "storeAs",
        "label": "Store Result As (Variable Name)",
        "kind": "string",
        "required": false
      }
    ]
  },
  {
    "id": "email_create_inbox",
    "type": "EMAIL_CREATE_INBOX",
    "title": "Create Email Inbox",
    "description": "Create a test email inbox for receiving emails. Automatically generates a unique email address with a random suffix unless a custom email is provided.",
    "category": "email",
    "icon": "lucide:mail-plus",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "inboxName",
        "label": "Inbox Name",
        "kind": "string",
        "required": true,
        "placeholder": "signup-test",
        "supportsVariables": true
      },
      {
        "name": "email",
        "label": "Custom Email Address (Optional)",
        "kind": "string",
        "required": false,
        "placeholder": "user@example.com",
        "supportsVariables": true
      },
      {
        "name": "storeAs",
        "label": "Store Email Address As",
        "kind": "variable-dropdown",
        "required": true,
        "placeholder": "TEST_EMAIL"
      }
    ]
  },
  {
    "id": "wait_for_email",
    "type": "WAIT_FOR_EMAIL",
    "title": "Wait for Email",
    "description": "Wait for an email to arrive in a test inbox",
    "category": "email",
    "icon": "lucide:mail-check",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "inbox",
        "label": "Email Address",
        "kind": "string",
        "required": true,
        "supportsVariables": true
      },
      {
        "name": "timeout",
        "label": "Timeout (seconds)",
        "kind": "number",
        "required": true
      },
      {
        "name": "fromAddress",
        "label": "From Address Contains",
        "kind": "string",
        "required": false
      },
      {
        "name": "subject",
        "label": "Subject Contains",
        "kind": "string",
        "required": false
      },
      {
        "name": "storeAs",
        "label": "Store Email As",
        "kind": "string",
        "required": false
      }
    ]
  },
  {
    "id": "email_extract",
    "type": "EMAIL_EXTRACT",
    "title": "Extract from Email",
    "description": "Extract data from a received email",
    "category": "email",
    "icon": "lucide:mail-search",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "emailVariable",
        "label": "Email Variable",
        "kind": "string",
        "required": true,
        "supportsVariables": true
      },
      {
        "name": "extractType",
        "label": "Extract Type",
        "kind": "enum",
        "required": true,
        "options": [
          "code",
          "link",
          "subject",
          "sender",
          "custom"
        ]
      },
      {
        "name": "pattern",
        "label": "Custom Pattern (Regex)",
        "kind": "string",
        "required": false,
        "showWhen": "extractType === 'custom'"
      },
      {
        "name": "linkText",
        "label": "Link Text Contains",
        "kind": "string",
        "required": false,
        "showWhen": "extractType === 'link'"
      },
      {
        "name": "storeAs",
        "label": "Store As Variable",
        "kind": "string",
        "required": true
      }
    ]
  },
  {
    "id": "nl_agent_verdict",
    "type": "NL_AGENT_VERDICT",
    "title": "Natural Language Agent Verdict",
    "description": "Synthetic step for natural language test execution results",
    "category": "internal",
    "icon": "lucide:bot",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "description",
        "label": "Description",
        "kind": "string",
        "required": false
      },
      {
        "name": "verdict",
        "label": "Verdict",
        "kind": "string",
        "required": false
      }
    ]
  },
  {
    "id": "cookie",
    "type": "COOKIE",
    "title": "Cookie",
    "description": "Manage browser cookies",
    "category": "action",
    "icon": "lucide:cookie",
    "fields": [
      {
        "name": "title",
        "label": "Step Title",
        "kind": "string",
        "required": false
      },
      {
        "name": "action",
        "label": "Action",
        "kind": "enum",
        "required": true,
        "options": [
          "set",
          "get",
          "delete",
          "clear"
        ]
      },
      {
        "name": "name",
        "label": "Cookie Name",
        "kind": "string",
        "required": true,
        "showWhen": {
          "action": [
            "set",
            "get",
            "delete"
          ]
        }
      },
      {
        "name": "value",
        "label": "Cookie Value",
        "kind": "string",
        "required": true,
        "showWhen": {
          "action": "set"
        }
      },
      {
        "name": "domain",
        "label": "Domain",
        "kind": "string",
        "required": false,
        "showWhen": {
          "action": "set"
        }
      },
      {
        "name": "path",
        "label": "Path",
        "kind": "string",
        "required": true,
        "showWhen": {
          "action": "set"
        }
      },
      {
        "name": "secure",
        "label": "Secure",
        "kind": "boolean",
        "required": true,
        "showWhen": {
          "action": "set"
        }
      },
      {
        "name": "httpOnly",
        "label": "HTTP Only",
        "kind": "boolean",
        "required": true,
        "showWhen": {
          "action": "set"
        }
      },
      {
        "name": "sameSite",
        "label": "Same Site",
        "kind": "enum",
        "required": true,
        "options": [
          "Strict",
          "Lax",
          "None"
        ],
        "showWhen": {
          "action": "set"
        }
      },
      {
        "name": "storeVariable",
        "label": "Variable Name",
        "kind": "string",
        "required": false,
        "showWhen": {
          "action": "get"
        }
      }
    ]
  }
] as const;
