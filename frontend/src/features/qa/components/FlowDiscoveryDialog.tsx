'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Search, AlertCircle, Loader2, Shield } from 'lucide-react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { Slider } from '@/shared/ui/slider';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { http as api } from '@/shared/api/client';
import { FlowDiscoveryRequest } from '../types';
import { useTests } from '@/features/tests/hooks';

interface FlowDiscoveryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suiteId: number;
  onSuccess?: () => void;
}

export function FlowDiscoveryDialog({
  open,
  onOpenChange,
  suiteId,
  onSuccess,
}: FlowDiscoveryDialogProps) {
  const [maxFlows, setMaxFlows] = useState(20);
  const [minConfidence, setMinConfidence] = useState(0.7);
  const [authModuleId, setAuthModuleId] = useState<number | null>(null);
  const [authVariables] = useState<Record<string, string>>({});

  // Fetch all tests and filter for auth modules
  const { data: allTests = [] } = useTests({ suite_id: suiteId });
  const authModules = allTests.filter((test: any) => test.is_auth_module);

  const discoverMutation = useMutation({
    mutationFn: async (data: FlowDiscoveryRequest) => {
      const response = await api.post(`/api/v1/qa/suites/${suiteId}/flows/discover`, data);
      return response.data;
    },
    onSuccess: () => {
      onSuccess?.();
      onOpenChange(false);
    },
  });

  const handleDiscover = () => {
    discoverMutation.mutate({
      suite_id: suiteId,
      max_flows: maxFlows,
      min_confidence: minConfidence,
      auth_module_id: authModuleId,
      auth_module_variables: authModuleId ? authVariables : null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Search className="h-5 w-5" />
            Discover Flows
          </DialogTitle>
          <DialogDescription>
            Analyze your suite&apos;s tests to discover user flows automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="max-flows">Maximum Flows</Label>
              <span className="text-sm text-muted-foreground">{maxFlows}</span>
            </div>
            <Slider
              id="max-flows"
              min={5}
              max={50}
              step={5}
              value={[maxFlows]}
              onValueChange={([value]) => setMaxFlows(value)}
            />
            <p className="text-xs text-muted-foreground">
              Limit the number of flows to discover
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="confidence">Minimum Confidence</Label>
              <span className="text-sm text-muted-foreground">
                {Math.round(minConfidence * 100)}%
              </span>
            </div>
            <Slider
              id="confidence"
              min={0.5}
              max={1}
              step={0.05}
              value={[minConfidence]}
              onValueChange={([value]) => setMinConfidence(value)}
            />
            <p className="text-xs text-muted-foreground">
              Only include flows with confidence above this threshold
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="auth-module">Authentication Module (Optional)</Label>
            <Select
              value={authModuleId?.toString() || 'none'}
              onValueChange={(value) => setAuthModuleId(value === 'none' ? null : parseInt(value))}
            >
              <SelectTrigger id="auth-module">
                <SelectValue placeholder="Select authentication module" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">
                  <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-muted-foreground" />
                    No Authentication
                  </div>
                </SelectItem>
                {authModules.map((authModule: any) => (
                  <SelectItem key={authModule.id} value={authModule.id.toString()}>
                    <div className="flex items-center gap-2">
                      <Shield className="h-4 w-4 text-green-600" />
                      {authModule.test_name || `Auth Module ${authModule.id}`}
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Select an authentication module to use when discovering flows
            </p>
          </div>

          {discoverMutation.isError && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                Failed to start flow discovery. Please try again.
              </AlertDescription>
            </Alert>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={discoverMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            onClick={handleDiscover}
            disabled={discoverMutation.isPending}
          >
            {discoverMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Discovering...
              </>
            ) : (
              <>
                <Search className="h-4 w-4 mr-2" />
                Start Discovery
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
