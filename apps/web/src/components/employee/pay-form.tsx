"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { ApiError } from "@/lib/api";
import { rupeeAmount } from "@/lib/format";
import { useErrorText, useSend, useT } from "@/lib/surface";
import type { EmployeeTask, PaymentRequest } from "@/lib/types";
import { cn, uniqueKey } from "@/lib/utils";
import type { ActiveHome } from "./gate";

export interface Payee {
  name: string | null;
  supplierId: string | null;
  task: EmployeeTask | null;
}

export type Outcome =
  | { kind: "paid" | "sent"; request: PaymentRequest }
  | { kind: "refused"; text: string; name: string; amount: number };

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  amount: rupeeAmount,
  note: z.string().trim().max(280),
});

interface Props {
  home: ActiveHome;
  payee: Payee;
  onBack: () => void;
  onDone: (outcome: Outcome) => void;
}

/** The hints here are guidance. The server decides again, from the live limits, on submit. */
export function PayForm({ home, payee, onBack, onDone }: Props) {
  const { t } = useT();
  const send = useSend();
  const explain = useErrorText();
  const { allowance, permissions } = home.delegation;
  const { owner } = home;
  const [method, setMethod] = useState<"upi" | "cash" | "bank">("upi");
  const [askFirst, setAskFirst] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // One key per form: a double tap or a retry after a dropped connection can never pay twice.
  const [key] = useState(() => uniqueKey());
  const exact = payee.task?.exact && payee.task.amount_paise ? (payee.task.amount_paise / 100).toLocaleString("en-IN") : "";
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: payee.name ?? "", amount: exact, note: "" } });
  const { errors, isSubmitting } = form.formState;
  const parsed = rupeeAmount.safeParse(useWatch({ control: form.control, name: "amount" }));
  const amount = parsed.success ? parsed.data : 0;
  const known = payee.name !== null;
  const marked = Boolean(payee.task?.needs_approval);
  const over = amount > allowance.available_now_paise;
  const asks = known && (marked || over || askFirst);

  const submit = form.handleSubmit(async ({ name, amount: paise, note }) => {
    setProblem(null);
    try {
      const request = await send<PaymentRequest>("/employee/payments", {
        amount_paise: paise,
        idempotency_key: key,
        supplier_id: payee.supplierId,
        obligation_id: payee.task?.obligation_id ?? null,
        beneficiary: name,
        method,
        note,
        ask_owner: askFirst,
      });
      onDone({ kind: request.status === "completed" ? "paid" : "sent", request });
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) onDone({ kind: "refused", text: explain(error), name, amount: paise });
      else setProblem(explain(error));
    }
  });

  let hint = t("emp.spendSub", { left: allowance.left_today_paise, one: allowance.per_payment_paise });
  let hintLook = "text-muted";
  if (errors.amount) [hint, hintLook] = [t("pay.amountBad"), "font-semibold text-critical"];
  else if (amount && marked) [hint, hintLook] = [t("pay.marked", { owner }), "font-semibold text-warning"];
  else if (amount && over) [hint, hintLook] = [t("pay.over", { owner }), "font-semibold text-warning"];
  else if (amount && known && !askFirst) [hint, hintLook] = [t("pay.ok"), "font-semibold text-success"];

  return (
    <form noValidate onSubmit={submit} className="mx-auto max-w-[460px]">
      <button
        type="button"
        onClick={onBack}
        className="-ml-1 mb-4 flex items-center gap-1.5 rounded-md py-1 pr-2 text-sm font-semibold text-muted hover:text-ink"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("do.back")}
      </button>
      {known ? (
        <h1 className="text-[1.375rem] font-extrabold leading-tight tracking-[-0.02em]">{t("task.pay", { name: payee.name })}</h1>
      ) : (
        <Field label={t("pay.name")} autoFocus error={errors.name && t("pay.nameBad")} {...form.register("name")} />
      )}

      <div className="mt-5">
        <label htmlFor="pay-amount" className="text-sm font-semibold text-body">
          {t("pay.amount")}
        </label>
        <div
          className={cn(
            "mt-1 flex items-baseline gap-1 border-b-2 pb-1 transition-colors focus-within:border-cyan-ink",
            errors.amount ? "border-critical-mark" : "border-line",
          )}
        >
          <span className="text-3xl font-bold text-muted">₹</span>
          <input
            id="pay-amount"
            inputMode="decimal"
            autoComplete="off"
            autoFocus={known}
            placeholder="0"
            aria-invalid={errors.amount ? true : undefined}
            aria-describedby="pay-hint"
            className="tabular w-full min-w-0 bg-transparent text-[2.75rem] font-extrabold leading-tight tracking-[-0.035em] outline-none placeholder:text-[#c5cedb]"
            {...form.register("amount")}
          />
        </div>
        <p id="pay-hint" aria-live="polite" className={cn("mt-2 min-h-10 text-sm", hintLook)}>
          {hint}
        </p>
      </div>

      <p className="mb-1.5 mt-3 text-sm font-semibold text-body">{t("pay.how")}</p>
      <Segmented
        label={t("pay.how")}
        value={method}
        onChange={setMethod}
        className="flex w-full"
        options={(["upi", "cash", "bank"] as const).map((m) => ({ value: m, label: t(`method.${m}`) }))}
      />
      <Field
        className="mt-5"
        label={t("pay.note")}
        placeholder={t("pay.notePlace", { owner })}
        maxLength={280}
        {...form.register("note")}
      />
      {permissions.request_exception && !marked && !over && known && (
        <label className="mt-4 flex items-center justify-between gap-4 text-sm font-medium">
          {t("pay.check", { owner })}
          <Switch checked={askFirst} onCheckedChange={setAskFirst} />
        </label>
      )}
      {problem && (
        <p role="alert" className="mt-4 rounded-control bg-critical-wash px-4 py-3 text-sm font-semibold text-critical">
          {problem}
        </p>
      )}
      <Button type="submit" size="lg" className="mt-6 w-full" busy={isSubmitting}>
        {t(asks ? "pay.ask" : "pay.go", { amount, owner })}
      </Button>
      <p className="mt-2 text-center text-xs text-muted">{t("pay.simulated")}</p>
    </form>
  );
}
