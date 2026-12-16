"use client";

import { Bell } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Empty } from "@/components/ui/feedback";
import { Sheet } from "@/components/ui/sheet";
import { formatDate } from "@/lib/format";
import { hasKey, type Translate } from "@/lib/i18n";
import { useToasts, type Toast } from "@/lib/store";
import { useApi, useSend, useT } from "@/lib/surface";
import type { Notification } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Inbox {
  unread: number;
  items: Notification[];
}

export function notificationText(t: Translate, item: Notification) {
  if (item.code === "attempt_blocked") return t("audit.attempt_blocked", item.params);
  const key = `note.${item.code}`;
  return hasKey(key) ? t(key, item.params) : item.code;
}

const TONE: Record<string, Toast["tone"]> = {
  payment_made: "success",
  request_approved: "success",
  welcome_back: "success",
  approval_needed: "warning",
  request_question: "warning",
  question_answered: "info",
  request_rejected: "critical",
  attempt_blocked: "critical",
  scheduled_failed: "critical",
  access_paused: "warning",
};

/** Shows a toast for each notification that arrives while the app is open. */
export function useArrivals() {
  const { data } = useApi<Inbox>("/notifications");
  const { t } = useT();
  const push = useToasts((s) => s.push);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!data) return;
    const known = seen.current;
    seen.current = new Set(data.items.map((i) => i.id));
    if (!known) return;
    const fresh = data.items.filter((i) => !known.has(i.id) && !i.read);
    // Skipping ahead in time can create dozens at once. The newest two are enough.
    for (const item of fresh.slice(0, 2).reverse())
      push({ text: notificationText(t, item), tone: TONE[item.code] ?? "info", href: item.link ?? undefined });
  }, [data, push, t]);
  return data;
}

export function NotificationBell({ inbox, onNavy }: { inbox?: Inbox; onNavy?: boolean }) {
  const { t, lang } = useT();
  const [open, setOpen] = useState(false);
  const send = useSend();
  const router = useRouter();
  const unread = inbox?.unread ?? 0;

  const change = (next: boolean) => {
    setOpen(next);
    if (!next && unread) void send("/notifications/read").catch(() => undefined);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("notif.open", { count: unread })}
        className={cn("relative grid size-10 place-items-center rounded-full", onNavy ? "text-white hover:bg-white/10" : "text-ink hover:bg-hush")}
      >
        <Bell className="size-5" aria-hidden />
        {unread > 0 && (
          <span className="tabular absolute right-0.5 top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-critical-mark px-1 text-2xs font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      <Sheet open={open} onOpenChange={change} title={t("notif.title")}>
        {!inbox?.items.length ? (
          <Empty title={t("notif.empty")} body={t("notif.emptyBody")} className="px-0" />
        ) : (
          <ul className="hairlines -mx-5 sm:-mx-6">
            {inbox.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    change(false);
                    if (item.link) router.push(item.link);
                  }}
                  className="flex w-full items-start gap-3 px-5 py-3.5 text-left hover:bg-canvas sm:px-6"
                >
                  <span className={cn("mt-2 size-2 shrink-0 rounded-full", item.read ? "bg-transparent" : "bg-cyan")} aria-hidden />
                  <span className="min-w-0">
                    <span className={cn("block text-sm leading-snug", item.read ? "text-body" : "font-semibold")}>
                      {notificationText(t, item)}
                    </span>
                    <span className="mt-0.5 block text-[0.8125rem] text-muted">
                      {formatDate(item.at, "weekday", lang)}, {formatDate(item.at, "time", lang)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    </>
  );
}
