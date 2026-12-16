"use client";

import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { StageState } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface Step {
  key: string;
  title: string;
  body: string;
  action?: string;
  done: boolean;
  ready: boolean;
  go: () => void;
}

export const SENTENCE = "Main aaj se saat din ke liye Goa jaa raha hoon. Ramesh dukaan sambhalega.";

interface Does {
  openAway: () => void;
  trigger: (event: string) => void;
  finish: () => void;
  openReport: () => void;
}

/** The demo in the order a judge should see it. Each step is ticked by the shop's own records. */
export function scriptFor(state: StageState, does: Does): Step[] {
  const running = state.delegation?.status === "active";
  const over = state.latest !== null && state.delegation === null;
  const seen = (...actions: string[]) => state.latest !== null && actions.some((a) => state.seen.includes(a));
  return [
    {
      key: "leave",
      title: "Rajesh says he is going to Goa",
      body: "One sentence becomes a full handover plan. Approve it with PIN 2580.",
      action: "Open on Rajesh's phone",
      done: state.latest !== null,
      ready: state.delegation === null && !over,
      go: does.openAway,
    },
    {
      key: "pay",
      title: "Ramesh pays a usual bill",
      body: "₹4,500 to the bakery is inside his limit, so it goes through at once.",
      action: seen("payment_made") ? "Pay another" : "Pay ₹4,500",
      done: seen("payment_made"),
      ready: running,
      go: () => does.trigger("routine_payment"),
    },
    {
      key: "ask",
      title: "A bill is above his limit",
      body: "₹28,000 for oil and ghee waits. Approve it on Rajesh's phone.",
      action: seen("approval_requested") ? "Ask again" : "Ask for ₹28,000",
      done: seen("approval_requested"),
      ready: running,
      go: () => does.trigger("large_payment"),
    },
    {
      key: "block",
      title: "A payment he may not make",
      body: "The server refuses a payee Rajesh never approved, and records the attempt.",
      action: seen("attempt_blocked") ? "Try again" : "Try it",
      done: seen("attempt_blocked"),
      ready: running,
      go: () => does.trigger("restricted"),
    },
    {
      key: "week",
      title: "The week passes",
      body: "Every sale and bill runs through the same rules. Access then ends by itself.",
      action: "Go to the last day",
      done: over,
      ready: running,
      go: does.finish,
    },
    {
      key: "home",
      title: "Rajesh comes home",
      body: "Everything that happened, checked against the forecast.",
      action: "Show the summary",
      done: false,
      ready: over,
      go: does.openReport,
    },
  ];
}

export function Script({ steps, busy }: { steps: Step[]; busy: string | null }) {
  const next = steps.find((s) => s.ready && !s.done)?.key;
  return (
    <ol className="panel hairlines">
      {steps.map((step, i) => {
        const on = step.key === next;
        return (
          <li key={step.key} className={cn("flex items-center gap-3.5 px-4 py-2.5 transition-colors", on && "bg-cyan-wash/60")} aria-current={on ? "step" : undefined}>
            <span
              className={cn(
                "tabular grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold",
                step.done ? "bg-success-mark text-white" : on ? "bg-navy text-white" : "bg-hush text-muted",
              )}
            >
              {step.done ? <Check className="size-3.5" strokeWidth={3.5} aria-label="Done" /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn("text-sm font-semibold", !step.ready && !step.done && "text-muted")}>{step.title}</p>
              {!step.done && <p className="text-[0.8125rem] leading-snug text-muted">{step.body}</p>}
            </div>
            {step.ready && (
              <Button size="sm" look={on ? "primary" : "outline"} busy={busy === step.key} disabled={busy !== null} onClick={step.go}>
                {step.action}
              </Button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
