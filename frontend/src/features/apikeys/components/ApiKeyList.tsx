'use client';

import { useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { Clipboard, MoreHorizontal, Key, ShieldAlert } from 'lucide-react';
import { useApiKeys, useRevokeApiKey } from '../hooks';

import { Button } from '@/shared/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/shared/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { toast } from 'sonner';
import { CreateApiKeyDialog } from './CreateApiKeyDialog';
import { ApiKeyRead } from '@/generated';


export const ApiKeyList = () => {
  const { data: apiKeys = [], isLoading, error } = useApiKeys();
  const revokeKeyMutation = useRevokeApiKey();
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);

  const handleCopyPrefix = (prefix: string) => {
    navigator.clipboard.writeText(prefix);
    toast.success('Key prefix copied to clipboard');
  };

  const handleRevokeKey = async (keyId: number, keyName: string) => {
    if (window.confirm(`Are you sure you want to revoke the API key "${keyName}"? This action cannot be undone.`)) {
      await revokeKeyMutation.mutateAsync(keyId);
    }
  };

  const renderApiKeyStatus = (key: ApiKeyRead) => {
    const { is_active } = key;

    if (is_active) {
      return (
        <span className="inline-flex items-center rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-800">
          Active
        </span>
      );
    }

    if (status === 'expired') {
      return (
        <span className="inline-flex items-center rounded-full bg-yellow-100 px-2.5 py-0.5 text-xs font-medium text-yellow-800">
          Expired
        </span>
      );
    }

    if (status === 'revoked') {
      return (
        <span className="inline-flex items-center rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-800">
          Revoked
        </span>
      );
    }

    return null;
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="flex justify-between">
          <h2 className="text-2xl font-bold">API Keys</h2>
        </div>
        <div className="animate-pulse space-y-4">
          <div className="h-16 rounded-md bg-gray-200"></div>
          <div className="h-16 rounded-md bg-gray-200"></div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <div className="flex justify-between">
          <h2 className="text-2xl font-bold">API Keys</h2>
        </div>
        <Card>
          <CardContent className="flex items-center p-6 text-red-500">
            <ShieldAlert className="mr-2 h-5 w-5" />
            <p>Failed to load API keys</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between">
        <h2 className="text-2xl font-bold">API Keys</h2>
        <Button onClick={() => setIsCreateDialogOpen(true)}>
          Create API Key
        </Button>
      </div>

      {apiKeys.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center p-12 text-center">
            <Key className="mb-4 h-12 w-12 text-gray-400" />
            <h3 className="text-lg font-medium">No API Keys</h3>
            <p className="mt-1 text-gray-500">
              You haven&apos;t created any API keys yet.
            </p>
            <Button onClick={() => setIsCreateDialogOpen(true)} className="mt-4">
              Create API Key
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>API Keys</CardTitle>
            <p className="text-sm text-gray-500">
              Manage your API keys for programmatic access to the platform.
            </p>
          </CardHeader>
          <CardContent>
            <div className="overflow-hidden rounded-md border">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Name / ID
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Key Prefix
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Created
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Status
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-medium uppercase tracking-wider text-gray-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white">
                  {apiKeys.map((key) => (
                    <tr key={key.id} className="hover:bg-gray-50">
                      <td className="whitespace-nowrap px-6 py-4">
                        <div className="font-medium text-gray-900">{key.name}</div>
                        <div className="text-xs text-gray-500">{key.id}</div>
                      </td>
                      <td className="whitespace-nowrap px-6 py-4">
                        <div className="flex items-center">
                          <code className="rounded bg-gray-100 px-2 py-1 font-mono text-sm text-gray-800">
                            {key.key_id}
                          </code>
                          <button
                            onClick={() => handleCopyPrefix(key.key_id)}
                            className="ml-2 text-gray-500 hover:text-gray-700"
                            title="Copy key prefix"
                          >
                            <Clipboard className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-500">
                        {formatDistanceToNow(new Date(key.created_at!), { addSuffix: true })}
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-500">
                        {renderApiKeyStatus(key)}
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-right text-sm font-medium">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => handleCopyPrefix(key.key_id)}>
                              <Clipboard className="mr-2 h-4 w-4" />
                              Copy Key Prefix
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleRevokeKey(key.id, key.name)}
                              className="text-red-600"
                              disabled={key.is_active}
                            >
                              <ShieldAlert className="mr-2 h-4 w-4" />
                              Revoke Key
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <CreateApiKeyDialog
        isOpen={isCreateDialogOpen}
        onClose={() => setIsCreateDialogOpen(false)}
      />
    </div>
  );
};
