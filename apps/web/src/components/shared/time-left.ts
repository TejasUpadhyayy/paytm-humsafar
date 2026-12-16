"use client";

import { useNow, useT } from "@/lib/surface";

export function useTimeLeft(until: string) {
  const { t } = useT();
  const minutes = Math.max(0, Math.floor((new Date(until).getTime() - useNow(20_000)) / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days) return hours ? `${t("unit.days", { count: days })}, ${t("unit.hours", { count: hours })}` : t("unit.days", { count: days });
  if (hours) return `${t("unit.hours", { count: hours })}, ${t("unit.minutes", { count: minutes % 60 })}`;
  return t("unit.minutes", { count: minutes });
}
