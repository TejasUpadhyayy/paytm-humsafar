"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Horizon } from "@/components/chart/horizon";
import { useDayLabel } from "@/components/shared/day-label";
import { Page, PageTitle } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Failed, Skeleton, Tag, type Tone } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { addDays, indiaDay, inr } from "@/lib/format";
import { hasKey } from "@/lib/i18n";
import { useApi, useNow, useT } from "@/lib/surface";
import type { Handling, Simulation } from "@/lib/types";
import { cn } from "@/lib/utils";
import { FigureRow, ScoreCard } from "./score";

const LENGTHS = ["1", "3", "7", "14", "30"] as const;
type Choice = (typeof LENGTHS)[number] | "other";
const percent = (share: number) => (share * 100).toFixed(1);
const TONE: Record<Handling, Tone> = { delegate: "success", ask_me: "warning", schedule: "info", owner: "critical" };

function Steps({ sim }: { sim: Simulation }) {
  const { t } = useT();
  return (
    <Panel title={t("sim.steps")}>
      {sim.advice.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-body sm:px-5">{t("sim.stepsNone")}</p>
      ) : (
        <ol className="space-y-3 px-4 pb-4 pt-1 sm:px-5">
          {sim.advice.map((item, i) => (
            <li key={item.code} className="flex gap-3 text-sm leading-relaxed">
              <span className="tabular grid size-6 shrink-0 place-items-center rounded-full bg-cyan-wash text-xs font-bold text-cyan-ink">{i + 1}</span>
              {hasKey(item.code) ? t(item.code, item.params) : item.code}
            </li>
          ))}
        </ol>
      )}
      <div className="border-t border-line p-4 sm:px-5">
        <Button asChild size="lg" className="w-full">
          <Link href={`/owner/away?days=${sim.days}&start=${indiaDay(sim.start)}`}>
            {t("sim.go")}
            <ArrowRight className="size-[18px]" aria-hidden />
          </Link>
        </Button>
      </div>
    </Panel>
  );
}

function Payments({ sim }: { sim: Simulation }) {
  const { t } = useT();
  const dayLabel = useDayLabel();
  const [all, setAll] = useState(false);
  const name = sim.delegate?.name ?? "";
  const shown = all ? sim.commitments : sim.commitments.slice(0, 8);
  return (
    <Panel
      title={t("plan.payments")}
      aside={
        <span className="flex flex-wrap justify-end gap-1.5">
          {sim.approvals > 0 && (
            <Tag tone="warning">
              {sim.approvals} {t("h.ask_me")}
            </Tag>
          )}
          {sim.unassigned > 0 && (
            <Tag tone="critical">
              {sim.unassigned} {t("sim.nobody")}
            </Tag>
          )}
        </span>
      }
    >
      <ul className="hairlines mt-1">
        {shown.map((item) => (
          <li key={item.key} className="flex items-start justify-between gap-4 px-4 py-3 sm:px-5">
            <div className="min-w-0">
              <p className="truncate text-[0.9375rem] font-semibold">{item.title}</p>
              <Tag tone={TONE[item.handling]} className="mt-1">
                {item.handling === "owner" ? t("sim.nobody") : t(`h.${item.handling}`, { name })}
              </Tag>
            </div>
            <div className="shrink-0 text-right">
              <p className="tabular text-[0.9375rem] font-semibold">{inr(item.amount)}</p>
              <p className="mt-0.5 text-[0.8125rem] text-muted">{dayLabel(item.due_on)}</p>
            </div>
          </li>
        ))}
      </ul>
      {sim.commitments.length > shown.length && (
        <div className="border-t border-line p-2">
          <Button look="quiet" size="sm" className="w-full" onClick={() => setAll(true)}>
            {t("plan.showAll", { count: sim.commitments.length })}
          </Button>
        </div>
      )}
    </Panel>
  );
}

