"use client";

import { AnimatePresence, motion } from "motion/react";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { Tag } from "@/components/ui/feedback";
import { formatDate, inr } from "@/lib/format";
import { hasKey } from "@/lib/i18n";
import { useT } from "@/lib/surface";
import type { Transaction } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useDayLabel } from "./day-label";

/** `wide` spreads the details into columns where there is room for a table. */
export function TransactionRow({ item, showDay = true, wide }: { item: Transaction; showDay?: boolean; wide?: boolean }) {
  const { t, lang } = useT();
  const dayLabel = useDayLabel();
  const [open, setOpen] = useState(false);
  const id = useId();
  const kind = `kind.${item.kind}`;
  const method = `method.${item.method}`;
  const name = item.counterparty;
  const time = formatDate(item.at, "time", lang);
  const credit = item.direction === "none";

  const details: [string, React.ReactNode][] = [
    [t("tx.method"), hasKey(method) ? t(method) : item.method],
    [t("tx.category"), item.category],
    [t("tx.statement"), <span key="n" className="break-all text-xs">{item.narration}</span>],
    ...(item.reference ? [[t("tx.reference"), item.reference] as [string, string]] : []),
    [t("tx.by"), t(item.delegated ? "tx.byDelegate" : "tx.byOwner")],
  ];

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="group flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-canvas sm:px-5"
      >
        {wide && <span className="tabular hidden w-[76px] shrink-0 text-[0.8125rem] text-muted lg:block">{time}</span>}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.9375rem] font-semibold">{name}</span>
          <span className={cn("mt-0.5 block text-[0.8125rem] text-muted", wide && "lg:hidden")}>
            {hasKey(kind) ? t(kind) : item.category}, {showDay ? `${dayLabel(item.at)} ${time}` : time}
          </span>
        </span>
        {wide && (
          <span className="hidden shrink-0 text-[0.8125rem] text-muted lg:contents">
            <span className="w-[150px] truncate text-[0.8125rem] text-muted">{hasKey(kind) ? t(kind) : item.category}</span>
            <span className="w-[110px] truncate text-[0.8125rem] text-muted">{hasKey(method) ? t(method) : item.method}</span>
          </span>
        )}
        <span className={cn("tabular shrink-0 text-right text-[0.9375rem] font-semibold", wide && "lg:w-[110px]", item.direction === "in" && "text-success", credit && "text-muted")}>
          {credit ? inr(item.amount_paise) : inr(item.direction === "in" ? item.amount_paise : -item.amount_paise, { sign: true })}
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-faint transition-transform duration-200 group-hover:text-muted", open && "rotate-180")} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={id}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 0.8, 0.28, 1] }}
            className="overflow-hidden"
          >
            <dl className="mx-4 mb-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 rounded-control bg-canvas px-4 py-3 text-[0.8125rem] sm:mx-5">
              {details.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted">{label}</dt>
                  <dd className="min-w-0 text-right font-medium">{value}</dd>
                </div>
              ))}
              {item.confidence !== null && item.confidence < 0.995 && (
                <div className="col-span-2 flex justify-end">
                  <Tag>{t("tx.sure", { percent: Math.round(item.confidence * 100) })}</Tag>
                </div>
              )}
            </dl>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
