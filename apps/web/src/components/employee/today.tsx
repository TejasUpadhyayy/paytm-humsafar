"use client";

import { AnimatePresence, motion } from "motion/react";
import { Check, IndianRupee, Paperclip, ReceiptText } from "lucide-react";
import { AuditList } from "@/components/shared/audit-list";
import { useDayLabel } from "@/components/shared/day-label";
import { useTimeLeft } from "@/components/shared/time-left";
import { Button } from "@/components/ui/button";
import { Empty, Tag } from "@/components/ui/feedback";
import { Money } from "@/components/ui/money";
import { Panel } from "@/components/ui/panel";
import { indiaDay, inr } from "@/lib/format";
import { hasKey, type Translate } from "@/lib/i18n";
import { useT } from "@/lib/surface";
import type { EmployeeTask } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { ActiveHome } from "./gate";

export interface TodayActions {
  pay: (task?: EmployeeTask) => void;
  expense: () => void;
  receipt: () => void;
  collect: (task: EmployeeTask) => void;
  complete: (task: EmployeeTask) => void;
  busy: string | null;
}

export function taskTitle(t: Translate, task: EmployeeTask) {
  if (task.kind === "pay_supplier") return t("task.pay", { name: task.title });
  if (task.kind === "collect_due") return t("task.collect", { name: task.title });
  const key = `task.${task.title}`;
  return hasKey(key) ? t(key) : task.title;
}

interface TaskRowProps {
  task: EmployeeTask;
  owner: string;
  actions: TodayActions;
  showDay: boolean;
}

function TaskRow({ task, owner, actions, showDay }: TaskRowProps) {
  const { t } = useT();
  const dayLabel = useDayLabel();
  const done = task.status === "done";
  const waiting = task.status === "waiting";
  const act = { pay_supplier: actions.pay, collect_due: actions.collect, operational: actions.complete }[task.kind];
  const label = { pay_supplier: t("emp.pay"), collect_due: t("emp.got"), operational: t("emp.markDone") }[task.kind];
  return (
    <motion.li
      layout
      initial={false}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.28 }}
      className="flex items-center gap-3 px-4 py-3 sm:px-5"
    >
      <span
        aria-hidden
        className={cn(
          "grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors duration-300",
          done ? "border-success-mark bg-success-mark text-white" : waiting ? "border-warning-mark" : "border-[#c5cedb]",
        )}
      >
        {done && (
          <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", bounce: 0.4, duration: 0.5 }}>
            <Check className="size-3.5" strokeWidth={3.5} />
          </motion.span>
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn("text-[0.9375rem] font-semibold leading-snug", done && "text-muted")}>{taskTitle(t, task)}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted empty:hidden">
          {task.amount_paise !== null && (
            <span className="tabular">
              {task.exact || task.kind === "collect_due" || done ? inr(task.amount_paise) : t("emp.about", { amount: task.amount_paise })}
            </span>
          )}
          {showDay && <span>{dayLabel(task.due_on)}</span>}
          {task.invoice_number && <span>{t("home.invoice", { number: task.invoice_number.replace(/^INV\s*/, "") })}</span>}
          {waiting && <Tag tone="warning">{t("emp.waiting", { owner })}</Tag>}
          {task.status === "open" && task.needs_approval && <Tag>{t("emp.askFirst", { owner })}</Tag>}
        </div>
      </div>
      {task.status === "open" && (
        <Button
          size="sm"
          look={task.kind === "pay_supplier" && !showDay ? "primary" : "outline"}
          busy={actions.busy === task.id}
          onClick={() => act(task)}
          aria-label={`${label}: ${taskTitle(t, task)}`}
        >
          {label}
        </Button>
      )}
    </motion.li>
  );
}

