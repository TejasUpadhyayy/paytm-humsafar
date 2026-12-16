"use client";

import { CheckCheck, House, IndianRupee, ShieldCheck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AccountButton } from "@/components/shared/account";
import { Wordmark } from "@/components/shared/logo";
import { NotificationBell, useArrivals } from "@/components/shared/notifications";
import { Session } from "@/components/shared/session";
import type { Key } from "@/lib/i18n";
import { useRealtime } from "@/lib/realtime";
import { useApi, useT } from "@/lib/surface";
import type { EmployeeHome, Me } from "@/lib/types";
import { cn } from "@/lib/utils";

const ITEMS: { href: string; icon: LucideIcon; label: Key }[] = [
  { href: "/employee", icon: House, label: "nav.tasks" },
  { href: "/employee/pay", icon: IndianRupee, label: "nav.pay" },
  { href: "/employee/requests", icon: CheckCheck, label: "nav.requests" },
  { href: "/employee/access", icon: ShieldCheck, label: "nav.access" },
];

function Frame({ me, children }: { me: Me; children: React.ReactNode }) {
  const { t } = useT();
  const path = usePathname();
  const online = useRealtime();
  const inbox = useArrivals();
  const { data } = useApi<EmployeeHome>("/employee/home");
  const inCharge = data?.access === "active";
  const questions = data?.requests?.filter((r) => r.status === "clarification").length ?? 0;

  return (
    <div className="flex min-h-dvh flex-col">
      <header
        className={cn(
          "sticky top-0 z-30 transition-colors duration-500",
          inCharge ? "on-navy bg-navy text-white" : "border-b border-line bg-white",
        )}
      >
        <div className="mx-auto flex h-14 max-w-[1080px] items-center justify-between gap-6 px-4 sm:px-6">
          <Link href="/employee">
            <Wordmark onNavy={inCharge} />
          </Link>
          {inCharge && (
            <nav aria-label={t("nav.label")} className="mr-auto hidden gap-1 md:flex">
              {ITEMS.map(({ href, label }) => {
                const on = path === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "flex h-9 items-center rounded-control px-3 text-sm font-semibold",
                      on ? "bg-white/15" : "text-white/75 hover:bg-white/8",
                    )}
                  >
                    {t(label)}
                  </Link>
                );
              })}
            </nav>
          )}
          <div className="flex items-center gap-1.5">
            <NotificationBell inbox={inbox} onNavy={inCharge} />
            <AccountButton me={me} onNavy={inCharge} />
          </div>
        </div>
      </header>
      {!online && (
        <p role="status" className="bg-warning-wash px-4 py-2 text-center text-[0.8125rem] font-semibold text-warning">
          {t("state.offline")}
        </p>
      )}
      <main id="main" className={cn("min-w-0 flex-1", inCharge && "pb-[76px] md:pb-0")}>
        {children}
      </main>
      {inCharge && (
        <nav
          aria-label={t("nav.label")}
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          {ITEMS.map(({ href, icon: Icon, label }) => {
            const on = path === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "flex h-[60px] flex-col items-center justify-center gap-1 text-2xs font-semibold",
                  on ? "text-navy" : "text-muted",
                )}
              >
                <span className="relative">
                  <Icon className={cn("size-[22px]", on && "text-cyan-ink")} strokeWidth={on ? 2.3 : 1.9} aria-hidden />
                  {href.endsWith("requests") && questions > 0 && (
                    <span className="absolute -right-1.5 -top-1 size-2.5 rounded-full bg-critical-mark ring-2 ring-white" />
                  )}
                </span>
                {t(label)}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}

export function EmployeeShell({ children }: { children: React.ReactNode }) {
  return <Session surface="employee">{(me) => <Frame me={me}>{children}</Frame>}</Session>;
}
