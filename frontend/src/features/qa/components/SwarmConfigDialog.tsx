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
import { Slider } from '@/shared/ui/slider';
import { Switch } from '@/shared/ui/switch';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';
import { Card, CardContent } from '@/shared/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import {
  Bug,
  Zap,
  Smartphone,
  BookOpen,
  Shuffle,
  Users,
  Clock,
  DollarSign,
  Loader2,
  Shield
} from 'lucide-react';
import { useSwarmExecution } from '../hooks/useSwarmExecution';
import { useTests } from '@/features/tests/hooks';
import { cn } from '@/lib/utils';

interface SwarmConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suiteId: number;
  preselectedFlowIds: string[];
  onSuccess?: () => void;
}

const PERSONAS = [
  {
    id: 'speed_demon',
    name: 'Speed Demon',
    icon: Zap,
    description: 'Clicks fast, impatient, rage clicks on errors',
    color: 'text-orange-500',
  },
  {
    id: 'mobile_thumb',
    name: 'Mobile Thumb',
    icon: Smartphone,
    description: 'Fat-finger clicks, slow typing, mobile patterns',
    color: 'text-blue-500',
  },
  {
    id: 'careful_reader',
    name: 'Careful Reader',
    icon: BookOpen,
    description: 'Reads everything, methodical, low error tolerance',
    color: 'text-green-500',
  },
  {
    id: 'chaos_user',
    name: 'Chaos User',
    icon: Shuffle,
    description: 'Random actions, back button, refreshes often',
    color: 'text-purple-500',
  },
];

const PRESETS = [
  { id: 'quick', name: 'Quick Test', agents: 5, personas: ['speed_demon', 'mobile_thumb'] },
  { id: 'standard', name: 'Standard Test', agents: 25, personas: ['speed_demon', 'mobile_thumb', 'careful_reader', 'chaos_user'] },
  { id: 'thorough', name: 'Thorough Test', agents: 50, personas: ['speed_demon', 'mobile_thumb', 'careful_reader', 'chaos_user'] },
];

export function SwarmConfigDialog({
  open,
  onOpenChange,
  suiteId,
  preselectedFlowIds,
  onSuccess,
}: SwarmConfigDialogProps) {
  const router = useRouter();
  const [agentCount, setAgentCount] = useState(25);
  const [enabledPersonas, setEnabledPersonas] = useState(
    new Set(['speed_demon', 'mobile_thumb', 'careful_reader', 'chaos_user'])
  );
  const [preset, setPreset] = useState('standard');
  const [authModuleId, setAuthModuleId] = useState<number | null>(null);
  const [authVariables] = useState<Record<string, string>>({});

  // Fetch all tests and filter for auth modules
  const { data: allTests = [] } = useTests({ suite_id: suiteId });
  const authModules = allTests.filter((test: any) => test.is_auth_module);

  const { mutate: executeSwarm, isPending } = useSwarmExecution();

  const handlePresetChange = (presetId: string) => {
    setPreset(presetId);
    const selectedPreset = PRESETS.find(p => p.id === presetId);
    if (selectedPreset) {
      setAgentCount(selectedPreset.agents);
      setEnabledPersonas(new Set(selectedPreset.personas));
    }
  };

  const togglePersona = (personaId: string) => {
    const newPersonas = new Set(enabledPersonas);
    if (newPersonas.has(personaId)) {
      newPersonas.delete(personaId);
    } else {
      newPersonas.add(personaId);
    }
    setEnabledPersonas(newPersonas);
    setPreset('custom');
  };

  const handleExecute = () => {
    executeSwarm({
      suiteId,
      flow_ids: preselectedFlowIds,
      personas: Array.from(enabledPersonas),
      iterations_per_flow: 50,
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

  // Estimate time and cost
  const totalRuns = preselectedFlowIds.length * enabledPersonas.size * agentCount;
  const estimatedMinutes = Math.ceil(totalRuns * 2 / 60); // 2 seconds per run average
  const estimatedCost = (totalRuns * 0.001).toFixed(2); // $0.001 per run

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bug className="h-5 w-5" />
            Configure Swarm Test
          </DialogTitle>
          <DialogDescription>
            Test {preselectedFlowIds.length} flows with multiple personas in parallel
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Preset Selection */}
          <div className="space-y-2">
            <Label>Test Configuration</Label>
            <RadioGroup value={preset} onValueChange={handlePresetChange}>
              {PRESETS.map((p) => (
                <div key={p.id} className="flex items-center space-x-2">
                  <RadioGroupItem value={p.id} id={p.id} />
                  <Label htmlFor={p.id} className="flex-1 cursor-pointer">
                    <div className="flex items-center justify-between">
                      <span>{p.name}</span>
                      <span className="text-sm text-muted-foreground">
                        {p.agents} agents × {p.personas.length} personas
                      </span>
                    </div>
                  </Label>
                </div>
              ))}
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="custom" id="custom" />
                <Label htmlFor="custom">Custom Configuration</Label>
              </div>
            </RadioGroup>
          </div>

          {/* Agent Count */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="agent-count">Agents per Persona</Label>
              <span className="text-sm font-medium">{agentCount}</span>
            </div>
            <Slider
              id="agent-count"
              min={1}
              max={100}
              step={1}
              value={[agentCount]}
              onValueChange={(value) => {
                setAgentCount(value[0]);
                setPreset('custom');
              }}
            />
          </div>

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
            <p className="text-xs text-muted-foreground">
              Select an authentication module to use when running swarm tests
            </p>
          </div>

          {/* Personas */}
          <div className="space-y-2">
            <Label>Active Personas</Label>
            <div className="space-y-2">
              {PERSONAS.map((persona) => {
                const Icon = persona.icon;
                return (
                  <Card key={persona.id} className="cursor-pointer"
                    onClick={() => togglePersona(persona.id)}
                  >
                    <CardContent className="p-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <Icon className={cn("h-5 w-5", persona.color)} />
                          <div>
                            <p className="font-medium text-sm">{persona.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {persona.description}
                            </p>
                          </div>
                        </div>
                        <Switch
                          checked={enabledPersonas.has(persona.id)}
                          onCheckedChange={() => togglePersona(persona.id)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>

          {/* Summary */}
          <Card>
            <CardContent className="pt-6">
              <h4 className="text-sm font-medium mb-3">Test Summary</h4>
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground flex items-center gap-2">
                    <Users className="h-4 w-4" />
                    Total Test Runs
                  </span>
                  <span className="font-semibold">{totalRuns}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground flex items-center gap-2">
                    <Clock className="h-4 w-4" />
                    Estimated Time
                  </span>
                  <span className="font-semibold">~{estimatedMinutes} minutes</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground flex items-center gap-2">
                    <DollarSign className="h-4 w-4" />
                    Estimated Cost
                  </span>
                  <span className="font-semibold">${estimatedCost}</span>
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
            disabled={enabledPersonas.size === 0 || isPending}
          >
            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {isPending ? 'Starting Swarm...' : 'Start Swarm Test'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
