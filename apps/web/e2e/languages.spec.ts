import { expect, test } from "@playwright/test";
import { dictionary, LANGUAGES, REGIONAL, translate, type Key } from "../src/lib/i18n";

/** {amount|inr} and {name} must survive translation, or a screen shows the wrong number or none. */
const simple = (text: string) => [...text.matchAll(/\{(\w+)(\|\w+)?\}/g)].map((m) => m[0]).sort();
const NATIVE_DIGITS = /[\u0966-\u096F\u09E6-\u09EF\u0AE6-\u0AEF\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF]/;

for (const [code, words] of Object.entries(REGIONAL)) {
  test(`${code} keeps every placeholder and uses 0-9 digits`, () => {
    const keys = Object.keys(dictionary) as Key[];
    expect(Object.keys(words).sort()).toEqual([...keys].sort());
    for (const key of keys) {
      const text = words[key];
      expect(text.trim(), key).not.toBe("");
      expect(simple(text), key).toEqual(simple(dictionary[key][0]));
      expect(text, key).not.toMatch(NATIVE_DIGITS);
    }
  });
}

test("every language on the menu translates a sentence with money and a date", () => {
  for (const { code } of LANGUAGES) {
    const text = translate(code, "emp.spendSub", { left: 450000, one: 500000 });
    expect(text, code).toContain("₹4,500");
    expect(text, code).toContain("₹5,000");
    expect(text, code).not.toMatch(/\{|undefined|NaN/);
  }
});
