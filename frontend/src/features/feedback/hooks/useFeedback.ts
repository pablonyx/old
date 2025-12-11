import { useState } from 'react';
import { submitFeedback, FeedbackCreateTypeEnum } from '../api';
import { toast } from 'sonner';

interface FeedbackData {
  message: string;
  type: 'bug' | 'feedback';
  screenshot: string | null;
}

export function useFeedback() {
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmitFeedback = async (data: FeedbackData) => {
    setIsSubmitting(true);
    try {
      // Collect additional context
      const context = {
        url: window.location.href,
        user_agent: navigator.userAgent,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        timestamp: new Date().toISOString(),
      };

      // Collect recent console errors (last 10)
      const consoleErrors = (window as any).__feedbackConsoleErrors || [];

      await submitFeedback({
        message: data.message,
        type: data.type === 'bug' ? FeedbackCreateTypeEnum.Bug : FeedbackCreateTypeEnum.Feedback,
        screenshot: data.screenshot,
        context,
        console_errors: consoleErrors.slice(-10).map((err: any) => ({
          message: err.message,
          timestamp: err.timestamp,
        })),
      });

      toast.success('Feedback sent!', {
        description: 'Thank you for your feedback. We\'ll look into it.',
      });
    } catch (error) {
      console.error('Failed to submit feedback:', error);
      toast.error('Failed to send feedback', {
        description: 'Please try again later.',
      });
      throw error;
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    submitFeedback: handleSubmitFeedback,
    isSubmitting,
  };
}

// Capture console errors globally
if (typeof window !== 'undefined') {
  (window as any).__feedbackConsoleErrors = [];
  const originalError = console.error;
  console.error = (...args) => {
    (window as any).__feedbackConsoleErrors.push({
      message: args.join(' '),
      timestamp: new Date().toISOString(),
    });
    originalError.apply(console, args);
  };
}
