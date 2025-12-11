'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Credenza,
  CredenzaContent,
  CredenzaHeader,
  CredenzaTitle,
  CredenzaDescription,
  CredenzaFooter,
} from '@shared/ui/credenza';
import { Button } from '@shared/ui/button';
import { Input } from '@shared/ui/input';
import { Label } from '@shared/ui/label';
import { Globe } from 'lucide-react';

interface UrlInputModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  redirectPath?: string;
  onUrlSubmit?: (url: string) => void;
}

export function UrlInputModal({
  isOpen,
  onOpenChange,
  title = 'Enter Website URL',
  description = 'Enter the root URL of the website you want to test.',
  redirectPath = '/studio',
  onUrlSubmit,
}: UrlInputModalProps) {
  const [url, setUrl] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    // Basic validation
    if (!url.trim()) {
      setError('Please enter a URL');
      return;
    }

    let formattedUrl = url.trim();

    // Add https:// if no protocol is specified
    if (!/^https?:\/\//i.test(formattedUrl)) {
      formattedUrl = `https://${formattedUrl}`;
    }

    try {
      // Validate URL format
      new URL(formattedUrl);

      setIsSubmitting(true);

      // Either call the callback or redirect
      if (onUrlSubmit) {

        onUrlSubmit(formattedUrl);
      } else {
        // Add URL as query parameter and redirect
        const encodedUrl = encodeURIComponent(formattedUrl);
        router.push(`${redirectPath}?url=${encodedUrl}`);
      }

      onOpenChange(false);
      setUrl('');
    } catch {
      setError('Please enter a valid URL');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Credenza open={isOpen} onOpenChange={onOpenChange}>
      <CredenzaContent className="p-6 bg-white sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <CredenzaHeader>
            <CredenzaTitle>{title}</CredenzaTitle>
            <CredenzaDescription>{description}</CredenzaDescription>
          </CredenzaHeader>

          <div className="mt-4 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="website-url">Website URL</Label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
                  <Globe size={16} className="text-neutral-400" />
                </div>
                <Input
                  id="website-url"
                  type="text"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://example.com"
                  className="pl-10"
                  autoFocus
                />
              </div>
              {error && <p className="text-sm text-red-500">{error}</p>}
              <p className="text-xs text-neutral-500">
                The URL should be the homepage or root of the website you want to test.
              </p>
            </div>
          </div>

          <CredenzaFooter className="mt-6">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Loading...' : 'Continue'}
            </Button>
          </CredenzaFooter>
        </form>
      </CredenzaContent>
    </Credenza>
  );
}
