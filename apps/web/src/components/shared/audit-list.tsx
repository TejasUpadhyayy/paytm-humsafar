"use client";

import { formatDate, indiaDay } from "@/lib/format";
import { hasKey, type Translate } from "@/lib/i18n";
import { useT } from "@/lib/surface";
import type { AuditEntry } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useDayLabel } from "./day-label";

export function auditText(t: Translate, entry: AuditEntry) {
  const key = `audit.${entry.action}`;
  return hasKey(key) ? t(key, { ...entry.params, actor: entry.actor }) : entry.action;
}

const DOT: Record<string, string> = {
  attempt_blocked: "bg-critical-mark",
  scheduled_payment_failed: "bg-critical-mark",
  request_rejected: "bg-critical-mark",
  approval_requested: "bg-warning-mark",
  request_question: "bg-warning-mark",
  access_paused: "bg-warning-mark",
  payment_made: "bg-success-mark",
  request_approved: "bg-success-mark",
  scheduled_payment_done: "bg-success-mark",
  due_collected: "bg-success-mark",
  delegation_activated: "bg-navy",
  delegation_returned: "bg-navy",
  delegation_expired: "bg-navy",
  delegation_revoked: "bg-navy",
};

/** Newest first, grouped by day, on one continuous line. */
export function AuditList({ entries, className }: { entries: AuditEntry[]; className?: string }) {
  const { t, lang } = useT();
  const dayLabel = useDayLabel();
  const days = new Map<string, AuditEntry[]>();
  for (const entry of entries) {
    const day = indiaDay(entry.at);
    days.set(day, [...(days.get(day) ?? []), entry]);
  }
  return (
    <div className={cn("space-y-4 px-4 pb-4 pt-1 sm:px-5", className)}>
      {[...days].map(([day, items]) => (
        <div key={day}>
          <h3 className="mb-2 text-[0.8125rem] font-semibold text-muted">{dayLabel(day)}</h3>
          <ol className="relative space-y-3 before:absolute before:bottom-2 before:left-[3px] before:top-2 before:w-px before:bg-line">
            {items.map((entry) => (
              <li key={entry.id} className="relative flex gap-3 pl-5">
                <span
                  className={cn("absolute left-0 top-[7px] size-[7px] rounded-full ring-[3px] ring-white", DOT[entry.action] ?? "bg-[#b4bfd0]")}
                  aria-hidden
                />
                <p className={cn("min-w-0 flex-1 text-sm leading-snug", entry.outcome === "blocked" && "text-critical")}>
                  {auditText(t, entry)}
                </p>
                <time dateTime={entry.at} className="tabular shrink-0 text-xs leading-5 text-muted">
                  {formatDate(entry.at, "time", lang)}
                </time>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}
