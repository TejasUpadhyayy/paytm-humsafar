"use client";

import { area, curveMonotoneX, line } from "d3-shape";
import { motion } from "motion/react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/surface";
import type { OwnerHome, TimelineDay } from "@/lib/types";

/** The coming week as one line: the balance ahead, with a dot for each day something is due. */
function WeekAhead({ days }: { days: TimelineDay[] }) {
  const { lang } = useT();
  const W = 320;
  const H = 64;
  const top = Math.max(...days.map((d) => d.high_paise));
  const low = Math.min(...days.map((d) => d.low_paise));
  const x = (i: number) => (W / days.length) * (i + 0.5);
  const y = (v: number) => 6 + (1 - (v - low) / Math.max(1, top - low)) * (H - 14);
  return (
    <svg viewBox={`0 0 ${W} ${H + 26}`} className="w-full" aria-hidden>
      <path
        d={area<TimelineDay>().x((_, i) => x(i)).y0((d) => y(d.low_paise)).y1((d) => y(d.high_paise)).curve(curveMonotoneX)(days) ?? ""}
        fill="#00BAF2"
        opacity="0.16"
      />
      <motion.path
        d={line<TimelineDay>().x((_, i) => x(i)).y((d) => y(d.mid_paise)).curve(curveMonotoneX)(days) ?? ""}
        fill="none"
        stroke="#00BAF2"
        strokeWidth="2.2"
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.1, ease: [0.22, 0.8, 0.28, 1] }}
      />
      {days.map((d, i) => (
        <g key={d.day}>
          {d.due.length > 0 && <circle cx={x(i)} cy={y(d.mid_paise)} r="4" fill="#002970" stroke="#fff" strokeWidth="2" />}
          <text x={x(i)} y={H + 20} textAnchor="middle" fontSize="11" fontWeight="600" fill="#fff" fillOpacity="0.72">
            {formatDate(d.day, "narrow", lang)}
          </text>
        </g>
      ))}
    </svg>
  );
}

export function AwayInvite({ home }: { home: OwnerHome }) {
  const { t } = useT();
  return (
    <section className="on-navy overflow-hidden rounded-panel bg-navy text-white">
      <div className="px-5 pt-5">
        <h2 className="text-xl font-extrabold leading-snug tracking-[-0.015em]">{t("home.awayTitle")}</h2>
        <p className="mt-2 text-sm leading-relaxed text-white/80">
          {t("home.awayBody", { count: home.week.count, total: home.week.total_paise })}
        </p>
      </div>
      <div className="px-3 pt-4">
        <WeekAhead days={home.projection.timeline} />
      </div>
      <div className="flex flex-col gap-1 px-5 pb-4 pt-3">
        <Button asChild look="accent" size="lg">
          <Link href="/owner/away">{t("home.awayDo")}</Link>
        </Button>
        <Button asChild look="glass" className="border-transparent">
          <Link href="/owner/simulate">{t("home.awayTry")}</Link>
        </Button>
      </div>
    </section>
  );
}
