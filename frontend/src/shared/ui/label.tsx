'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
export interface LabelProps extends React.LabelHTMLAttributes<HTMLLabelElement> {
  padded?: boolean;
}

const Label = React.forwardRef<HTMLLabelElement, LabelProps>(
  ({ className, padded, ...props }, ref) => {
    return (
      <label
        ref={ref}
        className={cn(
          'text-sm font-medium text-gray-900 leading-none block',
          padded ? 'mb-2': 'my-auto',
          className
        )}
        {...props}
      />
    );
  }
);
Label.displayName = 'Label';

export { Label };
