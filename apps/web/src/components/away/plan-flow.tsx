"use client";

import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Empty, Failed, Skeleton } from "@/components/ui/feedback";
import { useToasts } from "@/lib/store";
import { useApi, useErrorText, useSend, useT } from "@/lib/surface";
import type { Delegation, Plan } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AccessStep } from "./access-step";
import { Activated } from "./activated";
import { ConfirmStep } from "./confirm-step";
import { PlanStep, type PlanChanges } from "./plan-step";

const STEPS = ["plan", "access", "confirm"] as const;

function Steps({ now, onGo }: { now: number; onGo: (step: number) => void }) {
  const { t } = useT();
  return (
    <ol className="flex items-center gap-1.5 sm:gap-3">
      {STEPS.map((step, i) => (
        <li key={step} className="flex items-center gap-1.5 sm:gap-3">
          {i > 0 && <span className={cn("h-0.5 w-4 rounded-full transition-colors sm:w-10", i <= now ? "bg-navy" : "bg-line")} aria-hidden />}
          <button
            type="button"
            disabled={i > now}
            onClick={() => onGo(i)}
            aria-current={i === now ? "step" : undefined}
            className={cn("flex items-center gap-2 rounded-md text-[0.8125rem] font-semibold disabled:cursor-default", i <= now ? "text-ink" : "text-muted")}
          >
            <span
              className={cn(
                "tabular grid size-6 place-items-center rounded-full text-xs font-bold transition-colors duration-300",
                i < now ? "bg-success-mark text-white" : i === now ? "bg-navy text-white" : "bg-line text-muted",
              )}
            >
              {i < now ? <Check className="size-3.5" strokeWidth={3.5} aria-hidden /> : i + 1}
            </span>
            <span className={cn(i !== now && "max-sm:sr-only")}>{t(`step.${step}`)}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export function PlanFlow({ planId }: { planId: string }) {
  const { t } = useT();
  const send = useSend();
  const explain = useErrorText();
  const push = useToasts((s) => s.push);
  const { data: plan, error, mutate } = useApi<Plan>(`/owner/plans/${planId}`);
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(0);
  const [done, setDone] = useState<Delegation | null>(null);

  const change = useCallback(
    async (changes: PlanChanges) => {
      setSaving((n) => n + 1);
      // Show the edit at once. The server's version, with fresh checks, replaces it a moment later.
      await mutate(
        (current) =>
          current && {
            ...current,
            limits: { ...current.limits, ...changes.limits },
            permissions: { ...current.permissions, ...changes.permissions },
            supplier_ids: changes.supplier_ids ?? current.supplier_ids,
            owner_note: changes.owner_note ?? current.owner_note,
            commitments: current.commitments.map((c) => {
              const handling = changes.handling?.[c.key];
              return handling ? { ...c, handling, reason_key: "handle.owner" } : c;
            }),
          },
        { revalidate: false },
      );
      try {
        await mutate(await send<Plan>(`/owner/plans/${planId}`, changes, "PATCH"), { revalidate: false });
      } catch (problem) {
        push({ text: explain(problem), tone: "critical" });
        await mutate();
      } finally {
        setSaving((n) => n - 1);
      }
    },
    [mutate, send, planId, push, explain],
  );

  const go = (next: number) => {
    setStep(next);
    window.scrollTo({ top: 0 });
  };

  if (done) return <Activated delegation={done} />;
  if (error && !plan) return <Failed onRetry={() => void mutate()} />;

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="sticky top-0 z-30 border-b border-line bg-white/95">
        <div className="mx-auto flex h-14 max-w-[1160px] items-center justify-between gap-3 px-3 sm:px-6 lg:h-16">
          {step ? (
            <button type="button" onClick={() => go(step - 1)} aria-label={t("do.back")} className="grid size-10 place-items-center rounded-full hover:bg-hush">
              <ArrowLeft className="size-5" aria-hidden />
            </button>
          ) : (
            <Link href="/owner/away" aria-label={t("do.back")} className="grid size-10 place-items-center rounded-full hover:bg-hush">
              <ArrowLeft className="size-5" aria-hidden />
            </Link>
          )}
          <Steps now={step} onGo={go} />
          <Link href="/owner" aria-label={t("do.close")} className="grid size-10 place-items-center rounded-full hover:bg-hush">
            <X className="size-5" aria-hidden />
          </Link>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[1160px] flex-1 px-4 pb-32 pt-5 sm:px-6 lg:pt-9">
        {!plan ? (
          <div className="space-y-4">
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="h-64" />
            <Skeleton className="h-64" />
          </div>
        ) : plan.status !== "draft" ? (
          <Empty title={t("plan.gone")}>
            <Button asChild>
              <Link href="/owner/away">{t("plan.goneDo")}</Link>
            </Button>
          </Empty>
        ) : (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={STEPS[step]}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16, transition: { duration: 0.14 } }}
              transition={{ duration: 0.3, ease: [0.22, 0.8, 0.28, 1] }}
            >
              {step === 0 && <PlanStep plan={plan} onChange={(c) => void change(c)} />}
              {step === 1 && <AccessStep plan={plan} onChange={(c) => void change(c)} />}
              {step === 2 && <ConfirmStep plan={plan} onDone={setDone} />}
            </motion.div>
          </AnimatePresence>
        )}
      </div>

      {plan?.status === "draft" && step < 2 && (
        <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <p className="hidden text-sm text-muted sm:block" role="status">
              {t(saving ? "plan.saving" : "plan.saved")}
            </p>
            <Button size="lg" className="w-full sm:w-auto" disabled={saving > 0} onClick={() => go(step + 1)}>
              {step === 0 ? t("plan.toAccess", { name: plan.delegate.name }) : t("perms.next")}
              <ArrowRight className="size-[18px]" aria-hidden />
            </Button>
          </div>
        </footer>
      )}
    </div>
  );
}
