"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Search, Navigation, MousePointer, Type, CheckCircle, Code, Clock, Blocks, Copy, ClipboardPaste, ClipboardCopy, Timer } from "lucide-react";
import { Input } from "@shared/ui/input";
import KeystoneBasicLoader from "@/shared/ui/loader";
import { Card, CardContent } from "@shared/ui/card";
import { ScrollArea } from "@shared/ui/scroll-area";
import { useCategorizedStepsMeta } from "@shared/hooks/useStepsMeta";
import { StepMetadataItem } from "@/generated";
import { useStepModules } from "@/features/tests/hooks";

// Add cn utility function
const cn = (...classes: (string | boolean | undefined)[]) => {
  return classes.filter(Boolean).join(' ');
};

export interface StepPickerProps {
  onSelect: (meta: StepMetadataItem) => void;
  onClose?: () => void;
}

const stepIcons: Record<string, any> = {
  NAVIGATE: Navigation,
  CLICK: MousePointer,
  TYPE: Type,
  ELEMENT_CHECK: CheckCircle,
  JS_ASSERT: Code,
  AI_ASSERTION: Code,
  WAIT_FOR_URL: Clock,
  WAIT: Timer,
  STEP_MODULE: Blocks,
  SCROLL: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 5v14" />
      <path d="m19 12-7 7-7-7" />
    </svg>
  ),
  HOVER: () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 10h6V5" />
      <path d="M2 10l6-6" />
      <path d="M12 2v10" />
      <path d="M12 12h.01" />
      <circle cx="12" cy="14" r="7" />
    </svg>
  ),
  COPY: Copy,
  PASTE: ClipboardPaste,
  COPY_TO_CLIPBOARD: ClipboardCopy,
};

