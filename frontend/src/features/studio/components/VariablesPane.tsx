'use client';

import React, { useState } from 'react';
import {
  Database,
  Copy,
  Search,
  Filter,
  Hash,
  Type,
  List,
  Braces,
  Clock
} from 'lucide-react';
import { Badge } from '@shared/ui/badge';
import { Button } from '@shared/ui/button';
import { Input } from '@shared/ui/input';
import { Separator } from '@shared/ui/separator';
import { ScrollArea } from '@shared/ui/scroll-area';
import { formatDistanceToNow } from 'date-fns';
import { Variable } from '../context/RunSession';

interface VariablesPaneProps {
  variables: Variable[];
}

export function VariablesPane({ variables = [] }: VariablesPaneProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<string | null>(null);

  // Filter variables based on search and filters
  const filteredVariables = variables.filter(variable => {
    const matchesSearch = variable.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         String(variable.value).toLowerCase().includes(searchTerm.toLowerCase());
    const matchesType = !typeFilter || variable.type === typeFilter;
    const matchesSource = !sourceFilter || variable.source === sourceFilter;

    return matchesSearch && matchesType && matchesSource;
  });

  // Get unique types and sources for filter options
  const uniqueTypes = Array.from(new Set(variables.map(v => v.type)));
  const uniqueSources = Array.from(new Set(variables.map(v => v.source)));

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'string': return <Type className="w-3 h-3" />;
      case 'number': return <Hash className="w-3 h-3" />;
      case 'boolean': return <Database className="w-3 h-3" />;
      case 'object': return <Braces className="w-3 h-3" />;
      case 'array': return <List className="w-3 h-3" />;
      default: return <Database className="w-3 h-3" />;
    }
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'string': return 'bg-blue-100 text-blue-800';
      case 'number': return 'bg-green-100 text-green-800';
      case 'boolean': return 'bg-purple-100 text-purple-800';
      case 'object': return 'bg-orange-100 text-orange-800';
      case 'array': return 'bg-pink-100 text-pink-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  const getSourceColor = (source: string) => {
    switch (source) {
      case 'system': return 'bg-gray-100 text-gray-800';
      case 'javascript': return 'bg-yellow-100 text-yellow-800';
      case 'ai': return 'bg-violet-100 text-violet-800';
      case 'user': return 'bg-blue-100 text-blue-800';
      case 'organization': return 'bg-orange-100 text-orange-800';
      case 'scenario': return 'bg-emerald-100 text-emerald-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  const copyVariableReference = (variableName: string) => {
    const reference = `{{${variableName}}}`;
    navigator.clipboard.writeText(reference);
    // Could add a toast here
  };

  const formatValue = (value: any, type: string) => {
    if (value === null || value === undefined) {
      return 'null';
    }

    if (type === 'string') {
      return `"${value}"`;
    }

    if (type === 'object' || type === 'array') {
      return JSON.stringify(value, null, 2);
    }

    return String(value);
  };

  return (
    <div className="h-full flex flex-col bg-white">
      {/* Header with search and filters */}
      <div className="p-4 border-b bg-gray-50/50">
        <div className="flex items-center gap-2 mb-3">
          <Search className="w-4 h-4 text-gray-500" />
          <Input
            placeholder="Search variables..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="text-sm"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Filter className="w-3 h-3 text-gray-500" />
          <span className="text-xs text-gray-600">Type:</span>
          <Button
            variant={typeFilter === null ? "default" : "outline"}
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => setTypeFilter(null)}
          >
            All
          </Button>
          {uniqueTypes.map(type => (
            <Button
              key={type}
              variant={typeFilter === type ? "default" : "outline"}
              size="sm"
              className="h-6 px-2 text-xs"
              onClick={() => setTypeFilter(type)}
            >
              {getTypeIcon(type)}
              <span className="ml-1">{type}</span>
            </Button>
          ))}

          <Separator orientation="vertical" className="h-4" />

          <span className="text-xs text-gray-600">Source:</span>
          <Button
            variant={sourceFilter === null ? "default" : "outline"}
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => setSourceFilter(null)}
          >
            All
          </Button>
          {uniqueSources.map(source => (
            <Button
              key={source}
              variant={sourceFilter === source ? "default" : "outline"}
              size="sm"
              className="h-6 px-2 text-xs capitalize"
              onClick={() => setSourceFilter(source)}
            >
              {source}
            </Button>
          ))}
        </div>
      </div>

      {/* Variables list */}
      <ScrollArea className="flex-1">
        <div className="p-4 space-y-3">
          {filteredVariables.length === 0 ? (
            <div className="text-center py-8 text-gray-500">
              <Database className="w-8 h-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm">
                {variables.length === 0
                  ? 'No variables stored yet'
                  : 'No variables match your search'
                }
              </p>
              {variables.length === 0 && (
                <p className="text-xs mt-1">
                  Use STORE steps to extract and save data
                </p>
              )}
            </div>
          ) : (
            filteredVariables.map((variable) => (
              <div
                key={variable.name}
                className="bg-white border rounded-lg p-3 hover:border-gray-300 transition-colors"
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <h4 className="font-mono text-sm font-medium text-gray-900">
                      {variable.name}
                    </h4>
                    {variable.reserved && (
                      <Badge variant="outline" className="text-xs">
                        Reserved
                      </Badge>
                    )}
                    <Badge className={`text-xs ${getTypeColor(variable.type)}`}>
                      {getTypeIcon(variable.type)}
                      <span className="ml-1">{variable.type}</span>
                    </Badge>
                    <Badge className={`text-xs ${getSourceColor(variable.source)}`}>
                      {variable.source}
                    </Badge>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 px-2"
                    onClick={() => copyVariableReference(variable.name)}
                  >
                    <Copy className="w-3 h-3" />
                  </Button>
                </div>

                <div className="bg-gray-50 rounded p-2 mb-2">
                  <pre className="text-xs text-gray-700 whitespace-pre-wrap break-all font-mono">
                    {formatValue(variable.value, variable.type)}
                  </pre>
                </div>

                <div className="flex items-center gap-2 text-xs text-gray-500">
                  <Clock className="w-3 h-3" />
                  <span>
                    {formatDistanceToNow(new Date(variable.timestamp), { addSuffix: true })}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
