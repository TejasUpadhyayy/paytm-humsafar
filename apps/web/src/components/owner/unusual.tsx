"use client";

import { useState } from "react";
import { Panel } from "@/components/ui/panel";
import { Sheet } from "@/components/ui/sheet";
import { useDayLabel } from "@/components/shared/day-label";
import { inr } from "@/lib/format";
import { useT } from "@/lib/surface";
import type { Unusual } from "@/lib/types";
import { Evidence } from "./evidence";

/** Payments that do not look like the shop's usual ones. Tapping one opens the records. */
export function UnusualPanel({ items }: { items: Unusual[] }) {
  const { t } = useT();
  const dayLabel = useDayLabel();
  const [open, setOpen] = useState<Unusual | null>(null);
  const text = (item: Unusual) => t(`watch.${item.code}`, { name: item.name, amount: item.amount_paise, minutes: item.minutes });
  return (
    <Panel title={t("watch.unusual")}>
      <ul className="hairlines mt-1">
        {items.map((item) => (
          <li key={item.evidence.join() || `${item.name}${item.day}`}>
            <button type="button" onClick={() => setOpen(item)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-canvas sm:px-5">
              <span className="mt-[7px] size-2 shrink-0 rounded-full bg-warning-mark" aria-hidden />
              <span className="min-w-0 flex-1 text-sm">
                {text(item)}
                <span className="block text-[0.8125rem] text-muted">{dayLabel(item.day)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Sheet open={open !== null} onOpenChange={(next) => !next && setOpen(null)} title={open?.name} description={open && text(open)}>
        {open && (
          <>
            <p className="tabular text-3xl font-extrabold tracking-[-0.02em]">{inr(open.amount_paise)}</p>
            <Evidence ids={open.evidence} className="mt-5" />
          </>
        )}
      </Sheet>
    </Panel>
  );
}
