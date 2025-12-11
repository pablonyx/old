import React, { useState } from "react";
import { cn } from "@/lib/utils";
import { StepDetails } from "../types";
import { iconForVerb } from "../utils/iconForVerb";
import Image from "next/image";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/shared/ui/collapsible";
import { ChevronDown, ChevronRight } from "lucide-react";

interface TestStepDisplayProps {
  stepDetails: StepDetails;
  isExecuting?: boolean;
  isExploration?: boolean;
  screenshotData?: string; // Base64 screenshot data
}

interface ConfigRowProps {
  label: string;
  value?: string | number | boolean;
  mono?: boolean;
}

const ConfigRow: React.FC<ConfigRowProps> = ({ label, value, mono }) => {
  if (value === undefined || value === null || value === "") return null;

  return (
    <div className="flex gap-2 text-xs">
      <span className="text-gray-500 dark:text-gray-500">{label}:</span>
      <span className={cn(
        "text-gray-700 dark:text-gray-300",
        mono && "font-mono"
      )}>
        {String(value)}
      </span>
    </div>
  );
};

function generateActionDescription(stepDetails: StepDetails): string {
  const { verb, config } = stepDetails;

  switch (verb) {
    case "CLICK":
      return `Click on "${config.targetDescription || config.selector || "element"}"`;

    case "TYPE":
      return `Type "${config.text || config.value || ""}" into ${config.targetDescription || "field"}`;

    case "NAVIGATE":
    case "GOTO":
      return `Navigate to ${config.url || "URL"}`;

    case "SELECT":
      return `Select "${config.value || config.text || "option"}" from ${config.targetDescription || "dropdown"}`;

    case "AI_ASSERTION":
      return `Assert: ${config.assertion || "condition"}`;

    case "WAIT":
      return `Wait ${config.duration || "for condition"}`;

    case "WAIT_FOR_ELEMENT":
      return `Wait for "${config.targetDescription || config.selector || "element"}"`;

    case "SCREENSHOT":
      return `Take screenshot${config.name ? ` "${config.name}"` : ""}`;

    case "SCROLL":
      return `Scroll ${config.direction || "page"}`;

    case "STORE":
      return `Store value in ${config.variableName || "variable"}`;

    case "COPY":
      return `Copy "${config.targetDescription || "element"}" to clipboard`;

    case "PASTE":
      return `Paste into "${config.targetDescription || "field"}"`;

    case "HOVER":
      return `Hover over "${config.targetDescription || "element"}"`;

    case "FOCUS":
      return `Focus on "${config.targetDescription || "element"}"`;

    case "BLUR":
      return `Blur from "${config.targetDescription || "element"}"`;

    case "REFRESH":
      return "Refresh page";

    case "GO_BACK":
      return "Go back";

    case "PRESS_KEY":
      return `Press ${config.key || "key"}`;

    case "CLEAR":
      return `Clear "${config.targetDescription || "field"}"`;

    // Exploration tools
    case "GET_PAGE_INFO":
      return "Retrieved page information";

    case "GET_PAGE_TEXT":
      return "Extracted page text content";

    case "FIND_ELEMENTS":
      return config.pattern ? `Searched for elements: "${config.pattern}"` : "Searched for elements";

    case "GET_CLICKABLE_ELEMENTS":
      return "Retrieved clickable elements";

    default:
      return config.title || `${verb} action`;
  }
}

