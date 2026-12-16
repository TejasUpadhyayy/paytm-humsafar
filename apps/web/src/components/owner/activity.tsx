"use client";

import { useState } from "react";
import { AuditList } from "@/components/shared/audit-list";
import { Page, PageTitle } from "@/components/shared/page";
import { Empty, Failed, Skeleton } from "@/components/ui/feedback";
import { Segmented } from "@/components/ui/segmented";
import { useApi, useT } from "@/lib/surface";
import type { AuditEntry, Unusual } from "@/lib/types";
import { UnusualPanel } from "./unusual";

export function ActivityScreen() {
  const { t } = useT();
  const [view, setView] = useState<"all" | "blocked">("all");
  const { data, error, mutate } = useApi<{ items: AuditEntry[]; unusual: Unusual[] }>("/owner/activity");
  if (error && !data) return <Failed onRetry={() => void mutate()} />;
  const items = data?.items.filter((entry) => view === "all" || entry.outcome === "blocked") ?? [];
  return (
    <Page className="max-w-[1000px]">
      <PageTitle
        title={t("act.title")}
        body={t("act.body")}
        aside={
          <Segmented
            label={t("act.title")}
            value={view}
            onChange={setView}
            options={[
              { value: "all", label: t("ledger.all") },
              { value: "blocked", label: t("act.blockedOnly") },
            ]}
          />
        }
      />
      {!data ? (
        <Skeleton className="h-96" />
      ) : (
        <div className={data.unusual.length ? "grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start" : ""}>
          {data.unusual.length > 0 && (
            <div className="lg:order-2">
              <UnusualPanel items={data.unusual} />
            </div>
          )}
          <div className="panel pt-4">
            {items.length ? (
              <AuditList entries={items} />
            ) : (
              <Empty title={t(view === "all" ? "act.none" : "act.noneBlocked")} body={view === "all" ? t("act.noneBody") : undefined} />
            )}
          </div>
        </div>
      )}
    </Page>
  );
}
