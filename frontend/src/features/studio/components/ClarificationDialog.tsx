'use client';

import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/shared/ui/dialog';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';
import { Label } from '@/shared/ui/label';
import { Input } from '@/shared/ui/input';
import { useState } from 'react';

interface ClarificationDialogProps {
  question: string;
  options?: string[];
  onAnswer: (answer: string) => void;
  onClose: () => void;
}

export function ClarificationDialog({ question, options, onAnswer, onClose }: ClarificationDialogProps) {
  const [selectedOption, setSelectedOption] = useState<string>(options?.[0] || '');
  const [customAnswer, setCustomAnswer] = useState('');

  const handleSubmit = () => {
    const answer = options ? selectedOption : customAnswer;
    if (answer) {
      onAnswer(answer);
      onClose();
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>AI Agent Needs Clarification</DialogTitle>
          <DialogDescription>{question}</DialogDescription>
        </DialogHeader>
        
        <div className="space-y-4 py-4">
          {options ? (
            <RadioGroup value={selectedOption} onValueChange={setSelectedOption}>
              {options.map((option, index) => (
                <div key={index} className="flex items-center space-x-2">
                  <RadioGroupItem value={option} id={`option-${index}`} />
                  <Label htmlFor={`option-${index}`} className="flex-1 cursor-pointer">
                    {option}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          ) : (
            <Input
              placeholder="Type your answer..."
              value={customAnswer}
              onChange={(e) => setCustomAnswer(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
            />
          )}
        </div>
        
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={options ? !selectedOption : !customAnswer}>
            Send Answer
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}