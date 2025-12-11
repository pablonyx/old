'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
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
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Card, CardContent } from '@/shared/ui/card';
import {
  Bug,
  Users,
  Clock,
  Calendar,
  Loader2,
  Shield,
  Infinity
} from 'lucide-react';
import { useSwarmExecution } from '../hooks/useSwarmExecution';
import { useTests } from '@/features/tests/hooks';
import { createDemoSwarmExecution } from '../demo/demoApi';
import { DEMO_MODE } from '@/lib/constants';

interface SwarmConfigModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suiteId: number;
  selectedFlowIds: string[];
  onSuccess?: () => void;
}

export function SwarmConfigModal({
  open,
  onOpenChange,
  suiteId,
  selectedFlowIds,
  onSuccess,
}: SwarmConfigModalProps) {
  const router = useRouter();
  const [agentsPerFlow, setAgentsPerFlow] = useState(10);
  const [isContinuous, setIsContinuous] = useState(false);
  const [isRecurring, setIsRecurring] = useState(false);
  const [frequency, setFrequency] = useState('daily');
  const [authModuleId, setAuthModuleId] = useState<number | null>(null);
  const [authVariables] = useState<Record<string, string>>({});

  // Fetch all tests and filter for auth modules
  const { data: allTests = [] } = useTests({ suite_id: suiteId });
  const authModules = allTests.filter((test: any) => test.is_auth_module);

  const { mutate: executeSwarm, isPending } = useSwarmExecution();

  const handleExecute = async () => {
    // Use demo execution if in demo mode
    if (DEMO_MODE) {
      try {
        const result = await createDemoSwarmExecution(suiteId, {
          flow_ids: selectedFlowIds,
          personas: ['speed_demon', 'mobile_thumb', 'careful_reader', 'chaos_user'],
          iterations_per_flow: isContinuous ? 1 : agentsPerFlow,
          auth_module_id: authModuleId,
          auth_module_variables: authModuleId ? authVariables : null,
        });

        if (result) {
          router.push(`/qa/suites/${suiteId}?tab=swarm&run=${result.swarm_job_id}`);
        }
        onOpenChange(false);
        onSuccess?.();
      } catch (error) {
        console.error('Demo swarm execution failed:', error);
      }
      return;
    }

    // Regular execution
    executeSwarm({
      suiteId,
      flow_ids: selectedFlowIds,
      personas: ['speed_demon', 'mobile_thumb', 'careful_reader', 'chaos_user'],
      iterations_per_flow: isContinuous ? 1 : agentsPerFlow,
      auth_module_id: authModuleId,
      auth_module_variables: authModuleId ? authVariables : null,
    }, {
      onSuccess: (data) => {
        router.push(`/qa/suites/${suiteId}?tab=swarm&run=${data.swarm_job_id}`);
        onOpenChange(false);
        onSuccess?.();
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bug className="h-5 w-5" />
            Configure Swarm Test
          </DialogTitle>
          <DialogDescription>
            Configure how to test the selected {selectedFlowIds.length} flow{selectedFlowIds.length !== 1 ? 's' : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Continuous Mode Toggle */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="continuous" className="flex items-center gap-2">
                <Infinity className="h-4 w-4" />
                Continuous Mode
              </Label>
              <Switch
                id="continuous"
                checked={isContinuous}
                onCheckedChange={(checked) => {
                  setIsContinuous(checked);
                  if (checked) {
                    setIsRecurring(false);
                  }
                }}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Continuously test flows with new agents spawning as previous ones complete
            </p>
          </div>

          {/* Agents per Flow - Hidden in continuous mode */}
          {!isContinuous && (
            <div className="space-y-2">
              <Label htmlFor="agents-per-flow">Number of agents per flow</Label>
              <Input
                id="agents-per-flow"
                type="number"
                min={1}
                max={100}
                value={agentsPerFlow}
                onChange={(e) => setAgentsPerFlow(parseInt(e.target.value) || 1)}
              />
              <p className="text-xs text-muted-foreground">
                Each flow will be tested by this many parallel agents
              </p>
            </div>
          )}

          {/* Auth Module Selection */}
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
          </div>

          {/* Recurring Schedule - Hidden in continuous mode */}
          {!isContinuous && (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="recurring">Recurring Schedule</Label>
                  <Switch
                    id="recurring"
                    checked={isRecurring}
                    onCheckedChange={setIsRecurring}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  {isRecurring
                    ? 'Tests will run on a schedule'
                    : 'Test will run once immediately'}
                </p>
              </div>

              {/* Frequency (if recurring) */}
              {isRecurring && (
                <div className="space-y-2">
                  <Label htmlFor="frequency">Frequency</Label>
                  <Select value={frequency} onValueChange={setFrequency}>
                    <SelectTrigger id="frequency">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="hourly">
                        <div className="flex items-center gap-2">
                          <Clock className="h-4 w-4" />
                          Hourly
                        </div>
                      </SelectItem>
                      <SelectItem value="daily">
                        <div className="flex items-center gap-2">
                          <Calendar className="h-4 w-4" />
                          Daily
                        </div>
                      </SelectItem>
                      <SelectItem value="weekly">
                        <div className="flex items-center gap-2">
                          <Calendar className="h-4 w-4" />
                          Weekly
                        </div>
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </>
          )}

          {/* Summary */}
          <Card>
            <CardContent className="pt-6">
              <h4 className="text-sm font-medium mb-3">Test Summary</h4>
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground flex items-center gap-2">
                    <Users className="h-4 w-4" />
                    Test Configuration
                  </span>
                  <span className="font-semibold">
                    {isContinuous ? (
                      'Continuous testing'
                    ) : (
                      `${selectedFlowIds.length} flows × ${agentsPerFlow} agents = ${selectedFlowIds.length * agentsPerFlow} runs`
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground flex items-center gap-2">
                    <Clock className="h-4 w-4" />
                    Schedule
                  </span>
                  <span className="font-semibold">
                    {isContinuous
                      ? 'Continuous (∞)'
                      : isRecurring
                        ? `Recurring ${frequency}`
                        : 'One-time run'}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Cancel
          </Button>
          <Button
            onClick={handleExecute}
            disabled={isPending}
          >
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isPending ? 'Starting Swarm...' : 'Start Swarm Test'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
