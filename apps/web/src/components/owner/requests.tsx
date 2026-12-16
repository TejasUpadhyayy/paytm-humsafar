"use client";

import { Page, PageTitle } from "@/components/shared/page";
import { Empty, Failed, Skeleton } from "@/components/ui/feedback";
import { Panel } from "@/components/ui/panel";
import { useApi, useT } from "@/lib/surface";
import type { PaymentRequest } from "@/lib/types";
import { DecidedRow, RequestStack } from "./request-card";

export function OwnerRequestsScreen() {
  const { t } = useT();
  const { data, error, mutate } = useApi<{ pending: PaymentRequest[]; decided: PaymentRequest[] }>("/owner/requests");
  if (error && !data) return <Failed onRetry={() => void mutate()} />;
  return (
    <Page className="max-w-[1000px]">
      <PageTitle title={t("req.title")} />
      {!data ? (
        <Skeleton className="h-80 max-w-[520px]" />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
          {data.pending.length ? (
            <RequestStack requests={data.pending} />
          ) : (
            <div className="panel">
              <Empty title={t("req.none")} body={t("req.noneBody")} />
            </div>
          )}
          {data.decided.length > 0 && (
            <Panel title={t("req.decided")}>
              <ul className="hairlines mt-1">
                {data.decided.map((request) => (
                  <li key={request.id}>
                    <DecidedRow request={request} label={t(`req.status.${request.status}`)} />
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}
    </Page>
  );
}
