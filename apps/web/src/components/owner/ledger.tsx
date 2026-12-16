"use client";

import { Search } from "lucide-react";
import { useDeferredValue, useEffect, useRef, useState } from "react";
import useSWRInfinite from "swr/infinite";
import { useDayLabel } from "@/components/shared/day-label";
import { Page, PageTitle } from "@/components/shared/page";
import { TransactionRow } from "@/components/shared/transactions";
import { Button } from "@/components/ui/button";
import { Empty, Failed, Skeleton } from "@/components/ui/feedback";
import { Segmented } from "@/components/ui/segmented";
import { api } from "@/lib/api";
import { indiaDay, inr } from "@/lib/format";
import { useApi, useSurface, useT } from "@/lib/surface";
import type { OwnerHome, Surface, Transaction } from "@/lib/types";

type Filter = "all" | "in" | "out" | "credit";
interface LedgerPage {
  items: Transaction[];
  total: number;
  in_paise: number;
  out_paise: number;
  next_offset: number | null;
}

const PAGE = 40;

function address(filter: Filter, search: string, offset: number) {
  const query = new URLSearchParams({ offset: String(offset), limit: String(PAGE) });
  if (filter === "in" || filter === "out") query.set("direction", filter);
  if (filter === "credit") query.set("kind", "credit_sale");
  if (search) query.set("q", search);
  return `/owner/ledger?${query}`;
}

function groupByDay(items: Transaction[]) {
  const days: { day: string; items: Transaction[]; net: number }[] = [];
  for (const item of items) {
    const day = indiaDay(item.at);
    let group = days.at(-1);
    if (group?.day !== day) days.push((group = { day, items: [], net: 0 }));
    group.items.push(item);
    group.net += item.direction === "in" ? item.amount_paise : item.direction === "out" ? -item.amount_paise : 0;
  }
  return days;
}

export function LedgerScreen() {
  const { t } = useT();
  const surface = useSurface();
  const dayLabel = useDayLabel();
  const [filter, setFilter] = useState<Filter>("all");
  const [typed, setTyped] = useState("");
  const search = useDeferredValue(typed.trim());
  const { data, error, size, setSize, isValidating, mutate } = useSWRInfinite<LedgerPage>(
    (index: number, previous: LedgerPage | null) => {
      if (index > 0 && previous?.next_offset == null) return null;
      return [surface, address(filter, search, previous?.next_offset ?? 0)];
    },
    ([s, path]: [Surface, string]) => api<LedgerPage>(s, path),
    { keepPreviousData: true, revalidateFirstPage: false },
  );

  // Paged data is outside the realtime refresh, so it follows the live balance instead.
  const { data: home } = useApi<OwnerHome>("/owner/home?days=30");
  const balance = home?.balance_paise;
  useEffect(() => {
    if (balance !== undefined) void mutate();
  }, [balance, mutate]);

  const first = data?.[0];
  const more = data?.at(-1)?.next_offset != null;
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = foot.current;
    if (!node || !more || isValidating) return;
    const watcher = new IntersectionObserver(
      ([entry]) => entry?.isIntersecting && void setSize(size + 1),
      { rootMargin: "600px" },
    );
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [more, isValidating, setSize, size]);

  const groups = groupByDay(data?.flatMap((page) => page.items) ?? []);
  const clear = () => {
    setTyped("");
    setFilter("all");
  };

  if (error && !data) return <Failed onRetry={() => void mutate()} />;
  return (
    <Page>
      <PageTitle
        title={t("ledger.title")}
        body={first ? t("ledger.body", { count: first.total, in: first.in_paise, out: first.out_paise }) : " "}
      />
      <div className="sticky top-14 z-20 -mx-4 mb-3 flex flex-col gap-2 bg-canvas/95 px-4 py-2 sm:mx-0 sm:flex-row sm:px-0 lg:top-0 lg:py-3">
        <label className="relative block flex-1 sm:max-w-[380px]">
          <span className="sr-only">{t("ledger.search")}</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-faint" aria-hidden />
          <input
            type="search"
            value={typed}
            maxLength={60}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={t("ledger.search")}
            className="h-11 w-full rounded-control border border-line bg-white pl-10 pr-3 text-[0.9375rem] placeholder:text-faint focus:border-cyan-ink focus:outline-2 focus:outline-cyan/35"
          />
        </label>
        <Segmented<Filter>
          label={t("ledger.title")}
          value={filter}
          onChange={setFilter}
          className="flex [&_label]:h-9"
          options={[
            { value: "all", label: t("ledger.all") },
            { value: "in", label: t("ledger.in") },
            { value: "out", label: t("ledger.out") },
            { value: "credit", label: t("ledger.credit") },
          ]}
        />
      </div>

      {!data ? (
        <div className="space-y-3">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      ) : groups.length === 0 ? (
        <div className="panel">
          <Empty title={t("ledger.none")} body={t("ledger.noneBody")}>
            <Button look="outline" onClick={clear}>
              {t("ledger.clear")}
            </Button>
          </Empty>
        </div>
      ) : (
        <div className="space-y-5">
          {groups.map((group, i) => (
            <section key={group.day} aria-label={dayLabel(group.day)}>
              <div className="mb-2 flex items-baseline justify-between px-1">
                <h2 className="text-sm font-bold">{dayLabel(group.day)}</h2>
                {group.net !== 0 && !(more && i === groups.length - 1) && (
                  <span className="tabular text-[0.8125rem] font-medium text-muted">{inr(group.net, { sign: true })}</span>
                )}
              </div>
              <ul className="panel hairlines overflow-clip">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <TransactionRow item={item} showDay={false} wide />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <div ref={foot} className="h-10">
            {more && <Skeleton className="h-10" />}
          </div>
        </div>
      )}
    </Page>
  );
}
