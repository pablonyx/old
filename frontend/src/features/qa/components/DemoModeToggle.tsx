'use client';

import { useState, useEffect } from 'react';
import { Switch } from '@/shared/ui/switch';
import { Label } from '@/shared/ui/label';
import { Sparkles } from 'lucide-react';

export function DemoModeToggle() {
  const [demoMode, setDemoMode] = useState(true);

  useEffect(() => {
    // Load initial state
    const stored = localStorage.getItem('qa_demo_mode');
    setDemoMode(stored !== 'false');
  }, []);

  const handleToggle = (checked: boolean) => {
    setDemoMode(checked);
    localStorage.setItem('qa_demo_mode', checked.toString());
    // Reload to apply changes
    window.location.reload();
  };

  return (
    <div className="flex items-center gap-2 px-4 py-2 border rounded-lg bg-muted/50">
      <Sparkles className="h-4 w-4 text-muted-foreground" />
      <Label htmlFor="demo-mode" className="text-sm">Demo Mode</Label>
      <Switch
        id="demo-mode"
        checked={demoMode}
        onCheckedChange={handleToggle}
        className="scale-75"
      />
    </div>
  );
}
