"use client";

import { ChevronRight, CircleCheck, Download } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Compare } from "@/components/chart/compare";
import { AuditList } from "@/components/shared/audit-list";
import { EngineNote } from "@/components/shared/engine-note";
import { Page } from "@/components/shared/page";
import { TransactionRow } from "@/components/shared/transactions";
import { Button } from "@/components/ui/button";
import { Empty, Failed, Skeleton } from "@/components/ui/feedback";
import { Money } from "@/components/ui/money";
import { Panel } from "@/components/ui/panel";
import { hasKey } from "@/lib/i18n";
import { useAction, useApi, useMe, useSend, useT } from "@/lib/surface";
import type { Narrative, Report, Transaction } from "@/lib/types";
import { FigureRow } from "./score";
import { UnusualPanel } from "./unusual";

const RISE = { hidden: { opacity: 0, y: 14 }, shown: { opacity: 1, y: 0 } };

/** The moment the owner has been waiting for: one sentence, one number, then the detail. */
function Opening({ report, summary }: { report: Report; summary?: Narrative }) {
  const { t } = useT();
  const { data: me } = useMe();
  const { delegation } = report;
  return (
    <motion.section
      initial="hidden"
      animate="shown"
      transition={{ staggerChildren: 0.12, delayChildren: 0.05 }}
      className="on-navy bg-navy text-white lg:rounded-[18px]"
    >
      <div className="mx-auto grid max-w-[1120px] gap-7 px-4 pb-7 pt-6 sm:px-6 lg:grid-cols-[1fr_1fr] lg:gap-12 lg:px-8 lg:py-9">
        <div>
          <motion.h1 variants={RISE} className="text-[1.75rem] font-extrabold leading-tight tracking-[-0.025em] lg:text-[2.25rem]">
            {t("report.welcome", { name: me?.user.name ?? "" })}
          </motion.h1>
          <motion.p variants={RISE} className="mt-1 text-[1.0625rem] font-medium text-white/85">
            {t(report.finished ? "report.sub" : "report.still")}
          </motion.p>
          <motion.p variants={RISE} className="mt-2 text-sm text-white/70">
            {t("report.period", { since: report.since, until: report.until, name: delegation.delegate.name })}
          </motion.p>
          <motion.div variants={RISE} className="mt-6">
            <p className="text-[0.8125rem] text-white/70">{t(report.net_paise >= 0 ? "report.net" : "report.netDown")}</p>
            <Money
              paise={Math.abs(report.net_paise)}
              className="text-[2.875rem] font-extrabold leading-tight tracking-[-0.04em] text-cyan lg:text-[3.5rem]"
            />
          </motion.div>
        </div>
        <motion.div variants={RISE} className="border-t border-white/15 pt-5 lg:border-l lg:border-t-0 lg:pl-12 lg:pt-0">
          <h2 className="text-[0.8125rem] font-semibold text-white/70">{t("report.summary")}</h2>
          {summary ? (
            <>
              <p className="mt-1.5 text-lg font-bold leading-snug">{summary.headline}</p>
              <p className="mt-2 text-[0.9375rem] leading-relaxed text-white/85">{summary.body}</p>
              <ul className="mt-3 space-y-1.5 text-sm text-white/85">
                {summary.points.map((point) => (
                  <li key={point} className="flex gap-2.5">
                    <span className="mt-[9px] h-[3px] w-2 shrink-0 rounded-full bg-cyan" aria-hidden />
                    {point}
                  </li>
                ))}
              </ul>
              <EngineNote engine={summary.engine} className="mt-4 text-white/65" />
            </>
          ) : (
            <Skeleton className="mt-3 h-32 bg-white/12" />
          )}
        </motion.div>
      </div>
    </motion.section>
  );
}

