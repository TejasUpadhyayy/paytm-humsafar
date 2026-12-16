"use client";

import type { Tone } from "@/components/ui/feedback";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/surface";
import type { PaymentRequest } from "@/lib/types";
import { cn } from "@/lib/utils";

export const REQUEST_TONE: Record<PaymentRequest["status"], Tone> = {
  pending: "warning",
  clarification: "info",
  completed: "success",
  rejected: "critical",
};

/** Questions and answers about one payment. */
export function Thread({ request, mine }: { request: PaymentRequest; mine: "owner" | "employee" }) {
  const { lang } = useT();
  if (!request.thread.length) return null;
  return (
    <ul className="space-y-2">
      {request.thread.map((message, i) => {
        const own = message.from === mine;
        return (
          <li key={i} className={cn("flex", own && "justify-end")}>
            <div className={cn("max-w-[85%] rounded-[12px] px-3.5 py-2 text-sm", own ? "rounded-br-[4px] bg-navy text-white" : "rounded-bl-[4px] bg-hush")}>
              <p>{message.text}</p>
              <p className={cn("mt-0.5 text-2xs", own ? "text-white/70" : "text-muted")}>{formatDate(message.at, "time", lang)}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
