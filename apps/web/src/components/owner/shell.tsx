"use client";

import { Activity, BookOpenText, Brain, CalendarClock, CheckCheck, House, LogOut, Luggage, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AccountButton, useSignOut } from "@/components/shared/account";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { Mark, Wordmark } from "@/components/shared/logo";
import { NotificationBell, useArrivals } from "@/components/shared/notifications";
import { Session } from "@/components/shared/session";
import type { Key } from "@/lib/i18n";
import { useRealtime } from "@/lib/realtime";
import { useApi, useT } from "@/lib/surface";
import type { Me, OwnerHome } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Item {
  href: string;
  icon: LucideIcon;
  label: Key;
  short?: Key;
}

const HOME: Item = { href: "/owner", icon: House, label: "nav.home" };
const LEDGER: Item = { href: "/owner/ledger", icon: BookOpenText, label: "nav.ledger" };
const AWAY: Item = { href: "/owner/away", icon: Luggage, label: "nav.away", short: "nav.awayShort" };
const SIMULATE: Item = { href: "/owner/simulate", icon: CalendarClock, label: "nav.simulate" };
const MEMORY: Item = { href: "/owner/memory", icon: Brain, label: "nav.memoryFull", short: "nav.memory" };
const REQUESTS: Item = { href: "/owner/requests", icon: CheckCheck, label: "nav.requests" };
const ACTIVITY: Item = { href: "/owner/activity", icon: Activity, label: "nav.activity" };

const isCurrent = (path: string, href: string) => (href === "/owner" ? path === href : path.startsWith(href));

/** While a handover exists, Away Mode means managing it, not starting another. */
const awayItem = (running: boolean): Item => (running ? { ...AWAY, href: "/owner/delegation" } : AWAY);

