"use client";

import { useState } from "react";
import { useDayLabel } from "@/components/shared/day-label";
import { Button } from "@/components/ui/button";
import { Empty, Tag } from "@/components/ui/feedback";
import { Panel } from "@/components/ui/panel";
import { Sheet } from "@/components/ui/sheet";
import { inr } from "@/lib/format";
import { useToasts } from "@/lib/store";
import { useAction, useSend, useT } from "@/lib/surface";
import type { Commitment } from "@/lib/types";
import { Evidence } from "./evidence";

const SHOWN = 5;

/** Payments due soon. Tapping one shows the records behind it and, for real bills, pays it. */
export function Upcoming({ items, title }: { items: (Commitment & { attention?: boolean })[]; title: string }) {
  const { t } = useT();
  const dayLabel = useDayLabel();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<Commitment | null>(null);
  const { busy, run } = useAction();
  const send = useSend();
  const push = useToasts((s) => s.push);
  const shown = all ? items : items.slice(0, SHOWN);

  const pay = async (item: Commitment) => {
    const ok = await run("pay", () => send(`/owner/obligations/${item.obligation_id}/pay`));
    if (!ok) return;
    setOpen(null);
    push({ text: t("home.paid", { name: item.title, amount: item.amount }), tone: "success" });
  };
  const source = (item: Commitment) =>
    item.source === "invoice"
      ? t("home.invoice", { number: item.invoice_number?.replace(/^INV\s*/, "") ?? "" })
      : t("home.predicted", { count: item.evidence.length });

  return (
    <Panel title={title}>
      {items.length === 0 ? (
        <Empty title={t("home.upcomingNone")} />
      ) : (
        <ul className="hairlines mt-1">
          {shown.map((item) => (
            <li key={item.key}>
              <button type="button" onClick={() => setOpen(item)} className="flex w-full items-start justify-between gap-4 px-4 py-3 text-left hover:bg-canvas sm:px-5">
                <span className="min-w-0">
                  <span className="block truncate text-[0.9375rem] font-semibold">{item.title}</span>
                  <span className="mt-0.5 block text-[0.8125rem] text-muted">{source(item)}</span>
                </span>
                <span className="max-w-[60%] shrink-0 text-right">
                  <span className="tabular block text-[0.9375rem] font-semibold">{inr(item.amount)}</span>
                  {/* Wraps under the amount when a long language makes the tag wide. */}
                  <span className="mt-0.5 flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-[0.8125rem] text-muted">
                    {item.attention && <Tag tone={item.overdue ? "critical" : "warning"}>{t(item.overdue ? "day.overdue" : "home.needsYou")}</Tag>}
                    {dayLabel(item.due_on)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {items.length > SHOWN && !all && (
        <div className="border-t border-line p-2">
          <Button look="quiet" size="sm" className="w-full" onClick={() => setAll(true)}>
            {t("plan.showAll", { count: items.length })}
          </Button>
        </div>
      )}
      <Sheet
        open={open !== null}
        onOpenChange={(next) => !next && setOpen(null)}
        title={open?.title}
        description={open && `${dayLabel(open.due_on)}. ${source(open)}`}
        footer={
          open?.obligation_id && open.source === "invoice" && open.status === "open" ? (
            <>
              <Button size="lg" className="w-full" busy={busy === "pay"} onClick={() => void pay(open)}>
                {t("home.pay", { amount: open.amount })}
              </Button>
              <p className="mt-2 text-center text-xs text-muted">{t("pay.simulated")}</p>
            </>
          ) : undefined
        }
      >
        {open && (
          <>
            <p className="tabular text-3xl font-extrabold tracking-[-0.02em]">{inr(open.amount)}</p>
            {open.low !== open.high && (
              <p className="mt-1 text-sm text-muted">{t("memory.usually", { low: open.low, high: open.high })}</p>
            )}
            <Evidence ids={open.evidence} className="mt-5" />
          </>
        )}
      </Sheet>
    </Panel>
  );
}
