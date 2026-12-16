"use client";

import { AnimatePresence, motion } from "motion/react";
import { CircleAlert, Info } from "lucide-react";
import { useState } from "react";
import { Horizon } from "@/components/chart/horizon";
import { FigureRow, ScoreCard } from "@/components/owner/score";
import { EngineNote } from "@/components/shared/engine-note";
import { Skeleton } from "@/components/ui/feedback";
import { TextField } from "@/components/ui/field";
import { Panel, Row } from "@/components/ui/panel";
import { inr } from "@/lib/format";
import { hasKey } from "@/lib/i18n";
import { useApi, useT } from "@/lib/surface";
import type { Handling, Narrative, Plan } from "@/lib/types";
import { cn } from "@/lib/utils";
import { HandlingEditor } from "./handling";
import { LimitsEditor } from "./limits";

export interface PlanChanges {
  limits?: Partial<Plan["limits"]>;
  permissions?: Record<string, boolean>;
  supplier_ids?: string[];
  delegate_id?: string;
  owner_note?: string;
  handling?: Record<string, Handling>;
}

function Warnings({ plan }: { plan: Plan }) {
  const { t } = useT();
  return (
    <AnimatePresence initial={false}>
      {plan.warnings.length > 0 && (
        <motion.ul
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="space-y-2 overflow-hidden"
          aria-label={t("plan.warnings")}
          aria-live="polite"
        >
          {plan.warnings.map((warning, i) => {
            const Icon = warning.severity === "info" ? Info : CircleAlert;
            return (
              <li
                key={`${warning.code}-${i}`}
                className={cn(
                  "flex gap-3 rounded-panel px-4 py-3 text-sm font-medium",
                  warning.severity === "critical" && "bg-critical-wash text-critical",
                  warning.severity === "warning" && "bg-warning-wash text-warning",
                  warning.severity === "info" && "bg-cyan-wash text-cyan-ink",
                )}
              >
                <Icon className="mt-0.5 size-[18px] shrink-0" aria-hidden />
                {hasKey(warning.code) ? t(warning.code, warning.params) : warning.code}
              </li>
            );
          })}
        </motion.ul>
      )}
    </AnimatePresence>
  );
}

function Dues({ plan }: { plan: Plan }) {
  const { t } = useT();
  const { dues } = plan.facts;
  return (
    <Panel
      title={t("plan.dues")}
      aside={dues.length > 0 && <span className="tabular text-sm font-semibold text-muted">{inr(dues.reduce((s, d) => s + d.amount_paise, 0))}</span>}
    >
      {dues.length ? (
        <ul className="hairlines mt-1">
          {dues.slice(0, 6).map((due) => (
            <li key={due.receivable_id}>
              <Row
                title={due.customer}
                value={inr(due.amount_paise)}
                sub={
                  due.usual_delay_days >= 2
                    ? t("plan.duesLate", { day: due.expected_on, days: Math.round(due.usual_delay_days) })
                    : t("plan.duesOn", { day: due.expected_on })
                }
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 pb-4 text-sm text-muted sm:px-5">{t("plan.duesNone")}</p>
      )}
    </Panel>
  );
}

export function PlanStep({ plan, onChange }: { plan: Plan; onChange: (changes: PlanChanges) => void }) {
  const { t, lang } = useT();
  const { data: words } = useApi<Narrative>(`/owner/plans/${plan.id}/narrative?lang=${lang}`);
  const [note, setNote] = useState(plan.owner_note);
  const { delegate, recommended, forecast, facts, catalogue } = plan;

  const rehandle = (item: Plan["commitments"][number], handling: Handling) => {
    // Handing a payment over means its supplier has to be one the delegate may pay.
    const supplier = handling === "delegate" ? item.supplier_id : null;
    onChange({
      handling: { [item.key]: handling },
      ...(supplier && !plan.supplier_ids.includes(supplier) ? { supplier_ids: [...plan.supplier_ids, supplier] } : {}),
    });
  };

  return (
    <div>
      <header className="max-w-[720px]">
        <p className="text-sm font-semibold text-muted">
          {plan.destination && `${plan.destination}, `}
          {t("plan.dates", { start: plan.starts_at, end: plan.ends_at })}
        </p>
        {words ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <h1 className="mt-1 text-[1.625rem] font-extrabold leading-tight tracking-[-0.025em] lg:text-[2rem]">{words.headline}</h1>
            <p className="mt-2 text-[0.9375rem] leading-relaxed text-body lg:text-base">{words.body}</p>
            <EngineNote engine={words.engine} className="mt-2" />
          </motion.div>
        ) : (
          <div className="mt-2 space-y-2">
            <Skeleton className="h-9 w-4/5" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        )}
      </header>

      <div className="mt-6 flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <div className="order-1 empty:hidden">
            <Warnings plan={plan} />
          </div>
          <div className="order-4">
            <HandlingEditor plan={plan} onChange={rehandle} />
          </div>
          <div className="order-3">
            <Horizon title={t("plan.timeline")} timeline={forecast.timeline} reserve={plan.limits.reserve} lowestDay={forecast.lowest_day} />
          </div>
          <div className="order-5">
            <FigureRow
              items={[
                { label: t("plan.sales"), paise: facts.revenue_paise },
                { label: t("plan.funds"), paise: recommended.operating_funds.value },
                { label: t("sim.lowest"), paise: Math.round(forecast.lowest_paise / 10000) * 10000 },
                { label: t("home.balance"), paise: facts.opening_paise },
              ]}
            />
          </div>
        </div>
        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <div className="order-2">
            <Panel>
              <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
                <div className="min-w-0">
                  <p className="truncate font-bold">{delegate.name}</p>
                  <p className="text-[0.8125rem] text-muted">{delegate.role}</p>
                </div>
                <label className="relative shrink-0 rounded-control border border-line px-3 py-2 text-[0.8125rem] font-semibold hover:bg-canvas has-focus-visible:border-cyan-ink">
                  {t("plan.change")}
                  <select
                    className="absolute inset-0 cursor-pointer opacity-0"
                    value={delegate.id}
                    onChange={(e) => onChange({ delegate_id: e.target.value })}
                    aria-label={t("q.ask_delegate")}
                  >
                    {catalogue.delegates.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}, {d.role}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <h2 className="px-4 pt-3.5 text-[0.9375rem] font-bold sm:px-5">{t("plan.limits")}</h2>
              <LimitsEditor limits={plan.limits} recommended={recommended} onCommit={(key, value) => onChange({ limits: { [key]: value } })} />
            </Panel>
          </div>
          <div className="order-7">
            <Dues plan={plan} />
          </div>
          <div className="order-6">
            <Panel>
              <TextField
                className="px-4 py-4 sm:px-5"
                label={t("plan.note", { name: delegate.name })}
                placeholder={t("plan.notePlace")}
                value={note}
                maxLength={500}
                onChange={(e) => setNote(e.target.value)}
                onBlur={() => note !== plan.owner_note && onChange({ owner_note: note })}
              />
            </Panel>
          </div>
          <div className="order-8">
            <ScoreCard score={plan.score.score} band={plan.score.band} factors={plan.score.factors} />
          </div>
        </div>
      </div>
    </div>
  );
}