function renderConfigDetails(stepDetails: StepDetails): React.ReactNode {
  const { verb, config } = stepDetails;

  switch (verb) {
    case "CLICK":
      return (
        <>
          <ConfigRow label="Target" value={config.targetDescription} />
          {config.selector && <ConfigRow label="Selector" value={config.selector} mono />}
          {config.confidence !== undefined && (
            <ConfigRow label="Confidence" value={`${Math.round(config.confidence * 100)}%`} />
          )}
        </>
      );

    case "TYPE":
      return (
        <>
          <ConfigRow label="Field" value={config.targetDescription} />
          {config.selector && <ConfigRow label="Selector" value={config.selector} mono />}
          <ConfigRow label="Value" value={config.text || config.value} />
        </>
      );

    case "NAVIGATE":
    case "GOTO":
      return (
        <>
          <ConfigRow label="URL" value={config.url} mono />
          <ConfigRow label="Wait" value="Page load complete" />
        </>
      );

    case "SELECT":
      return (
        <>
          <ConfigRow label="Dropdown" value={config.targetDescription} />
          {config.selector && <ConfigRow label="Selector" value={config.selector} mono />}
          <ConfigRow label="Value" value={config.value || config.text} />
          {config.selectionMethod && <ConfigRow label="Method" value={config.selectionMethod} />}
        </>
      );

    case "AI_ASSERTION":
      return (
        <>
          <ConfigRow label="Assertion" value={config.assertion} />
          {config.confidence !== undefined && (
            <ConfigRow label="Confidence" value={`${Math.round(config.confidence * 100)}%`} />
          )}
        </>
      );

    case "WAIT":
      return (
        <>
          <ConfigRow label="Duration" value={config.duration} />
          {config.condition && <ConfigRow label="Condition" value={config.condition} />}
        </>
      );

    case "WAIT_FOR_ELEMENT":
      return (
        <>
          <ConfigRow label="Element" value={config.targetDescription} />
          {config.selector && <ConfigRow label="Selector" value={config.selector} mono />}
          <ConfigRow label="Timeout" value={config.timeout ? `${config.timeout}ms` : "Default"} />
        </>
      );

    case "SCREENSHOT":
      return (
        <>
          {config.name && <ConfigRow label="Name" value={config.name} />}
          <ConfigRow label="Full page" value={config.fullPage ? "Yes" : "No"} />
        </>
      );

    case "SCROLL":
      return (
        <>
          <ConfigRow label="Direction" value={config.direction} />
          {config.amount && <ConfigRow label="Amount" value={config.amount} />}
        </>
      );

    case "STORE":
      return (
        <>
          <ConfigRow label="Variable" value={config.variableName} mono />
          <ConfigRow label="Method" value={config.extractionMethod} />
          {config.targetDescription && <ConfigRow label="From" value={config.targetDescription} />}
        </>
      );

    case "PRESS_KEY":
      return (
        <>
          <ConfigRow label="Key" value={config.key} mono />
          {config.modifiers && <ConfigRow label="Modifiers" value={config.modifiers.join(", ")} />}
        </>
      );

    // Exploration tools
    case "GET_PAGE_INFO":
      return null; // No config details needed

    case "GET_PAGE_TEXT":
      return (
        <>
          {config.maxLength && <ConfigRow label="Max length" value={config.maxLength} />}
        </>
      );

    case "FIND_ELEMENTS":
      return (
        <>
          {config.pattern && <ConfigRow label="Search pattern" value={config.pattern} />}
        </>
      );

    case "GET_CLICKABLE_ELEMENTS":
      return null; // No config details needed

    default:
      // Generic rendering for any other verb
      return Object.entries(config)
        .filter(([key, value]) =>
          key !== "title" &&
          value !== undefined &&
          value !== null &&
          value !== ""
        )
        .map(([key, value]) => (
          <ConfigRow
            key={key}
            label={key.charAt(0).toUpperCase() + key.slice(1).replace(/([A-Z])/g, " $1")}
            value={String(value)}
            mono={key === "selector" || key === "url" || key === "variableName"}
          />
        ));
  }
}

