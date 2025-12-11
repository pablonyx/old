"use client";

import React, { useState } from "react";
import Image from "next/image";
import { ToolResultMessage } from "../types";
import { RESULT_KINDS, PageInfoPayload, ElementCandidatesPayload, ScreenshotPayload } from "../constants/resultKinds";
import { cn } from "@/lib/utils";
import TestStepDisplay from "./TestStepDisplay";

interface ToolResultViewerProps {
  message: ToolResultMessage;
}

// Component for displaying page info results
function PageInfoViewer({ payload }: { payload: PageInfoPayload }) {
  return (
    <div className="bg-gray-50 dark:bg-gray-900 rounded-md p-3 space-y-2">
      <div className="mb-2">
        <span className="text-sm font-medium">Page Information</span>
      </div>

      <div className="space-y-1 text-xs">
        <div className="flex items-start gap-2">
          <span className="text-gray-500 min-w-[60px]">URL:</span>
          <span className="text-blue-600">{payload.url}</span>
        </div>
        <div className="flex items-start gap-2">
          <span className="text-gray-500 min-w-[60px]">Title:</span>
          <span className="text-gray-700 dark:text-gray-300">{payload.title}</span>
        </div>

        {payload.domSnapshot && (
          <>
            <div className="border-t pt-2 mt-2">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-gray-500">Forms:</span> {payload.domSnapshot.forms?.length || 0}
                </div>
                <div>
                  <span className="text-gray-500">Inputs:</span> {payload.domSnapshot.inputs?.length || 0}
                </div>
                <div>
                  <span className="text-gray-500">Buttons:</span> {payload.domSnapshot.buttons?.length || 0}
                </div>
                <div>
                  <span className="text-gray-500">Links:</span> {payload.domSnapshot.links?.length || 0}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Component for displaying element candidates
function ElementCandidatesViewer({ payload }: { payload: ElementCandidatesPayload }) {
  const [showAll, setShowAll] = useState(false);
  const elementsToShow = showAll ? payload.elements : payload.elements.slice(0, 3);

  return (
    <div className="bg-gray-50 dark:bg-gray-900 rounded-md p-3 space-y-2">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium">Found Elements</span>
        {payload.pattern && (
          <span className="text-xs text-gray-500">Pattern: &quot;{payload.pattern}&quot;</span>
        )}
      </div>

      <div className="space-y-2">
        {elementsToShow.map((element, index) => (
          <ElementCard key={index} element={element} />
        ))}
      </div>

      {payload.elements.length > 3 && (
        <button
          onClick={() => setShowAll(!showAll)}
          className="text-xs text-blue-600 hover:underline mt-2"
        >
          {showAll ? `Show less` : `Show ${payload.elements.length - 3} more`}
        </button>
      )}
    </div>
  );
}

// Helper component for displaying a single element
function ElementCard({ element }: { element: any }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(element.selector);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded border border-gray-200 dark:border-gray-700 p-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <code className="text-xs bg-gray-100 dark:bg-gray-700 px-1 py-0.5 rounded">
              {element.selector}
            </code>
            <button
              onClick={handleCopy}
              className="px-2 py-0.5 text-xs hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
              title="Copy selector"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>

          {element.text && (
            <div className="text-xs text-gray-600 dark:text-gray-400">
              Text: {element.text}
            </div>
          )}

          {element.confidence !== undefined && (
            <div className="flex items-center gap-1">
              <span className="text-xs text-gray-500">Confidence:</span>
              <div className="flex-1 max-w-[100px] bg-gray-200 dark:bg-gray-700 rounded-full h-1.5">
                <div
                  className="bg-blue-500 h-1.5 rounded-full"
                  style={{ width: `${element.confidence * 100}%` }}
                />
              </div>
              <span className="text-xs text-gray-500">{Math.round(element.confidence * 100)}%</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Component for displaying screenshots
function ScreenshotViewer({ payload }: { payload: ScreenshotPayload }) {
  const [isFullscreen, setIsFullscreen] = useState(false);

  return (
    <div className="bg-gray-50 dark:bg-gray-900 rounded-md p-3 space-y-2">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium">Screenshot</span>
        <span className="text-xs text-gray-500">
          {new Date(payload.timestamp).toLocaleTimeString()}
        </span>
      </div>

      <div className="relative">
        <Image
          src={payload.screenshot}
          alt="Screenshot"
          width={800}
          height={600}
          className="w-full rounded-md border border-gray-200 dark:border-gray-700 shadow-sm cursor-pointer hover:shadow-md transition-shadow"
          onClick={() => setIsFullscreen(true)}
          unoptimized={true}
        />

        {/* Fullscreen overlay */}
        {isFullscreen && (
          <div
            className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 cursor-pointer"
            onClick={() => setIsFullscreen(false)}
          >
            <Image
              src={payload.screenshot}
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

      <div className="text-xs text-gray-500">
        Click image to view fullscreen
      </div>
    </div>
  );
}

// Generic JSON viewer for unknown result types
function GenericJsonViewer({ payload }: { payload: any }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const preview = JSON.stringify(payload, null, 2);
  const isLarge = preview.length > 200;

  return (
    <div className="bg-gray-50 dark:bg-gray-900 rounded-md p-3">
      <pre className={cn(
        "text-xs text-gray-600 dark:text-gray-400 whitespace-pre-wrap",
        !isExpanded && isLarge && "max-h-20 overflow-hidden"
      )}>
        {isExpanded || !isLarge ? preview : preview.slice(0, 200) + "..."}
      </pre>

      {isLarge && (
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="text-xs text-blue-600 hover:underline mt-2"
        >
          {isExpanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

export default function ToolResultViewer({ message }: ToolResultViewerProps) {
  const statusText = message.metadata?.status === "success" ? "[Success]" : "[Failed]";

  // If this is a test step result with step_details, use TestStepDisplay
  if (message.step_details) {
    return (
      <div className="space-y-2">
        <div className="text-xs text-gray-600 dark:text-gray-400">
          {statusText} {message.content}
        </div>
        <TestStepDisplay
          stepDetails={message.step_details}
          isExecuting={false}
        />
      </div>
    );
  }

  // Select appropriate viewer based on result_kind
  let ContentViewer = GenericJsonViewer;

  switch (message.result_kind) {
    case RESULT_KINDS.PAGE_INFO:
      ContentViewer = PageInfoViewer;
      break;
    case RESULT_KINDS.ELEMENT_CANDIDATES:
    case RESULT_KINDS.CLICKABLE_ELEMENTS:
      ContentViewer = ElementCandidatesViewer;
      break;
    case RESULT_KINDS.SCREENSHOT:
      ContentViewer = ScreenshotViewer;
      break;
    // Add more specialized viewers as needed
  }

  return (
    <div className="space-y-2">
      <div className="text-xs text-gray-600 dark:text-gray-400">
        {statusText} {message.content}
      </div>

      {message.payload && (
        <ContentViewer payload={message.payload} />
      )}
    </div>
  );
}
