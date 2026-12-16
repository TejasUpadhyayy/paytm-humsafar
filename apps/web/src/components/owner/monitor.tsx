"use client";

import { AnimatePresence, motion } from "motion/react";
import { Phone, Settings2 } from "lucide-react";
import Link from "next/link";
import { Compare } from "@/components/chart/compare";
import { AuditList } from "@/components/shared/audit-list";
import { Page } from "@/components/shared/page";
import { useTimeLeft } from "@/components/shared/time-left";
import { Button } from "@/components/ui/button";
import { Empty, Failed, Skeleton } from "@/components/ui/feedback";
import { Money } from "@/components/ui/money";
import { Panel } from "@/components/ui/panel";
import { useApi, useNow, useT } from "@/lib/surface";
import type { Monitoring } from "@/lib/types";
import { cn } from "@/lib/utils";
import { RequestStack } from "./request-card";
import { UnusualPanel } from "./unusual";
import { Upcoming } from "./upcoming";

/** How much of the trip has passed, one cell a day. */
function TripProgress({ from, to }: { from: string; to: string }) {
  const now = useNow(60_000);
  const start = new Date(from).getTime();
  const end = new Date(to).getTime();
  const days = Math.max(1, Math.min(31, Math.round((end - start) / 86_400_000)));
  const done = Math.max(0, Math.min(1, (now - start) / (end - start)));
  return (
    <div className="flex gap-1" aria-hidden>
      {Array.from({ length: days }, (_, i) => (
        <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/18">
          <motion.span
            className="block h-full rounded-full bg-cyan"
            initial={false}
            animate={{ width: `${Math.max(0, Math.min(1, done * days - i)) * 100}%` }}
            transition={{ duration: 0.8, ease: [0.22, 0.8, 0.28, 1] }}
          />
        </span>
      ))}
    </div>
  );
}

