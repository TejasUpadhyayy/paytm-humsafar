import { expect, test } from "@playwright/test";
import { open, startAway, type Person } from "./helpers";

let owner: Person;
let ramesh: Person;
let delegation: string;

test.beforeEach(async ({ browser }) => {
  const stage = await open(browser, "presenter");
  await stage.post("/demo/reset");
  owner = await open(browser, "owner");
  ramesh = await open(browser, "employee");
  delegation = await startAway(owner);
});

const pay = (amount_paise: number, key: string, extra: object = {}) =>
  ramesh.post("/employee/payments", { amount_paise, idempotency_key: key, supplier_id: "sup_bakery", method: "upi", ...extra });

test("pausing locks the employee's open screen, resuming unlocks it", async () => {
  const { page } = ramesh;
  await page.goto("/employee");
  await expect(page.getByText("You can pay now")).toBeVisible();
  await owner.page.goto("/owner/delegation");
  await owner.page.getByRole("button", { name: /Pause access/ }).click();
  await expect(page.getByRole("heading", { name: "Rajesh has paused your access" })).toBeVisible();
  expect((await pay(100_00, "paused-payment")).status()).toBe(403);
  await owner.page.getByRole("button", { name: /Turn access back on/ }).click();
  await expect(page.getByText("You can pay now")).toBeVisible();
});

test("a lower limit applies the moment it is saved", async () => {
  const { page } = owner;
  await page.goto("/owner/delegation");
  await page.getByRole("button", { name: /One payment/ }).click();
  const amount = page.getByRole("textbox", { name: "One payment" });
  await amount.fill("1000");
  await amount.blur();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved. It is already in effect.")).toBeVisible();
  const response = await pay(4500_00, "after-the-cut", { obligation_id: "obl_bakery_open" });
  expect(response.status()).toBe(202);
});

test("ending access asks first, then closes everything", async () => {
  await ramesh.page.goto("/employee");
  await owner.page.goto("/owner/delegation");
  await owner.page.getByRole("button", { name: /End access now/ }).click();
  await owner.page.getByRole("button", { name: "Yes, end it" }).click();
  await expect(owner.page.getByRole("heading", { name: "Welcome back, Rajesh." })).toBeVisible();
  await expect(ramesh.page.getByRole("heading", { name: "Rajesh has ended your access" })).toBeVisible();
  expect((await pay(100_00, "revoked-payment")).status()).toBe(403);
});

test("ten payments at once can never pass the daily limit", async () => {
  const amounts = Array.from({ length: 10 }, (_, i) => 4000_00 + i * 100);
  const results = await Promise.all(amounts.map((amount, i) => pay(amount, `burst-payment-${i}`)));
  const home = (await (await ramesh.get("/employee/home")).json()) as { delegation: { allowance: Record<string, number> } };
  const { spent_today_paise, daily_paise } = home.delegation.allowance;
  // The daily limit comes from the plan, which depends on the day the test runs, so the number
  // of payments that fit changes. What must never change: the burst is bigger than the limit,
  // and what went through stays inside it.
  const paid = amounts.filter((_, i) => results[i]!.status() === 201).reduce((sum, amount) => sum + amount, 0);
  expect(amounts.reduce((sum, amount) => sum + amount, 0)).toBeGreaterThan(daily_paise!);
  expect(paid).toBeGreaterThan(0);
  expect(paid).toBeLessThanOrEqual(daily_paise!);
  expect(spent_today_paise).toBeLessThanOrEqual(daily_paise!);
});

test("repeating a request does not pay twice", async () => {
  const body = { obligation_id: "obl_bakery_open" };
  const [first, second] = [await pay(4500_00, "same-key-twice", body), await pay(4500_00, "same-key-twice", body)];
  expect(first.status()).toBe(201);
  expect(second.status()).toBe(200);
  expect(((await first.json()) as { id: string }).id).toBe(((await second.json()) as { id: string }).id);
});

test("an employee cannot reach the owner, the ledger or the demo controls", async () => {
  for (const path of ["/owner/home", "/owner/ledger", "/owner/memory", "/demo/state", `/owner/reports/${delegation}`])
    expect([401, 403]).toContain((await ramesh.get(path)).status());
  await ramesh.page.goto("/employee/access");
  await ramesh.page.getByRole("button", { name: /full ledger and balance/ }).click();
  await expect(ramesh.page.getByText("The server refused")).toBeVisible();
  await owner.page.goto("/owner/activity");
  await expect(owner.page.getByText("Blocked: Ramesh tried to open the full ledger and balance")).toBeVisible();
});
