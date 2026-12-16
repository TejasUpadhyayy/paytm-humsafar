"use client";

import { AnimatePresence, motion } from "motion/react";
import { CircleAlert, CircleCheck, Info, ShieldAlert, X } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { useToasts, type Toast } from "@/lib/store";
import { useT } from "@/lib/surface";
import { cn } from "@/lib/utils";

const ICONS = { success: CircleCheck, info: Info, warning: CircleAlert, critical: ShieldAlert };
const COLOURS = {
  success: "text-success-mark",
  info: "text-cyan-ink",
  warning: "text-warning-mark",
  critical: "text-critical-mark",
};

function Item({ toast }: { toast: Toast }) {
  const { t } = useT();
  const dismiss = useToasts((s) => s.dismiss);
  const Icon = ICONS[toast.tone];
  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), toast.href ? 7000 : 4500);
    return () => clearTimeout(timer);
  }, [toast, dismiss]);
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: -18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10, transition: { duration: 0.15 } }}
      transition={{ type: "spring", bounce: 0.12, duration: 0.45 }}
      className="pointer-events-auto flex items-start gap-3 rounded-[12px] border border-line bg-white py-3 pl-3.5 pr-2 shadow-float"
    >
      <Icon className={cn("mt-0.5 size-5 shrink-0", COLOURS[toast.tone])} aria-hidden />
      {toast.href ? (
        <Link href={toast.href} onClick={() => dismiss(toast.id)} className="min-w-0 flex-1 text-sm font-semibold leading-snug">
          {toast.text}
        </Link>
      ) : (
        <p className="min-w-0 flex-1 text-sm font-semibold leading-snug">{toast.text}</p>
      )}
      <button
        type="button"
        onClick={() => dismiss(toast.id)}
        aria-label={t("do.close")}
        className="grid size-7 shrink-0 place-items-center rounded-full text-faint hover:bg-hush hover:text-ink"
      >
        <X className="size-4" aria-hidden />
      </button>
    </motion.li>
  );
}

export function Toaster() {
  const items = useToasts((s) => s.items);
  return (
    <ul
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-3 z-[60] flex flex-col gap-2 sm:left-auto sm:right-5 sm:top-5 sm:w-[380px]"
    >
      <AnimatePresence initial={false}>
        {items.map((toast) => (
          <Item key={toast.id} toast={toast} />
        ))}
      </AnimatePresence>
    </ul>
  );
}
