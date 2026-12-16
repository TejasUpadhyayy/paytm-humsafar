"use client";

import { motion, useAnimate, useReducedMotion } from "motion/react";
import { BellRing, CalendarCheck, Clock3, Delete, LoaderCircle, Wallet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { useErrorText, useSend, useT } from "@/lib/surface";
import type { Delegation, Plan } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Shown on screen on purpose: this stands in for a real confirmation, and protects nothing. */
const DEMO_PIN = "2580";

export function ConfirmStep({ plan, onDone }: { plan: Plan; onDone: (delegation: Delegation) => void }) {
  const { t } = useT();
  const send = useSend();
  const explain = useErrorText();
  const still = useReducedMotion();
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const [pin, show] = useState("");
  // Keys can arrive faster than React renders, so the digits are counted outside state.
  const typed = useRef("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = plan.delegate.name;
  const of = (handling: string) => plan.commitments.filter((c) => c.handling === handling);
  const scheduled = of("schedule");

  const setPin = (next: string) => {
    typed.current = next;
    show(next);
  };

  const activate = async (demo_pin: string) => {
    setBusy(true);
    setProblem(null);
    try {
      onDone(await send<Delegation>(`/owner/plans/${plan.id}/activate`, { demo_pin }));
    } catch (error) {
      setProblem(explain(error));
      setPin("");
      setBusy(false);
      if (!still && error instanceof ApiError && error.code === "wrong_demo_pin")
        void animate(scope.current, { x: [0, -9, 9, -6, 6, 0] }, { duration: 0.4 });
    }
  };

  const press = (digit: string) => {
    if (busy || typed.current.length >= 4) return;
    const next = typed.current + digit;
    setPin(next);
    setProblem(null);
    if (next.length === 4) void activate(next);
  };
  const erase = () => !busy && setPin(typed.current.slice(0, -1));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^\d$/.test(event.key)) press(event.key);
      if (event.key === "Backspace") erase();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const facts = [
    { icon: Wallet, text: t("confirm.can", { name, daily: plan.limits.daily, one: plan.limits.per_payment, count: plan.supplier_ids.length }) },
    { icon: BellRing, text: t("confirm.ask", { count: of("ask_me").length }) },
    ...(scheduled.length
      ? [{ icon: CalendarCheck, text: t("confirm.auto", { count: scheduled.length, total: scheduled.reduce((s, c) => s + c.amount, 0) }) }]
      : []),
    { icon: Clock3, text: t("confirm.ends", { end: plan.ends_at }) },
  ];

  return (
    <div className="mx-auto max-w-[940px] lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-center lg:gap-16 lg:pt-8">
      <div>
        <h1 className="text-[1.75rem] font-extrabold leading-tight tracking-[-0.025em] lg:text-[2.25rem]">{t("confirm.title", { name })}</h1>
        <ul className="mt-5 space-y-4">
          {facts.map(({ icon: Icon, text }) => (
            <li key={text} className="flex gap-3.5 text-[0.9375rem] leading-relaxed">
              <Icon className="mt-0.5 size-5 shrink-0 text-cyan-ink" aria-hidden />
              {text}
            </li>
          ))}
        </ul>
      </div>

      <section className="mt-8 lg:mt-0 lg:rounded-[18px] lg:border lg:border-line lg:bg-white lg:px-7 lg:py-7" aria-label={t("confirm.pin")}>
        <p className="text-center font-bold">{t("confirm.pin")}</p>
        <p className="mx-auto mt-2 max-w-[34ch] rounded-control bg-cyan-wash px-3 py-2 text-center text-[0.8125rem] font-semibold text-cyan-ink">
          {t("confirm.pinHint", { pin: DEMO_PIN })}
        </p>
        <div ref={scope} className="mt-5 flex h-5 items-center justify-center gap-4" role="status" aria-label={t("confirm.digit", { count: pin.length })}>
          {busy ? (
            <span className="flex items-center gap-2 text-sm font-semibold text-muted">
              <LoaderCircle className="size-4 animate-spin" aria-hidden />
              {t("confirm.starting")}
            </span>
          ) : (
            [0, 1, 2, 3].map((i) => (
              <motion.span
                key={i}
                aria-hidden
                animate={{ scale: pin.length === i + 1 ? [1, 1.35, 1] : 1 }}
                transition={{ duration: 0.2 }}
                className={cn("size-3.5 rounded-full border-2 transition-colors", i < pin.length ? "border-navy bg-navy" : "border-[#c5cedb]")}
              />
            ))
          )}
        </div>
        <p role="alert" className="mt-2 min-h-5 text-center text-sm font-semibold text-critical">
          {problem}
        </p>
        <div className="mx-auto mt-2 grid max-w-[280px] grid-cols-3 gap-2">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"].map((key) =>
            key === "" ? (
              <span key="gap" />
            ) : (
              <button
                key={key}
                type="button"
                disabled={busy}
                onClick={() => (key === "del" ? erase() : press(key))}
                aria-label={key === "del" ? t("confirm.delete") : key}
                className="grid h-[58px] place-items-center rounded-control text-2xl font-semibold transition-colors hover:bg-hush active:bg-line disabled:opacity-40"
              >
                {key === "del" ? <Delete className="size-6" aria-hidden /> : key}
              </button>
            ),
          )}
        </div>
      </section>
    </div>
  );
}
