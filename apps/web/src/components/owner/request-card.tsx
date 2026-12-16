"use client";

import { AnimatePresence, motion } from "motion/react";
import { Check } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Tag } from "@/components/ui/feedback";
import { TextField } from "@/components/ui/field";
import { useDayLabel } from "@/components/shared/day-label";
import { REQUEST_TONE, Thread } from "@/components/shared/thread";
import { firstName, inr } from "@/lib/format";
import { hasKey } from "@/lib/i18n";
import { useToasts } from "@/lib/store";
import { useAction, useSend, useT } from "@/lib/surface";
import type { PaymentRequest } from "@/lib/types";

/** Everything needed to decide, on one card: who, how much, why it was stopped, what is usual. */
export function RequestCard({ request }: { request: PaymentRequest }) {
  const { t } = useT();
  const dayLabel = useDayLabel();
  const { busy, run } = useAction();
  const send = useSend();
  const push = useToasts((s) => s.push);
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState("");
  const { beneficiary: name, amount_paise: amount, employee } = request;

  const decide = async (decision: "approve" | "reject" | "clarify", note = "") => {
    const ok = await run(decision, () => send(`/owner/requests/${request.id}/decide`, { decision, note }));
    if (!ok) return;
    if (decision === "approve") push({ text: t("req.approved", { name, amount }), tone: "success" });
    if (decision === "reject") push({ text: t("req.rejected", { name: employee }), tone: "info" });
    if (decision === "clarify") {
      push({ text: t("req.asked", { name: employee }), tone: "info" });
      setAsking(false);
      setQuestion("");
    }
  };

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: -12, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.18 } }}
      transition={{ type: "spring", bounce: 0.1, duration: 0.5 }}
      className="panel overflow-hidden"
      aria-label={`${name}, ${inr(amount)}`}
    >
      <div className="px-4 pt-4 sm:px-5">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm text-muted">{t("req.asks", { name: employee })}</p>
          <time className="shrink-0 text-xs leading-5 text-muted" dateTime={request.created_at}>
            {dayLabel(request.created_at)}
          </time>
        </div>
        <p className="mt-1 text-[0.9375rem] font-bold">{name}</p>
        <p className="tabular mt-0.5 text-[2rem] font-extrabold leading-tight tracking-[-0.025em]">{inr(amount)}</p>
        <p className="mt-1 text-[0.8125rem] text-muted">
          {request.due_on && request.invoice_number
            ? t("req.bill", { number: request.invoice_number.replace(/^INV\s*/, ""), day: request.due_on })
            : request.due_on && t("req.dueOnly", { day: request.due_on })}
        </p>
      </div>

      <div className="mx-4 mt-3 rounded-control bg-canvas px-4 py-3 text-sm sm:mx-5">
        <p className="font-semibold">{t("req.why")}</p>
        <ul className="mt-1 space-y-0.5 text-body">
          {request.reasons.map((reason) => {
            const key = `reason.${reason}`;
            return (
              <li key={reason} className="flex gap-2">
                <span className="mt-[9px] size-1 shrink-0 rounded-full bg-warning-mark" aria-hidden />
                {hasKey(key) ? t(key) : reason}
              </li>
            );
          })}
        </ul>
        <p className="mt-2 border-t border-line pt-2 text-[0.8125rem] text-muted">
          {request.history
            ? t("req.last", { amount: request.history.amount_paise, at: request.history.at, average: request.history.average_paise })
            : t("req.first")}
        </p>
        {request.note && <p className="mt-2 border-t border-line pt-2 font-medium">“{request.note}”</p>}
      </div>

      {request.thread.length > 0 && (
        <div className="px-4 pt-3 sm:px-5">
          <Thread request={request} mine="owner" />
          {request.status === "clarification" && (
            <p className="mt-2 text-[0.8125rem] text-muted">{t("req.waitingReply", { name: employee })}</p>
          )}
        </div>
      )}

      <AnimatePresence initial={false}>
        {asking && (
          <motion.form
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden px-4 sm:px-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (question.trim()) void decide("clarify", question.trim());
            }}
          >
            <TextField
              label={t("req.askLabel")}
              placeholder={t("req.askPlace")}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={280}
              rows={2}
              autoFocus
              className="pt-3"
            />
            <div className="mt-2 flex gap-2 pb-1">
              <Button type="submit" size="sm" busy={busy === "clarify"} disabled={!question.trim()}>
                {t("req.send")}
              </Button>
              <Button size="sm" look="quiet" onClick={() => setAsking(false)}>
                {t("do.cancel")}
              </Button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-2 gap-2 p-4 sm:p-5 sm:pt-4">
        <Button size="lg" className="col-span-2" busy={busy === "approve"} disabled={busy !== null} onClick={() => void decide("approve")}>
          <Check className="size-[18px]" aria-hidden />
          {t("req.approve", { amount })}
        </Button>
        <Button look="outline" disabled={busy !== null || asking} onClick={() => setAsking(true)}>
          {t("req.ask")}
        </Button>
        <Button look="danger" busy={busy === "reject"} disabled={busy !== null} onClick={() => void decide("reject")}>
          {t("req.reject")}
        </Button>
      </div>
    </motion.article>
  );
}

export function RequestStack({ requests }: { requests: PaymentRequest[] }) {
  return (
    <div className="space-y-4 empty:hidden">
      <AnimatePresence initial={false} mode="popLayout">
        {requests.map((request) => (
          <RequestCard key={request.id} request={request} />
        ))}
      </AnimatePresence>
    </div>
  );
}

export function DecidedRow({ request, label }: { request: PaymentRequest; label: string }) {
  const dayLabel = useDayLabel();
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3 sm:px-5">
      <div className="min-w-0">
        <p className="truncate text-[0.9375rem] font-semibold">{request.beneficiary}</p>
        <p className="mt-0.5 text-[0.8125rem] text-muted">
          {firstName(request.employee)}, {dayLabel(request.decided_at ?? request.created_at)}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="tabular text-[0.9375rem] font-semibold">{inr(request.amount_paise)}</p>
        <Tag tone={REQUEST_TONE[request.status]} className="mt-0.5">
          {label}
        </Tag>
      </div>
    </div>
  );
}
