"use client";

import { AnimatePresence, motion } from "motion/react";
import { Check, Clock3, ShieldX, X } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { inr } from "@/lib/format";
import { useT } from "@/lib/surface";
import { cn } from "@/lib/utils";
import type { ActiveHome } from "./gate";
import type { Outcome } from "./pay-form";

const LOOK = {
  paid: { icon: Check, ring: "bg-success-mark" },
  sent: { icon: Clock3, ring: "bg-warning-mark" },
  rejected: { icon: X, ring: "bg-critical-mark" },
  refused: { icon: ShieldX, ring: "bg-critical-mark" },
};

/** Stays live after sending: when the owner decides, this screen changes by itself. */
export function PayResult({ outcome, home, onAgain }: { outcome: Outcome; home: ActiveHome; onAgain: () => void }) {
  const { t } = useT();
  const { owner } = home;
  const sent = outcome.kind === "refused" ? null : outcome.request;
  const live = home.requests?.find((r) => r.id === sent?.id) ?? sent;
  const state: keyof typeof LOOK =
    outcome.kind === "refused"
      ? "refused"
      : live?.status === "completed"
        ? "paid"
        : live?.status === "rejected"
          ? "rejected"
          : "sent";
  const approved = outcome.kind === "sent" && state === "paid";
  const asked = live?.status === "clarification";
  const { icon: Icon, ring } = LOOK[state];
  const name = outcome.kind === "refused" ? outcome.name : outcome.request.beneficiary;
  const amount = outcome.kind === "refused" ? outcome.amount : outcome.request.amount_paise;

  const words = {
    paid: approved
      ? [t("pay.approved", { owner }), t("pay.approvedSub", { name })]
      : [t("pay.done", { name }), t("pay.doneSub", { owner })],
    sent: [t("pay.sent", { owner }), asked ? t("ereq.clarification", { owner }) : t("pay.sentSub", { owner })],
    rejected: [t("pay.rejected", { owner }), t("pay.rejectedSub")],
    refused: [t("pay.refused"), outcome.kind === "refused" ? `${outcome.text} ${t("pay.refusedSub", { owner })}` : ""],
  }[state];

  return (
    <div className="mx-auto flex max-w-[420px] flex-col items-center pt-10 text-center" role="status">
      <AnimatePresence mode="wait" initial>
        <motion.span
          key={state}
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.7, opacity: 0, transition: { duration: 0.12 } }}
          transition={{ type: "spring", bounce: 0.35, duration: 0.55 }}
          className={cn("relative grid size-[72px] place-items-center rounded-full text-white", ring)}
        >
          {state === "sent" && (
            <span className="absolute inset-0 animate-[ring_1.8s_ease-out_infinite] rounded-full bg-warning-mark" aria-hidden />
          )}
          <Icon className="relative size-8" strokeWidth={2.6} aria-hidden />
        </motion.span>
      </AnimatePresence>
      <h1 className="mt-6 text-[1.5rem] font-extrabold leading-tight tracking-[-0.02em]">{words[0]}</h1>
      <p className="tabular mt-2 text-[2rem] font-extrabold tracking-[-0.03em]">{inr(amount)}</p>
      {state !== "paid" && <p className="text-sm font-semibold text-body">{name}</p>}
      <p className="mt-3 text-[0.9375rem] text-muted">{words[1]}</p>
      <div className="mt-8 grid w-full gap-2">
        {asked && (
          <Button asChild size="lg">
            <Link href="/employee/requests">{t("ereq.reply")}</Link>
          </Button>
        )}
        <Button asChild look={asked ? "outline" : "primary"} size="lg">
          <Link href="/employee">{t("pay.home")}</Link>
        </Button>
        <Button look="quiet" onClick={onAgain}>
          {t("pay.again")}
        </Button>
      </div>
    </div>
  );
}
