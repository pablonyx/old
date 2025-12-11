import { useState, useRef, useEffect } from 'react';
import { X } from 'lucide-react';
import { useFeedback } from '../hooks/useFeedback';
import html2canvas from 'html2canvas-pro';

interface FeedbackFormProps {
  onClose: () => void;
}

export function FeedbackForm({ onClose }: FeedbackFormProps) {
  const [message, setMessage] = useState('');
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const { submitFeedback, isSubmitting } = useFeedback();
  const formRef = useRef<HTMLDivElement>(null);

  // Capture screenshot silently when form opens
  useEffect(() => {
    captureScreenshot();
  }, []);

  const captureScreenshot = async () => {
    try {
      // Hide the feedback form during capture
      if (formRef.current) {
        formRef.current.style.display = 'none';
      }

      let dataUrl: string | null = null;

      try {
        // Find the main scrollable content area
        const scrollableArea = document.querySelector('.flex-grow.overflow-y-auto') ||
                               document.querySelector('main .overflow-y-auto') ||
                               document.querySelector('[class*="overflow-y-auto"]') ||
                               document.body;

        // Get the full scrollable height
        const targetElement = scrollableArea as HTMLElement;
        const fullHeight = targetElement.scrollHeight;
        const fullWidth = targetElement.scrollWidth || window.innerWidth;

        // Capture the full scrollable content
        const canvas = await html2canvas(targetElement, {
          logging: false,
          useCORS: true,
          allowTaint: true,
          scale: 0.8, // Slightly reduce for performance and file size
          backgroundColor: '#ffffff',
          imageTimeout: 10000, // 10 second timeout for larger captures
          width: fullWidth,
          height: fullHeight,
          windowWidth: fullWidth,
          windowHeight: fullHeight,
          onclone: (clonedDoc) => {
            // Remove problematic elements
            const selectors = [
              'video',
              'iframe',
              '.feedback-widget' // Don't capture ourselves
            ];
            selectors.forEach(selector => {
              clonedDoc.querySelectorAll(selector).forEach(el => {
                (el as HTMLElement).style.display = 'none';
              });
            });
          }
        });

        dataUrl = canvas.toDataURL('image/png', 0.8); // Use compression
      } catch (html2canvasError) {
        // If html2canvas fails, try a simpler approach
        console.warn('html2canvas failed, trying fallback', html2canvasError);

        // Create a simple text representation as fallback
        const pageInfo = {
          title: document.title,
          url: window.location.href,
          timestamp: new Date().toISOString(),
          userAgent: navigator.userAgent.substring(0, 100)
        };

        // Create a simple canvas with page info
        const fallbackCanvas = document.createElement('canvas');
        fallbackCanvas.width = 400;
        fallbackCanvas.height = 200;
        const ctx = fallbackCanvas.getContext('2d');

        if (ctx) {
          ctx.fillStyle = '#f3f4f6';
          ctx.fillRect(0, 0, 400, 200);
          ctx.fillStyle = '#000';
          ctx.font = '14px Arial';
          ctx.fillText('Screenshot unavailable', 20, 30);
          ctx.font = '12px Arial';
          ctx.fillText(`Page: ${pageInfo.title}`, 20, 60);
          ctx.fillText(`URL: ${pageInfo.url.substring(0, 40)}...`, 20, 80);
          ctx.fillText(`Time: ${new Date().toLocaleString()}`, 20, 100);

          dataUrl = fallbackCanvas.toDataURL('image/png');
        }
      }

      // Show the form again
      if (formRef.current) {
        formRef.current.style.display = '';
      }

      if (dataUrl) {
        setScreenshot(dataUrl);
      } else {
        throw new Error('Could not capture screenshot');
      }
    } catch (error) {
      console.error('Failed to capture screenshot:', error);
      setScreenshot(null);
      // Don't show warning - user can still submit without screenshot
    }
  };

  const handleSubmit = async () => {
    await submitFeedback({
      message,
      type: 'feedback',
      screenshot: screenshot,
    });
    setMessage('');
    onClose();
  };

  return (
    <div
      ref={formRef}
      className="w-80 bg-white rounded-lg border border-gray-200 shadow-sm p-4"
    >
      <div className="flex justify-between items-center mb-3">
        <h3 className="text-sm font-medium text-gray-900">Feedback</h3>
        <button
          onClick={onClose}
          className="p-1 hover:bg-gray-100 rounded transition-colors"
          aria-label="Close feedback form"
        >
          <X className="w-4 h-4 text-gray-400" />
        </button>
      </div>

      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder="Share your feedback..."
        className="w-full h-24 p-2 text-sm border border-gray-200 rounded resize-none focus:outline-none focus:ring-1 focus:ring-gray-300 focus:border-gray-300"
        autoFocus
      />

      <button
        onClick={handleSubmit}
        disabled={!message.trim() || isSubmitting}
        className="w-full mt-3 py-2 bg-gray-900 text-white text-sm rounded font-medium disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-800 transition-colors"
      >
        {isSubmitting ? 'Sending...' : 'Submit'}
      </button>
    </div>
  );
}
