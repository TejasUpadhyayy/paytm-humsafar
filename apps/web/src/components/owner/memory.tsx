"use client";

import { ChevronRight, CircleCheck } from "lucide-react";
import { useState } from "react";
import { useDayLabel } from "@/components/shared/day-label";
import { Page, PageTitle } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Empty, Failed, Skeleton } from "@/components/ui/feedback";
import { Panel } from "@/components/ui/panel";
import { inr } from "@/lib/format";
import { hasKey, type Key, type Translate } from "@/lib/i18n";
import { useToasts } from "@/lib/store";
import { useAction, useApi, useSend, useT } from "@/lib/surface";
import type { Insight, Memory, Pattern } from "@/lib/types";
import { MemorySheet, type Remembered } from "./memory-sheet";

export function cadence(t: Translate, pattern: Pattern) {
  const { anchor } = pattern;
  if (pattern.cadence === "weekly") return t("cadence.weekly", { days: anchor.weekdays ?? [] });
  if (pattern.cadence === "monthly") return t("cadence.monthly", { day: anchor.day });
  return t("cadence.interval", { days: anchor.every_days });
}

export const insightKey = (insight: Insight) => `insight.${insight.key.split(":")[0]}`;

/** How sure Humsafar is, as a short bar with the number next to it. */
export function Confidence({ value, confirmed }: { value: number; confirmed: boolean }) {
  const { t } = useT();
  if (confirmed)
    return (
      <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-semibold text-success">
        <CircleCheck className="size-4" aria-hidden />
        {t("memory.confirmed")}
      </span>
    );
  const percent = Math.round(value * 100);
  return (
    <span className="inline-flex items-center gap-2 text-[0.8125rem] text-muted">
      <span className="h-1.5 w-9 overflow-hidden rounded-full bg-hush" aria-hidden>
        <span className="block h-full rounded-full bg-cyan-ink" style={{ width: `${percent}%` }} />
      </span>
      {t("memory.confidence", { percent })}
    </span>
  );
}

function PatternRow({ pattern, onOpen }: { pattern: Pattern; onOpen: () => void }) {
  const { t } = useT();
  const dayLabel = useDayLabel();
  return (
    <button type="button" onClick={onOpen} className="group flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-canvas sm:px-5">
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-4">
          <span className="truncate text-[0.9375rem] font-semibold">{pattern.label}</span>
          <span className="tabular shrink-0 text-[0.9375rem] font-semibold">{inr(pattern.typical_paise)}</span>
        </span>
        <span className="mt-0.5 flex items-baseline justify-between gap-4 text-[0.8125rem] text-muted">
          <span>{cadence(t, pattern)}</span>
          {pattern.next_expected && <span className="shrink-0">{dayLabel(pattern.next_expected)}</span>}
        </span>
        <span className="mt-2 block">
          <Confidence value={pattern.confidence} confirmed={pattern.confirmed} />
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-faint group-hover:text-muted" aria-hidden />
    </button>
  );
}

function InsightRow({ insight, onOpen }: { insight: Insight; onOpen: () => void }) {
  const { t } = useT();
  const key = insightKey(insight);
  if (!hasKey(key)) return null;
  return (
    <button type="button" onClick={onOpen} className="group flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-canvas sm:px-5">
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] font-semibold leading-snug">{t(key, insight.params)}</span>
        <span className="mt-0.5 block text-[0.8125rem] text-muted">{t(`${key}.sub` as Key, insight.params)}</span>
        <span className="mt-2 block">
          <Confidence value={insight.confidence} confirmed={insight.confirmed} />
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-faint group-hover:text-muted" aria-hidden />
    </button>
  );
}

export function MemoryScreen() {
  const { t } = useT();
  const { data, error, mutate } = useApi<Memory>("/owner/memory");
  const [open, setOpen] = useState<Remembered | null>(null);
  const { busy, run } = useAction();
  const send = useSend();
  const push = useToasts((s) => s.push);

  if (error && !data) return <Failed onRetry={() => void mutate()} />;
  const patterns = [...(data?.patterns ?? [])].sort((a, b) => (a.next_expected ?? "9").localeCompare(b.next_expected ?? "9"));
  const restore = async (key: string) => {
    if (await run(key, () => send("/owner/memory", { key, action: "restore" }))) push({ text: t("memory.saved"), tone: "success" });
  };

  return (
    <Page>
      <PageTitle title={t("memory.title")} body={data ? t("memory.body", { count: data.records, since: data.since }) : " "} />
      {!data ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Skeleton className="h-96" />
          <Skeleton className="h-96" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
          <Panel title={t("memory.payments")} aside={<span className="tabular text-sm font-semibold text-muted">{patterns.length}</span>}>
            {patterns.length ? (
              <ul className="hairlines mt-1">
                {patterns.map((pattern) => (
                  <li key={pattern.key}>
                    <PatternRow pattern={pattern} onOpen={() => setOpen({ type: "pattern", item: pattern })} />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title={t("memory.none")} />
            )}
          </Panel>
          <div className="space-y-5">
            <Panel title={t("memory.habits")}>
              {data.insights.length ? (
                <ul className="hairlines mt-1">
                  {data.insights.map((insight) => (
                    <li key={insight.key}>
                      <InsightRow insight={insight} onOpen={() => setOpen({ type: "insight", item: insight })} />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title={t("memory.none")} />
              )}
            </Panel>
            {data.dismissed.length > 0 && (
              <Panel title={t("memory.removed")}>
                <ul className="hairlines mt-1">
                  {data.dismissed.map((item) => {
                    const key = `insight.${item.key.split(":")[0]}.short`;
                    return (
                      <li key={item.key} className="flex items-center justify-between gap-4 px-4 py-2.5 sm:px-5">
                        <span className="min-w-0 truncate text-sm font-medium">{hasKey(key) ? t(key, { name: item.label }) : item.label}</span>
                        <Button look="quiet" size="sm" busy={busy === item.key} onClick={() => void restore(item.key)}>
                          {t("memory.restore")}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            )}
          </div>
        </div>
      )}
      <MemorySheet key={open?.item.key ?? "closed"} open={open} onClose={() => setOpen(null)} />
    </Page>
  );
}
