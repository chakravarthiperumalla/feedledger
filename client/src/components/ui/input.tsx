import { forwardRef } from 'react';
import { cn } from '@/lib/cn';

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'h-11 w-full rounded-md border border-paper-edge bg-paper px-3 text-base text-ink',
        'focus:border-brand focus:outline-2 focus:outline-brand',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