export function StepPicker({ onSelect, onClose }: StepPickerProps) {
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [isClosing, setIsClosing] = useState(false);

  const { data: categories, isLoading, error } = useCategorizedStepsMeta();
  const { data: stepModules = [], isLoading: isLoadingModules } = useStepModules();

  /* ---------------- helpers ---------------- */

  const matchesQuery = useCallback(
    (item: StepMetadataItem | any) => {
      if (!query) return true;
      const title = item.title || item.name || '';
      const description = item.description || '';
      const type = item.type || '';
      return [title, description, type]
        .some((t) => t.toLowerCase().includes(query.toLowerCase()));
    },
    [query],
  );

  // Convert step modules to StepMetadataItem format
  const stepModuleItems = useMemo<StepMetadataItem[]>(() => {
    return stepModules
      .filter(matchesQuery)
      .map((module: any) => ({
        id: `step-module-${module.id}`,
        type: 'STEP_MODULE',
        title: module.name,
        description: module.description || 'Run this test as a step',
        category: 'modules',
        icon: 'lucide:blocks',
        fields: [],
        creationMode: 'direct',
        moduleSlug: module.slug,
      } as any));
  }, [stepModules, matchesQuery]);

  // 1-D list used for highlighting / keyboard nav
  const flatItems = useMemo<StepMetadataItem[]>(() => {
    if (!categories) return stepModuleItems;
    const regularSteps = Object.values(categories)
      .flatMap(({ steps }) => Object.values(steps))
      .filter(matchesQuery);
    return [...stepModuleItems, ...regularSteps];
  }, [categories, stepModuleItems, matchesQuery]);

  // reset highlight when results change
  useEffect(() => setHighlight(query ? 0 : -1), [flatItems, query]);

  const handleClose = useCallback(() => {
    setIsClosing(true);
    setTimeout(() => {
      onClose?.();
    }, 150);
  }, [onClose]);

  const handleSelect = useCallback((step: StepMetadataItem) => {
    setIsClosing(true);
    setTimeout(() => {
      onSelect(step);
      onClose?.();
    }, 150);
  }, [onSelect, onClose]);

  /* ---------------- early states ---------------- */

  if (isLoading || isLoadingModules) {
    return (
      <Card className={cn(
        "w-80 p-4 text-center shadow-lg",
        "animate-in fade-in slide-in-from-top-2 duration-200"
      )} data-step-picker>
        <div className="flex flex-col items-center gap-2">
          <KeystoneBasicLoader size={32} color="#6b7280" />
          <span className="text-sm text-gray-600">Loading steps…</span>
        </div>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className={cn(
        "w-80 p-4 text-center shadow-lg",
        "animate-in fade-in slide-in-from-top-2 duration-200"
      )} data-step-picker>
        <span className="text-sm text-red-500">Failed to load steps</span>
      </Card>
    );
  }

  /* ---------------- render ---------------- */

  return (
    <Card className={cn(
      "w-80 shadow-md border border-gray-200",
      isClosing && "animate-out fade-out slide-out-to-top-2 duration-150"
    )} data-step-picker>
      <CardContent className="p-0">
        {/* search bar */}
        <div className="p-3 pb-0">
          <div className="relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-gray-400" />
            <Input
              placeholder="Search steps…"
              className="pl-10 pr-3 bg-gray-50 border-gray-200 focus:bg-white focus:border-gray-300 transition-colors"
              value={query}
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (!flatItems.length && !query) return;
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  if (!query && highlight === -1) {
                    setHighlight(0);
                  } else {
                    setHighlight((i) => (i + 1) % flatItems.length);
                  }
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  if (!query && highlight === 0) {
                    setHighlight(-1);
                  } else {
                    setHighlight((i) => (i - 1 + flatItems.length) % flatItems.length);
                  }
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (highlight >= 0 && highlight < flatItems.length) {
                    handleSelect(flatItems[highlight]);
                  }
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  handleClose();
                }
              }}
            />
          </div>
        </div>

        {/* results */}
        <ScrollArea className="h-[320px] py-3 px-1">
          {flatItems.length || !query ? (
            <div className="overflow-visible px-2 space-y-1">
              {/* Natural Language Option - Always show at top when no query */}


              {flatItems.map((step, idx) => {
                const Icon = stepIcons[step.type] || Code;
                const isStepModule = (step as any).type === 'STEP_MODULE';
                const isFirstRegularStep = idx === stepModuleItems.length && stepModuleItems.length > 0;

                return (
                  <React.Fragment key={step.type + idx}>
                    {isFirstRegularStep && (
                      <div className="my-2 px-3">
                        <div className="h-px bg-gray-200" />
                        <p className="text-xs text-gray-500 mt-2 mb-1 font-medium">Actions</p>
                      </div>
                    )}
                    {idx === 0 && stepModuleItems.length > 0 && isStepModule && (
                      <p className="text-xs text-gray-500 px-3 mb-1 font-medium">Step Modules</p>
                    )}
                    <button
                      key={step.type}
                      className={cn(
                        "w-full rounded-md px-3 py-1.5 text-left transition-all duration-150",
                        "hover:bg-gray-50",
                        idx === highlight && "bg-gray-100 ring-1 ring-gray-200"
                      )}
                      onMouseEnter={() => setHighlight(idx)}
                      onClick={() => handleSelect(step)}
                    >
                      <div className="flex items-start gap-3">
                        <div className={cn(
                          "mt-0.5 p-1.5 rounded-md",
                          idx === highlight ? "bg-gray-200 text-gray-700" : "bg-gray-100 text-gray-600"
                        )}>
                          {typeof Icon === 'function' && Icon.length === 0 ? <Icon /> : <Icon size={14} />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm text-gray-800">{step.title}</p>
                          <p className="text-xs text-gray-500 mt-0.5">{step.description}</p>
                        </div>
                      </div>
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          ) : (
            <div className="py-8 text-center">
              <p className="text-sm text-gray-500">No matching steps found</p>
              <p className="text-xs text-gray-400 mt-1">Try a different search term</p>
            </div>
          )}
        </ScrollArea>
      </CardContent>
    </Card>
  );
}
