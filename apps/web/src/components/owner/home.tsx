"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { MoneyChart, type Range } from "@/components/chart/money-chart";
import { EngineNote } from "@/components/shared/engine-note";
import { Page } from "@/components/shared/page";
import { TransactionRow } from "@/components/shared/transactions";
import { Button } from "@/components/ui/button";
import { Empty, Failed, Skeleton } from "@/components/ui/feedback";
import { Money } from "@/components/ui/money";
import { Panel } from "@/components/ui/panel";
import { formatDate, inr } from "@/lib/format";
import { useApi, useMe, useNow, useT } from "@/lib/surface";
import type { Delegation, Narrative, OwnerHome } from "@/lib/types";
import { AwayInvite } from "./away-invite";
import { Monitor } from "./monitor";
import { RequestStack } from "./request-card";
import { Upcoming } from "./upcoming";

function HomeSkeleton() {
  return (
    <Page>
      <Skeleton className="h-8 w-56" />
      <Skeleton className="mt-3 h-4 w-72 max-w-full" />
      <div className="mt-8 grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          <Skeleton className="h-12 w-52" />
          <Skeleton className="h-72" />
        </div>
        <Skeleton className="h-72" />
      </div>
    </Page>
  );
}

function Balance({ home }: { home: OwnerHome }) {
  const { t } = useT();
  const { today, projection } = home;
  const stats = [
    { label: t("home.collected"), value: today.collected_paise, note: t("home.usual", { usual: today.usual_by_now_paise }) },
    { label: t("home.spent"), value: today.expenses_paise, note: t("home.payments", { count: today.payments }) },
    {
      label: t("home.week"),
      value: Math.round(projection.in_seven_days_paise / 10000) * 10000,
      note: t("home.lowest", { amount: Math.round(projection.lowest_paise / 10000) * 10000, day: projection.lowest_day }),
    },
  ];
  return (
    <section aria-label={t("home.balance")}>
      <p className="text-sm font-medium text-muted">{t("home.balance")}</p>
      <Money paise={home.balance_paise} className="mt-0.5 block text-[2.625rem] font-extrabold leading-[1.1] tracking-[-0.035em] lg:text-[3rem]" />
      <dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-4 border-t border-line pt-4 sm:grid-cols-3">
        {stats.map((stat, i) => (
          <div key={stat.label} className={i === 2 ? "col-span-2 sm:col-span-1" : ""}>
            <dt className="text-[0.8125rem] text-muted">{stat.label}</dt>
            <dd>
              <Money paise={stat.value} className="text-lg font-bold tracking-[-0.01em]" />
              <span className="mt-0.5 block text-xs text-muted">{stat.note}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Scheduled({ delegation }: { delegation: Delegation }) {
  const { t } = useT();
  return (
    <Link href="/owner/delegation" className="on-navy flex items-center justify-between gap-4 rounded-panel bg-navy px-5 py-4 text-white">
      <span className="font-semibold">{t("home.scheduled", { name: delegation.delegate.name, at: delegation.starts_at })}</span>
      <ArrowRight className="size-5 shrink-0 text-cyan" aria-hidden />
    </Link>
  );
}

function WelcomeBack({ id, name }: { id: string; name: string }) {
  const { t } = useT();
  return (
    <section className="on-navy flex flex-wrap items-center justify-between gap-4 rounded-panel bg-navy px-5 py-5 text-white">
      <div>
        <h2 className="text-xl font-extrabold tracking-[-0.015em]">{t("home.back", { name })}</h2>
        <p className="mt-1 text-sm text-white/80">{t("home.backBody")}</p>
      </div>
      <Button asChild look="accent">
        <Link href={`/owner/report/${id}`}>{t("home.backDo")}</Link>
      </Button>
    </section>
  );
}

export function OwnerHomeScreen() {
  const { t, lang } = useT();
  const [range, setRange] = useState<Range>("30");
  const { data: home, error, mutate } = useApi<OwnerHome>("/owner/home?days=30");
  const { data: ranged } = useApi<OwnerHome>(range === "30" ? null : `/owner/home?days=${range}`);
  const { data: briefing } = useApi<Narrative>(`/owner/briefing?lang=${lang}`);
  const { data: me } = useMe();
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(useNow()));

  if (error && !home) return <Failed onRetry={() => void mutate()} />;
  if (!home || !me) return <HomeSkeleton />;
  const running = home.delegation;
  if (running && (running.status === "active" || running.status === "paused")) return <Monitor />;

  const greeting = hour < 12 ? "hello.morning" : hour < 17 ? "hello.afternoon" : "hello.evening";
  const history = (range === "30" ? home : ranged)?.history ?? home.history;

  return (
    <Page>
      <header className="lg:pr-14">
        <h1 className="text-[1.5rem] font-extrabold leading-tight tracking-[-0.02em] lg:text-[1.75rem]">{t(greeting, { name: me.user.name })}</h1>
        {briefing ? (
          <p className="mt-1.5 max-w-[62ch] text-[0.9375rem] text-body">{briefing.body}</p>
        ) : (
          <Skeleton className="mt-3 h-4 w-80 max-w-full" />
        )}
      </header>

      <div className="mt-6 flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-x-8">
        <div className="contents lg:flex lg:flex-col lg:gap-6">
          {home.welcome_back && (
            <div className="order-1">
              <WelcomeBack id={home.welcome_back} name={me.user.name} />
            </div>
          )}
          <div className="order-2">
            <Balance home={home} />
          </div>
          {home.requests.length > 0 && (
            <div className="order-3">
              <RequestStack requests={home.requests} />
            </div>
          )}
          <div className="order-6">
            <MoneyChart history={history} range={range} onRange={setRange} />
          </div>
          <div className="order-5">
            <Upcoming title={t("home.upcoming")} items={home.week.items} />
          </div>
        </div>

        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <div className="order-4">{running ? <Scheduled delegation={running} /> : <AwayInvite home={home} />}</div>
          <div className="order-7">
            <Panel title={t("home.briefing")}>
              <div className="px-4 pb-4 sm:px-5">
                {briefing ? (
                  <>
                    <p className="text-sm font-semibold">{briefing.headline}</p>
                    <ul className="mt-2 space-y-2 text-sm text-body">
                      {briefing.points.map((point) => (
                        <li key={point} className="flex gap-2.5">
                          <span className="mt-[9px] h-[3px] w-2 shrink-0 rounded-full bg-cyan" aria-hidden />
                          {point}
                        </li>
                      ))}
                    </ul>
                    {home.dues.count > 0 && (
                      <p className="mt-3 flex justify-between gap-3 border-t border-line pt-3 text-sm">
                        <span className="text-muted">
                          {t("home.dues")}, {t("home.duesCount", { count: home.dues.count })}
                        </span>
                        <span className="tabular font-semibold">{inr(home.dues.total_paise)}</span>
                      </p>
                    )}
                    <EngineNote engine={briefing.engine} className="mt-3" />
                  </>
                ) : (
                  <Skeleton className="h-28" />
                )}
              </div>
            </Panel>
          </div>
          <div className="order-8">
            <Panel
              title={t("home.recent")}
              aside={
                <Link href="/owner/ledger" className="rounded-md text-[0.8125rem] font-semibold text-cyan-ink hover:underline">
                  {t("do.seeAll")}
                </Link>
              }
            >
              {home.recent.length ? (
                <ul className="hairlines mt-1">
                  {home.recent.slice(0, 6).map((item) => (
                    <li key={item.id}>
                      <TransactionRow item={item} />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title={t("home.recentNone")} />
              )}
            </Panel>
          </div>
        </div>
      </div>
      <p className="mt-8 text-center text-xs text-muted lg:hidden">
        {t("app.prototype")}. {t("app.synthetic")} {formatDate(home.now, "day", lang)}
      </p>
    </Page>
  );
}
