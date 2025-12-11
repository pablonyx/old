import React, { useState, useEffect } from 'react';
import { useDraftSteps } from '../context/DraftSteps';
import { StepDraft } from '@/generated';
import { toast } from 'sonner';

interface AiCommandModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function AiCommandModal({ isOpen, onClose }: AiCommandModalProps) {
  const [prompt, setPrompt] = useState('');
  const { setAdditionalSteps } = useDraftSteps();

  useEffect(() => {
    if (!isOpen) {
      setPrompt('');
    }
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;

    // Close modal immediately but set generating state
    onClose();

    // Show loading toast
    const toastId = toast.loading('AI is generating steps...', {
      duration: 10000, // 10 seconds
    });

    // Exact steps as specified, just fixing the timestamp to be Date objects
    // and adding values to the type fields and meaningful descriptions
    const predefinedSteps: StepDraft[] = [
      {"type":"NAVIGATE","payload":{"schema":"1.0.0","id":"c47799f2-9149-47e5-8c11-a3f72daeec29","type":"NAVIGATE","description":"Navigate to the practice login page","url":"https://practicetestautomation.com/practice-test-login/"},"timestamp":new Date("2025-05-19T17:32:37.868Z")},
      {"type":"TYPE","payload":{"schema":"1.0.0","id":"f8c44071-e5ef-49de-b86c-86883b673d6b","type":"TYPE","description":"Input username 'student' in the username field","targetDescription":"Username field","value":"student","playwright":{"locator":"#username"},"cache":{"selector":"#username","generatedSelectors":["#username"],"name":"username","attributes":{"type":"text","name":"username","id":"username","data-bbox":"412.5,542.5625,600,48","data-states":"{\"visible\":true,\"enabled\":true,\"editable\":true}","__states":{"visible":true,"enabled":true,"editable":true}},"boundingBox":[412,542,600,48]},"replaceContent":true},"timestamp":new Date("2025-05-19T17:32:45.721Z")},
      {"type":"TYPE","payload":{"schema":"1.0.0","id":"f8ded391-70e6-44b8-95ba-5d5431ebb259","type":"TYPE","description":"Type 'Password123' into the password field","targetDescription":"Password field","value":"Password123","playwright":{"locator":"input#password"},"cache":{"selector":"input#password","generatedSelectors":["input#password"],"name":"password","attributes":{"data-bbox":"412.5,649.5625,600,48","data-states":"{\"visible\":true,\"enabled\":true,\"editable\":true}","id":"password","name":"password","type":"password","__states":{"visible":true,"enabled":true,"editable":true}},"boundingBox":[412,649,600,48]}},"timestamp":new Date("2025-05-19T17:34:41.179Z")},
      {"type":"CLICK","payload":{"schema":"1.0.0","id":"223dc1ef-d099-4e6e-bff7-c973d423a9e9","type":"CLICK","description":"Press the submit button to log in","targetDescription":"Submit button","pressEnter":false,"playwright":{"locator":"#submit"},"cache":{"selector":"#submit","generatedSelectors":["#submit"],"attributes":{"class":"btn","data-bbox":"412.5,727.5625,127.609375,54","data-states":"{\"visible\":true,\"enabled\":true,\"editable\":false}","id":"submit","__text":"Submit","__states":{"visible":true,"enabled":true,"editable":false}},"boundingBox":[412,727,127,54]}},"timestamp":new Date("2025-05-19T17:34:59.352Z")},
      {"type":"AI_ASSERTION","payload":{"schema":"1.0.0","id":"6182e5ce-9217-448c-a54e-56670e16f928","type":"AI_ASSERTION","description":"Confirm successful login to the system","assertion":"we have logged in","contextType":"MULTIMODAL"},"timestamp":new Date("2025-05-19T17:35:10.164Z")}
    ];

    // Reset steps
    setAdditionalSteps([]);
    await new Promise(resolve => setTimeout(resolve, 7000));

    // Add steps one by one with a delay
    let currentSteps: StepDraft[] = [];
    for (let i = 0; i < predefinedSteps.length; i++) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      currentSteps = [...currentSteps, predefinedSteps[i]];
      setAdditionalSteps(currentSteps);
    }

    // Update toast after all steps are generated
    toast.success('AI generated 5 steps for login flow', {
      id: toastId,
      duration: 3000,
    });

  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/5 backdrop-blur-sm">
      <form onSubmit={handleSubmit} className="w-full max-w-2xl px-6">
        <input
          className="w-full rounded-full bg-white/80 px-6 py-4 text-base shadow-2xl
                     border border-4 border-neutral-200 placeholder-gray-500 backdrop-blur-sm transition outline-none"
          placeholder='Ask the AI… e.g. "Log in with user xyz"'
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          autoFocus
        />
      </form>
    </div>
  );
}
