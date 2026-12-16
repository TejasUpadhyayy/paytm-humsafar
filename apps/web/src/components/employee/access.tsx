"use client";

import { AnimatePresence, motion } from "motion/react";
import { Check, Lock, Minus } from "lucide-react";
import { useState } from "react";
import { Page, PageTitle } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { api, ApiError } from "@/lib/api";
import { inr } from "@/lib/format";
import { hasKey, type Key } from "@/lib/i18n";
import { useSurface, useT } from "@/lib/surface";
import { WhenInCharge, type ActiveHome } from "./gate";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Try to open" really asks the server, so the refusal shown is the server's own. */
function NeverRow({ resource, owner }: { resource: string; owner: string }) {
  const { t } = useT();
  const surface = useSurface();
  const [state, setState] = useState<"idle" | "busy" | "refused">("idle");
  const attempt = async () => {
    setState("busy");
    try {
      await api(surface, `/employee/restricted/${resource}`);
      setState("idle");
    } catch (error) {
      setState(error instanceof ApiError && error.status === 403 ? "refused" : "idle");
    }
  };
  const label = capital(t(`perm.${resource}` as Key));
  return (
    <li className="px-4 py-2 sm:px-5">
      <div className="flex min-h-9 items-center gap-3">
        <Lock className="size-[18px] shrink-0 text-faint" aria-hidden />
        <span className="min-w-0 flex-1 text-[0.9375rem] font-medium">{label}</span>
        <Button size="sm" look="quiet" busy={state === "busy"} onClick={() => void attempt()} aria-label={`${t("eacc.try")}: ${label}`}>
          {t("eacc.try")}
        </Button>
      </div>
      <AnimatePresence initial={false}>
        {state === "refused" && (
          <motion.p
            role="alert"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden pb-1 pl-[30px] text-[0.8125rem] font-semibold text-critical"
          >
            {t("eacc.refused", { owner })}
          </motion.p>
        )}
      </AnimatePresence>
    </li>
  );
}

function Screen({ home }: { home: ActiveHome }) {
  const { t } = useT();
  const { delegation, owner, never } = home;
  const { allowance, permissions } = delegation;
  const limits: [string, number][] = [
    [t("eacc.perPayment"), allowance.per_payment_paise],
    [t("eacc.today"), allowance.left_today_paise],
    [t("eacc.total"), Math.max(0, allowance.total_paise - allowance.spent_total_paise)],
  ];
  const named = (key: string) => {
    const mine = `eacc.mine.${key}`;
    return hasKey(mine) ? t(mine, { owner }) : t(`perm.${key}` as Key);
  };
  return (
    <Page className="max-w-[760px]">
      <PageTitle title={t("eacc.title")} body={t("eacc.body", { owner, at: delegation.ends_at })} />
      <div className="space-y-5">
        <section className="panel grid grid-cols-3" aria-label={t("eacc.limits")}>
          {limits.map(([label, value], i) => (
            <div key={label} className={i ? "border-l border-line px-3 py-3.5 sm:px-5" : "px-4 py-3.5 sm:px-5"}>
              <p className="text-[0.8125rem] text-muted">{label}</p>
              <p className="tabular mt-0.5 text-[1.0625rem] font-bold">{inr(value)}</p>
            </div>
          ))}
        </section>
        <Panel title={t("eacc.allowed")}>
          <ul className="hairlines mt-1">
            {Object.entries(permissions).map(([key, on]) => (
              <li key={key} className="flex items-center gap-3 px-4 py-3 text-[0.9375rem] sm:px-5">
                {on ? (
                  <Check className="size-[18px] shrink-0 text-success-mark" strokeWidth={2.6} aria-hidden />
                ) : (
                  <Minus className="size-[18px] shrink-0 text-faint" aria-hidden />
                )}
                <span className={on ? "font-medium" : "text-muted"}>{named(key)}</span>
                {!on && <span className="ml-auto text-right text-xs text-muted">{t("eacc.off", { owner })}</span>}
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title={t("eacc.never", { owner })}>
          <ul className="hairlines mt-1">
            {never.map((resource) => (
              <NeverRow key={resource} resource={resource} owner={owner} />
            ))}
          </ul>
        </Panel>
      </div>
    </Page>
  );
}

export function AccessScreen() {
  return <WhenInCharge>{(home) => <Screen home={home} />}</WhenInCharge>;
}
