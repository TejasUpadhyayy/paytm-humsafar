"use client";

import { scaleLinear } from "d3-scale";
import { motion } from "motion/react";
import { useState } from "react";
import { axisInr, formatDate, inr } from "@/lib/format";
import { useT } from "@/lib/surface";
import type { DayComparison } from "@/lib/types";
import { barPath, COLOUR, DataTable, labelEvery, Legend, TableToggle, useScrub, useWidth } from "./kit";

const HEIGHT = 176;
const PAD = { top: 12, right: 12, bottom: 28, left: 42 };

/** What each day actually sold, with the forecast as a marker across the bar. */
export function Compare({ title, days }: { title: string; days: DayComparison[] }) {
  const { t, lang } = useT();
  const [table, setTable] = useState(false);
  const [ref, width] = useWidth<HTMLDivElement>();
  const { index, handlers } = useScrub(days.length, PAD.left, PAD.right, width);
  const active = index ?? days.length - 1;
  const day = days[active];
  if (!day) return null;

  const inner = width - PAD.left - PAD.right;
  const slot = inner / days.length;
  const bar = Math.max(3, Math.min(24, slot * 0.6));
  const x = (i: number) => PAD.left + slot * (i + 0.5);
  const y = scaleLinear()
    .domain([0, Math.max(1, ...days.flatMap((d) => [d.expected_paise, d.actual_paise]))])
    .nice(3)
    .range([HEIGHT - PAD.bottom, PAD.top]);
  const every = labelEvery(days.length, inner);

  return (
    <section className="panel" aria-label={title}>
      <div className="flex items-start justify-between gap-3 px-4 pt-3 sm:px-5">
        <h2 className="flex min-h-9 items-center text-[0.9375rem] font-bold">{title}</h2>
        <TableToggle table={table} onChange={setTable} />
      </div>
      {table ? (
        <DataTable
          head={[t("chart.day"), t("chart.actual"), t("chart.expected")]}
          rows={days.map((d) => [formatDate(d.day, "weekday", lang), inr(d.actual_paise), inr(d.expected_paise)])}
        />
      ) : (
        <>
          <div className="flex gap-6 px-4 sm:px-5" aria-live="polite">
            <div>
              <p className="text-[0.8125rem] text-muted">{formatDate(day.day, "weekday", lang)}</p>
              <p className="tabular text-xl font-bold tracking-[-0.01em]">{inr(day.actual_paise)}</p>
            </div>
            <div>
              <p className="text-[0.8125rem] text-muted">{t("chart.expected")}</p>
              <p className="tabular text-xl font-bold tracking-[-0.01em] text-muted">{inr(day.expected_paise)}</p>
            </div>
          </div>
          <div ref={ref} className="mt-2">
            {width > 0 && (
              <svg
                width={width}
                height={HEIGHT}
                role="img"
                tabIndex={0}
                aria-label={`${title}. ${t("chart.scrub")}`}
                className="block touch-pan-y outline-offset-[-2px]"
                {...handlers}
              >
                {y.ticks(3).map((tick) => (
                  <g key={tick}>
                    <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke={COLOUR.grid} />
                    <text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill={COLOUR.axis} className="tabular">
                      {axisInr(tick)}
                    </text>
                  </g>
                ))}
                {days.map((d, i) => (
                  <g key={d.day}>
                    <motion.path
                      d={barPath(x(i) - bar / 2, bar, y(0), y(d.actual_paise))}
                      fill={COLOUR.in}
                      opacity={i === active ? 1 : 0.55}
                      initial={{ scaleY: 0 }}
                      animate={{ scaleY: 1 }}
                      style={{ originY: 1 }}
                      transition={{ duration: 0.45, delay: Math.min(0.3, i * 0.03), ease: [0.22, 0.8, 0.28, 1] }}
                    />
                    <line
                      x1={x(i) - bar / 2 - 4}
                      x2={x(i) + bar / 2 + 4}
                      y1={y(d.expected_paise)}
                      y2={y(d.expected_paise)}
                      stroke={COLOUR.line}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                    {(i % every === 0 || slot > 44) && (
                      <text x={x(i)} y={HEIGHT - 9} textAnchor="middle" fontSize="11" fill={COLOUR.axis}>
                        {formatDate(d.day, slot > 40 || every > 1 ? "day" : "number", lang)}
                      </text>
                    )}
                  </g>
                ))}
              </svg>
            )}
          </div>
          <div className="px-4 pb-4 pt-1 sm:px-5">
            <Legend
              items={[
                { colour: COLOUR.in, label: t("chart.actual") },
                { colour: COLOUR.line, label: t("chart.expected"), shape: "line" },
              ]}
            />
          </div>
        </>
      )}
    </section>
  );
}
