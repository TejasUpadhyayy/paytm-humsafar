"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BarChart3, Table2 } from "lucide-react";
import { useT } from "@/lib/surface";
import { cn } from "@/lib/utils";

/** In and out passed the colour-blindness and contrast checks as a pair. */
export const COLOUR = {
  in: "#00a3d9",
  out: "#1f5fbf",
  line: "#002970",
  band: "rgb(0 186 242 / 0.18)",
  grid: "#e9edf3",
  axis: "#667085",
  reserve: "#98a2b3",
};

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Selects the nearest day by pointer, touch or arrow keys. */
export function useScrub(count: number, left: number, right: number, width: number) {
  const [index, setIndex] = useState<number | null>(null);
  const pick = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      const box = event.currentTarget.getBoundingClientRect();
      const inner = width - left - right;
      const at = Math.floor(((event.clientX - box.left - left) / inner) * count);
      setIndex(Math.max(0, Math.min(count - 1, at)));
    },
    [count, left, right, width],
  );
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (event.key === "Escape") setIndex(null);
    if (!step) return;
    event.preventDefault();
    setIndex((i) => Math.max(0, Math.min(count - 1, (i ?? (step > 0 ? -1 : count)) + step)));
  };
  return {
    index: index !== null && index < count ? index : null,
    handlers: {
      onPointerMove: pick,
      onPointerDown: pick,
      onPointerLeave: (event: React.PointerEvent) => event.pointerType === "mouse" && setIndex(null),
      onKeyDown,
      onBlur: () => setIndex(null),
    },
  };
}

export function TableToggle({ table, onChange }: { table: boolean; onChange: (table: boolean) => void }) {
  const { t } = useT();
  const Icon = table ? BarChart3 : Table2;
  const label = t(table ? "chart.chart" : "chart.table");
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={() => onChange(!table)}
      className="grid size-9 place-items-center rounded-control text-muted hover:bg-hush hover:text-ink"
    >
      <Icon className="size-[18px]" aria-hidden />
    </button>
  );
}

export function DataTable({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="max-h-[280px] overflow-auto">
      <table className="w-full text-[0.8125rem]">
        <thead className="sticky top-0 bg-white text-muted">
          <tr>
            {head.map((cell, i) => (
              <th key={cell} scope="col" className={cn("border-b border-line px-4 py-2 font-semibold sm:px-5", i ? "text-right" : "text-left")}>
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular">
          {rows.map((row, r) => (
            <tr key={r} className="border-b border-line last:border-0">
              {row.map((cell, i) => (
                <td key={i} className={cn("px-4 py-2 sm:px-5", i ? "text-right" : "whitespace-nowrap font-medium")}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Legend({ items }: { items: { colour: string; label: string; shape?: "bar" | "line" | "band" | "dash" }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {items.map(({ colour, label, shape = "bar" }) => (
        <li key={label} className="flex items-center gap-1.5">
          <svg width="14" height="10" aria-hidden>
            {shape === "bar" && <rect x="2" width="10" height="10" rx="2.5" fill={colour} />}
            {shape === "band" && <rect y="1" width="14" height="8" rx="2" fill={colour} />}
            {shape === "line" && <line x2="14" y1="5" y2="5" stroke={colour} strokeWidth="2.5" strokeLinecap="round" />}
            {shape === "dash" && <line x2="14" y1="5" y2="5" stroke={colour} strokeWidth="1.5" strokeDasharray="4 3" />}
          </svg>
          {label}
        </li>
      ))}
    </ul>
  );
}

/** A bar with rounded corners at the data end only. */
export function barPath(x: number, width: number, zero: number, end: number) {
  const height = Math.abs(end - zero);
  if (height < 0.5) return "";
  const r = Math.min(4, width / 2, height);
  const dir = end < zero ? 1 : -1;
  return `M${x},${zero}V${end + r * dir}Q${x},${end} ${x + r},${end}H${x + width - r}Q${x + width},${end} ${x + width},${end + r * dir}V${zero}Z`;
}

/** Evenly spaced label positions that always include the first and last day. */
export function labelEvery(count: number, width: number, minimum = 52) {
  return Math.max(1, Math.ceil(count / Math.max(2, Math.floor(width / minimum))));
}
