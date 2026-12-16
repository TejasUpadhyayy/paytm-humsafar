"use client";

import { AnimatePresence, motion } from "motion/react";
import { Check, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useErrorText, useT } from "@/lib/surface";
import { ApiError } from "@/lib/api";
import type { Params } from "@/lib/types";
import { cn } from "@/lib/utils";

const STAGES = ["history", "commitments", "liquidity", "permissions", "handover"] as const;
type Stage = (typeof STAGES)[number];

export interface StageEvent {
  stage: Stage | "ready" | "error";
  status?: "running" | "done";
  ms?: number;
  params?: Params;
  plan_id?: string;
  code?: string;
}

/** The server is often faster than anyone can read, so finished results are shown one at a time. */
const READING_PAUSE = 420;

interface Props {
  name: string;
  events: StageEvent[];
  onOpen: (planId: string) => void;
  onRetry: () => void;
}

/** Each line reports what the server actually found and how long that took. */
export function Making({ name, events, onOpen, onRetry }: Props) {
  const { t } = useT();
  const explain = useErrorText();
  const [shown, setShown] = useState(0);
  const finished = new Map(events.filter((e) => e.status === "done").map((e) => [e.stage, e]));
  const planId = events.find((e) => e.stage === "ready")?.plan_id;
  const failure = events.find((e) => e.stage === "error");
  const next = STAGES[shown];
  const canShow = next !== undefined && finished.has(next);

  useEffect(() => {
    if (!canShow) return;
    const timer = setTimeout(() => setShown((n) => n + 1), READING_PAUSE);
    return () => clearTimeout(timer);
  }, [canShow, shown]);

  const complete = shown === STAGES.length && planId !== undefined;
  useEffect(() => {
    if (!complete) return;
    const timer = setTimeout(() => onOpen(planId), 1100);
    return () => clearTimeout(timer);
  }, [complete, planId, onOpen]);

  return (
    <div className="mx-auto flex w-full max-w-[520px] flex-1 flex-col justify-center px-5 pb-16">
      <h1 className="text-[1.625rem] font-extrabold leading-tight tracking-[-0.02em] lg:text-[2rem]">{t("make.title", { name })}</h1>
      <ol className="relative mt-8" aria-live="polite">
        <span className="absolute bottom-7 left-[13px] top-4 w-0.5 rounded-full bg-white/15" aria-hidden />
        <motion.span
          className="absolute left-[13px] top-4 w-0.5 origin-top rounded-full bg-cyan"
          style={{ height: "calc(100% - 44px)" }}
          initial={{ scaleY: 0 }}
          animate={{ scaleY: Math.min(1, shown / (STAGES.length - 1)) }}
          transition={{ duration: 0.4, ease: [0.22, 0.8, 0.28, 1] }}
          aria-hidden
        />
        {STAGES.map((stage, i) => {
          const done = i < shown;
          const running = i === shown && !failure;
          const result = finished.get(stage);
          return (
            <li key={stage} className="relative flex min-h-[68px] gap-4">
              <span
                className={cn(
                  "relative z-10 grid size-7 shrink-0 place-items-center rounded-full border-2 transition-colors duration-300",
                  done ? "border-cyan bg-cyan text-navy-deep" : running ? "border-cyan bg-navy text-cyan" : "border-white/25 bg-navy",
                )}
                aria-hidden
              >
                {done ? (
                  <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", bounce: 0.35, duration: 0.45 }}>
                    <Check className="size-4" strokeWidth={3.2} />
                  </motion.span>
                ) : (
                  running && <LoaderCircle className="size-4 animate-spin" strokeWidth={2.6} />
                )}
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className={cn("font-semibold transition-colors duration-300", done || running ? "text-white" : "text-white/50")}>
                  {t(`make.${stage}`)}
                </p>
                <AnimatePresence>
                  {done && result && (
                    <motion.p
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.3 }}
                      className="mt-0.5 flex justify-between gap-4 text-sm text-white/80"
                    >
                      <span className="tabular">{t(`make.${stage}.done`, result.params)}</span>
                      <span className="tabular shrink-0 text-xs leading-5 text-white/50">{t("make.ms", { ms: result.ms })}</span>
                    </motion.p>
                  )}
                </AnimatePresence>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="mt-4 min-h-13">
        {complete && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <Button look="accent" size="lg" className="w-full" onClick={() => onOpen(planId)}>
              {t("make.open")}
            </Button>
          </motion.div>
        )}
        {failure && (
          <div role="alert">
            <p className="font-semibold">{t("make.failed")}</p>
            <p className="mt-1 text-sm text-white/80">
              {explain(new ApiError(400, failure.code ?? "unknown", ""))} {t("make.failedBody")}
            </p>
            <Button look="accent" className="mt-4" onClick={onRetry}>
              {t("do.retry")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
