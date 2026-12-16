"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useT } from "@/lib/surface";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

/** A bottom sheet on phones and a centred dialog on larger screens. */
export function Sheet({ open, onOpenChange, title, description, children, footer, className }: Props) {
  const { t } = useT();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-overlay fixed inset-0 z-50 bg-navy-deep/45" />
        <Dialog.Content
          aria-describedby={description ? undefined : ""}
          className={cn(
            "sheet-content fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] flex-col rounded-t-[20px] bg-white shadow-float outline-none",
            "sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[min(480px,calc(100vw-48px))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[16px]",
            className,
          )}
        >
          <div className="flex items-start gap-4 px-5 pb-3 pt-5 sm:px-6">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-lg font-bold leading-snug">{title}</Dialog.Title>
              {description && (
                <Dialog.Description className="mt-1 text-sm text-muted">{description}</Dialog.Description>
              )}
            </div>
            <Dialog.Close
              className="-mr-2 -mt-1 grid size-9 place-items-center rounded-full text-muted hover:bg-hush"
              aria-label={t("do.close")}
            >
              <X className="size-5" aria-hidden />
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 sm:px-6">{children}</div>
          {footer && (
            <div className="border-t border-line px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 sm:px-6">
              {footer}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
