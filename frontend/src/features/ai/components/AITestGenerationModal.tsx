'use client';

import { useState, useMemo, useEffect } from 'react';
import { Sparkles, Info, Loader2, Check, X } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Textarea } from '@/shared/ui/textarea';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';
import { Checkbox } from '@/shared/ui/checkbox';
import { SingleSelect } from '@/features/tests/components/form-components/SingleSelect';
import { generateTestWithAI } from '@/features/ai/api';
import { toast } from 'sonner';
import { useTests } from '@/features/tests/hooks';
import { useDraftWebSocket } from '@/features/ai/hooks/useDraftWebSocket';
import { useSuite } from '@/features/suites';
interface AITestGenerationModalProps {
  isOpen: boolean;
  onClose: () => void;
  suiteId: number;
}

export function AITestGenerationModal({
  isOpen,
  onClose,
  suiteId,
}: AITestGenerationModalProps) {
  const [goal, setGoal] = useState('');
  const [explorationDepth, setExplorationDepth] = useState<'basic' | 'thorough'>('basic');
  const [loading, setLoading] = useState(false);

  // Auth module state
  const [startFromLoggedInState, setStartFromLoggedInState] = useState(false);
  const [authModuleId, setAuthModuleId] = useState<number | null>(null);
  const [authStatus, setAuthStatus] = useState<'pending' | 'running' | 'completed' | 'failed'>('pending');

  // Generation tracking
  const [currentJobId, setCurrentJobId] = useState<string | null>(null);

  const { data: suite } = useSuite(suiteId);
  const { data: allTests = [] } = useTests();

  // Prepare auth module options
  const authModuleOptions = useMemo(() =>
    allTests
      .filter(test => test.is_auth_module && (!suiteId || test.suite?.id === suiteId))
      .map(test => ({
        value: test.id,
        label: test.name,
      })),
    [allTests, suiteId]
  );

  // WebSocket connection for real-time updates
  const { events } = useDraftWebSocket(currentJobId || '');

  // Listen for auth module events
  useEffect(() => {
    if (!currentJobId || !events.length) return;

    const latestEvent = events[events.length - 1];

    if (latestEvent.event === 'auth_module_starting') {
      setAuthStatus('running');
    } else if (latestEvent.event === 'auth_module_completed') {
      setAuthStatus('completed');
    } else if (latestEvent.event === 'auth_module_failed') {
      setAuthStatus('failed');
    }
  }, [events, currentJobId]);

  const handleGenerate = async () => {
    setLoading(true);
    setAuthStatus('pending');

    try {
      const response = await generateTestWithAI({
        goal,
        base_url: suite?.base_url || undefined,
        suite_id: suiteId,
        start_from_logged_in_state: startFromLoggedInState,
        auth_module_id: startFromLoggedInState ? authModuleId || undefined : undefined,
      });

      // Set job ID to start listening for WebSocket events
      setCurrentJobId(response.job_id);

      toast.info('Test generation started');

      onClose();
    } catch {
      toast.error('Generation failed');
      setAuthStatus('failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader className="pb-6">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-purple-100 rounded-lg">
              <Sparkles className="h-6 w-6 text-purple-600" />
            </div>
            <div>
              <DialogTitle className="text-xl">Generate Test with AI</DialogTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Describe what you want to test and AI will explore your app to create it
              </p>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-6">
          {/* Primary Input - Business Goal */}
          <div className="space-y-2">
            <Label padded className="text-base font-medium">
              What should this test verify? *
            </Label>
            <Textarea
              placeholder="Example: Verify that a user can successfully add items to cart, apply a discount code, and complete checkout with credit card payment"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              rows={3}
              className="resize-none text-sm"
            />
            <p className="text-xs text-muted-foreground">
              Be specific about the expected outcome and any important steps
            </p>
          </div>
          {/* Configuration Section */}
          <div className="border rounded-lg p-4 space-y-4 bg-gray-50">
            <h3 className="text-sm font-medium">Configuration</h3>


            {/* Auth Module Configuration */}
            <div className="space-y-3">
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="start-logged-in"
                  checked={startFromLoggedInState}
                  onCheckedChange={(checked) => setStartFromLoggedInState(checked === true)}
                />
                <Label htmlFor="start-logged-in" className="text-sm cursor-pointer">
                  Start from logged-in state
                </Label>
              </div>
              {startFromLoggedInState && (
                <div className="ml-6 space-y-2">
                  <SingleSelect
                    value={authModuleId?.toString()}
                    onChange={(value) => setAuthModuleId(value ? Number(value) : null)}
                    options={authModuleOptions}
                    placeholder="Select a login test"
                  />
                  <p className="text-xs text-muted-foreground">
                    The selected login test will run first to authenticate, then AI will generate steps for your goal.
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label padded className="text-sm">Exploration Depth</Label>
              <RadioGroup value={explorationDepth} onValueChange={(value: any) => setExplorationDepth(value)}>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="basic" id="basic" />
                  <Label htmlFor="basic" className="text-sm font-normal cursor-pointer">
                    Basic (faster, ~2-3 min)
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="thorough" id="thorough" />
                  <Label htmlFor="thorough" className="text-sm font-normal cursor-pointer">
                    Thorough (comprehensive, ~5-10 min)
                  </Label>
                </div>
              </RadioGroup>
            </div>
          </div>

          {/* Loading Status */}
          {loading && (
            <Alert>
              <div className="space-y-2">
                {startFromLoggedInState && (
                  <div className="flex items-center gap-2 text-sm">
                    {authStatus === 'running' && <Loader2 className="h-4 w-4 animate-spin" />}
                    {authStatus === 'completed' && <Check className="h-4 w-4 text-green-600" />}
                    {authStatus === 'failed' && <X className="h-4 w-4 text-red-600" />}
                    <span>
                      {authStatus === 'running' && 'Running login test...'}
                      {authStatus === 'completed' && 'Login completed, generating test...'}
                      {authStatus === 'failed' && 'Login failed'}
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-2 text-sm">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {authStatus === 'completed' || !startFromLoggedInState
                      ? 'AI exploring application...'
                      : 'Preparing authentication...'}
                  </span>
                </div>
              </div>
            </Alert>
          )}

          {!loading && (
            <Alert>
              <Info className="h-4 w-4" />
              <AlertDescription>
                {startFromLoggedInState ? (
                  <>
                    AI will first run your selected login test to authenticate, then explore your application
                    and generate test steps automatically. You can review and edit the test before saving.
                  </>
                ) : (
                  <>
                    AI will explore your application, understand the flow, and generate test steps automatically.
                    You can review and edit the test before saving.
                  </>
                )}
              </AlertDescription>
            </Alert>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              onClick={handleGenerate}
              disabled={!goal.trim() || loading || (startFromLoggedInState && !authModuleId)}
              className="min-w-[120px]"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  {startFromLoggedInState ? 'Authenticating & Generating...' : 'Generating...'}
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 mr-2" />
                  Generate Test
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
