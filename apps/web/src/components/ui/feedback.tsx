"use client";

import { useT } from "@/lib/surface";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-[skeleton_1.4s_ease-in-out_infinite] rounded-lg bg-[#e6ebf2]", className)} />;
}

const TONES = {
  neutral: "bg-hush text-body",
  info: "bg-cyan-wash text-cyan-ink",
  success: "bg-success-wash text-success",
  warning: "bg-warning-wash text-warning",
  critical: "bg-critical-wash text-critical",
} as const;

export type Tone = keyof typeof TONES;

export function Tag({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold", TONES[tone], className)}>
      {children}
    </span>
  );
}

export function Empty({ title, body, children, className }: { title: string; body?: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("px-5 py-10 text-center", className)}>
      <p className="font-semibold">{title}</p>
      {body && <p className="mx-auto mt-1 max-w-[38ch] text-sm text-muted">{body}</p>}
      {children && <div className="mt-5 flex justify-center">{children}</div>}
    </div>
  );
}

export function Failed({ onRetry }: { onRetry: () => void }) {
  const { t } = useT();
  return (
    <div role="alert">
      <Empty title={t("state.failed")} body={t("state.failedBody")}>
        <Button look="outline" onClick={onRetry}>
          {t("do.retry")}
        </Button>
      </Empty>
    </div>
  );
}
