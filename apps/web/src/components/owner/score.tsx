"use client";

import { motion } from "motion/react";
import { Money } from "@/components/ui/money";
import { Tag, type Tone } from "@/components/ui/feedback";
import { hasKey } from "@/lib/i18n";
import { useT } from "@/lib/surface";
import type { Factor } from "@/lib/types";
import { cn } from "@/lib/utils";

const BAND: Record<"strong" | "fair" | "weak", Tone> = { strong: "success", fair: "warning", weak: "critical" };

interface Props {
  score: number;
  band: keyof typeof BAND;
  factors: Factor[];
  improved?: number;
  className?: string;
}

/** The score is the sum of its five parts, so it is drawn as five parts. */
export function ScoreCard({ score, band, factors, improved, className }: Props) {
  const { t } = useT();
  return (
    <section className={cn("panel px-4 py-4 sm:px-5", className)} aria-label={t("sim.score")}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-[0.9375rem] font-bold">{t("sim.score")}</h2>
        <Tag tone={BAND[band]}>{t(`sim.${band}`)}</Tag>
      </div>
      <p className="mt-1 flex items-baseline gap-2">
        <motion.span
          key={score}
          initial={{ opacity: 0.4, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className="tabular text-[2.75rem] font-extrabold leading-none tracking-[-0.04em]"
        >
          {score}
        </motion.span>
        <span className="text-sm text-muted">{t("sim.outOf")}</span>
      </p>
      {improved !== undefined && improved > score && (
        <p className="mt-1.5 text-sm font-semibold text-success">{t("sim.improve", { points: improved })}</p>
      )}
      <div className="mt-4 flex gap-[3px]" aria-hidden>
        {factors.map((f) => (
          <span key={f.key} className="h-2 overflow-hidden rounded-full bg-hush" style={{ flexGrow: f.out_of, flexBasis: 0 }}>
            <motion.span
              className="block h-full rounded-full bg-navy"
              initial={{ width: 0 }}
              animate={{ width: `${(f.points / f.out_of) * 100}%` }}
              transition={{ duration: 0.6, ease: [0.22, 0.8, 0.28, 1] }}
            />
          </span>
        ))}
      </div>
      <ul className="mt-3 space-y-3 border-t border-line pt-3">
        {factors.map((f) => {
          const sub = `${f.reason_key}.sub`;
          return (
            <li key={f.key} className="flex items-start justify-between gap-4 text-sm">
              <div className="min-w-0">
                <p className="font-semibold">{hasKey(f.reason_key) ? t(f.reason_key) : f.key}</p>
                {hasKey(sub) && <p className="text-[0.8125rem] text-muted">{t(sub, f.params)}</p>}
              </div>
              <p className="tabular shrink-0 font-semibold">
                {f.points}
                <span className="font-medium text-muted">/{f.out_of}</span>
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Money figures shown side by side with one rule between them. */
export function FigureRow({ items }: { items: { label: string; paise: number; note?: string }[] }) {
  return (
    <dl className="panel grid grid-cols-2 sm:grid-cols-4">
      {items.map((item, i) => (
        <div key={item.label} className={cn("border-line px-4 py-3.5 sm:px-5", i % 2 && "border-l", i > 1 && "border-t sm:border-t-0", i === 2 && "sm:border-l")}>
          <dt className="text-[0.8125rem] text-muted">{item.label}</dt>
          <dd className="mt-0.5">
            <Money paise={item.paise} className="text-lg font-bold tracking-[-0.01em]" />
            {item.note && <span className="block text-xs text-muted">{item.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
