"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import useSWR from "swr";
import { AuditList } from "@/components/shared/audit-list";
import { Wordmark } from "@/components/shared/logo";
import { Toaster } from "@/components/shared/toaster";
import { Button } from "@/components/ui/button";
import { Empty, Failed, Skeleton } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { Money } from "@/components/ui/money";
import { api, type ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { LanguageOverride, SurfaceProvider, useAction, useSend } from "@/lib/surface";
import type { StageState } from "@/lib/types";
import { Phone } from "./phone";
import { Script, scriptFor, SENTENCE } from "./script";

const OWNER = "usr_rajesh";
const HELPERS = [
  { id: "usr_ramesh", name: "Ramesh", role: "Store Manager" },
  { id: "usr_amit", name: "Amit", role: "Cashier" },
  { id: "usr_pooja", name: "Pooja", role: "Accounts" },
];

/** Signs both phones in. Owner, employee and presenter each have their own cookie. */
async function signInPhones(helper: string) {
  await api("presenter", "/auth/demo", { body: { user_id: OWNER } });
  await api("presenter", "/auth/demo", { body: { user_id: helper } });
}

function KeyForm({ onOpen }: { onOpen: () => void }) {
  const { busy, run } = useAction();
  const [key, setKey] = useState("");
  return (
    <main className="grid min-h-dvh place-items-center px-5">
      <form
        className="w-full max-w-[360px]"
        onSubmit={(event) => {
          event.preventDefault();
          void run("key", () => api("presenter", "/auth/presenter", { body: { key } })).then((ok) => ok && onOpen());
        }}
      >
        <Wordmark />
        <h1 className="mt-8 text-2xl font-extrabold tracking-[-0.02em]">Presenter view</h1>
        <p className="mt-1.5 text-[0.9375rem] text-muted">Both phones side by side, with controls for the demo. Shop staff cannot open this.</p>
        <Field label="Presenter key" type="password" autoComplete="off" autoFocus value={key} onChange={(e) => setKey(e.target.value)} className="mt-6" />
        <Button type="submit" size="lg" className="mt-4 w-full" busy={busy !== null} disabled={!key}>
          Open the stage
        </Button>
      </form>
    </main>
  );
}

interface Screen {
  path: string;
  version: number;
}

function Desk({ state, refresh }: { state: StageState; refresh: () => void }) {
  const send = useSend();
  const router = useRouter();
  const { busy, run } = useAction();
  const [helper, setHelper] = useState(HELPERS[0]!);
  const [owner, setOwner] = useState<Screen>({ path: "/owner", version: 0 });
  const [employee, setEmployee] = useState<Screen>({ path: "/employee", version: 0 });
  const [sure, setSure] = useState(false);
  const { data: ready, error } = useSWR(["phones", helper.id], () => signInPhones(helper.id).then(() => true), {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateIfStale: false,
  });

  const show = (path: string) => setOwner((s) => ({ path, version: s.version + 1 }));
  const act = async (name: string, work: () => Promise<unknown>) => {
    if (await run(name, work)) refresh();
  };
  const trigger = (name: string, event: string) => act(name, () => send("/demo/trigger", { event }));
  const advance = (name: string, to: string, amount = 1) => act(name, () => send("/demo/advance", { to, amount }));

  const steps = scriptFor(state, {
    openAway: () => show(`/owner/away?say=${encodeURIComponent(SENTENCE)}`),
    trigger: (event) => void trigger({ routine_payment: "pay", large_payment: "ask", restricted: "block" }[event] ?? event, event),
    finish: () => void advance("week", "end"),
    openReport: () => state.latest && show(`/owner/report/${state.latest.id}`),
  });

  const reset = () =>
    act(
      "reset",
      async () => {
        await send("/demo/reset");
        await signInPhones(helper.id);
        setSure(false);
        show("/owner");
        setEmployee((s) => ({ path: "/employee", version: s.version + 1 }));
      },
    );

  const running = state.delegation?.status === "active";
  const extras: { name: string; label: string; go: () => void; off?: boolean }[] = [
    { name: "customers", label: "Customers pay", go: () => void trigger("customers", "customers") },
    { name: "expense", label: "Fridge breaks down", go: () => void trigger("expense", "expense"), off: !running },
    { name: "low", label: "Balance runs low", go: () => void trigger("low", "low_balance") },
    { name: "hours", label: "3 hours later", go: () => void advance("hours", "hours", 3) },
    { name: "morning", label: "Next morning", go: () => void advance("morning", "next_day") },
    { name: "days", label: "7 days later", go: () => void advance("days", "days", 7) },
    { name: "early", label: "Rajesh returns early", go: () => void act("early", () => send("/demo/end-away")), off: !state.delegation },
  ];

  if (error) return <Failed onRetry={() => router.refresh()} />;
  return (
    <main className="grid min-h-dvh gap-6 px-5 py-5 lg:h-dvh lg:grid-cols-[minmax(0,0.82fr)_minmax(400px,1fr)_minmax(0,0.82fr)] lg:overflow-hidden xl:px-8">
      <div className="hidden min-h-0 lg:grid">
        {ready ? <Phone key={owner.version} who="Rajesh" role="Owner" src={owner.path} /> : <Skeleton className="m-8 rounded-[38px]" />}
      </div>

      <div className="flex min-h-0 flex-col gap-4 lg:overflow-y-auto lg:pb-2 no-scrollbar">
        <header className="flex items-center justify-between gap-4">
          <Wordmark />
          {sure ? (
            <span className="flex gap-2">
              <Button size="sm" look="quiet" onClick={() => setSure(false)}>
                Keep going
              </Button>
              <Button size="sm" look="danger" busy={busy === "reset"} onClick={() => void reset()}>
                Yes, start over
              </Button>
            </span>
          ) : (
            <Button size="sm" look="outline" disabled={busy !== null} onClick={() => setSure(true)}>
              Start the demo over
            </Button>
          )}
        </header>
        <section className="flex items-end justify-between gap-4" aria-label="The shop now">
          <div>
            <p className="text-[0.8125rem] text-muted">Time in the shop</p>
            <p className="text-lg font-bold tracking-[-0.01em]">
              {formatDate(state.now, "weekday")}, {formatDate(state.now, "time")}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[0.8125rem] text-muted">Shop balance</p>
            <Money paise={state.balance_paise} className="text-lg font-bold tracking-[-0.01em]" />
          </div>
        </section>

        <Script steps={steps} busy={busy} />

        <section aria-label="Other events">
          <h2 className="text-sm font-bold">Make something happen</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {extras.map(({ name, label, go, off }) => (
              <Button key={name} size="sm" look="outline" busy={busy === name} disabled={busy !== null || off} onClick={go}>
                {label}
              </Button>
            ))}
          </div>
        </section>

        <section className="panel min-h-[180px] flex-1 overflow-y-auto pt-3" aria-label="What the server recorded" tabIndex={0}>
          <h2 className="px-4 pb-2 text-sm font-bold sm:px-5">What the server recorded</h2>
          {state.timeline.length ? <AuditList entries={state.timeline} /> : <Empty title="Nothing yet" body="Every action on either phone is listed here." className="py-5" />}
        </section>

        <footer>
          <p className="text-xs text-muted">
            {state.records.toLocaleString("en-IN")} made-up records. {state.ai ? `AI: ${state.ai.model}` : "AI: built-in rules, no model connected"}.
          </p>
        </footer>
        <div className="flex gap-2 lg:hidden">
          <Button asChild look="outline" className="flex-1">
            <a href="/owner">Open Rajesh&apos;s app</a>
          </Button>
          <Button asChild look="outline" className="flex-1">
            <a href="/employee">Open {helper.name}&apos;s app</a>
          </Button>
        </div>
      </div>

      <div className="hidden min-h-0 lg:grid">
        {ready ? (
          <Phone
            key={`${helper.id}${employee.version}`}
            who={helper.name}
            role={helper.role}
            src={employee.path}
            aside={
              <select
                aria-label="Whose phone"
                value={helper.id}
                onChange={(e) => setHelper(HELPERS.find((h) => h.id === e.target.value) ?? helper)}
                className="h-9 rounded-control border border-line bg-white px-2 text-[0.8125rem] font-semibold"
              >
                {HELPERS.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            }
          />
        ) : (
          <Skeleton className="m-8 rounded-[38px]" />
        )}
      </div>
    </main>
  );
}

function Door() {
  // Polled rather than streamed: each open stream uses one of the browser's few connections.
  const { data, error, mutate } = useSWR<StageState, ApiError>("stage", () => api<StageState>("presenter", "/demo/state"), { refreshInterval: 1500 });
  if (error?.status === 401 || error?.status === 403) return <KeyForm onOpen={() => void mutate()} />;
  if (error && !data) return <Failed onRetry={() => void mutate()} />;
  if (!data) return null;
  return <Desk state={data} refresh={() => void mutate()} />;
}

export function Stage() {
  return (
    <SurfaceProvider value="presenter">
      <LanguageOverride value="en">
        <Door />
        <Toaster />
      </LanguageOverride>
    </SurfaceProvider>
  );
}
