'use client';

import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Slider } from '@/shared/ui/slider';
import { AlertCircle, Loader2, Search } from 'lucide-react';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { useCreateScoutRun } from '../hooks/useScoutRuns';

interface ScoutRunDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ScoutRunDialog({ isOpen, onClose }: ScoutRunDialogProps) {
  const [url, setUrl] = useState('');
  const [maxPages, setMaxPages] = useState([30]);
  const [maxTime, setMaxTime] = useState([5]);
  const [crawlStrategy, setCrawlStrategy] = useState('breadth_first');
  const [error, setError] = useState('');

  const { mutate: startScoutRun, isPending } = useCreateScoutRun();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    // Validate URL
    try {
      new URL(url);
    } catch {
      setError('Please enter a valid URL');
      return;
    }

    startScoutRun({
      entry_url: url,
      max_pages: maxPages[0],
      max_time_minutes: maxTime[0],
      crawl_strategy: crawlStrategy,
    }, {
      onSuccess: () => {
        onClose();
        // Reset form
        setUrl('');
        setMaxPages([30]);
        setMaxTime([5]);
        setCrawlStrategy('breadth_first');
        setError('');
      },
      onError: (err: any) => {
        setError(err.message || 'Failed to start scout run');
      },
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Search className="h-5 w-5" />
              Start Scout Run
            </DialogTitle>
            <DialogDescription>
              Scout will autonomously explore your website to discover user flows and potential issues.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="url">Website URL</Label>
              <Input
                id="url"
                type="url"
                placeholder="https://example.com"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="strategy">Crawl Strategy</Label>
              <Select value={crawlStrategy} onValueChange={setCrawlStrategy}>
                <SelectTrigger id="strategy">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="breadth_first">
                    <div>
                      <div className="font-medium">Breadth First</div>
                      <div className="text-xs text-muted-foreground">
                        Explore all pages at each level before going deeper
                      </div>
                    </div>
                  </SelectItem>
                  <SelectItem value="depth_first">
                    <div>
                      <div className="font-medium">Depth First</div>
                      <div className="text-xs text-muted-foreground">
                        Follow paths deeply before exploring siblings
                      </div>
                    </div>
                  </SelectItem>
                  <SelectItem value="smart">
                    <div>
                      <div className="font-medium">Smart (AI-guided)</div>
                      <div className="text-xs text-muted-foreground">
                        Let AI decide which paths are most interesting
                      </div>
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Max Pages to Explore</Label>
                <span className="text-sm text-muted-foreground">{maxPages[0]}</span>
              </div>
              <Slider
                value={maxPages}
                onValueChange={setMaxPages}
                min={10}
                max={100}
                step={10}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Max Time (minutes)</Label>
                <span className="text-sm text-muted-foreground">{maxTime[0]}</span>
              </div>
              <Slider
                value={maxTime}
                onValueChange={setMaxTime}
                min={1}
                max={30}
                step={1}
              />
            </div>

            {error && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Starting...
                </>
              ) : (
                <>
                  <Search className="mr-2 h-4 w-4" />
                  Start Scout
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
