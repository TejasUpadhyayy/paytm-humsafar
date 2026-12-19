import { expect, test } from "@playwright/test";
import { open } from "./helpers";

test("the whole holiday: plan, hand over, pay, ask, refuse, expire, report", async ({ browser }) => {
  const stage = await open(browser, "presenter");
  expect((await stage.post("/demo/reset")).ok()).toBeTruthy();
  const owner = await open(browser, "owner");
  const ramesh = await open(browser, "employee");
  const o = owner.page;
  const r = ramesh.page;

  await test.step("before the handover Ramesh sees nothing", async () => {
    await r.goto("/employee");
    await expect(r.getByRole("heading", { name: "You are not in charge right now" })).toBeVisible();
  });

  await test.step("one sentence becomes a plan", async () => {
    await o.goto("/owner");
    await expect(o.getByRole("heading", { name: "Good morning, Rajesh." })).toBeVisible();
    await o.getByRole("link", { name: "Plan my absence" }).click();
    await o.getByLabel("Your plan").fill("Main saat din ke liye Goa jaa raha hoon. Ramesh dukaan sambhalega.");
    await o.getByRole("button", { name: "Make my plan" }).click();
    await o.getByRole("button", { name: "Today", exact: true }).click();
    await expect(o.getByText("Reading your records")).toBeVisible();
    // A live model words the heading its own way, so wait for the plan itself, then the dates.
    await expect(o.getByRole("heading", { name: "Who handles each payment" })).toBeVisible();
    await expect(o.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(o.getByText(/^Goa, /)).toBeVisible();
  });

  await test.step("the owner lowers a limit, then approves", async () => {
    await o.getByRole("button", { name: /One payment/ }).click();
    const amount = o.getByRole("textbox", { name: "One payment" });
    await amount.fill("20,000");
    await amount.blur();
    await expect(o.getByRole("button", { name: /One payment/ })).toContainText("₹20,000");
    await o.getByRole("button", { name: /Check what Ramesh can do/ }).click();
    await o.getByText("What Ramesh will see").first().click();
    await expect(o.getByText("Rajesh has assigned you responsibility for Sharma General Stores.")).toBeVisible();
    await o.getByRole("button", { name: /Review and confirm/ }).click();
    for (const digit of "1111") await o.getByRole("button", { name: digit, exact: true }).click();
    await expect(o.getByText("That is not the demo PIN")).toBeVisible();
    for (const digit of "2580") await o.getByRole("button", { name: digit, exact: true }).click();
    await expect(o.getByRole("heading", { name: "Your business handover is ready." })).toBeVisible();
    await o.getByRole("link", { name: "See the shop" }).or(o.getByRole("button", { name: "See the shop" })).click();
    await expect(o.getByRole("heading", { name: "All is well at the shop" })).toBeVisible();
  });

  await test.step("Ramesh's screen unlocks without a reload", async () => {
    await expect(r.getByRole("heading", { name: "Rajesh has assigned you responsibility for Sharma General Stores." })).toBeVisible();
  });

  await test.step("A: ₹4,500 is inside the limit and the owner sees it at once", async () => {
    await r.getByRole("button", { name: "Pay: Pay Shree Ganesh Bakery" }).first().click();
    await expect(r.getByLabel("Amount")).toHaveValue("4,500");
    await r.getByRole("button", { name: "Pay ₹4,500" }).click();
    await expect(r.getByRole("heading", { name: "Shree Ganesh Bakery is paid" })).toBeVisible();
    await expect(o.getByText("Ramesh paid Shree Ganesh Bakery ₹4,500").first()).toBeVisible();
    // The daily limit comes from the plan, which depends on the day the demo runs.
    await expect(o.getByText(/^₹4,500 of ₹[\d,]+ used$/)).toBeVisible();
  });

  await test.step("B: ₹28,000 waits for the owner, who asks, then approves", async () => {
    await r.goto("/employee/pay");
    await r.getByRole("button", { name: /Sai Oil and Ghee Depot/ }).click();
    await r.getByRole("button", { name: "Ask Rajesh for ₹28,000" }).click();
    await expect(r.getByRole("heading", { name: "Sent to Rajesh" })).toBeVisible();
    await expect(o.getByRole("heading", { name: "Ramesh needs your decision" })).toBeVisible();
    await o.getByRole("button", { name: "Ask a question" }).click();
    await o.getByLabel("Your question").fill("Is this the same rate?");
    await o.getByRole("button", { name: "Send question" }).click();

    await r.goto("/employee/requests");
    await expect(r.getByText("Is this the same rate?")).toBeVisible();
    await r.getByLabel("Your reply").fill("Yes, same rate");
    await r.getByRole("button", { name: "Send reply" }).click();
    await expect(o.getByRole("article").getByText("Yes, same rate")).toBeVisible();

    await o.getByRole("button", { name: "Approve and pay ₹28,000" }).click();
    await expect(r.getByText("Approved and paid")).toBeVisible();
  });

  await test.step("C: an unapproved payee is refused by the server and recorded", async () => {
    await r.goto("/employee/pay");
    await r.getByRole("button", { name: /Someone else/ }).click();
    await r.getByLabel("Name").fill("Quick Traders");
    await r.getByLabel("Amount").fill("900");
    await r.getByRole("button", { name: "Pay ₹900" }).click();
    await expect(r.getByRole("heading", { name: "This payment was stopped" })).toBeVisible();
    await expect(o.getByText("Blocked: Ramesh tried to pay Quick Traders ₹900").first()).toBeVisible();
  });

  await test.step("access ends by itself and the report adds up", async () => {
    expect((await stage.post("/demo/advance", { to: "end" })).ok()).toBeTruthy();
    await r.goto("/employee");
    await expect(r.getByRole("heading", { name: "Your responsibility has ended" })).toBeVisible();
    const late = await ramesh.post("/employee/expenses", { amount_paise: 5000, note: "Late tea", method: "cash" });
    expect(late.status()).toBe(403);

    await o.getByRole("link", { name: "See the full summary" }).click();
    await o.waitForURL(/owner\/report\//);
    await expect(o.getByRole("heading", { name: "Welcome back, Rajesh." })).toBeVisible();
    const id = o.url().split("/").at(-1);
    const report = (await (await owner.get(`/owner/reports/${id}`)).json()) as Record<string, number>;
    expect(report.net_paise).toBe(report.cash_in_paise! - report.cash_out_paise!);
    const pdf = await owner.get(`/owner/reports/${id}/pdf?lang=en`);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    await o.getByRole("button", { name: "I am back in charge" }).click();
    await expect(o.getByRole("heading", { name: /Rajesh\.$/ })).toBeVisible();
    await expect(o.getByText("See the full summary")).toBeHidden();
  });

  expect(owner.problems).toEqual([]);
  expect(ramesh.problems).toEqual([]);
});
