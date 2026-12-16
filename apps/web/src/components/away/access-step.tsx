"use client";

import { useState } from "react";
import type { ActiveHome } from "@/components/employee/gate";
import { Today, type TodayActions } from "@/components/employee/today";
import { Wordmark } from "@/components/shared/logo";
import { Segmented } from "@/components/ui/segmented";
import { indiaDay } from "@/lib/format";
import { useMe, useT } from "@/lib/surface";
import type { EmployeeTask, Plan } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AccessEditor } from "./access-editor";
import type { PlanChanges } from "./plan-step";

const NOTHING = () => undefined;
const INERT: TodayActions = { pay: NOTHING, expense: NOTHING, receipt: NOTHING, collect: NOTHING, complete: NOTHING, busy: null };

function task(fields: Partial<EmployeeTask> & Pick<EmployeeTask, "id" | "kind" | "title" | "due_on">): EmployeeTask {
  return {
    amount_paise: null,
    status: "open",
    needs_approval: false,
    supplier_id: null,
    obligation_id: null,
    receivable_id: null,
    exact: false,
    invoice_number: null,
    completed_at: null,
    ...fields,
  };
}

/** The delegate's first day, worked out from the plan exactly as activation will create it. */
function previewHome(plan: Plan, owner: string, business: string): ActiveHome {
  const day = indiaDay(plan.starts_at);
  const { limits } = plan;
  const payments = plan.commitments
    .filter((c) => c.handling === "delegate" || c.handling === "ask_me")
    .map((c) =>
      task({
        id: c.key,
        kind: "pay_supplier",
        title: c.title,
        due_on: c.due_on < day ? day : c.due_on,
        amount_paise: c.amount,
        needs_approval: c.handling === "ask_me",
        exact: c.source === "invoice",
        invoice_number: plan.permissions.view_assigned_invoices ? c.invoice_number : null,
      }),
    );
  const dues = plan.facts.dues.map((d) =>
    task({ id: d.receivable_id, kind: "collect_due", title: d.customer, due_on: d.expected_on, amount_paise: d.amount_paise }),
  );
  return {
    now: plan.starts_at,
    business,
    owner,
    me: plan.delegate.name,
    access: "active",
    never: plan.catalogue.never,
    tasks: [
      ...payments,
      ...dues,
      task({ id: "stock", kind: "operational", title: "check_stock", due_on: day }),
      task({ id: "till", kind: "operational", title: "count_till", due_on: day }),
    ].sort((a, b) => a.due_on.localeCompare(b.due_on)),
    requests: [],
    activity: [],
    delegation: {
      id: plan.id,
      status: "active",
      starts_at: plan.starts_at,
      ends_at: plan.ends_at,
      ended_at: null,
      end_reason: null,
      destination: plan.destination,
      owner_note: plan.owner_note,
      limits,
      allowance: {
        per_payment_paise: limits.per_payment,
        daily_paise: limits.daily,
        total_paise: limits.total,
        spent_today_paise: 0,
        spent_total_paise: 0,
        available_now_paise: Math.min(limits.per_payment, limits.daily, limits.total),
        left_today_paise: Math.min(limits.daily, limits.total),
      },
      permissions: plan.permissions,
      supplier_ids: plan.supplier_ids,
      suppliers: plan.catalogue.suppliers.filter((s) => plan.supplier_ids.includes(s.id)),
    },
  };
}

export function AccessStep({ plan, onChange }: { plan: Plan; onChange: (changes: PlanChanges) => void }) {
  const { t } = useT();
  const { data: me } = useMe();
  const [view, setView] = useState<"edit" | "preview">("edit");
  const name = plan.delegate.name;
  const preview = previewHome(plan, me?.user.name ?? "", me?.business.name ?? "");

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_390px] lg:items-start lg:gap-10">
      <div>
        <h1 className="text-[1.625rem] font-extrabold leading-tight tracking-[-0.025em] lg:text-[2rem]">{t("perms.title", { name })}</h1>
        <p className="mt-2 max-w-[60ch] text-[0.9375rem] text-muted">{t("plan.back", { end: plan.ends_at })}</p>
        <Segmented
          label={t("perms.preview", { name })}
          value={view}
          onChange={setView}
          className="mt-4 flex w-full lg:hidden"
          options={[
            { value: "edit", label: t("step.access") },
            { value: "preview", label: t("perms.preview", { name }) },
          ]}
        />
        <div className={cn("mt-5", view === "preview" && "hidden lg:block")}>
          <AccessEditor
            name={name}
            permissions={plan.permissions}
            grantable={plan.catalogue.grantable}
            suppliers={plan.catalogue.suppliers}
            supplierIds={plan.supplier_ids}
            never={plan.catalogue.never}
            onPermission={(key, on) => onChange({ permissions: { [key]: on } })}
            onSuppliers={(supplier_ids) => onChange({ supplier_ids })}
          />
        </div>
      </div>

      <aside className={cn("mt-5 lg:sticky lg:top-24 lg:mt-0 lg:block", view === "edit" && "hidden")} aria-label={t("perms.preview", { name })}>
        <h2 className="mb-3 hidden text-center text-sm font-semibold text-muted lg:block">{t("perms.preview", { name })}</h2>
        <div className="mx-auto max-w-[390px] overflow-hidden rounded-[30px] border-[7px] border-navy-deep bg-canvas shadow-float">
          <div className="h-[min(680px,calc(100dvh-220px))] min-h-[440px] overflow-y-auto overscroll-contain no-scrollbar" tabIndex={0}>
            <div inert>
              <div className="bg-navy px-4 pb-1 pt-4">
                <Wordmark onNavy />
              </div>
              <Today home={preview} actions={INERT} preview />
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
