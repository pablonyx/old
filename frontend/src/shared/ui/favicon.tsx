import { useState } from 'react';
import { Globe } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getFaviconUrl } from '@/shared/utils/url';

interface FaviconProps {
  url: string;
  className?: string;
  size?: number;
}

export function Favicon({ url, className, size = 16 }: FaviconProps) {
  const [hasError, setHasError] = useState(false);
  const faviconUrl = getFaviconUrl(url);

  if (hasError || !faviconUrl) {
    return (
      <Globe
        className={cn("text-gray-400", className)}
        size={size}
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={faviconUrl}
      alt=""
      width={size}
      height={size}
      className={cn("inline-block", className)}
      onError={() => setHasError(true)}
    />
  );
}
