"use client";

import { area, curveMonotoneX, line } from "d3-shape";
import { scaleLinear } from "d3-scale";
import { motion } from "motion/react";
import { useState } from "react";
import { axisInr, formatDate, inr } from "@/lib/format";
import { useT } from "@/lib/surface";
import type { TimelineDay } from "@/lib/types";
import { cn } from "@/lib/utils";
import { COLOUR, DataTable, labelEvery, Legend, TableToggle, useScrub, useWidth } from "./kit";

const HEIGHT = 196;
const PAD = { top: 12, right: 14, bottom: 44, left: 40 };

interface Props {
  title: string;
  timeline: TimelineDay[];
  reserve: number;
  lowestDay: string;
  className?: string;
}

/**
 * The signature chart: the likely balance day by day, how sure we are of it, and the payments
 * pinned to the day they fall due. Scrubbing a day names every payment on it.
 */
export function Horizon({ title, timeline, reserve, lowestDay, className }: Props) {
  const { t, lang } = useT();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [table, setTable] = useState(false);
  const { index, handlers } = useScrub(timeline.length, PAD.left, PAD.right, width);
  const lowest = Math.max(0, timeline.findIndex((d) => d.day === lowestDay));
  const active = index ?? lowest;
  const day = timeline[active];
  if (!day) return null;

  const inner = width - PAD.left - PAD.right;
  const slot = inner / timeline.length;
  const x = (i: number) => PAD.left + slot * (i + 0.5);
  const values = timeline.flatMap((d) => [d.low_paise, d.high_paise]);
  const y = scaleLinear()
    .domain([Math.min(0, ...values), Math.max(reserve * 1.2, ...values)])
    .nice(4)
    .range([HEIGHT - PAD.bottom, PAD.top]);
  const ticks = y.ticks(4);
  const balance = line<TimelineDay>().x((_, i) => x(i)).y((d) => y(d.mid_paise)).curve(curveMonotoneX)(timeline) ?? "";
  const band =
    area<TimelineDay>().x((_, i) => x(i)).y0((d) => y(d.low_paise)).y1((d) => y(d.high_paise)).curve(curveMonotoneX)(timeline) ?? "";
  const every = labelEvery(timeline.length, inner);
  const due = day.due.reduce((sum, d) => sum + d.amount_paise, 0);

  return (
    <section className={cn("panel", className)} aria-label={title}>
      <div className="flex items-start justify-between gap-3 px-4 pt-3 sm:px-5">
        <h2 className="flex min-h-9 items-center text-[0.9375rem] font-bold">{title}</h2>
        <TableToggle table={table} onChange={setTable} />
      </div>

      {table ? (
        <DataTable
          head={[t("chart.day"), t("chart.balance"), t("chart.in"), t("chart.out")]}
          rows={timeline.map((d) => [formatDate(d.day, "weekday", lang), inr(d.mid_paise), inr(d.in_paise), inr(d.out_paise)])}
        />
      ) : (
        <>
          <div className="grid grid-cols-[auto_1fr] items-start gap-x-5 px-4 sm:px-5" aria-live="polite">
            <div>
              <p className="text-[0.8125rem] text-muted">{formatDate(day.day, "weekday", lang)}</p>
              <p className="tabular text-xl font-bold tracking-[-0.01em]">{inr(Math.round(day.mid_paise / 10000) * 10000)}</p>
            </div>
            <div className="min-w-0 text-right">
              <p className="text-[0.8125rem] text-muted">{day.due.length ? `${t("chart.due")} ${inr(due)}` : t("chart.nothingDue")}</p>
              <p className="line-clamp-2 min-h-10 text-[0.8125rem] font-semibold leading-5">{day.due.map((d) => d.title).join(", ")}</p>
            </div>
          </div>
          <div ref={ref} className="mt-1">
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
                {ticks.map((tick) => (
                  <g key={tick}>
                    <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke={COLOUR.grid} />
                    <text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill={COLOUR.axis} className="tabular">
                      {axisInr(tick)}
                    </text>
                  </g>
                ))}
                <motion.path d={band} fill={COLOUR.band} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6 }} />
                <line
                  x1={PAD.left}
                  x2={width - PAD.right}
                  y1={y(reserve)}
                  y2={y(reserve)}
                  stroke={COLOUR.reserve}
                  strokeWidth="1.5"
                  strokeDasharray="5 4"
                />
                <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={HEIGHT - PAD.bottom + 22} stroke={COLOUR.line} strokeOpacity="0.25" />
                <motion.path
                  key={timeline.length}
                  d={balance}
                  fill="none"
                  stroke={COLOUR.line}
                  strokeWidth="2"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.8, ease: [0.22, 0.8, 0.28, 1] }}
                />
                <circle cx={x(active)} cy={y(day.mid_paise)} r="5" fill={COLOUR.line} stroke="#fff" strokeWidth="2" />
                {timeline.map((d, i) => (
                  <g key={d.day}>
                    {d.due.slice(0, 3).map((item, n) => {
                      const spread = Math.min(8, slot / 3.2);
                      const shown = Math.min(3, d.due.length);
                      return (
                        <circle
                          key={item.key}
                          cx={x(i) + (n - (shown - 1) / 2) * spread}
                          cy={HEIGHT - PAD.bottom + 12}
                          r={Math.min(3.5, slot / 5)}
                          fill={item.critical ? COLOUR.out : "#fff"}
                          stroke={COLOUR.out}
                          strokeWidth="1.5"
                        />
                      );
                    })}
                    {(i % every === 0 || i === active) && !(i !== active && Math.abs(i - active) * slot < 36) && (
                      <text
                        x={x(i)}
                        y={HEIGHT - 10}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight={i === active ? 700 : 500}
                        fill={i === active ? "#101828" : COLOUR.axis}
                      >
                        {formatDate(d.day, slot > 40 ? "day" : "number", lang)}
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
                { colour: COLOUR.line, label: t("chart.balance"), shape: "line" },
                { colour: COLOUR.band, label: t("chart.range"), shape: "band" },
                { colour: COLOUR.reserve, label: `${t("chart.reserve")} ${inr(reserve)}`, shape: "dash" },
              ]}
            />
          </div>
        </>
      )}
    </section>
  );
}
