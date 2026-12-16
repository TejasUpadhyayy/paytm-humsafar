"use client";

import { ChevronRight, UserRoundPlus } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useDayLabel } from "@/components/shared/day-label";
import { Page, PageTitle } from "@/components/shared/page";
import { Tag } from "@/components/ui/feedback";
import { Panel } from "@/components/ui/panel";
import { inr } from "@/lib/format";
import { useT } from "@/lib/surface";
import type { EmployeeTask } from "@/lib/types";
import { WhenInCharge, type ActiveHome } from "./gate";
import { PayForm, type Outcome, type Payee } from "./pay-form";
import { PayResult } from "./pay-result";

const fromTask = (task: EmployeeTask): Payee => ({ name: task.title, supplierId: task.supplier_id, task });

function PayeeButton({
  title,
  sub,
  amount,
  icon,
  onClick,
}: {
  title: string;
  sub: React.ReactNode;
  amount?: string;
  icon?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-canvas sm:px-5">
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.9375rem] font-semibold">{title}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[0.8125rem] text-muted">{sub}</span>
      </span>
      {amount && <span className="tabular text-[0.9375rem] font-semibold">{amount}</span>}
      <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
    </button>
  );
}

function PayeeList({ home, onPick }: { home: ActiveHome; onPick: (payee: Payee) => void }) {
  const { t } = useT();
  const dayLabel = useDayLabel();
  const due = (home.tasks ?? []).filter((task) => task.kind === "pay_supplier" && task.status === "open");
  const listed = new Set(due.map((task) => task.supplier_id));
  const others = home.delegation.suppliers.filter((s) => !listed.has(s.id));
  return (
    <div className="space-y-5">
      {due.length > 0 && (
        <Panel title={t("pay.due")}>
          <ul className="hairlines mt-1">
            {due.map((task) => (
              <li key={task.id}>
                <PayeeButton
                  title={task.title}
                  amount={task.exact ? inr(task.amount_paise ?? 0) : t("emp.about", { amount: task.amount_paise })}
                  sub={
                    <>
                      {dayLabel(task.due_on)}
                      {task.needs_approval && <Tag>{t("emp.askFirst", { owner: home.owner })}</Tag>}
                    </>
                  }
                  onClick={() => onPick(fromTask(task))}
                />
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel title={t("pay.other")}>
        <ul className="hairlines mt-1">
          {others.map((s) => (
            <li key={s.id}>
              <PayeeButton title={s.name} sub={s.category} onClick={() => onPick({ name: s.name, supplierId: s.id, task: null })} />
            </li>
          ))}
          <li>
            <PayeeButton
              title={t("pay.someone")}
              sub={t("pay.someoneSub")}
              icon={<UserRoundPlus className="size-5 shrink-0 text-muted" aria-hidden />}
              onClick={() => onPick({ name: null, supplierId: null, task: null })}
            />
          </li>
        </ul>
      </Panel>
    </div>
  );
}

function Flow({ home }: { home: ActiveHome }) {
  const { t } = useT();
  const wanted = useSearchParams().get("task");
  const linked = home.tasks?.find((task) => task.id === wanted && task.status === "open");
  const [payee, setPayee] = useState<Payee | null>(() => (linked ? fromTask(linked) : null));
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const { allowance } = home.delegation;

  return (
    <Page key={outcome ? "result" : payee ? "form" : "list"} className="max-w-[760px]">
      {outcome ? (
        <PayResult
          outcome={outcome}
          home={home}
          onAgain={() => {
            setOutcome(null);
            setPayee(null);
          }}
        />
      ) : payee ? (
        <PayForm home={home} payee={payee} onBack={() => setPayee(null)} onDone={setOutcome} />
      ) : (
        <>
          <PageTitle title={t("pay.who")} body={t("emp.spendSub", { left: allowance.left_today_paise, one: allowance.per_payment_paise })} />
          <PayeeList home={home} onPick={setPayee} />
        </>
      )}
    </Page>
  );
}

export function PayScreen() {
  return <WhenInCharge>{(home) => <Flow home={home} />}</WhenInCharge>;
}
