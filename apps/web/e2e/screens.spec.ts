import { expect, test } from "@playwright/test";
import { DESKTOP, expectNoOverflow, open, startAway } from "./helpers";

const OWNER = ["/owner", "/owner/ledger", "/owner/memory", "/owner/simulate", "/owner/requests", "/owner/activity", "/owner/delegation", "/owner/away"];
const EMPLOYEE = ["/employee", "/employee/pay", "/employee/requests", "/employee/access"];
const SIZES = [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  DESKTOP,
];

// Marathi for Mumbai, Tamil because its words run longest.
for (const language of ["en", "hi", "hinglish", "mr", "ta"]) {
  test(`every screen fits every size, before and during a handover (${language})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const stage = await open(browser, "presenter");
    await stage.post("/demo/reset");
    const owner = await open(browser, "owner");
    const ramesh = await open(browser, "employee");
    const look = async (who: typeof owner, path: string) => {
      await who.page.goto(path);
      await expect(who.page.locator("h1, h2").first()).toBeVisible();
      for (const size of SIZES) {
        await who.page.setViewportSize(size);
        await who.page.waitForTimeout(120);
        await expectNoOverflow(who.page, `${path} at ${size.width}`);
      }
      const text = await who.page.locator("body").innerText();
      expect(text, `${path} shows a raw placeholder`).not.toMatch(/\{\w+[|?}]|undefined|NaN/);
    };
    await owner.post("/auth/language", { language });
    await ramesh.post("/auth/language", { language });
    for (const path of OWNER) await look(owner, path);
    const id = await startAway(owner);
    await stage.post("/demo/trigger", { event: "large_payment" });
    await stage.post("/demo/trigger", { event: "routine_payment" });
    for (const path of OWNER) await look(owner, path);
    for (const path of EMPLOYEE) await look(ramesh, path);
    await stage.post("/demo/advance", { to: "end" });
    await look(owner, `/owner/report/${id}`);
    await look(ramesh, "/employee");
    expect(owner.problems).toEqual([]);
    expect(ramesh.problems).toEqual([]);
  });
}

test("a correction to memory changes the next plan", async ({ browser }) => {
  const stage = await open(browser, "presenter");
  await stage.post("/demo/reset");
  const { page, get } = await open(browser, "owner");
  await page.goto("/owner/memory");
  await page.getByRole("button", { name: /Vashi Grain Merchants/ }).click();
  await page.getByRole("button", { name: "Correct it" }).click();
  await page.getByLabel("Usual amount").fill("50,000");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: /Vashi Grain Merchants ₹50,000/ })).toContainText("Confirmed by you");
  const sim = (await (await get("/owner/simulate?days=7")).json()) as { commitments: { title: string; amount: number }[] };
  expect(sim.commitments.find((c) => c.title === "Vashi Grain Merchants")?.amount).toBe(50_000_00);
});

test("the simulator carries its choice into Away Mode", async ({ browser }) => {
  const stage = await open(browser, "presenter");
  await stage.post("/demo/reset");
  const { page } = await open(browser, "owner", { viewport: DESKTOP });
  await page.goto("/owner/simulate");
  await page.getByText("3 days", { exact: true }).click();
  await page.getByRole("link", { name: "Create my handover plan" }).click();
  await expect(page.getByLabel("Your plan")).toHaveValue(/away for 3 days/);
  await page.getByRole("button", { name: "Make my plan" }).click();
  await expect(page.getByRole("heading", { name: /the shop for 3 days/ })).toBeVisible();
});

test("the ledger searches and loads more", async ({ browser }) => {
  const { page } = await open(browser, "owner");
  await page.goto("/owner/ledger");
  await page.getByLabel("Search by name or category").fill("bakery");
  await expect(page.getByRole("button", { name: /Deepa/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Shree Ganesh Bakery/ }).first()).toBeVisible();
  await page.getByLabel("Search by name or category").fill("zzz");
  await page.getByRole("button", { name: "Clear filters" }).click();
  const rows = page.locator("main li");
  await expect(rows).not.toHaveCount(0);
  const before = await rows.count();
  await page.mouse.wheel(0, 6000);
  await expect.poll(() => rows.count()).toBeGreaterThan(before);
});

test("it works with reduced motion and by keyboard", async ({ browser }) => {
  const stage = await open(browser, "presenter");
  await stage.post("/demo/reset");
  const { page, problems } = await open(browser, "owner", { reducedMotion: "reduce" });
  await page.goto("/owner/away?say=" + encodeURIComponent("Going to Goa for 7 days from today. Ramesh will manage."));
  await page.getByRole("button", { name: "Make my plan" }).press("Enter");
  await page.getByRole("button", { name: /Check what Ramesh/ }).press("Enter");
  await page.getByRole("button", { name: /Review and confirm/ }).press("Enter");
  await expect(page.getByRole("heading", { name: "Hand the shop to Ramesh" })).toBeVisible();
  await page.keyboard.type("2580");
  await expect(page.getByRole("heading", { name: "Your business handover is ready." })).toBeVisible();
  expect(problems).toEqual([]);
});

test("signed-out visitors land on the welcome screen", async ({ page }) => {
  await page.goto("/owner/ledger");
  await expect(page).toHaveURL("/");
  await page.goto("/stage");
  await expect(page.getByLabel("Presenter key")).toBeVisible();
  await page.goto("/nothing-here");
  await expect(page.getByRole("heading", { name: "This page does not exist" })).toBeVisible();
});
