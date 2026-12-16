"use client";

import { useCallback } from "react";
import { dayGap, formatDate, indiaDay } from "@/lib/format";
import { useNow, useT } from "@/lib/surface";

/** "Today", "Tomorrow" or "Fri, 18 Dec", measured on the business clock. */
export function useDayLabel() {
  const { t, lang } = useT();
  const today = indiaDay(new Date(useNow(60_000)));
  return useCallback(
    (day: string) => {
      const gap = dayGap(today, day.slice(0, 10));
      if (gap === 0) return t("day.today");
      if (gap === 1) return t("day.tomorrow");
      if (gap === -1) return t("day.yesterday");
      return formatDate(day, "weekday", lang);
    },
    [today, t, lang],
  );
}
