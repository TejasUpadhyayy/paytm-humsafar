"use client";

import { Skeleton } from "@/components/ui/feedback";
import { formatDate, inr } from "@/lib/format";
import { useApi, useT } from "@/lib/surface";
import type { Transaction } from "@/lib/types";

/** The actual records a statement rests on. */
export function Evidence({ ids, className }: { ids: string[]; className?: string }) {
  const { t, lang } = useT();
  const wanted = ids.slice(0, 8);
  const { data } = useApi<{ items: Transaction[] }>(wanted.length ? `/owner/evidence?ids=${wanted.join(",")}` : null);
  if (!wanted.length) return null;
  return (
    <div className={className}>
      <h3 className="text-sm font-bold">{t("memory.evidence")}</h3>
      {!data ? (
        <div className="mt-3 space-y-2">
          <Skeleton className="h-9" />
          <Skeleton className="h-9" />
          <Skeleton className="h-9" />
        </div>
      ) : (
        <ul className="hairlines mt-1">
          {data.items.map((item) => (
            <li key={item.id} className="flex justify-between gap-4 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="block font-medium">{formatDate(item.at, "weekday", lang)}</span>
                <span className="block truncate text-xs text-muted">{item.narration}</span>
              </span>
              <span className="tabular shrink-0 font-semibold">{inr(item.amount_paise)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
