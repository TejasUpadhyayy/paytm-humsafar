"use client";

import { AnimatePresence, motion } from "motion/react";
import { BellRing, CalendarCheck, Hand, UserRoundCheck, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Evidence } from "@/components/owner/evidence";
import { useDayLabel } from "@/components/shared/day-label";
import { Panel } from "@/components/ui/panel";
import { inr } from "@/lib/format";
import { hasKey } from "@/lib/i18n";
import { useT } from "@/lib/surface";
import type { Handling, Plan } from "@/lib/types";
import { cn } from "@/lib/utils";

const ORDER: { key: Handling; icon: LucideIcon; look: string }[] = [
  { key: "delegate", icon: UserRoundCheck, look: "text-success-mark" },
  { key: "schedule", icon: CalendarCheck, look: "text-cyan-ink" },
  { key: "ask_me", icon: BellRing, look: "text-warning-mark" },
  { key: "owner", icon: Hand, look: "text-muted" },
];

type Item = Plan["commitments"][number];

function CommitmentRow({
  item,
  name,
  open,
  onToggle,
  onChange,
}: {
  item: Item;
  name: string;
  open: boolean;
  onToggle: () => void;
  onChange: (handling: Handling) => void;
}) {
  const { t } = useT();
  const dayLabel = useDayLabel();
  const choices = ORDER.filter(({ key }) => key !== "delegate" || item.kind === "supplier_payment");
  return (
    <motion.li layout="position" transition={{ duration: 0.3, ease: [0.22, 0.8, 0.28, 1] }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-start justify-between gap-4 px-4 py-2.5 text-left hover:bg-canvas sm:px-5"
      >
        <span className="min-w-0">
          <span className="block truncate text-[0.9375rem] font-semibold">{item.title}</span>
          <span className="mt-0.5 block text-[0.8125rem] text-muted">
            {hasKey(item.reason_key) ? t(item.reason_key) : t("home.predicted", { count: item.evidence.length })}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="tabular block text-[0.9375rem] font-semibold">{inr(item.amount)}</span>
          <span className="mt-0.5 block text-[0.8125rem] text-muted">{dayLabel(item.due_on)}</span>
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-4 pt-1 sm:px-5">
              <div role="radiogroup" aria-label={t("h.label", { title: item.title })} className="grid grid-cols-2 gap-2">
                {choices.map(({ key, icon: Icon, look }) => {
                  const on = item.handling === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => onChange(key)}
                      className={cn(
                        "flex h-11 items-center gap-2 rounded-control border px-3 text-left text-[0.8125rem] font-semibold transition-colors",
                        on ? "border-navy bg-navy text-white" : "border-line hover:border-faint",
                      )}
                    >
                      <Icon className={cn("size-[17px] shrink-0", on ? "text-cyan" : look)} aria-hidden />
                      {t(`h.${key}`, { name })}
                    </button>
                  );
                })}
              </div>
              <Evidence ids={item.evidence.slice(0, 4)} className="mt-4" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}

/** Every payment due while the owner is away, grouped by who deals with it. */
export function HandlingEditor({ plan, onChange }: { plan: Plan; onChange: (item: Item, handling: Handling) => void }) {
  const { t } = useT();
  const [open, setOpen] = useState<string | null>(null);
  const name = plan.delegate.name;
  return (
    <Panel title={t("plan.payments")}>
      {ORDER.map(({ key, icon: Icon, look }) => {
        const items = plan.commitments.filter((c) => c.handling === key);
        if (!items.length) return null;
        return (
          <section key={key} className="border-t border-line first-of-type:border-0" aria-label={t(`h.${key}`, { name })}>
            <h3 className="flex items-center gap-2.5 px-4 pb-1 pt-3 sm:px-5">
              <Icon className={cn("size-[18px]", look)} aria-hidden />
              <span className="flex-1 text-sm font-bold">
                {t(`h.${key}`, { name })} <span className="tabular font-semibold text-muted">{items.length}</span>
              </span>
              <span className="tabular text-sm font-semibold text-muted">{inr(items.reduce((s, c) => s + c.amount, 0))}</span>
            </h3>
            <ul className="pb-2">
              {items.map((item) => (
                <CommitmentRow
                  key={item.key}
                  item={item}
                  name={name}
                  open={open === item.key}
                  onToggle={() => setOpen(open === item.key ? null : item.key)}
                  onChange={(handling) => onChange(item, handling)}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </Panel>
  );
}
