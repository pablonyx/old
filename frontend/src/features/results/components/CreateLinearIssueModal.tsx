'use client';

import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { Label } from '@/shared/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { ExternalLink } from 'lucide-react';
import { BasicLoader } from '@/shared/ui/loader';

interface LinearTeam {
  id: string;
  name: string;
  key: string;
}

interface CreateLinearIssueModalProps {
  isOpen: boolean;
  onClose: () => void;
  runId: string;
  onSuccess?: (issueUrl: string) => void;
}

export const CreateLinearIssueModal = ({
  isOpen,
  onClose,
  runId: _runId,
  onSuccess
}: CreateLinearIssueModalProps) => {
  const [isLoading, setIsLoading] = useState(false);
  const [teams, setTeams] = useState<LinearTeam[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  // Load teams when modal opens
  useEffect(() => {
    if (isOpen) {
      loadTeams();
    }
  }, [isOpen]);

  const loadTeams = async () => {
    try {
      setIsLoading(true);
      // TODO: Implement API call to fetch Linear teams
      // Mock data for now
      setTeams([
        { id: 'team1', name: 'Engineering', key: 'ENG' },
        { id: 'team2', name: 'Product', key: 'PROD' },
      ]);
    } catch (error) {
      console.error('Failed to load Linear teams:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreate = async () => {
    if (!selectedTeamId) {
      return;
    }

    try {
      setIsCreating(true);

      // TODO: Implement API call to create Linear issue from run
      // Prepare payload but not used yet (for future implementation)
      const _payload = {
        team_id: selectedTeamId,
        ...(title && { title }),
        ...(description && { description })
      };

      // Mock successful response
      await new Promise(resolve => setTimeout(resolve, 1000));
      const mockIssueUrl = 'https://linear.app/company/issue/ENG-123';

      onSuccess?.(mockIssueUrl);
      onClose();
    } catch (error) {
      console.error('Failed to create Linear issue:', error);
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[525px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ExternalLink className="h-5 w-5" />
            Create Linear Issue
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Team Selection */}
          <div className="space-y-2">
            <Label htmlFor="team">Team</Label>
            {isLoading ? (
              <div className="flex items-center gap-2 text-sm text-gray-500">
                <BasicLoader size={16} color="currentColor" className="inline-block" />
                Loading teams...
              </div>
            ) : (
              <Select value={selectedTeamId} onValueChange={setSelectedTeamId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a team" />
                </SelectTrigger>
                <SelectContent>
                  {teams.map((team) => (
                    <SelectItem key={team.id} value={team.id}>
                      {team.name} ({team.key})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Title (Optional) */}
          <div className="space-y-2">
            <Label htmlFor="title">Title (optional)</Label>
            <Input
              id="title"
              placeholder="Leave blank to auto-generate from test failure"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          {/* Description (Optional) */}
          <div className="space-y-2">
            <Label htmlFor="description">Description (optional)</Label>
            <Textarea
              id="description"
              placeholder="Leave blank to auto-generate from test failure details"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
            />
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-4">
            <Button variant="outline" onClick={onClose} disabled={isCreating}>
              Cancel
            </Button>
            <Button
              onClick={handleCreate}
              disabled={!selectedTeamId || isCreating}
            >
              {isCreating ? (
                <>
                  <BasicLoader size={16} color="currentColor" className="inline-block mr-2" />
                  Creating...
                </>
              ) : (
                'Create Issue'
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
