'use client';

import { useState } from 'react';
import {  Copy, Trash, Shield, Key } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

// UI Components
import { Button } from '@shared/ui/button';
import { ConfirmationModal } from '@/components/modals/confirmation-modal';
import {
  Credenza,
  CredenzaContent,
  CredenzaHeader,
  CredenzaTitle,
  CredenzaDescription,
  CredenzaFooter,
} from '@shared/ui/credenza';
import { Input } from '@shared/ui/input';
import { Label } from '@shared/ui/label';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { EmptyState } from '@/shared/ui/empty-state';
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell } from '@shared/ui/table';

// Feature imports
import {
  useApiKeys,
  useCreateApiKey,
  useRevokeApiKey,
  useDeleteApiKey
} from '@/features/apikeys/hooks';
import { ApiKeyCreateSchema } from '@/features/apikeys/models';
import { ApiKeyRead, ApiKeyWithSecret } from '@/generated';
import { SearchInput } from '@/shared/ui/search-input';
import { Title } from '@/shared/ui/Title';


export default function ApiKeysPage() {
  // State management
  const [searchTerm, setSearchTerm] = useState('');
  const [newKeyDialogOpen, setNewKeyDialogOpen] = useState(false);
  const [createdKey, setCreatedKey] = useState<ApiKeyWithSecret | null>(null);
  const [showRevokeModal, setShowRevokeModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [selectedKeyId, setSelectedKeyId] = useState<number | null>(null);
  const [selectedKeyName, setSelectedKeyName] = useState('');

  // Form state
  const [keyName, setKeyName] = useState('');
  const [expiryDate, setExpiryDate] = useState('');

  // API hooks
  const { data: apiKeys = [], isLoading } = useApiKeys();
  const createApiKeyMutation = useCreateApiKey();
  const revokeApiKeyMutation = useRevokeApiKey();
  const deleteApiKeyMutation = useDeleteApiKey();

  // Event handlers
  const handleCreateKey = async () => {
    // Validate form using Zod schema
    try {
      ApiKeyCreateSchema.parse({
        name: keyName,
      });
    } catch {
      return;
    }

    // Convert expiry date to ISO string if provided
    const expires_at = expiryDate ? new Date(expiryDate) : null;

    createApiKeyMutation.mutate(
      {
        name: keyName.trim(),
        expires_at,
      },
      {
        onSuccess: (newKey) => {
          // Store the created key for display
          setCreatedKey(newKey);
          // Reset form
          setKeyName('');
          setExpiryDate('');
        },
      }
    );
  };

  const handleKeyDialogClose = () => {
    setNewKeyDialogOpen(false);
  };

  const showRevokeConfirmation = (key: ApiKeyRead) => {
    setSelectedKeyId(key.id);
    setSelectedKeyName(key.name);
    setShowRevokeModal(true);
  };

  const showDeleteConfirmation = (key: ApiKeyRead) => {
    setSelectedKeyId(key.id);
    setSelectedKeyName(key.name);
    setShowDeleteModal(true);
  };

  const confirmRevokeKey = async () => {
    if (!selectedKeyId) return;
    revokeApiKeyMutation.mutate(selectedKeyId, {
      onSettled: () => handleRevokeModalClose(),
    });
  };

  const confirmDeleteKey = async () => {
    if (!selectedKeyId) return;
    deleteApiKeyMutation.mutate(selectedKeyId, {
      onSettled: () => handleDeleteModalClose(),
    });
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
  };

  const formatDate = (dateString: string | Date | null) => {
    if (!dateString) return 'Never';
    try {
      const date = typeof dateString === 'string' ? new Date(dateString) : dateString;
      return formatDistanceToNow(date, { addSuffix: true });
    } catch {
      return 'Invalid date';
    }
  };

  const handleRevokeModalClose = () => {
    setShowRevokeModal(false);
    setSelectedKeyId(null);
    setSelectedKeyName('');
  };

  const handleDeleteModalClose = () => {
    setShowDeleteModal(false);
    setSelectedKeyId(null);
    setSelectedKeyName('');
  };

  // Filter API keys by search term
  const filteredApiKeys = apiKeys.filter((apiKey) =>
    searchTerm === '' || apiKey.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'API Keys' }
      ]}
    >
      <div className="space-y-6">
        <div className="flex items-center mt-6 justify-between">
          <Title removeMargin title="API Keys" />
          <Button
            variant="primary"
            size="sm"
            onClick={() => setNewKeyDialogOpen(true)}
          >
            New API Key
          </Button>
        </div>
        <div className="mb-4">
          <SearchInput
            value={searchTerm}
            onChange={(e) => setSearchTerm(e)}
            placeholder="Search API keys..."
            className="max-w-md w-full"
          />
        </div>
        {/* API Keys list */}
        {isLoading ? (
          <div className="p-8 text-center">
            <p className="text-neutral-500">Loading API keys...</p>
          </div>
        ) : filteredApiKeys.length === 0 ? (
          <EmptyState
            icon={Key}
            title={searchTerm ? 'No API keys match your search' : 'No API keys yet'}
            description={
              searchTerm
                ? 'Try adjusting your search terms'
                : 'Create an API key to enable programmatic access to your account'
            }
            action={
              !searchTerm
                ? {
                    label: 'New API Key',
                    onClick: () => setNewKeyDialogOpen(true),
                  }
                : undefined
            }
            variant="subtle"
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow isHeader>
                <TableHead>
                  Name
                </TableHead>
                <TableHead>
                  Key ID
                </TableHead>
                <TableHead>
                  Created
                </TableHead>
                <TableHead>
                  Last Used
                </TableHead>
                <TableHead className="text-right">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredApiKeys.map((apiKey) => (
                <TableRow
                  key={apiKey.id}
                  className={!apiKey.is_active ? 'opacity-60' : ''}
                >
                  <TableCell className="whitespace-nowrap">
                          <div className="flex items-center">
                            <Shield className="mr-2 text-blue-500" size={16} />
                            <div>
                              <span className="text-sm font-medium text-neutral-900">
                                {apiKey.name}
                              </span>
                              {!apiKey.is_active && (
                                <span className="ml-2 inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">
                                  Revoked
                                </span>
                              )}
                              {apiKey.expires_at && new Date(apiKey.expires_at) < new Date() && (
                                <span className="ml-2 inline-flex items-center rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-800">
                                  Expired
                                </span>
                              )}
                            </div>
                          </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div className="flex items-center space-x-2">
                      <code className="rounded bg-neutral-100 px-2 py-1 font-mono text-sm">
                        {apiKey.key_id}
                      </code>
                      <button
                        onClick={() => copyToClipboard(apiKey.key_id)}
                        className="text-neutral-500 hover:text-neutral-700"
                        title="Copy to clipboard"
                      >
                        <Copy size={16} />
                      </button>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap text-neutral-500">
                    {formatDate(apiKey.created_at)}
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap text-neutral-500">
                    {formatDate(apiKey.last_used_at)}
                  </TableCell>
                  <TableCell className="text-right text-sm font-medium whitespace-nowrap">
                          {apiKey.is_active ? (
                            <button
                              className="ml-auto flex items-center gap-1 text-red-600 hover:text-red-900"
                              title="Revoke API key"
                              onClick={() => showRevokeConfirmation(apiKey)}
                              disabled={revokeApiKeyMutation.isPending}
                            >
                              <Trash size={16} />
                              Revoke
                            </button>
                          ) : (
                            <button
                              className="ml-auto flex items-center gap-1 text-red-600 hover:text-red-900"
                              title="Delete API key permanently"
                              onClick={() => showDeleteConfirmation(apiKey)}
                              disabled={deleteApiKeyMutation.isPending}
                            >
                              <Trash size={16} />
                              Delete
                            </button>
                          )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Create API Key Dialog */}
      <Credenza
        open={newKeyDialogOpen}
        onOpenChange={(change) => {
          if (!change) {
            setCreatedKey(null);
          }
          setNewKeyDialogOpen(change);
        }}
      >
        <CredenzaContent className="bg-white p-4 md:p-6">
          {createdKey ? (
            // Display the newly created key
            <div className="max-w-full space-y-4">
              <CredenzaHeader>
                <CredenzaTitle className="flex items-center gap-2 text-green-700">
                  API Key Created Successfully
                </CredenzaTitle>
                <CredenzaDescription>
                  Copy your API key now. For security, you won&apos;t be able to see it again.
                </CredenzaDescription>
              </CredenzaHeader>

              <div className="max-w-full rounded-md border border-neutral-200 bg-neutral-50 p-3">
                <Label className="mb-1 block text-sm text-neutral-500">Your API Key</Label>
                <div className="flex items-center">
                  <div className="relative flex-1 rounded-l border border-r-0 border-neutral-200 bg-neutral-100">
                    <code className="block truncate px-3 py-2 font-mono text-sm">
                      {`${createdKey.key_id}:...${createdKey.secret.slice(-4)}`}
                    </code>
                  </div>
                  <Button
                    variant="outline"
                    className="h-[38px] rounded-l-none"
                    onClick={() => copyToClipboard(`${createdKey.key_id}:${createdKey.secret}`)}
                  >
                    <Copy size={16} />
                  </Button>
                </div>
              </div>

              <CredenzaFooter>
                <Button onClick={handleKeyDialogClose}>Close</Button>
              </CredenzaFooter>
            </div>
          ) : (
            // Form to create a new key
            <div>
              <CredenzaHeader>
                <CredenzaTitle>Create New API Key</CredenzaTitle>
                <CredenzaDescription>
                  API keys allow programmatic access to your account. Keys should be kept secure and
                  never shared publicly.
                </CredenzaDescription>

                <div className="my-4 space-y-4">
                  <div className="flex flex-col gap-y-2">
                    <Label htmlFor="key-name">Key Name</Label>
                    <Input
                      id="key-name"
                      placeholder="e.g., CI Pipeline, Development Environment"
                      value={keyName}
                      onChange={(e) => setKeyName(e.target.value)}
                    />
                  </div>

                  <div className="flex flex-col gap-y-2">
                    <Label htmlFor="expiry-date">Expiration Date (Optional)</Label>
                    <Input
                      id="expiry-date"
                      type="date"
                      value={expiryDate}
                      onChange={(e) => setExpiryDate(e.target.value)}
                      min={new Date().toISOString().split('T')[0]}
                    />
                    <p className="text-xs text-neutral-500">
                      If not set, the API key will not expire
                    </p>
                  </div>

                  {/* Scopes selector removed */}
                </div>
              </CredenzaHeader>

              <CredenzaFooter>
                <Button variant="secondary" onClick={() => setNewKeyDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={handleCreateKey}
                  disabled={createApiKeyMutation.isPending || !keyName.trim()}
                >
                  {createApiKeyMutation.isPending ? 'Creating...' : 'Create Key'}
                </Button>
              </CredenzaFooter>
            </div>
          )}
        </CredenzaContent>
      </Credenza>

      {/* Revoke API Key Modal */}
      {showRevokeModal && (
        <ConfirmationModal
          entityType="API Key"
          entityName={selectedKeyName}
          onClose={handleRevokeModalClose}
          onSubmit={confirmRevokeKey}
          actionButtonText="Revoke"
          actionText="revoke"
          variant="destructive"
          additionalDetails="Revoking this API key will invalidate it immediately. Any services using this key will no longer be able to access the API."
        />
      )}

      {/* Delete API Key Modal */}
      {showDeleteModal && (
        <ConfirmationModal
          entityType="API Key"
          entityName={selectedKeyName}
          onClose={handleDeleteModalClose}
          onSubmit={confirmDeleteKey}
          actionButtonText="Delete"
          actionText="permanently delete"
          variant="destructive"
          additionalDetails="This will permanently delete the API key record from the system."
        />
      )}
    </DashboardLayout>
  );
}