function Header({ home, actions, wide }: { home: ActiveHome; actions: TodayActions; wide: boolean }) {
  const { t } = useT();
  const { delegation, owner, business } = home;
  const { permissions, allowance } = delegation;
  const left = useTimeLeft(delegation.ends_at);
  const quick = [
    (permissions.pay_approved_suppliers || permissions.request_exception) && { icon: IndianRupee, label: t("emp.pay"), go: () => actions.pay() },
    permissions.record_expense && { icon: ReceiptText, label: t("emp.expense"), go: actions.expense },
    permissions.upload_receipts && { icon: Paperclip, label: t("emp.receipt"), go: actions.receipt },
  ].filter((item) => item !== false && item !== undefined);
  const shortcuts = (
    <div className="flex max-w-[420px] gap-2">
      {quick.map(({ icon: Icon, label, go }, i) => (
        <Button key={label} look={i === 0 ? "accent" : "glass"} className="flex-1 gap-1.5 px-1.5 sm:gap-2 sm:px-2" onClick={go}>
          <Icon className="size-[18px]" aria-hidden />
          {label}
        </Button>
      ))}
    </div>
  );

  return (
    <section className="on-navy bg-navy text-white">
      <div className={cn("mx-auto max-w-[1080px] px-4 pb-5 pt-3", wide && "sm:px-6 md:grid md:grid-cols-2 md:gap-x-12 md:pb-8 md:pt-7")}>
        <div className={cn(wide && "md:flex md:flex-col md:justify-between")}>
        <div>
        <h1 className={cn("max-w-[24em] text-[1.1875rem] font-bold leading-snug tracking-[-0.01em]", wide && "md:text-[1.375rem]")}>
          {t("emp.assigned", { owner, business })}
        </h1>
        <p className="mt-1 text-sm text-white/80">
          {t("emp.until", { at: delegation.ends_at })}. <span className="tabular">{t("watch.left", { time: left })}</span>
        </p>
        </div>
        {wide && quick.length > 0 && <div className="mt-6 hidden md:block">{shortcuts}</div>}
        </div>
        {permissions.view_limited_balance && (
          <div className={cn("mt-5", wide && "md:mt-0 md:border-l md:border-white/15 md:pl-12")}>
            <p className="text-[0.8125rem] text-white/70">{t("emp.spend")}</p>
            <Money
              paise={Math.min(allowance.available_now_paise, delegation.safe_balance_paise ?? allowance.available_now_paise)}
              className="text-[2.5rem] font-extrabold leading-tight tracking-[-0.035em]"
            />
            <p className="text-sm text-white/80">
              {t("emp.spendSub", { left: allowance.left_today_paise, one: allowance.per_payment_paise })}
            </p>
            <div className="mt-3 h-1.5 max-w-[420px] overflow-hidden rounded-full bg-white/18" aria-hidden>
              <motion.div
                className="h-full rounded-full bg-cyan"
                initial={false}
                animate={{ width: `${(allowance.left_today_paise / Math.max(1, allowance.daily_paise)) * 100}%` }}
                transition={{ duration: 0.7, ease: [0.22, 0.8, 0.28, 1] }}
              />
            </div>
          </div>
        )}
        {quick.length > 0 && <div className={cn("mt-5", wide && "md:hidden")}>{shortcuts}</div>}
      </div>
    </section>
  );
}

/**
 * The delegate's day. The owner's "what will they see" preview renders this same component, so
 * the preview can never drift from the real screen.
 */
export function Today({ home, actions, preview }: { home: ActiveHome; actions: TodayActions; preview?: boolean }) {
  const { t } = useT();
  const { delegation, owner } = home;
  const { permissions } = delegation;
  // On a preview the first day is the day the handover starts.
  const day = indiaDay(preview ? delegation.starts_at : home.now);
  const tasks = home.tasks ?? [];
  const due = tasks.filter(
    (task) => task.due_on <= day && (task.status !== "done" || indiaDay(task.completed_at ?? home.now) === day),
  );
  const done = due.filter((task) => task.status === "done").length;
  const open = tasks.filter((task) => task.due_on > day && task.status !== "done");
  const later = open.filter((task) => task.kind === "pay_supplier");
  const collect = open.filter((task) => task.kind === "collect_due");
  const wide = !preview;
  const list = (items: EmployeeTask[]) => (
    <ul className="hairlines mt-1">
      <AnimatePresence initial={false}>
        {items.map((task) => (
          <TaskRow key={task.id} task={task} owner={owner} actions={actions} showDay={task.due_on !== day} />
        ))}
      </AnimatePresence>
    </ul>
  );

  return (
    <div>
      <Header home={home} actions={actions} wide={wide} />
      <div
        className={cn(
          "mx-auto grid max-w-[1080px] grid-cols-1 gap-5 px-4 py-5",
          wide && "sm:px-6 md:grid-cols-[minmax(0,1fr)_360px] md:items-start",
        )}
      >
        <div className="space-y-5">
          {delegation.owner_note && (
            <blockquote className="panel px-4 py-3 sm:px-5">
              <p className="text-[0.8125rem] font-semibold text-muted">{t("emp.note", { owner })}</p>
              <p className="mt-0.5 text-[0.9375rem] font-medium">{delegation.owner_note}</p>
            </blockquote>
          )}
          <Panel
            title={t("emp.today")}
            aside={
              due.length > 0 && (
                <span className="tabular text-[0.8125rem] text-muted">{t("emp.progress", { done, total: due.length })}</span>
              )
            }
          >
            {due.length ? list(due) : <Empty title={t("emp.todayNone")} body={t("emp.todayNoneBody")} />}
          </Panel>
          <Panel title={t("emp.later")}>
            {later.length ? list(later.slice(0, preview ? 3 : 8)) : <Empty title={t("emp.laterNone")} />}
          </Panel>
        </div>
        <div className="space-y-5">
          {permissions.record_collection && collect.length > 0 && (
            <Panel title={t("emp.collections")}>{list(collect.slice(0, preview ? 2 : 6))}</Panel>
          )}
          {permissions.pay_approved_suppliers && delegation.suppliers.length > 0 && (
            <Panel title={t("emp.suppliers")}>
              <ul className="flex flex-wrap gap-2 px-4 pb-4 pt-1 sm:px-5">
                {delegation.suppliers.map((s) => (
                  <li key={s.id} className="rounded-md bg-hush px-2.5 py-1 text-[0.8125rem] font-medium">
                    {s.name}
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          {!preview && (
            <Panel title={t("emp.activity")}>
              {home.activity?.length ? <AuditList entries={home.activity} /> : <Empty title={t("emp.activityNone")} />}
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
