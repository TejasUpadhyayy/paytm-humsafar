import { firstName, formatDate, inr, type DateStyle } from "../format";
import { away } from "./away";
import { common } from "./common";
import { employee } from "./employee";
import { events } from "./events";
import { owner } from "./owner";

export type Language = "en" | "hi" | "hinglish";
export const LANGUAGES: { code: Language; label: string; html: string; speech: string }[] = [
  { code: "en", label: "English", html: "en", speech: "en-IN" },
  { code: "hi", label: "हिंदी", html: "hi", speech: "hi-IN" },
  { code: "hinglish", label: "Hinglish", html: "hi-Latn", speech: "en-IN" },
];

export const dictionary = { ...common, ...events, ...owner, ...away, ...employee };
export type Key = keyof typeof dictionary;
export type Values = Record<string, unknown>;
export type Translate = (key: Key, values?: Values) => string;

const INDEX: Record<Language, 0 | 1 | 2> = { en: 0, hi: 1, hinglish: 2 };

export const hasKey = (key: string): key is Key => key in dictionary;

/** 2024-01-01 was a Monday, and the API counts weekdays from Monday. */
const weekdayName = (index: number, lang: Language) =>
  new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-IN", { weekday: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(2024, 0, 1 + index)),
  );

export function joinWords(words: string[], lang: Language) {
  if (words.length < 2) return words.join("");
  const and = lang === "en" ? "and" : lang === "hi" ? "और" : "aur";
  return `${words.slice(0, -1).join(", ")} ${and} ${words.at(-1)}`;
}

const DATE_STYLES = new Set<string>(["day", "weekday", "full", "time", "moment"]);

function describeBlocked(values: Values, lang: Language) {
  const all = { ...values, employee: values.employee ?? values.actor };
  if (typeof values.resource === "string") return translate(lang, "blocked.resource", all);
  if (values.beneficiary && values.amount_paise) return translate(lang, "blocked.payment", all);
  return translate(lang, "blocked.other", all);
}

function render(value: unknown, format: string | undefined, values: Values, lang: Language): string {
  if (format === "blocked") return describeBlocked(values, lang);
  if (value === undefined || value === null) return "";
  if (!format) return String(value);
  if (format === "inr") return inr(Number(value));
  if (format === "num") return new Intl.NumberFormat("en-IN").format(Number(value));
  if (format === "first") return firstName(String(value));
  if (DATE_STYLES.has(format)) return formatDate(String(value), format as DateStyle, lang);
  if (format === "weekdays") return joinWords((value as number[]).map((d) => weekdayName(d, lang)), lang);
  if (format === "hour") return formatDate(`2024-01-01T${String(value).padStart(2, "0")}:00:00+05:30`, "hour", lang);
  if (format === "task" || format === "perm") {
    const key = `${format}.${String(value)}`;
    return hasKey(key) ? translate(lang, key) : String(value);
  }
  return String(value);
}

/** {name}, {amount|inr} and {count?one:many} are the only forms a string may use. */
const TOKEN = /\{(\w+)(?:\|(\w+)|\?([^:}]*):([^}]*))?\}/g;

export function translate(lang: Language, key: Key, values: Values = {}): string {
  return dictionary[key][INDEX[lang]].replace(
    TOKEN,
    (_, name: string, format?: string, one?: string, many?: string) =>
      one !== undefined && many !== undefined
        ? Number(values[name]) === 1
          ? one
          : many
        : render(values[name], format, values, lang),
  );
}
