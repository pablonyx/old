import React, { useState, useMemo, useEffect } from 'react';
import { ChevronDown, Plus, Check } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/shared/ui/popover';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Badge } from '@/shared/ui/badge';
import { ScrollArea } from '@/shared/ui/scroll-area';
import { http } from '@/shared/api/client';
import { cn } from '@/lib/utils';


interface VariableSearchDropdownProps {
  value: string;
  onChange: (value: string) => void;
  suiteId?: string;
  placeholder?: string;
  defaultValue?: string;
}

interface Variable {
  name: string;
  value: any;
  source: 'suite' | 'organization';
  type: string;
}

export function VariableSearchDropdown({
  value,
  onChange,
  suiteId,
  placeholder = "Select or create variable...",
  defaultValue
}: VariableSearchDropdownProps) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  // Get variables from suite or organization
  const { data: variablesData, isLoading } = useQuery({
    queryKey: ["variables", suiteId],
    queryFn: async () => {
      if (suiteId) {
        const response = await http.get(`/api/v1/suites/${suiteId}/variables`);
        return response.data;
      } else {
        // TODO: Implement organization variables endpoint
        return { defined: {}, inherited: {}, usage: {} };
      }
    },
    staleTime: 5 * 60 * 1000, // Cache for 5 minutes
    gcTime: 10 * 60 * 1000, // Keep in cache for 10 minutes
    placeholderData: (previousData) => previousData // Keep showing previous data while refetching
  });

  // Create variable mutation
  const createVariable = useMutation({
    mutationFn: async (varName: string) => {
      if (suiteId) {
        await http.post(`/api/v1/suites/${suiteId}/variables`, {
          name: varName,
          config: {
            value: "",
            type: "string"
          }
        });
      } else {
        // TODO: Implement organization variable creation
        throw new Error("Organization variables not yet implemented");
      }
    },
    onSuccess: (_, varName) => {
      queryClient.invalidateQueries({ queryKey: ["variables"] });
      onChange(varName);
      setOpen(false);
      toast.success(
        `Variable ${varName} created - set value in ${suiteId ? 'Suite' : 'Organization'} Variables`
      );
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.detail || "Failed to create variable");
    }
  });

  // Get all variables
  const allVariables = useMemo(() => {
    if (!variablesData) return [];

    const allVars: Variable[] = [
      ...Object.entries(variablesData.defined || {}).map(([name, config]: [string, any]) => ({
        name,
        value: config.value,
        source: 'suite' as const,
        type: config.type || 'string'
      })),
      ...Object.entries(variablesData.inherited || {}).map(([name, value]) => ({
        name,
        value,
        source: 'organization' as const,
        type: 'string'
      }))
    ];

    return allVars;
  }, [variablesData]);

  // Filter variables based on search
  const filteredVariables = useMemo(() => {
    if (!search) return allVariables;
    return allVariables.filter(v =>
      v.name.toLowerCase().includes(search.toLowerCase())
    );
  }, [allVariables, search]);

  // Show create option if valid name and doesn't exist
  const showCreate = search &&
    !allVariables.some(v => v.name === search.toUpperCase()) &&
    /^[A-Z][A-Z0-9_]*$/i.test(search);

  // Check if we can create variables (need suiteId for now)
  const canCreate = !!suiteId;

  // Set default value on mount
  useEffect(() => {
    if (defaultValue && !value) {
      onChange(defaultValue);
    }
  }, [defaultValue, value, onChange]);

  const handleSelect = (varName: string) => {
    onChange(varName);
    setOpen(false);
    setSearch("");
  };

  const handleCreate = () => {
    if (canCreate && showCreate) {
      createVariable.mutate(search.toUpperCase());
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label="Select variable"
          className="w-full justify-between"
        >
          {value || placeholder}
          <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>

      <PopoverContent className="w-[400px] p-0" align="start">
        <div className="flex flex-col">
          <div className="p-2">
            <Input
              placeholder="Search variables or type to create..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8"
              autoFocus
            />
          </div>

          <ScrollArea className="max-h-[300px]">
            {isLoading && !variablesData ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                Loading variables...
              </div>
            ) : (
              <div className="p-1">
                {!suiteId && !search && (
                  <div className="px-2 py-3 text-xs text-muted-foreground text-center">
                    To create variables, add this test to a suite
                  </div>
                )}

                {showCreate && (
                  <button
                    onClick={handleCreate}
                    disabled={!canCreate || createVariable.isPending}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors",
                      canCreate
                        ? "hover:bg-accent hover:text-accent-foreground cursor-pointer"
                        : "opacity-50 cursor-not-allowed"
                    )}
                  >
                    <Plus className="h-4 w-4" />
                    <span>{canCreate ? "Create new variable: " : "Variable creation requires a test suite: "}</span>
                    <strong>{search.toUpperCase()}</strong>
                  </button>
                )}

                {filteredVariables.length === 0 && !showCreate && search && (
                  <div className="py-6 text-center text-sm text-muted-foreground">
                    No variables found
                  </div>
                )}

                {filteredVariables.length === 0 && !showCreate && !search && (
                  <div className="py-6 text-center text-sm text-muted-foreground">
                    Start typing to search
                  </div>
                )}

                {filteredVariables.length > 0 && (
                  <div className="space-y-1">
                    <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                      Available Variables
                    </div>
                    {filteredVariables.map((variable) => (
                      <button
                        key={`${variable.source}-${variable.name}`}
                        onClick={() => handleSelect(variable.name)}
                        className={cn(
                          "flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-sm outline-none transition-colors",
                          "hover:bg-accent hover:text-accent-foreground cursor-pointer",
                          value === variable.name && "bg-accent"
                        )}
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-medium">
                            {variable.name}
                          </span>
                          <Badge variant={
                            variable.source === 'suite' ? 'default' : 'secondary'
                          } className="text-xs">
                            {variable.source}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground truncate max-w-[150px]">
                            {String(variable.value)}
                          </span>
                          {value === variable.name && (
                            <Check className="h-4 w-4" />
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </ScrollArea>
        </div>
      </PopoverContent>
    </Popover>
  );
}
