"use client";

import { area, curveMonotoneX, line } from "d3-shape";
import { scaleLinear } from "d3-scale";
import { motion } from "motion/react";
import { useState } from "react";
import { Segmented } from "@/components/ui/segmented";
import { axisInr, formatDate, inr } from "@/lib/format";
import { useT } from "@/lib/surface";
import type { HistoryDay } from "@/lib/types";
import { barPath, COLOUR, DataTable, labelEvery, Legend, TableToggle, useScrub, useWidth } from "./kit";

type View = "revenue" | "flow" | "balance";
export type Range = "7" | "30" | "90";

const HEIGHT = 208;
const PAD = { top: 12, right: 12, bottom: 28, left: 42 };

interface Props {
  history: HistoryDay[];
  range: Range;
  onRange: (range: Range) => void;
}

export function MoneyChart({ history, range, onRange }: Props) {
  const { t, lang } = useT();
  const [view, setView] = useState<View>("revenue");
  const [table, setTable] = useState(false);
  const [ref, width] = useWidth<HTMLDivElement>();
  const { index, handlers } = useScrub(history.length, PAD.left, PAD.right, width);
  const day = index === null ? null : history[index];

  const inner = width - PAD.left - PAD.right;
  const slot = inner / Math.max(1, history.length);
  const bar = Math.max(2, Math.min(24, slot - Math.max(2, slot * 0.28)));
  const x = (i: number) => PAD.left + slot * (i + 0.5);
  const top = Math.max(1, ...history.map((d) => (view === "flow" ? d.in_paise : view === "balance" ? d.balance_paise : d.revenue_paise)));
  const bottom = view === "flow" ? -Math.max(0, ...history.map((d) => d.out_paise)) : 0;
  const y = scaleLinear().domain([bottom, top]).nice(4).range([HEIGHT - PAD.bottom, PAD.top]);
  const every = labelEvery(history.length, inner);
  const sum = (key: "in_paise" | "out_paise" | "revenue_paise") => history.reduce((s, d) => s + d[key], 0);
  const last = history.at(-1);

  const readout =
    view === "flow"
      ? [
          { label: t("chart.in"), value: day ? day.in_paise : sum("in_paise") },
          { label: t("chart.out"), value: day ? day.out_paise : sum("out_paise") },
        ]
      : [
          view === "balance"
            ? { label: t("chart.balance"), value: (day ?? last)?.balance_paise ?? 0 }
            : { label: t("chart.revenue"), value: day ? day.revenue_paise : sum("revenue_paise") },
        ];
  const when = day
    ? formatDate(day.day, "weekday", lang)
    : view === "balance"
      ? t("day.today")
      : t("home.total", { count: history.length });

  return (
    <section className="panel" aria-label={t("home.money")}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-3 sm:px-5">
        <h2 className="flex min-h-9 items-center text-[0.9375rem] font-bold">{t("home.money")}</h2>
        <div className="flex items-center gap-1">
          <Segmented<Range>
            label={t("home.days", { count: range })}
            value={range}
            onChange={onRange}
            options={(["7", "30", "90"] as const).map((r) => ({ value: r, label: r, title: t("home.days", { count: r }) }))}
          />
          <TableToggle table={table} onChange={setTable} />
        </div>
        <Segmented<View>
          label={t("home.money")}
          value={view}
          onChange={setView}
          // Tighter on the narrowest phones, where Tamil and Bengali tab names run long.
          className="w-full sm:w-auto [&_label]:px-2 sm:[&_label]:px-3"
          options={[
            { value: "revenue", label: t("home.tabRevenue") },
            { value: "flow", label: t("home.tabFlow") },
            { value: "balance", label: t("home.tabBalance") },
          ]}
        />
      </div>

      {table ? (
        <div className="mt-3">
          <DataTable
            head={[t("chart.day"), t("chart.revenue"), t("chart.in"), t("chart.out"), t("chart.balance")]}
            rows={[...history]
              .reverse()
              .map((d) => [formatDate(d.day, "day", lang), inr(d.revenue_paise), inr(d.in_paise), inr(d.out_paise), inr(d.balance_paise)])}
          />
        </div>
      ) : (
        <>
          <div className="mt-3 flex items-end gap-6 px-4 sm:px-5" aria-live="polite">
            {readout.map((item) => (
              <div key={item.label}>
                <p className="text-[0.8125rem] text-muted">
                  {item.label}, {when}
                </p>
                <p className="tabular text-xl font-bold tracking-[-0.01em]">{inr(item.value, { compact: !day })}</p>
              </div>
            ))}
          </div>
          <div ref={ref} className="mt-2">
            {width > 0 && (
              <svg
                width={width}
                height={HEIGHT}
                role="img"
                tabIndex={0}
                aria-label={`${t("home.money")}. ${t("chart.scrub")}`}
                className="block touch-pan-y outline-offset-[-2px]"
                {...handlers}
              >
                {y.ticks(4).map((tick) => (
                  <g key={tick}>
                    <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "#cfd6e1" : COLOUR.grid} />
                    <text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill={COLOUR.axis} className="tabular">
                      {axisInr(Math.abs(tick))}
                    </text>
                  </g>
                ))}
                {index !== null && (
                  <rect x={x(index) - slot / 2} y={PAD.top} width={slot} height={HEIGHT - PAD.top - PAD.bottom} fill="#002970" opacity="0.05" />
                )}
                <motion.g key={`${view}-${range}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
                  {view === "balance" ? (
                    <>
                      <path
                        d={area<HistoryDay>().x((_, i) => x(i)).y0(y(0)).y1((d) => y(d.balance_paise)).curve(curveMonotoneX)(history) ?? ""}
                        fill={COLOUR.band}
                        opacity="0.6"
                      />
                      <path
                        d={line<HistoryDay>().x((_, i) => x(i)).y((d) => y(d.balance_paise)).curve(curveMonotoneX)(history) ?? ""}
                        fill="none"
                        stroke={COLOUR.line}
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                      {day && index !== null && <circle cx={x(index)} cy={y(day.balance_paise)} r="5" fill={COLOUR.line} stroke="#fff" strokeWidth="2" />}
                    </>
                  ) : (
                    history.map((d, i) => (
                      <g key={d.day} opacity={index === null || index === i ? 1 : 0.5}>
                        <path d={barPath(x(i) - bar / 2, bar, y(0), y(view === "flow" ? d.in_paise : d.revenue_paise))} fill={COLOUR.in} />
                        {view === "flow" && <path d={barPath(x(i) - bar / 2, bar, y(0) + 1, y(-d.out_paise))} fill={COLOUR.out} />}
                      </g>
                    ))
                  )}
                </motion.g>
                {history.map(
                  (d, i) =>
                    (history.length - 1 - i) % every === 0 && (
                      <text
                        key={d.day}
                        x={Math.min(x(i), width - 22)}
                        y={HEIGHT - 9}
                        textAnchor="middle"
                        fontSize="11"
                        fill={COLOUR.axis}
                      >
                        {formatDate(d.day, "day", lang)}
                      </text>
                    ),
                )}
              </svg>
            )}
          </div>
          <div className="min-h-9 px-4 pb-4 pt-1 sm:px-5">
            {view === "flow" && (
              <Legend
                items={[
                  { colour: COLOUR.in, label: t("chart.in") },
                  { colour: COLOUR.out, label: t("chart.out") },
                ]}
              />
            )}
          </div>
        </>
      )}
    </section>
  );
}