/** The first five seconds: is everything all right, who is in charge, and for how long. */
function Status({ data }: { data: Monitoring }) {
  const { t } = useT();
  const { delegation, health } = data;
  const name = delegation.delegate.name;
  const left = useTimeLeft(delegation.ends_at);
  const paused = data.status === "paused";
  const mood = paused ? "paused" : health;
  const colour = { calm: "bg-[#32d583]", check: "bg-[#fdb022]", needs_you: "bg-[#fdb022]", paused: "bg-[#98a2b3]" }[mood];
  const gap = data.revenue_paise - data.expected_paise;
  const near = Math.abs(gap) < Math.max(50_000, data.expected_paise * 0.03);

  return (
    <section className="on-navy bg-navy text-white lg:rounded-[18px]">
      <div className="mx-auto max-w-[1120px] px-4 pb-6 pt-4 sm:px-6 lg:px-7 lg:pt-7">
        <div className="flex items-center gap-2.5">
          <span className="relative grid size-3 place-items-center" aria-hidden>
            {mood !== "paused" && <span className={cn("absolute size-3 animate-[ring_2.4s_ease-out_infinite] rounded-full", colour)} />}
            <span className={cn("size-2.5 rounded-full", colour)} />
          </span>
          <AnimatePresence mode="wait" initial={false}>
            <motion.h1
              key={mood}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="text-[1.375rem] font-extrabold leading-tight tracking-[-0.02em] lg:text-[1.625rem]"
            >
              {t(`watch.${mood}`, { name })}
            </motion.h1>
          </AnimatePresence>
        </div>
        <p className="mt-1.5 text-sm text-white/80">{t("watch.inCharge", { name, at: delegation.ends_at })}</p>

        <div className="mt-5 lg:grid lg:grid-cols-[1fr_1fr] lg:gap-10">
          <div>
            <p className="text-[0.8125rem] text-white/70">{t("watch.sales")}</p>
            <Money paise={data.revenue_paise} className="text-[2.5rem] font-extrabold leading-tight tracking-[-0.035em]" />
            <p className="text-sm text-white/80">
              {data.expected_paise === 0 ? t("watch.justStarted") : near ? t("watch.onTrack") : t(gap > 0 ? "watch.ahead" : "watch.behind", { amount: Math.abs(gap) })}
            </p>
          </div>
          <div className="mt-5 lg:mt-0 lg:self-end">
            <div className="mb-2 flex justify-between text-[0.8125rem] text-white/70">
              <span>{delegation.destination}</span>
              <span className="tabular font-semibold text-white">{t("watch.left", { time: left })}</span>
            </div>
            <TripProgress from={delegation.starts_at} to={delegation.ends_at} />
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild look="accent" size="sm" className="flex-1">
                <Link href="/owner/delegation">
                  <Settings2 className="size-4" aria-hidden />
                  {t("watch.manage")}
                </Link>
              </Button>
              <Button asChild look="glass" size="sm" className="flex-1">
                <a href={`tel:${delegation.delegate.phone.replace(/\s/g, "")}`}>
                  <Phone className="size-4" aria-hidden />
                  {t("watch.call", { name })}
                </a>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Figures({ data }: { data: Monitoring }) {
  const { t } = useT();
  const { allowance, delegate } = data.delegation;
  const used = Math.min(1, allowance.spent_today_paise / Math.max(1, allowance.daily_paise));
  const cells = [
    { label: t("watch.balance"), value: <Money paise={data.balance_paise} /> },
    { label: t("watch.expenses"), value: <Money paise={data.expenses_paise} /> },
    { label: t("watch.paid"), value: t("watch.paidOf", data.tasks) },
    { label: t("watch.collected"), value: <Money paise={data.collected_dues_paise} /> },
  ];
  return (
    <section className="panel">
      <dl className="grid grid-cols-2 sm:grid-cols-4">
        {cells.map((cell, i) => (
          <div key={cell.label} className={cn("border-line px-4 py-3.5 sm:px-5", i % 2 && "border-l", i > 1 && "border-t sm:border-t-0", i === 2 && "sm:border-l")}>
            <dt className="text-[0.8125rem] text-muted">{cell.label}</dt>
            <dd className="tabular mt-0.5 text-lg font-bold tracking-[-0.01em]">{cell.value}</dd>
          </div>
        ))}
      </dl>
      <div className="border-t border-line px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap justify-between gap-x-4 text-[0.8125rem]">
          <span className="font-semibold">{t("watch.allowance", { name: delegate.name })}</span>
          <span className="tabular text-muted">
            {t("watch.allowanceUsed", { spent: allowance.spent_today_paise, limit: allowance.daily_paise })}
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-hush">
          <motion.div
            className={cn("h-full rounded-full", used > 0.9 ? "bg-warning-mark" : "bg-navy")}
            initial={false}
            animate={{ width: `${used * 100}%` }}
            transition={{ duration: 0.7, ease: [0.22, 0.8, 0.28, 1] }}
          />
        </div>
      </div>
    </section>
  );
}

export function Monitor() {
  const { t } = useT();
  const { data, error, mutate } = useApi<Monitoring | null>("/owner/monitoring");
  if (error && !data) return <Failed onRetry={() => void mutate()} />;
  if (!data)
    return (
      <div>
        <Skeleton className="h-72 rounded-none bg-navy/80" />
        <Page>
          <Skeleton className="h-40" />
        </Page>
      </div>
    );

  return (
    <div>
      <div className="lg:mx-auto lg:max-w-[1120px] lg:px-8 lg:pt-20">
        <Status data={data} />
      </div>
      <Page className="lg:pt-6">
        <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
          <div className="contents lg:flex lg:flex-col lg:gap-5">
            <div className="order-2">
              <Figures data={data} />
            </div>
            {data.expected_paise > 0 && (
              <div className="order-5">
                <Compare title={t("watch.byDay")} days={data.by_day} />
              </div>
            )}
            <div className="order-6">
              <Upcoming title={t("watch.remaining")} items={data.remaining.map((c) => ({ ...c, attention: c.status === "awaiting_approval" }))} />
            </div>
          </div>
          <div className="contents lg:flex lg:flex-col lg:gap-5">
            {data.requests.length > 0 && (
              <div className="order-1">
                <RequestStack requests={data.requests} />
              </div>
            )}
            {data.unusual.length > 0 && (
              <div className="order-3">
                <UnusualPanel items={data.unusual} />
              </div>
            )}
            <div className="order-4">
              <Panel
                title={t("watch.timeline")}
                aside={
                  <Link href="/owner/activity" className="text-[0.8125rem] font-semibold text-cyan-ink hover:underline">
                    {t("do.seeAll")}
                  </Link>
                }
              >
                {data.timeline.length ? <AuditList entries={data.timeline.slice(0, 12)} /> : <Empty title={t("watch.timelineNone")} />}
              </Panel>
            </div>
          </div>
        </div>
      </Page>
    </div>
  );
}
