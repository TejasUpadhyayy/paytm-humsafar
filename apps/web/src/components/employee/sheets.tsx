"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { FileUp } from "lucide-react";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { inr, rupeeAmount } from "@/lib/format";
import { useToasts } from "@/lib/store";
import { useAction, useSend, useT } from "@/lib/surface";
import type { EmployeeTask } from "@/lib/types";
import { taskTitle } from "./today";

const expense = z.object({ amount: rupeeAmount, note: z.string().trim().min(3).max(120) });

type Method = "upi" | "cash";

function MethodPicker({ value, onChange }: { value: Method; onChange: (method: Method) => void }) {
  const { t } = useT();
  return (
    <Segmented<Method>
      label={t("pay.how")}
      value={value}
      onChange={onChange}
      className="flex w-full"
      options={[
        { value: "cash", label: t("method.cash") },
        { value: "upi", label: t("method.upi") },
      ]}
    />
  );
}

export function ExpenseSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();
  const send = useSend();
  const push = useToasts((s) => s.push);
  const { busy, run } = useAction();
  const [method, setMethod] = useState<Method>("cash");
  const form = useForm({ resolver: zodResolver(expense), defaultValues: { amount: "", note: "" } });
  const { errors } = form.formState;

  const submit = form.handleSubmit(async ({ amount, note }) => {
    const ok = await run("expense", () => send("/employee/expenses", { amount_paise: amount, note, method }));
    if (!ok) return;
    push({ text: t("exp.saved", { name: note, amount }), tone: "success" });
    form.reset();
    onClose();
  });

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t("exp.title")}>
      <form noValidate onSubmit={submit} className="space-y-4">
        <Field
          label={t("pay.amount")}
          prefix="₹"
          inputMode="decimal"
          autoComplete="off"
          autoFocus
          error={errors.amount && t("pay.amountBad")}
          {...form.register("amount")}
        />
        <Field label={t("exp.what")} placeholder={t("exp.place")} error={errors.note && t("exp.whatBad")} {...form.register("note")} />
        <MethodPicker value={method} onChange={setMethod} />
        <Button type="submit" size="lg" className="w-full" busy={busy !== null}>
          {t("exp.save")}
        </Button>
      </form>
    </Sheet>
  );
}

export function CollectSheet({ task, onClose }: { task: EmployeeTask | null; onClose: () => void }) {
  const { t } = useT();
  const send = useSend();
  const push = useToasts((s) => s.push);
  const { busy, run } = useAction();
  const [method, setMethod] = useState<Method>("upi");
  const amount = task?.amount_paise ?? 0;

  const submit = async () => {
    if (!task) return;
    const ok = await run("collect", () => send("/employee/collections", { receivable_id: task.receivable_id, method }));
    if (!ok) return;
    push({ text: t("col.done", { name: task.title, amount }), tone: "success" });
    onClose();
  };

  return (
    <Sheet open={task !== null} onOpenChange={(next) => !next && onClose()} title={t("col.title", { name: task?.title })}>
      <p className="tabular text-3xl font-extrabold tracking-[-0.02em]">{inr(amount)}</p>
      <p className="mb-2 mt-5 text-sm font-semibold text-body">{t("col.how")}</p>
      <MethodPicker value={method} onChange={setMethod} />
      <Button size="lg" className="mt-5 w-full" busy={busy !== null} onClick={() => void submit()}>
        {t("col.do", { amount })}
      </Button>
    </Sheet>
  );
}

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("unreadable"));
    reader.readAsDataURL(file);
  });

export function ReceiptSheet({ open, onClose, tasks }: { open: boolean; onClose: () => void; tasks: EmployeeTask[] }) {
  const { t } = useT();
  const send = useSend();
  const push = useToasts((s) => s.push);
  const { busy, run } = useAction();
  const [file, setFile] = useState<File | null>(null);
  const [taskId, setTaskId] = useState("");
  const inputId = useId();
  const selectId = useId();
  const paid = tasks.filter((task) => task.status === "done" && task.kind === "pay_supplier");

  const submit = async () => {
    if (!file) return;
    const ok = await run("receipt", async () =>
      send("/employee/receipts", {
        file_name: file.name.slice(-120),
        mime_type: file.type,
        content_base64: await toBase64(file),
        task_id: taskId || null,
      }),
    );
    if (!ok) return;
    push({ text: t("rec.saved"), tone: "success" });
    setFile(null);
    onClose();
  };

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()} title={t("rec.title")}>
      <label
        htmlFor={inputId}
        className="flex cursor-pointer flex-col items-center rounded-control border-2 border-dashed border-line px-4 py-7 text-center hover:border-faint has-focus-visible:border-cyan-ink"
      >
        <FileUp className="size-6 text-cyan-ink" aria-hidden />
        <span className="mt-2 max-w-full truncate text-sm font-semibold">{file?.name ?? t("rec.choose")}</span>
        <span className="mt-0.5 text-[0.8125rem] text-muted">{t("rec.types")}</span>
        <input
          id={inputId}
          type="file"
          className="sr-only"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </label>
      <label htmlFor={selectId} className="mb-1.5 mt-4 block text-sm font-semibold text-body">
        {t("rec.for")}
      </label>
      <select
        id={selectId}
        value={taskId}
        onChange={(e) => setTaskId(e.target.value)}
        className="h-12 w-full rounded-control border border-line bg-white px-3 text-[0.9375rem]"
      >
        <option value="">{t("rec.general")}</option>
        {paid.map((task) => (
          <option key={task.id} value={task.id}>
            {taskTitle(t, task)}
          </option>
        ))}
      </select>
      <Button size="lg" className="mt-5 w-full" disabled={!file} busy={busy !== null} onClick={() => void submit()}>
        {t("rec.save")}
      </Button>
    </Sheet>
  );
}
