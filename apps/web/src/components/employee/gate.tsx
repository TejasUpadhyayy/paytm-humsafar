"use client";

import { Mark } from "@/components/shared/logo";
import { Page } from "@/components/shared/page";
import { Failed, Skeleton } from "@/components/ui/feedback";
import { useApi, useT } from "@/lib/surface";
import type { EmployeeHome } from "@/lib/types";

export type ActiveHome = EmployeeHome & { delegation: NonNullable<EmployeeHome["delegation"]> };

/** What an employee sees when they have no authority: the reason, and nothing else. */
function NoAccess({ home }: { home: EmployeeHome }) {
  const { t } = useT();
  const { owner, access, starts_at: at } = home;
  const [title, body] = {
    none: [t("emp.none"), t("emp.noneBody", { owner })],
    scheduled: [t("emp.scheduled", { at }), t("emp.scheduledBody")],
    active: ["", ""],
    paused: [t("emp.paused", { owner }), t("emp.pausedBody", { owner })],
    ended: [t("emp.ended"), t("emp.endedBody", { owner })],
    revoked: [t("emp.revoked", { owner }), t("emp.revokedBody", { owner })],
    cancelled: [t("emp.none"), t("emp.noneBody", { owner })],
  }[access];
  return (
    <Page className="flex min-h-[70dvh] max-w-[440px] flex-col items-center justify-center text-center">
      <Mark className="h-9 w-12" />
      <div role="status">
        <h1 className="mt-6 text-[1.375rem] font-extrabold leading-tight tracking-[-0.02em]">{title}</h1>
        <p className="mt-2 text-[0.9375rem] text-muted">{body}</p>
      </div>
      <p className="mt-8 text-sm font-semibold text-body">{home.business}</p>
    </Page>
  );
}

/** Renders the screen only while the responsibility is live. The server enforces the same rule. */
export function WhenInCharge({ children }: { children: (home: ActiveHome) => React.ReactNode }) {
  const { data, error, mutate } = useApi<EmployeeHome>("/employee/home");
  if (error && !data) return <Failed onRetry={() => void mutate()} />;
  if (!data)
    return (
      <Page>
        <Skeleton className="h-44" />
        <Skeleton className="mt-5 h-64" />
      </Page>
    );
  if (data.access !== "active" || !data.delegation) return <NoAccess home={data} />;
  return <>{children(data as ActiveHome)}</>;
}
