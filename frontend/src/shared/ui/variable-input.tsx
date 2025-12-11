'use client';

import React, { useState, useRef, useCallback, useMemo } from 'react';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/shared/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { Input, InputProps } from '@/shared/ui/input';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { cn } from '@/lib/utils';
import { Variable, Braces, Hash, Type, Database, List, Check, AlertCircle, Dices } from 'lucide-react';
import { useRunVariables } from '@/features/studio/context/RunSession';

interface VariableInputProps extends Omit<InputProps, 'onChange'> {
  value: string;
  onChange: (value: string) => void;
  variables?: Array<{
    name: string;
    value: any;
    type: string;
    source: 'system' | 'javascript' | 'ai' | 'user';
    timestamp: number;
    reserved?: boolean;
  }>;
  showVariableButton?: boolean;
  enableAutocomplete?: boolean;
  enableValidation?: boolean;
  showPreview?: boolean;
  onVariableInsert?: (variable: string) => void;
  className?: string;
}

export function VariableInput({
  value = '',
  onChange,
  variables: externalVariables,
  showVariableButton = true,
  enableAutocomplete = true,
  enableValidation = true,
  showPreview = false,
  onVariableInsert,
  className,
  ...inputProps
}: VariableInputProps) {
  const runVariables = useRunVariables();
  const variables = externalVariables || runVariables;

  const [isOpen, setIsOpen] = useState(false);
  const [showAutoComplete, setShowAutoComplete] = useState(false);
  const [autoCompletePosition, setAutoCompletePosition] = useState({ top: 0, left: 0 });
  const [currentWord, setCurrentWord] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [commandSearch, setCommandSearch] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);
  const [cursorPosition, setCursorPosition] = useState(0);

  // Parse variables from the input text
  const parsedVariables = useMemo(() => {
    const regex = /\{\{([A-Z_0-9]+|RANDOM_STRING\(\d*\))\}\}/g;
    const matches = [];
    let match;

    while ((match = regex.exec(value)) !== null) {
      const varName = match[1];

      // Check if it's RANDOM_STRING
      if (varName.startsWith('RANDOM_STRING(')) {
        matches.push({
          start: match.index,
          end: match.index + match[0].length,
          name: varName,
          exists: true, // RANDOM_STRING is always valid
          value: '<random>',
          type: 'function',
          isGenerator: true
        });
      } else {
        const variable = variables.find(v => v.name === varName);
        matches.push({
          start: match.index,
          end: match.index + match[0].length,
          name: varName,
          exists: !!variable,
          value: variable?.value,
          type: variable?.type,
          isGenerator: false
        });
      }
    }

    return matches;
  }, [value, variables]);

  // Get icon for variable type
  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'string': return <Type className="w-3 h-3" />;
      case 'number': return <Hash className="w-3 h-3" />;
      case 'boolean': return <Database className="w-3 h-3" />;
      case 'object': return <Braces className="w-3 h-3" />;
      case 'array': return <List className="w-3 h-3" />;
      case 'function': return <Dices className="w-3 h-3" />;
      default: return <Variable className="w-3 h-3" />;
    }
  };

  // Get color for variable source
  const getSourceColor = (source: string) => {
    switch (source) {
      case 'system': return 'text-blue-600';
      case 'javascript': return 'text-green-600';
      case 'ai': return 'text-purple-600';
      case 'user': return 'text-gray-600';
      case 'organization': return 'text-orange-600';
      case 'scenario': return 'text-emerald-600';
      case 'generator': return 'text-purple-600';
      default: return 'text-gray-500';
    }
  };

  // Check if we should show autocomplete
  const checkForAutoComplete = useCallback((inputValue: string, cursorPos: number) => {
    if (!enableAutocomplete) return;

    // Find the text before cursor
    const textBeforeCursor = inputValue.substring(0, cursorPos);
    const lastOpenBrace = textBeforeCursor.lastIndexOf('{{');

    if (lastOpenBrace !== -1) {
      const textAfterBrace = textBeforeCursor.substring(lastOpenBrace + 2);

      // Check if we're inside a variable reference (no closing braces)
      if (!textAfterBrace.includes('}}')) {
        setCurrentWord(textAfterBrace.toUpperCase());
        setShowAutoComplete(true);
        setSelectedIndex(0);

        // Calculate position for autocomplete
        if (inputRef.current) {
          const rect = inputRef.current.getBoundingClientRect();
          setAutoCompletePosition({
            top: rect.bottom + 4,
            left: rect.left
          });
        }
        return;
      }
    }

    setShowAutoComplete(false);
  }, [enableAutocomplete]);

  // Handle input change
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value;
    const cursorPos = e.target.selectionStart || 0;

    setCursorPosition(cursorPos);
    onChange(newValue);
    checkForAutoComplete(newValue, cursorPos);
  };

  // Handle key down for autocomplete navigation
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showAutoComplete) return;

    const filteredVars = variables.filter(v =>
      v.name.toUpperCase().includes(currentWord)
    );

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setSelectedIndex(prev =>
          prev < filteredVars.length - 1 ? prev + 1 : 0
        );
        break;

      case 'ArrowUp':
        e.preventDefault();
        setSelectedIndex(prev =>
          prev > 0 ? prev - 1 : filteredVars.length - 1
        );
        break;

      case 'Enter':
      case 'Tab':
        e.preventDefault();
        if (filteredVars.length > 0) {
          insertVariable(filteredVars[selectedIndex].name);
        }
        break;

      case 'Escape':
        setShowAutoComplete(false);
        break;
    }
  };

  // Insert variable at current position
  const insertVariable = (varName: string) => {
    const textBeforeCursor = value.substring(0, cursorPosition);
    const textAfterCursor = value.substring(cursorPosition);

    // Find where the {{ starts
    const lastOpenBrace = textBeforeCursor.lastIndexOf('{{');

    if (lastOpenBrace !== -1) {
      let insertText = `{{${varName}}}`;
      let cursorOffset = varName.length + 4; // 4 = {{}}

      // Special handling for RANDOM_STRING
      if (varName === 'RANDOM_STRING') {
        insertText = '{{RANDOM_STRING(10)}}';
        // Position cursor to select the "10" for easy editing
        cursorOffset = '{{RANDOM_STRING('.length;
      }

      // Replace from {{ to cursor with the complete variable reference
      const newValue =
        textBeforeCursor.substring(0, lastOpenBrace) +
        insertText +
        textAfterCursor;

      onChange(newValue);
      setShowAutoComplete(false);

      // Move cursor after the inserted variable
      setTimeout(() => {
        if (inputRef.current) {
          const newCursorPos = lastOpenBrace + cursorOffset;
          if (varName === 'RANDOM_STRING') {
            // Select the "10" for easy editing
            inputRef.current.setSelectionRange(newCursorPos, newCursorPos + 2);
          } else {
            inputRef.current.setSelectionRange(newCursorPos, newCursorPos);
          }
          inputRef.current.focus();
        }
      }, 0);

      onVariableInsert?.(varName);
    }
  };

  // Insert variable from picker
  const handleVariablePick = (varName: string) => {
    const newValue = value + `{{${varName}}}`;
    onChange(newValue);
    setIsOpen(false);

    // Focus back on input
    setTimeout(() => {
      inputRef.current?.focus();
    }, 0);

    onVariableInsert?.(varName);
  };

  // Render the interpolated preview
  const renderPreview = () => {
    if (!showPreview || !value) return null;

    let preview = value;
    parsedVariables.forEach(pv => {
      if (pv.exists && pv.value !== undefined) {
        preview = preview.replace(
          `{{${pv.name}}}`,
          String(pv.value)
        );
      }
    });

    if (preview === value) return null;

    return (
      <div className="mt-1 text-xs text-muted-foreground">
        Preview: {preview}
      </div>
    );
  };

  // Filter variables for autocomplete
  const filteredVariables = useMemo(() => {
    if (!showAutoComplete) return [];

    const suggestions: Array<{
      name: string;
      value: any;
      type: string;
      source: string;
      timestamp: number;
      reserved?: boolean;
      isGenerator?: boolean;
    }> = [];

    // Add RANDOM_STRING if it matches
    if ('RANDOM_STRING'.includes(currentWord)) {
      suggestions.push({
        name: 'RANDOM_STRING',
        value: 'Generate random string',
        type: 'function',
        source: 'generator',
        timestamp: Date.now(),
        isGenerator: true
      });
    }

    // Add regular variables
    const matchingVars = variables
      .filter(v => v.name.toUpperCase().includes(currentWord))
      .sort((a, b) => {
        // Prioritize system variables
        if (a.source === 'system' && b.source !== 'system') return -1;
        if (a.source !== 'system' && b.source === 'system') return 1;

        // Then sort by name match quality
        const aStarts = a.name.toUpperCase().startsWith(currentWord);
        const bStarts = b.name.toUpperCase().startsWith(currentWord);
        if (aStarts && !bStarts) return -1;
        if (!aStarts && bStarts) return 1;

        return a.name.localeCompare(b.name);
      });

    return [...suggestions, ...matchingVars];
  }, [showAutoComplete, currentWord, variables]);

  return (
    <div className={cn("relative", className)}>
      <div className="relative flex items-center gap-1">
        <div className="relative flex-1">
          <Input
            ref={inputRef}
            value={value}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            className={cn(
              enableValidation && parsedVariables.some(pv => !pv.exists) &&
              'border-red-500 focus:ring-red-500'
            )}
            {...inputProps}
          />

          {/* Variable validation indicators */}
          {enableValidation && parsedVariables.length > 0 && (
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {parsedVariables.every(pv => pv.exists) ? (
                <Check className="w-4 h-4 text-green-500" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-500" />
              )}
            </div>
          )}
        </div>

        {/* Variable picker button */}
        {showVariableButton && (
          <Popover open={isOpen} onOpenChange={(open) => {
            setIsOpen(open);
            if (!open) {
              setCommandSearch(''); // Reset search when closing
            }
          }}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9"
              >
                <Braces className="h-4 w-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80 p-0" align="end">
              <Command>
                <CommandInput
                  placeholder="Search variables..."
                  value={commandSearch}
                  onValueChange={setCommandSearch}
                />
                <CommandList>
                  <CommandEmpty>
                    <div className="py-6 text-center text-sm">
                      {commandSearch ? (
                        <p className="text-muted-foreground">
                          No variables match &ldquo;{commandSearch}&rdquo;
                        </p>
                      ) : (
                        <div className="space-y-1">
                          <p className="font-medium">No variables available</p>
                          <p className="text-xs text-muted-foreground">
                            Variables help you reuse values across test steps
                          </p>
                        </div>
                      )}
                    </div>
                  </CommandEmpty>
                  <CommandGroup heading="Available Variables">
                    {variables.map((variable) => (
                      <CommandItem
                        key={variable.name}
                        onSelect={() => handleVariablePick(variable.name)}
                        className="flex items-center justify-between py-2"
                      >
                        <div className="flex items-center gap-2">
                          {getTypeIcon(variable.type)}
                          <span className="font-mono">{variable.name}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground truncate max-w-[100px]">
                            {String(variable.value)}
                          </span>
                          <Badge
                            variant="outline"
                            className={cn("text-xs", getSourceColor(variable.source))}
                          >
                            {variable.source}
                          </Badge>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {/* Autocomplete dropdown */}
      {showAutoComplete && filteredVariables.length > 0 && (
        <div
          className="absolute z-50 w-full max-w-md mt-1 bg-popover border rounded-md shadow-md overflow-hidden"
          style={{
            top: `${autoCompletePosition.top}px`,
            left: `${autoCompletePosition.left}px`,
            position: 'fixed'
          }}
        >
          <div className="max-h-60 overflow-y-auto">
            {filteredVariables.map((variable, index) => (
              <div
                key={variable.name}
                className={cn(
                  "px-3 py-2 cursor-pointer",
                  "hover:bg-accent",
                  index === selectedIndex && "bg-accent"
                )}
                onClick={() => insertVariable(variable.name)}
              >
                {'isGenerator' in variable && variable.isGenerator ? (
                  <div className="flex items-start gap-2">
                    <Dices className="h-4 w-4 text-purple-500 mt-0.5" />
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-medium">{variable.name}</span>
                        <Badge variant="secondary" className="text-xs">
                          Function
                        </Badge>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">
                        Generate random alphanumeric string
                      </div>
                      <code className="text-xs text-muted-foreground">
                        Example: {`{{${variable.name}(10)}}`}
                      </code>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {getTypeIcon(variable.type)}
                      <span className="font-mono font-medium">{variable.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground truncate max-w-[150px]">
                        {String(variable.value)}
                      </span>
                      <Badge
                        variant="outline"
                        className={cn("text-xs", getSourceColor(variable.source))}
                      >
                        {variable.source}
                      </Badge>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="border-t px-3 py-1 text-xs text-muted-foreground">
            Use ↑↓ to navigate, Enter to select, Esc to close
          </div>
        </div>
      )}

      {/* Preview of interpolated value */}
      {renderPreview()}

      {/* Validation errors */}
      {enableValidation && variables.length > 0 && parsedVariables.some(pv => !pv.exists) && (
        <div className="mt-1 text-xs text-red-500">
          Unknown variable(s): {parsedVariables
            .filter(pv => !pv.exists)
            .map(pv => pv.name)
            .join(', ')}
        </div>
      )}
    </div>
  );
}
