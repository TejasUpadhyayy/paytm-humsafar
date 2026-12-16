"use client";

import { useState } from "react";
import { useDayLabel } from "@/components/shared/day-label";
import { Page, PageTitle } from "@/components/shared/page";
import { REQUEST_TONE, Thread } from "@/components/shared/thread";
import { Button } from "@/components/ui/button";
import { Empty, Tag } from "@/components/ui/feedback";
import { TextField } from "@/components/ui/field";
import { inr } from "@/lib/format";
import { useToasts } from "@/lib/store";
import { useAction, useSend, useT } from "@/lib/surface";
import type { PaymentRequest } from "@/lib/types";
import { WhenInCharge } from "./gate";

function Item({ request, owner }: { request: PaymentRequest; owner: string }) {
  const { t } = useT();
  const dayLabel = useDayLabel();
  const send = useSend();
  const push = useToasts((s) => s.push);
  const { busy, run } = useAction();
  const [reply, setReply] = useState("");

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const ok = await run("reply", () => send(`/employee/requests/${request.id}/reply`, { text: reply.trim() }));
    if (!ok) return;
    setReply("");
    push({ text: t("ereq.sent"), tone: "success" });
  };

  return (
    <li className="panel px-4 py-4 sm:px-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate text-[0.9375rem] font-bold">{request.beneficiary}</p>
          <p className="mt-0.5 text-[0.8125rem] text-muted">{dayLabel(request.created_at)}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="tabular text-[0.9375rem] font-bold">{inr(request.amount_paise)}</p>
          <Tag tone={REQUEST_TONE[request.status]} className="mt-1">
            {t(`ereq.${request.status}`, { owner })}
          </Tag>
        </div>
      </div>
      {request.thread.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <Thread request={request} mine="employee" />
        </div>
      )}
      {request.status === "clarification" && (
        <form onSubmit={submit} className="mt-3">
          <TextField label={t("ereq.reply")} rows={2} value={reply} onChange={(e) => setReply(e.target.value)} maxLength={280} />
          <Button type="submit" className="mt-2 w-full sm:w-auto" busy={busy !== null} disabled={!reply.trim()}>
            {t("ereq.send")}
          </Button>
        </form>
      )}
    </li>
  );
}

export function EmployeeRequestsScreen() {
  const { t } = useT();
  return (
    <WhenInCharge>
      {(home) => {
        const asked = (home.requests ?? []).filter((r) => r.reasons.length > 0);
        return (
          <Page className="max-w-[760px]">
            <PageTitle title={t("ereq.title")} />
            {asked.length ? (
              <ul className="space-y-3">
                {asked.map((request) => (
                  <Item key={request.id} request={request} owner={home.owner} />
                ))}
              </ul>
            ) : (
              <div className="panel">
                <Empty title={t("ereq.none")} body={t("ereq.noneBody", { owner: home.owner })} />
              </div>
            )}
          </Page>
        );
      }}
    </WhenInCharge>
  );
}
