"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { formatDate, inr, rupeeAmount } from "@/lib/format";
import { hasKey, type Key } from "@/lib/i18n";
import { useToasts } from "@/lib/store";
import { useAction, useSend, useT } from "@/lib/surface";
import type { Insight, Pattern } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Evidence } from "./evidence";
import { cadence, Confidence, insightKey } from "./memory";

export type Remembered = { type: "pattern"; item: Pattern } | { type: "insight"; item: Insight };

interface Change {
  amount_paise: number;
  weekdays?: number[];
  day?: number;
  every_days?: number;
  note: string;
}

const whole = (min: number, max: number) => z.string().regex(/^\d+$/).transform(Number).pipe(z.number().min(min).max(max));

function CorrectionForm({ pattern, busy, onSave, onCancel }: { pattern: Pattern; busy: boolean; onSave: (change: Change) => void; onCancel: () => void }) {
  const { t, lang } = useT();
  const { anchor, cadence: rhythm } = pattern;
  const schema = z.object({
    amount: rupeeAmount,
    weekdays: rhythm === "weekly" ? z.array(z.number()).min(1) : z.array(z.number()),
    day: rhythm === "monthly" ? whole(1, 31) : z.string().transform(() => undefined),
    every: rhythm === "interval" ? whole(2, 120) : z.string().transform(() => undefined),
    note: z.string().trim().max(200),
  });
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      amount: inr(pattern.typical_paise).replace(/[^\d,]/g, ""),
      weekdays: anchor.weekdays ?? [],
      day: String(anchor.day ?? 1),
      every: String(anchor.every_days ?? 7),
      note: pattern.note ?? "",
    },
  });
  const { errors } = form.formState;
  const picked = useWatch({ control: form.control, name: "weekdays" });
  const toggle = (day: number) =>
    form.setValue("weekdays", picked.includes(day) ? picked.filter((d) => d !== day) : [...picked, day].sort(), { shouldValidate: true });
  const submit = form.handleSubmit((v) =>
    onSave({
      amount_paise: v.amount,
      note: v.note,
      ...(rhythm === "weekly" ? { weekdays: v.weekdays } : rhythm === "monthly" ? { day: v.day } : { every_days: v.every }),
    }),
  );

  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      <Field label={t("memory.amount")} prefix="₹" inputMode="numeric" error={errors.amount && t("pay.amountBad")} {...form.register("amount")} />
      {rhythm === "weekly" && (
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold text-body">{t("memory.weekdays")}</legend>
          <div className="grid grid-cols-7 gap-1.5">
            {[0, 1, 2, 3, 4, 5, 6].map((day) => {
              const on = picked.includes(day);
              // 1 January 2024 was a Monday, the first day in the API's week.
              const label = formatDate(`2024-01-0${day + 1}`, "weekday", lang).split(",")[0];
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(day)}
                  className={cn("h-11 rounded-control border text-[0.8125rem] font-semibold", on ? "border-navy bg-navy text-white" : "border-line hover:bg-canvas")}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {errors.weekdays && <p className="mt-1.5 text-[0.8125rem] text-critical">{t("memory.needDay")}</p>}
        </fieldset>
      )}
      {rhythm === "monthly" && (
        <Field label={t("memory.dayOfMonth")} inputMode="numeric" error={errors.day && t("memory.dayBad")} {...form.register("day")} />
      )}
      {rhythm === "interval" && (
        <Field label={t("memory.everyDays")} inputMode="numeric" error={errors.every && t("memory.everyBad")} {...form.register("every")} />
      )}
      <Field label={t("memory.note")} maxLength={200} {...form.register("note")} />
      <div className="flex gap-2 pt-1">
        <Button type="submit" size="lg" className="flex-1" busy={busy}>
          {t("do.save")}
        </Button>
        <Button size="lg" look="outline" onClick={onCancel}>
          {t("do.cancel")}
        </Button>
      </div>
    </form>
  );
}

/** One thing Humsafar believes: how sure it is, what it rests on, and how to put it right. */
export function MemorySheet({ open, onClose }: { open: Remembered | null; onClose: () => void }) {
  const { t } = useT();
  const send = useSend();
  const push = useToasts((s) => s.push);
  const { busy, run } = useAction();
  const [editing, setEditing] = useState(false);

  const pattern = open?.type === "pattern" ? open.item : null;
  const insight = open?.type === "insight" ? open.item : null;
  const key = insight ? insightKey(insight) : null;
  const title = pattern ? pattern.label : insight && key && hasKey(key) ? t(key, insight.params) : "";
  const about = pattern ? cadence(t, pattern) : insight && key ? t(`${key}.sub` as Key, insight.params) : undefined;

  const save = async (action: "confirm" | "edit" | "dismiss", change: Partial<Change> = {}) => {
    if (!open) return;
    if (!(await run(action, () => send("/owner/memory", { key: open.item.key, action, ...change })))) return;
    push({ text: t("memory.saved"), tone: "success" });
    onClose();
  };

  return (
    <Sheet
      open={open !== null}
      onOpenChange={(next) => !next && onClose()}
      title={editing && pattern ? t("memory.editTitle", { name: pattern.label }) : title}
      description={editing ? undefined : about}
      footer={
        open && !editing ? (
          <div className="flex gap-2">
            {!open.item.confirmed && (
              <Button className="flex-1" busy={busy === "confirm"} onClick={() => void save("confirm")}>
                {t("memory.right")}
              </Button>
            )}
            {pattern && (
              <Button look="outline" className="flex-1" onClick={() => setEditing(true)}>
                {t("memory.correct")}
              </Button>
            )}
            <Button look="danger" className={cn(!pattern && "flex-1")} busy={busy === "dismiss"} onClick={() => void save("dismiss")}>
              {t("memory.ignore")}
            </Button>
          </div>
        ) : undefined
      }
    >
      {editing && pattern ? (
        <CorrectionForm pattern={pattern} busy={busy === "edit"} onSave={(change) => void save("edit", change)} onCancel={() => setEditing(false)} />
      ) : (
        open && (
          <>
            {pattern && (
              <>
                <p className="tabular text-3xl font-extrabold tracking-[-0.02em]">{inr(pattern.typical_paise)}</p>
                {pattern.low_paise !== pattern.high_paise && (
                  <p className="mt-1 text-sm text-muted">{t("memory.usually", { low: pattern.low_paise, high: pattern.high_paise })}</p>
                )}
              </>
            )}
            <div className="mt-4 space-y-1.5 rounded-control bg-canvas px-4 py-3 text-sm text-body first:mt-0">
              <Confidence value={open.item.confidence} confirmed={open.item.confirmed} />
              <p>
                {pattern
                  ? t("memory.seen", { count: pattern.occurrences, day: pattern.last_seen })
                  : t("memory.lastSeen", { day: open.item.last_seen })}
              </p>
              {pattern?.next_expected && <p>{t("memory.next", { day: pattern.next_expected })}</p>}
              {pattern?.note && <p className="font-medium">“{pattern.note}”</p>}
            </div>
            <Evidence ids={open.item.evidence} className="mt-5" />
          </>
        )
      )}
    </Sheet>
  );
}