function FollowUps({ report }: { report: Report }) {
  const { t } = useT();
  const clear = report.follow_ups[0]?.code === "follow.none";
  if (clear)
    return (
      <div className="panel flex items-center gap-3 px-4 py-4 text-[0.9375rem] font-semibold sm:px-5">
        <CircleCheck className="size-5 shrink-0 text-success" aria-hidden />
        {t("follow.none")}
      </div>
    );
  return (
    <Panel title={t("report.follow")}>
      <ul className="hairlines mt-1">
        {report.follow_ups.map((item, i) => (
          <li key={`${item.code}${i}`}>
            <Link href={item.link} className="group flex min-h-13 items-center gap-3 px-4 py-3 hover:bg-canvas sm:px-5">
              <span className="size-2 shrink-0 rounded-full bg-warning-mark" aria-hidden />
              <span className="flex-1 text-[0.9375rem] font-medium">{hasKey(item.code) ? t(item.code, item.params) : item.code}</span>
              <ChevronRight className="size-4 shrink-0 text-faint group-hover:text-muted" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Records({ title, empty, items, total }: { title: string; empty: string; items: Transaction[]; total?: number }) {
  return (
    <Panel title={title} aside={items.length > 0 && <Money paise={total ?? items.reduce((sum, i) => sum + i.amount_paise, 0)} className="text-sm font-semibold text-muted" />}>
      {items.length ? (
        <ul className="hairlines mt-1">
          {items.map((item) => (
            <li key={item.id}>
              <TransactionRow item={item} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty title={empty} className="py-7" />
      )}
    </Panel>
  );
}

function Actions({ report }: { report: Report }) {
  const { t } = useT();
  const shown = Object.entries(report.actions).filter(([key]) => hasKey(`report.act.${key}`));
  if (!shown.length) return null;
  return (
    <Panel title={t("report.actions", { name: report.delegation.delegate.name })}>
      <dl className="space-y-2.5 px-4 pb-4 pt-1 text-sm sm:px-5">
        {shown.map(([key, count]) => {
          const label = `report.act.${key}`;
          return (
            <div key={key} className="flex justify-between gap-4">
              <dt className="text-body">{hasKey(label) && t(label)}</dt>
              <dd className="tabular font-semibold">{count}</dd>
            </div>
          );
        })}
      </dl>
    </Panel>
  );
}

export function ReportScreen({ id }: { id: string }) {
  const { t, lang } = useT();
  const router = useRouter();
  const send = useSend();
  const { busy, run } = useAction();
  const { data: report, error, mutate } = useApi<Report>(`/owner/reports/${id}`);
  const { data: summary } = useApi<Narrative>(report ? `/owner/reports/${id}/summary?lang=${lang}` : null);

  if (error && !report)
    return error.status === 404 ? (
      <Empty title={t("report.missing")} className="pt-24">
        <Button asChild look="outline">
          <Link href="/owner">{t("nav.home")}</Link>
        </Button>
      </Empty>
    ) : (
      <Failed onRetry={() => void mutate()} />
    );
  if (!report)
    return (
      <div>
        <Skeleton className="h-80 rounded-none bg-navy/80" />
        <Page>
          <Skeleton className="h-40" />
        </Page>
      </div>
    );

  const acknowledge = async () => {
    if (await run("done", () => send(`/owner/reports/${id}/acknowledge`))) router.push("/owner");
  };

  return (
    <div>
      <div className="lg:mx-auto lg:max-w-[1120px] lg:px-8 lg:pt-20">
        <Opening report={report} summary={summary} />
      </div>
      <Page className="lg:pt-6">
        <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
          <div className="contents lg:flex lg:flex-col lg:gap-5">
            <div className="order-2">
              <FigureRow
                items={[
                  { label: t("report.revenue"), paise: report.revenue_paise, note: t("report.against", { expected: report.expected_revenue_paise }) },
                  { label: t("report.in"), paise: report.cash_in_paise },
                  { label: t("report.out"), paise: report.cash_out_paise },
                  { label: t("report.closing"), paise: report.closing_balance_paise },
                ]}
              />
            </div>
            <div className="order-3">
              <Compare title={t("report.byDay")} days={report.by_day} />
            </div>
            <div className="order-5">
              <Records title={t("report.payments")} empty={t("report.paymentsNone")} items={report.payments} />
            </div>
            <div className="order-6">
              <Records title={t("report.other")} empty={t("report.otherNone")} items={report.other_payments} />
            </div>
            <div className="order-7">
              <Records title={t("report.collections")} empty={t("report.collectionsNone")} items={report.collections} total={report.collected_paise} />
            </div>
          </div>
          <div className="contents lg:flex lg:flex-col lg:gap-5">
            <div className="order-1">
              <FollowUps report={report} />
            </div>
            {report.unusual.length > 0 && (
              <div className="order-4">
                <UnusualPanel items={report.unusual} />
              </div>
            )}
            <div className="order-8">
              <Actions report={report} />
            </div>
            <div className="order-9 space-y-2">
              {report.finished && !report.acknowledged && (
                <Button size="lg" className="w-full" busy={busy === "done"} onClick={() => void acknowledge()}>
                  {t("report.done")}
                </Button>
              )}
              <Button asChild look="outline" size="lg" className="w-full">
                <a href={`/api/owner/reports/${id}/pdf?lang=${lang}&surface=owner`} download>
                  <Download className="size-[18px]" aria-hidden />
                  {t("report.download")}
                </a>
              </Button>
              {report.finished && (
                <p className="pt-1 text-center text-[0.8125rem] text-muted">{t("report.doneNote", { name: report.delegation.delegate.name })}</p>
              )}
            </div>
            <div className="order-10">
              <Panel title={t("report.audit")}>
                <AuditList entries={report.timeline} className="max-h-[640px] overflow-y-auto" />
              </Panel>
            </div>
          </div>
        </div>
      </Page>
    </div>
  );
}
