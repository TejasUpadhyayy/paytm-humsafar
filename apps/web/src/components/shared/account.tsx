"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSWRConfig } from "swr";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { initials } from "@/lib/format";
import { useSend, useT } from "@/lib/surface";
import type { Me } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LanguageSwitch } from "./language-switch";

export function useSignOut() {
  const send = useSend();
  const router = useRouter();
  const { mutate } = useSWRConfig();
  return async () => {
    await send("/auth/logout").catch(() => undefined);
    router.replace("/");
    // Nothing from this account may stay in memory for the next person.
    await mutate(() => true, undefined, { revalidate: false });
  };
}

export function AccountButton({ me, onNavy, children }: { me: Me; onNavy?: boolean; children?: React.ReactNode }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const signOut = useSignOut();
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("nav.account")}
        className={cn(
          "grid size-9 place-items-center rounded-full text-xs font-bold",
          onNavy ? "bg-white/15 text-white hover:bg-white/25" : "bg-navy text-white hover:bg-navy-lift",
        )}
      >
        {initials(me.user.name)}
      </button>
      <Sheet open={open} onOpenChange={setOpen} title={me.user.name} description={me.business.name}>
        <p className="mb-2 text-sm font-semibold text-body">{t("lang.label")}</p>
        <LanguageSwitch signedIn className="flex w-full" />
        {children && <div className="mt-5" onClick={() => setOpen(false)}>{children}</div>}
        <Button look="outline" className="mt-5 w-full" onClick={signOut}>
          <LogOut className="size-4" aria-hidden />
          {t("nav.signOut")}
        </Button>
        <p className="mt-5 text-xs text-muted">
          {t("app.prototype")}. {t("app.synthetic")}
        </p>
      </Sheet>
    </>
  );
}