export function SimulatorScreen() {
  const { t } = useT();
  const today = indiaDay(new Date(useNow(60_000)));
  const [choice, setChoice] = useState<Choice>("7");
  const [custom, setCustom] = useState("10");
  const [leaving, setLeaving] = useState<string | null>(null);
  const start = leaving && leaving >= today ? leaving : addDays(today, 1);
  const typed = /^\d{1,2}$/.test(custom) ? Number(custom) : 0;
  const days = choice === "other" ? typed : Number(choice);
  const valid = days >= 1 && days <= 60;
  const { data: sim, error, isValidating, mutate } = useApi<Simulation>(
    valid ? `/owner/simulate?start=${start}&days=${days}` : null,
    { keepPreviousData: true },
  );

  return (
    <Page>
      <PageTitle title={t("sim.title")} body={t("sim.body")} />
      <div className="panel mb-5 flex flex-col gap-4 px-4 py-4 sm:px-5 lg:flex-row lg:items-end lg:gap-8">
        <div className="min-w-0 lg:flex-1">
          <p className="mb-1.5 text-sm font-semibold text-body">{t("sim.length")}</p>
          <Segmented<Choice>
            label={t("sim.length")}
            value={choice}
            onChange={setChoice}
            className="flex w-full [&_label]:h-10 [&_label]:px-1"
            options={[
              ...LENGTHS.map((value) => ({
                value,
                label: (
                  <>
                    {value}
                    <span className="max-sm:sr-only"> {t("sim.unit", { count: Number(value) })}</span>
                  </>
                ),
              })),
              { value: "other" as const, label: t("sim.custom") },
            ]}
          />
        </div>
        <div className="flex items-end gap-3">
          {choice === "other" && (
            <Field
              label={t("sim.daysLabel")}
              inputMode="numeric"
              value={custom}
              onChange={(e) => setCustom(e.target.value.replace(/\D/g, "").slice(0, 2))}
              error={valid ? undefined : t("sim.customBad")}
              className="w-28"
            />
          )}
          <Field
            label={t("sim.start")}
            type="date"
            value={start}
            min={today}
            max={addDays(today, 60)}
            onChange={(e) => e.target.value && setLeaving(e.target.value)}
            className="min-w-0 flex-1 lg:w-44"
          />
        </div>
      </div>

      {error ? (
        <Failed onRetry={() => void mutate()} />
      ) : !sim ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <Skeleton className="h-96" />
          <Skeleton className="h-96" />
        </div>
      ) : (
        <div className={cn("flex flex-col gap-5 transition-opacity duration-200 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start", isValidating && "opacity-60")} aria-busy={isValidating}>
          <div className="contents lg:flex lg:flex-col lg:gap-5">
            <div className="order-2">
              <FigureRow
                items={[
                  { label: t("sim.revenue"), paise: sim.revenue_paise },
                  { label: t("sim.out"), paise: sim.commitments.reduce((sum, c) => sum + c.amount, 0) },
                  { label: t("sim.lowest"), paise: Math.round(sim.lowest_paise / 10_000) * 10_000 },
                  { label: t("plan.reserve"), paise: sim.reserve_paise },
                ]}
              />
            </div>
            <div className="order-3">
              <Horizon title={t("sim.timeline")} timeline={sim.timeline} reserve={sim.reserve_paise} lowestDay={sim.lowest_day} />
              <p className={cn("mt-2 px-1 text-sm font-medium", sim.shortfall_risk >= 0.05 ? "text-warning" : "text-success")}>
                {sim.shortfall_risk >= 0.05 ? t("sim.risk", { percent: Math.round(sim.shortfall_risk * 100) }) : t("sim.noRisk")}
              </p>
            </div>
            <div className="order-5">
              <Payments sim={sim} />
            </div>
            <p className="order-6 px-1 text-[0.8125rem] leading-relaxed text-muted">
              {t("sim.model", { error: percent(sim.model.error), baseline: percent(sim.model.baseline_error) })}
            </p>
          </div>
          <div className="contents lg:sticky lg:top-8 lg:flex lg:flex-col lg:gap-5">
            <div className="order-1">
              <ScoreCard score={sim.score} band={sim.band} factors={sim.factors} improved={sim.score_if_prepared} />
            </div>
            <div className="order-4">
              <Steps sim={sim} />
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}