function Rail({ me, away, running, pending }: { me: Me; away: boolean; running: boolean; pending: number }) {
  const { t } = useT();
  const path = usePathname();
  const signOut = useSignOut();
  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-dvh w-[244px] shrink-0 flex-col border-r px-3 pb-4 pt-5 transition-colors duration-500 lg:flex",
        away ? "on-navy border-navy bg-navy text-white" : "border-line bg-white",
      )}
    >
      <Link href="/owner" className="px-3">
        <Wordmark onNavy={away} />
      </Link>
      <nav aria-label={t("nav.label")} className="mt-7 flex flex-col gap-0.5">
        {[HOME, REQUESTS, LEDGER, MEMORY, SIMULATE, awayItem(running), ACTIVITY].map(({ href, icon: Icon, label }) => {
          const on = isCurrent(path, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex h-11 items-center gap-3 rounded-control px-3 text-sm font-semibold transition-colors",
                away
                  ? on
                    ? "bg-white/14 text-white"
                    : "text-white/75 hover:bg-white/8 hover:text-white"
                  : on
                    ? "bg-cyan-wash text-navy"
                    : "text-body hover:bg-canvas",
              )}
            >
              <Icon className={cn("size-[19px]", on && (away ? "text-cyan" : "text-cyan-ink"))} aria-hidden />
              <span className="flex-1">{t(label)}</span>
              {href === REQUESTS.href && pending > 0 && (
                <span className="tabular grid h-5 min-w-5 place-items-center rounded-full bg-critical-mark px-1.5 text-xs font-bold text-white">
                  {pending}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto space-y-4 px-1">
        <LanguageSwitch signedIn tone={away ? "navy" : "light"} className="flex w-full [&_label]:px-1.5 [&_label]:text-xs" />
        <div className="flex items-center gap-2 px-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{me.user.name}</p>
            <p className={cn("truncate text-xs", away ? "text-white/70" : "text-muted")}>{me.business.name}</p>
          </div>
          <button
            type="button"
            onClick={signOut}
            aria-label={t("nav.signOut")}
            title={t("nav.signOut")}
            className={cn("grid size-9 place-items-center rounded-control", away ? "text-white/75 hover:bg-white/10" : "text-muted hover:bg-hush")}
          >
            <LogOut className="size-[18px]" aria-hidden />
          </button>
        </div>
        <p className={cn("px-2 text-xs leading-relaxed", away ? "text-white/65" : "text-muted")}>
          {t("app.prototype")}. {t("app.synthetic")}
        </p>
      </div>
    </aside>
  );
}

function BottomNav({ pending, running }: { pending: number; running: boolean }) {
  const { t } = useT();
  const path = usePathname();
  return (
    <nav
      aria-label={t("nav.label")}
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {[HOME, LEDGER, awayItem(running), MEMORY, REQUESTS].map(({ href, icon: Icon, label, short }) => {
        const on = isCurrent(path, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={on ? "page" : undefined}
            className={cn("relative flex h-[60px] flex-col items-center justify-center gap-1 text-2xs font-semibold", on ? "text-navy" : "text-muted")}
          >
            <span className="relative">
              <Icon className={cn("size-[22px]", on && "text-cyan-ink")} strokeWidth={on ? 2.3 : 1.9} aria-hidden />
              {href === REQUESTS.href && pending > 0 && (
                <span className="tabular absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-critical-mark px-1 text-[10px] font-bold text-white">
                  {pending}
                </span>
              )}
            </span>
            {t(short ?? label)}
          </Link>
        );
      })}
    </nav>
  );
}

function Frame({ me, children }: { me: Me; children: React.ReactNode }) {
  const { t } = useT();
  const path = usePathname();
  const online = useRealtime();
  const inbox = useArrivals();
  const { data: home } = useApi<OwnerHome>("/owner/home?days=30");
  const away = home?.delegation?.status === "active" || home?.delegation?.status === "paused";
  const running = Boolean(home?.delegation);
  const pending = home?.requests.filter((r) => r.status === "pending").length ?? 0;
  // The Away Mode flow takes the whole screen.
  const immersive = path.startsWith("/owner/away");

  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-white focus:px-4 focus:py-2">
        {t("app.skip")}
      </a>
      {!immersive && <Rail me={me} away={away} running={running} pending={pending} />}
      <div className="flex min-w-0 flex-1 flex-col">
        {!immersive && (
          <header
            className={cn(
              "sticky top-0 z-30 flex h-14 items-center justify-between px-4 transition-colors duration-500 lg:absolute lg:right-6 lg:top-7 lg:h-auto lg:bg-transparent lg:px-0",
              away ? "on-navy bg-navy lg:bg-transparent" : "border-b border-line bg-white/95 lg:border-0",
            )}
          >
            <Link href="/owner" className="lg:hidden">
              <Wordmark onNavy={away} className="max-[350px]:hidden" />
              <Mark onNavy={away} className="min-[351px]:hidden" />
            </Link>
            <div className="flex items-center gap-1.5">
              <span className="lg:hidden">
                <NotificationBell inbox={inbox} onNavy={away} />
              </span>
              <span className="hidden lg:block">
                <NotificationBell inbox={inbox} />
              </span>
              <span className="lg:hidden">
                <AccountButton me={me} onNavy={away}>
                  <div className="panel hairlines text-sm font-semibold">
                    {[SIMULATE, ACTIVITY].map(({ href, icon: Icon, label }) => (
                      <Link key={href} href={href} className="flex h-12 items-center gap-3 px-4">
                        <Icon className="size-[18px] text-muted" aria-hidden />
                        {t(label)}
                      </Link>
                    ))}
                  </div>
                </AccountButton>
              </span>
            </div>
          </header>
        )}
        {!online && (
          <p role="status" className="bg-warning-wash px-4 py-2 text-center text-[0.8125rem] font-semibold text-warning">
            {t("state.offline")}
          </p>
        )}
        <main id="main" className={cn("min-w-0 flex-1", !immersive && "pb-[76px] lg:pb-0")}>
          {children}
        </main>
      </div>
      {!immersive && <BottomNav pending={pending} running={running} />}
    </div>
  );
}

export function OwnerShell({ children }: { children: React.ReactNode }) {
  return <Session surface="owner">{(me) => <Frame me={me}>{children}</Frame>}</Session>;
}
