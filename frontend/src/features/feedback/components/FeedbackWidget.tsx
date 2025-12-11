import { useState } from 'react';
import { FeedbackButton } from './FeedbackButton';
import { FeedbackForm } from './FeedbackForm';

export function FeedbackWidget() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="feedback-widget fixed bottom-4 right-4 z-50">
      {isOpen ? (
        <FeedbackForm onClose={() => setIsOpen(false)} />
      ) : (
        <FeedbackButton onClick={() => setIsOpen(true)} />
      )}
    </div>
  );
}
