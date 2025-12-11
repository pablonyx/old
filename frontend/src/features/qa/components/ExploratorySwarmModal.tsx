'use client';

import { useState } from 'react';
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
import { Textarea } from '@/shared/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Card, CardContent } from '@/shared/ui/card';
import {
  Compass,
  Users,
  Clock,
  Shield,
  AlertCircle
} from 'lucide-react';
import { toast } from 'sonner';

interface ExploratorySwarmModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suiteId: number;
}

export function ExploratorySwarmModal({
  open,
  onOpenChange,
  suiteId: _suiteId,
}: ExploratorySwarmModalProps) {
  const [numberOfAgents, setNumberOfAgents] = useState(5);
  const [instructions, setInstructions] = useState('');
  const [maxDuration, setMaxDuration] = useState(30);
  const [authModuleId, setAuthModuleId] = useState<number | null>(null);

  const handleExecute = () => {
    // This is just a paper/mockup version
    toast.info('Exploratory swarm execution is not yet implemented. This is a preview of the feature.');
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Compass className="h-5 w-5" />
            Exploratory Swarm Test
          </DialogTitle>
          <DialogDescription>
            Launch autonomous agents to explore your application and discover potential issues
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Number of Agents */}
          <div className="space-y-2">
            <Label htmlFor="agents" className="flex items-center gap-2">
              <Users className="h-4 w-4" />
              Number of Exploration Agents
            </Label>
            <Input
              id="agents"
              type="number"
              min={1}
              max={50}
              value={numberOfAgents}
              onChange={(e) => setNumberOfAgents(parseInt(e.target.value) || 1)}
            />
            <p className="text-xs text-muted-foreground">
              Agents will explore different paths simultaneously
            </p>
          </div>

          {/* Instructions (Optional) */}
          <div className="space-y-2">
            <Label htmlFor="instructions">
              Instructions (Optional)
            </Label>
            <Textarea
              id="instructions"
              placeholder="Provide any instructions for the agents..."
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="min-h-[100px]"
            />
            <p className="text-xs text-muted-foreground">
              Tell the agents what to do, or leave blank for open-ended exploration
            </p>
          </div>

          {/* Max Duration */}
          <div className="space-y-2">
            <Label htmlFor="duration" className="flex items-center gap-2">
              <Clock className="h-4 w-4" />
              Maximum Duration (minutes)
            </Label>
            <Select value={maxDuration.toString()} onValueChange={(v) => setMaxDuration(parseInt(v))}>
              <SelectTrigger id="duration">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="15">15 minutes</SelectItem>
                <SelectItem value="30">30 minutes</SelectItem>
                <SelectItem value="60">1 hour</SelectItem>
                <SelectItem value="120">2 hours</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Auth Module Selection */}
          <div className="space-y-2">
            <Label htmlFor="auth-module">Authentication (Optional)</Label>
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
                <SelectItem value="demo-auth">
                  <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-green-600" />
                    Demo Auth Module
                  </div>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>


          {/* Summary Card */}
          <Card className="border-blue-200 bg-blue-50/50">
            <CardContent className="pt-6">
              <h4 className="text-sm font-medium mb-3 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-blue-600" />
                What will happen
              </h4>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>• {numberOfAgents} agents will explore your application autonomously</p>
                <p>• They will discover and document user flows automatically</p>
                <p>• Any bugs or issues found will be recorded with video replay</p>
                <p>• Exploration will stop after {maxDuration} minutes</p>
                {instructions && <p>• Instructions: &ldquo;{instructions}&rdquo;</p>}
              </div>
            </CardContent>
          </Card>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleExecute}>
            <Compass className="mr-2 h-4 w-4" />
            Start Exploration
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
