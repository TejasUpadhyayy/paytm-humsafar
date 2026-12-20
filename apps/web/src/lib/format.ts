import { z } from "zod";
import { languageInfo, type Language } from "./i18n/languages";

const grouped = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

function trim(value: number) {
  return value.toFixed(2).replace(/\.?0+$/, "");
}

/** Paise to rupees, the way an Indian ledger writes it: ₹1,24,500. */
export function inr(paise: number, options: { compact?: boolean; sign?: boolean } = {}) {
  const rupees = Math.abs(paise) / 100;
  const prefix = paise < 0 ? "−" : options.sign && paise > 0 ? "+" : "";
  if (options.compact && rupees >= 1e7) return `${prefix}₹${trim(rupees / 1e7)}Cr`;
  if (options.compact && rupees >= 1e5) return `${prefix}₹${trim(rupees / 1e5)}L`;
  return `${prefix}₹${grouped.format(Math.round(rupees))}`;
}

/** Short axis labels: 40K, 1.2L. */
export function axisInr(paise: number) {
  const rupees = paise / 100;
  if (rupees === 0) return "0";
  if (Math.abs(rupees) >= 1e5) return `${trim(rupees / 1e5)}L`;
  if (Math.abs(rupees) >= 1e3) return `${trim(rupees / 1e3)}K`;
  return String(Math.round(rupees));
}

const ZONE = "Asia/Kolkata";
const locale = (lang: Language) => languageInfo(lang).intl;

/** Dates without a time are pinned to noon in India so no time zone can shift the day. */
function toDate(value: string | Date) {
  if (value instanceof Date) return value;
  return new Date(value.length === 10 ? `${value}T12:00:00+05:30` : value);
}

export type DateStyle = "day" | "weekday" | "full" | "time" | "moment" | "narrow" | "number" | "hour";

const STYLES: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  day: { day: "numeric", month: "short" },
  weekday: { weekday: "short", day: "numeric", month: "short" },
  full: { weekday: "long", day: "numeric", month: "long" },
  time: { hour: "numeric", minute: "2-digit", hour12: true },
  moment: { weekday: "long", hour: "numeric", minute: "2-digit", hour12: true },
  narrow: { weekday: "narrow" },
  number: { day: "numeric" },
  hour: { hour: "numeric", hour12: true },
};

const cache = new Map<string, Intl.DateTimeFormat>();
/** Languages written in their own script, so dates use their own words too. */
const native = (lang: Language) => lang !== "en" && lang !== "hinglish";

export function formatDate(value: string | Date, style: DateStyle, lang: Language = "en") {
  const key = `${lang}-${style}`;
  let formatter = cache.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale(lang), {
      ...STYLES[style],
      // Indian month abbreviations read badly; the full names are nearly as short.
      ...(native(lang) && STYLES[style].month ? { month: "long" } : {}),
      // "सुबह 9:00" rather than "9:00 am".
      ...(native(lang) && STYLES[style].hour ? { dayPeriod: "short" } : {}),
      timeZone: ZONE,
      numberingSystem: "latn",
    });
    cache.set(key, formatter);
  }
  const text = formatter.format(toDate(value));
  return native(lang) ? text : text.replace(/\b(am|pm)\b/, (m) => m.toUpperCase());
}

/** Calendar day in India as YYYY-MM-DD. */
export function indiaDay(value: string | Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(toDate(value));
}

export function addDays(day: string, count: number) {
  const date = toDate(day);
  date.setUTCDate(date.getUTCDate() + count);
  return indiaDay(date);
}

export function dayGap(from: string, to: string) {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000);
}

export function initials(name: string) {
  return name
    .split(" ")
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

export const firstName = (name: string) => name.split(" ")[0] ?? name;

/** Rupees typed by a person, with or without commas, as whole paise. */
export const rupeeAmount = z
  .string()
  .transform((v) => v.replace(/[,\s₹]/g, ""))
  .refine((v) => /^\d{1,8}(\.\d{1,2})?$/.test(v) && Number(v) > 0)
  .transform((v) => Math.round(Number(v) * 100));
