import { expect, type APIRequestContext, type Browser, type Page } from "@playwright/test";

export const PHONE = { width: 390, height: 844 };
export const DESKTOP = { width: 1440, height: 900 };
export const PRESENTER_KEY = process.env.HUMSAFAR_PRESENTER_KEY ?? "humsafar-stage";

type Surface = "owner" | "employee" | "presenter";
const USERS = { owner: "usr_rajesh", employee: "usr_ramesh" } as const;

export class Person {
  readonly problems: string[] = [];

  constructor(
    readonly page: Page,
    private readonly request: APIRequestContext,
    private readonly surface: Surface,
  ) {
    page.on("pageerror", (error) => this.problems.push(error.message));
    page.on("console", (message) => {
      // A refused payment or PIN is a 4xx by design, and browsers log those.
      if (message.type() === "error" && !/status of 4\d\d/.test(message.text())) this.problems.push(message.text());
    });
  }

  private headers = () => ({ "X-Humsafar-Surface": this.surface });
  post = (path: string, data: unknown = {}) => this.request.post(`/api${path}`, { data, headers: this.headers() });
  patch = (path: string, data: unknown) => this.request.patch(`/api${path}`, { data, headers: this.headers() });
  get = (path: string) => this.request.get(`/api${path}`, { headers: this.headers() });
}

export async function open(browser: Browser, surface: Surface, options: { viewport?: typeof PHONE; reducedMotion?: "reduce" } = {}) {
  const context = await browser.newContext({ viewport: PHONE, ...options });
  const login =
    surface === "presenter"
      ? await context.request.post("/api/auth/presenter", { data: { key: PRESENTER_KEY } })
      : await context.request.post("/api/auth/demo", { data: { user_id: USERS[surface] } });
  expect(login.ok()).toBeTruthy();
  const person = new Person(await context.newPage(), context.request, surface);
  if (surface !== "presenter") await person.post("/auth/language", { language: "en" });
  return person;
}

/** Starts Away Mode through the API, for tests that are about what comes after. */
export async function startAway(owner: Person, text = "Going to Goa for 7 days from today. Ramesh will manage.") {
  const stream = await (await owner.post("/owner/plans", { text })).text();
  const last = stream.trim().split("\n").at(-1) ?? "{}";
  const planId = (JSON.parse(last) as { plan_id?: string }).plan_id;
  expect(planId, last.slice(0, 300)).toBeTruthy();
  const activated = await owner.post(`/owner/plans/${planId}/activate`, { demo_pin: "2580" });
  expect(activated.ok(), await activated.text()).toBeTruthy();
  const { delegation } = (await (await owner.get("/owner/home")).json()) as { delegation: { id: string } };
  return delegation.id;
}

export async function expectNoOverflow(page: Page, name: string) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra, `${name} is wider than the screen`).toBeLessThanOrEqual(0);
}
