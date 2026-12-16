"use client";

import { motion } from "motion/react";
import { cn } from "@/lib/utils";

export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.26, ease: [0.22, 0.8, 0.28, 1] }}
      className={cn("mx-auto w-full max-w-[1120px] px-4 pb-8 pt-5 sm:px-6 lg:px-8 lg:pt-8", className)}
    >
      {children}
    </motion.div>
  );
}

export function PageTitle({ title, body, aside }: { title: React.ReactNode; body?: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 lg:mb-6">
      <div className="min-w-0">
        <h1 className="text-[1.5rem] font-extrabold leading-tight tracking-[-0.02em] lg:text-[1.75rem]">{title}</h1>
        {body && <p className="mt-1.5 max-w-[62ch] text-[0.9375rem] text-muted">{body}</p>}
      </div>
      {aside}
    </div>
  );
}
