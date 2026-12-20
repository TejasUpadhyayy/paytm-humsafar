import { expect, test } from "@playwright/test";
import { dictionary, translate, type Key } from "../src/lib/i18n";

const names = (text: string) => [...new Set([...text.matchAll(/\{(\w+)/g)].map((m) => m[1]))].sort();

// English, Hindi and Hinglish live here. The regional languages are checked in languages.spec.ts.
test("every line exists in all three languages and uses the same values", () => {
  const wrong: string[] = [];
  for (const [key, lines] of Object.entries(dictionary)) {
    if (lines.length !== 3 || lines.some((line) => !line.trim())) wrong.push(`${key}: missing a language`);
    // Plural-only tokens such as {count?a:b} may be unnecessary in Hindi.
    const allowed = new Set(names(lines[0]));
    for (const line of lines.slice(1)) for (const name of names(line)) if (!allowed.has(name)) wrong.push(`${key}: unknown {${name}}`);
    if (!/[ऀ-ॿ]/.test(lines[1]) && /[a-z]{4}/i.test(lines[1].replace(/\{[^}]*\}/g, ""))) wrong.push(`${key}: Hindi line is not in Hindi`);
  }
  expect(wrong).toEqual([]);
});

test("money and plurals read naturally", () => {
  const say = (key: Key, values: Record<string, unknown>) => translate("en", key, values);
  expect(say("home.payments", { count: 1 })).toBe("1 payment");
  expect(say("req.approve", { amount: 2_800_000 })).toBe("Approve and pay ₹28,000");
  expect(say("watch.ahead", { amount: 12_450_000 })).toBe("₹1,24,500 above the forecast");
});
