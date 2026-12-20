import { firstName, formatDate, inr, type DateStyle } from "../format";
import { away } from "./away";
import { common } from "./common";
import { employee } from "./employee";
import { events } from "./events";
import bn from "./regional/bn.json";
import gu from "./regional/gu.json";
import kn from "./regional/kn.json";
import mr from "./regional/mr.json";
import ta from "./regional/ta.json";
import te from "./regional/te.json";
import type { Language, Regional } from "./languages";
import { languageInfo } from "./languages";
import { owner } from "./owner";

export { LANGUAGES, languageInfo, type Language } from "./languages";

export const dictionary = { ...common, ...events, ...owner, ...away, ...employee };
export type Key = keyof typeof dictionary;
export type Values = Record<string, unknown>;
export type Translate = (key: Key, values?: Values) => string;

const INDEX: Partial<Record<Language, 0 | 1 | 2>> = { en: 0, hi: 1, hinglish: 2 };
/** Regional languages live in one JSON file each. The type makes a missing string a build error. */
export const REGIONAL: Record<Regional, Record<Key, string>> = { mr, gu, bn, ta, te, kn };

export const hasKey = (key: string): key is Key => key in dictionary;

/** 2024-01-01 was a Monday, and the API counts weekdays from Monday. */
const weekdayName = (index: number, lang: Language) =>
  new Intl.DateTimeFormat(languageInfo(lang).intl, { weekday: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(2024, 0, 1 + index)),
  );

export function joinWords(words: string[], lang: Language) {
  if (words.length < 2) return words.join("");
  return `${words.slice(0, -1).join(", ")} ${languageInfo(lang).and} ${words.at(-1)}`;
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
  const index = INDEX[lang];
  // An unknown code (an old saved choice, say) falls back to English rather than breaking the screen.
  const text = (index === undefined ? REGIONAL[lang as Regional]?.[key] : dictionary[key][index]) ?? dictionary[key][0];
  return text.replace(
    TOKEN,
    (_, name: string, format?: string, one?: string, many?: string) =>
      one !== undefined && many !== undefined
        ? Number(values[name]) === 1
          ? one
          : many
        : render(values[name], format, values, lang),
  );
}