export default function TestStepDisplay({
  stepDetails,
  isExecuting,
  isExploration,
  screenshotData
}: TestStepDisplayProps) {
  // Collapsible state for the entire step (default collapsed)
  const [isExpanded, setIsExpanded] = useState(false);

  // Separate state for screenshot sub-collapse & fullscreen view
  const [isScreenshotExpanded, setIsScreenshotExpanded] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const Icon = iconForVerb(stepDetails.verb);
  const description = generateActionDescription(stepDetails);
  const isError = stepDetails.status === "error";
  const isScreenshot = stepDetails.verb === "SCREENSHOT";

  // Exploration tools that return immediate results shouldn't show executing
  const immediateResultVerbs = ["GET_PAGE_INFO", "GET_PAGE_TEXT", "FIND_ELEMENTS", "GET_CLICKABLE_ELEMENTS",];
  const isImmediateResult = immediateResultVerbs.includes(stepDetails.verb);

  // Don't show pending state for immediate result exploration tools
  const isPending = !isImmediateResult && (stepDetails.status === "pending" || isExecuting);

  // Check if we should show the configuration box
  const hasConfigToShow = renderConfigDetails(stepDetails) !== null;
  const shouldShowBox = (!isImmediateResult && hasConfigToShow) || (isPending || isError);

  return (
    <Collapsible open={isExpanded} onOpenChange={setIsExpanded} className="space-y-2">
      {/* Header (always visible) */}
      <CollapsibleTrigger asChild>
        <div className="flex items-center gap-2 text-sm cursor-pointer select-none">
          {isExpanded ? <ChevronDown size={14} className="text-gray-500 dark:text-gray-400" /> : <ChevronRight size={14} className="text-gray-500 dark:text-gray-400" />}
          <Icon
            size={16}
            className={cn(
              "flex-shrink-0",
              isError ? "text-red-600 dark:text-red-400" : "text-gray-600 dark:text-gray-400"
            )}
          />
          <span className={cn(
            "text-gray-800 dark:text-gray-200",
            isError && "text-red-700 dark:text-red-300"
          )}>
            {description}
          </span>
        </div>
      </CollapsibleTrigger>

      {/* Body (config box + screenshot) */}
      <CollapsibleContent>
        {/* Configuration box - only show if needed */}
        {shouldShowBox && (
          <div className={cn(
            "rounded-md p-3 mt-2",
            "border transition-all duration-200",
            isError ? (
              "bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800"
            ) : (
              "bg-gray-50 dark:bg-gray-900 border-gray-200 dark:border-gray-800"
            )
          )}>
            {/* New Step indicator */}
            <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2">
              <span>New Step</span>
            </div>

            {hasConfigToShow && (
              <div className="space-y-1.5">
                {renderConfigDetails(stepDetails)}
              </div>
            )}

            {/* Status indicator for pending state */}
            {isPending && (
              <div className={cn(
                "flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-500",
                hasConfigToShow && "mt-2 pt-2 border-t border-gray-200 dark:border-gray-800"
              )}>
                <div className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-pulse" />
                <span>Executing...</span>
              </div>
            )}

            {/* Success indicator for exploration tools when complete - but not for immediate results */}
            {!isPending && !isError && isExploration && !isImmediateResult && (
              <div className="text-xs text-gray-500 dark:text-gray-500">Complete</div>
            )}

            {/* Error message if present */}
            {isError && stepDetails.config.error && (
              <div className={cn(
                "text-xs text-red-600 dark:text-red-400",
                hasConfigToShow && "mt-2 pt-2 border-t border-red-200 dark:border-red-800"
              )}>
                Error: {stepDetails.config.error}
              </div>
            )}
          </div>
        )}

        {/* Screenshot display for SCREENSHOT steps */}
        {isScreenshot && screenshotData && !isPending && (
          <div className="mt-2">
            <Collapsible open={isScreenshotExpanded} onOpenChange={setIsScreenshotExpanded}>
              <CollapsibleTrigger className="flex items-center gap-2 text-sm text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 cursor-pointer">
                {isScreenshotExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <span>View Screenshot</span>
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2">
                <div className="relative rounded-md overflow-hidden border border-gray-200 dark:border-gray-700">
                  <Image
                    src={screenshotData}
                    alt="Screenshot"
                    width={800}
                    height={600}
                    className="w-full cursor-pointer hover:opacity-95 transition-opacity"
                    onClick={() => setIsFullscreen(true)}
                    unoptimized={true}
                  />
                  <div className="absolute bottom-2 right-2 bg-black/50 text-white text-xs px-2 py-1 rounded">
                    Click to expand
                  </div>
                </div>
              </CollapsibleContent>
            </Collapsible>

            {/* Fullscreen overlay */}
            {isFullscreen && (
              <div
                className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 cursor-pointer"
                onClick={() => setIsFullscreen(false)}
              >
                <Image
                  src={screenshotData}
                  alt="Screenshot fullscreen"
                  width={1920}
                  height={1080}
                  className="max-w-full max-h-full object-contain rounded-lg"
                  onClick={(e) => e.stopPropagation()}
                  unoptimized={true}
                />
                <button
                  className="absolute top-4 right-4 text-white hover:text-gray-300 p-2"
                  onClick={() => setIsFullscreen(false)}
                >
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            )}
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
