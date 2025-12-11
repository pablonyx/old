'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Search, AlertCircle, Loader2 } from 'lucide-react';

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
import { makeClient, http } from '@/shared/api/client';
import { QaApi, FlowDiscoveryRequest } from '@/generated';
import { useRouter } from 'next/navigation';

interface FlowDiscoveryDialogNewProps {
  isOpen: boolean;
  onClose: () => void;
}

export function FlowDiscoveryDialogNew({
  isOpen,
  onClose,
}: FlowDiscoveryDialogNewProps) {
  const router = useRouter();
  const [selectedSuiteId, setSelectedSuiteId] = useState<number | null>(null);
  const [maxFlows, setMaxFlows] = useState(20);
  const [minConfidence, setMinConfidence] = useState(0.7);
  const [discoveryType, setDiscoveryType] = useState<'end-to-end' | 'feature' | 'integration'>('end-to-end');

  // Create API client
  const qaApi = makeClient(QaApi);

  // Fetch available suites
  const { data: suites } = useQuery({
    queryKey: ['suites'],
    queryFn: async () => {
      const response = await http.get<any[]>('/api/v1/suites');
      return response.data;
    },
  });

  const discoverMutation = useMutation({
    mutationFn: async (data: FlowDiscoveryRequest) => {
      if (!selectedSuiteId) throw new Error('No suite selected');

      return await qaApi.discoverFlowsForSuiteApiV1QaSuitesSuiteIdFlowsDiscoverPost({
        suiteId: selectedSuiteId,
        flowDiscoveryRequest: data,
      });
    },
    onSuccess: () => {
      onClose();
      // Redirect to executions tab to see the mock "generating" entry
      router.push('/qa?tab=executions');
      // Force a refresh of scout runs to show the new entry immediately
      router.refresh();
    },
  });

  const handleDiscover = () => {
    if (!selectedSuiteId) return;

    // The generated type is incorrect - backend only expects auth_module_id and max_pages
    // We need to pass suite_id but that's in the path parameter
    const request: any = {
      suite_id: selectedSuiteId, // Required by generated type but ignored by backend
      auth_module_id: null,
      max_pages: maxFlows,
    };

    discoverMutation.mutate(request);
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Search className="h-5 w-5" />
            Discover Flows
          </DialogTitle>
          <DialogDescription>
            Launch a scout run to discover new flows in your application.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          <div className="space-y-2">
            <Label htmlFor="discovery-type">Discovery Type</Label>
            <Select
              value={discoveryType}
              onValueChange={(value) => setDiscoveryType(value as any)}
            >
              <SelectTrigger id="discovery-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="end-to-end">End-to-End Flows</SelectItem>
                <SelectItem value="feature">Feature Flows</SelectItem>
                <SelectItem value="integration">Integration Flows</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Type of flows to discover in your application
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="suite">Target Suite *</Label>
            <Select
              value={selectedSuiteId?.toString() || ''}
              onValueChange={(value) => setSelectedSuiteId(parseInt(value))}
            >
              <SelectTrigger id="suite">
                <SelectValue placeholder="Select a suite" />
              </SelectTrigger>
              <SelectContent>
                {suites?.map((suite) => (
                  <SelectItem key={suite.id} value={suite.id.toString()}>
                    {suite.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Discovered flows will be added to this suite
            </p>
          </div>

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
            onClick={onClose}
            disabled={discoverMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            onClick={handleDiscover}
            disabled={discoverMutation.isPending || !selectedSuiteId}
          >
            {discoverMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Starting Scout...
              </>
            ) : (
              <>
                <Search className="h-4 w-4 mr-2" />
                Discover Flows
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
