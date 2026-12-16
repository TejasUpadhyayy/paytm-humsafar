"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAction, useSend } from "@/lib/surface";
import type { EmployeeTask } from "@/lib/types";
import { WhenInCharge, type ActiveHome } from "./gate";
import { CollectSheet, ExpenseSheet, ReceiptSheet } from "./sheets";
import { Today } from "./today";

function Screen({ home }: { home: ActiveHome }) {
  const router = useRouter();
  const send = useSend();
  const { busy, run } = useAction();
  const [sheet, setSheet] = useState<"expense" | "receipt" | null>(null);
  const [collecting, setCollecting] = useState<EmployeeTask | null>(null);
  return (
    <>
      <Today
        home={home}
        actions={{
          busy,
          pay: (task) => router.push(task ? `/employee/pay?task=${task.id}` : "/employee/pay"),
          expense: () => setSheet("expense"),
          receipt: () => setSheet("receipt"),
          collect: setCollecting,
          complete: (task) => void run(task.id, () => send(`/employee/tasks/${task.id}/complete`)),
        }}
      />
      <ExpenseSheet open={sheet === "expense"} onClose={() => setSheet(null)} />
      <ReceiptSheet open={sheet === "receipt"} onClose={() => setSheet(null)} tasks={home.tasks ?? []} />
      <CollectSheet task={collecting} onClose={() => setCollecting(null)} />
    </>
  );
}

export function EmployeeHomeScreen() {
  return <WhenInCharge>{(home) => <Screen home={home} />}</WhenInCharge>;
}
