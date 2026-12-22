import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type * as React from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogPortal = DialogPrimitive.Portal;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({ className, children, showCloseButton = true, ...props }: DialogPrimitive.DialogContentProps & { children: ReactNode; showCloseButton?: boolean; ref?: React.Ref<HTMLDivElement> }) {
  return (
    <DialogPortal>
      <DialogPrimitive.Overlay className='ios-dialog-overlay fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]' />
      <DialogPrimitive.Content
        data-slot='dialog-content'
        className={cn('ios-dialog fixed z-50 w-[calc(100%-2rem)] max-w-lg rounded-[20px] border border-border bg-card p-6 shadow-xl', className)}
        {...props}
      >
        <div className='ios-sheet-handle' aria-hidden='true'/>
        {children}
        {showCloseButton && <DialogPrimitive.Close aria-label='关闭' className='absolute right-3 top-3 flex size-9 items-center justify-center rounded-full bg-muted/70 text-muted-foreground hover:bg-secondary'>
          <X className='size-4' />
        </DialogPrimitive.Close>}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-2 text-left', className)} {...props} />;
}

export function DialogTitle({ className, ...props }: DialogPrimitive.DialogTitleProps) {
  return <DialogPrimitive.Title className={cn('text-lg font-semibold', className)} {...props} />;
}

export function DialogDescription({ className, ...props }: DialogPrimitive.DialogDescriptionProps) {
  return <DialogPrimitive.Description className={cn('text-sm text-muted-foreground', className)} {...props} />;
}
