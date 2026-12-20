"use client";

import { ChevronDown, Languages } from "lucide-react";
import { useId } from "react";
import { useSWRConfig } from "swr";
import { api } from "@/lib/api";
import { LANGUAGES, type Language } from "@/lib/i18n";
import { usePreferences } from "@/lib/store";
import { useSurface, useT } from "@/lib/surface";
import { cn } from "@/lib/utils";

/**
 * Nine languages do not fit a row of buttons on a phone, so this is the phone's own picker.
 * Signed-in choices are stored with the account, so they follow the person to another device.
 */
export function LanguageSwitch({ signedIn, tone, className }: { signedIn?: boolean; tone?: "light" | "navy"; className?: string }) {
  const { t, lang } = useT();
  const surface = useSurface();
  const { mutate } = useSWRConfig();
  const setLanguage = usePreferences((s) => s.setLanguage);
  const id = useId();
  const navy = tone === "navy";

  const choose = async (language: Language) => {
    setLanguage(language);
    if (!signedIn) return;
    await api(surface, "/auth/language", { body: { language } }).catch(() => undefined);
    await mutate([surface, "/auth/me"]);
  };

  return (
    <div className={cn("relative inline-flex items-center", className)}>
      <label htmlFor={id} className="sr-only">
        {t("lang.label")}
      </label>
      <Languages className={cn("pointer-events-none absolute left-3 size-4", navy ? "text-white/75" : "text-muted")} aria-hidden />
      <select
        id={id}
        value={lang}
        onChange={(event) => void choose(event.target.value as Language)}
        className={cn(
          "h-9 w-full min-w-[9.5rem] cursor-pointer appearance-none rounded-control pl-9 pr-9 text-[0.8125rem] font-semibold outline-none",
          "focus-visible:outline-2 focus-visible:outline-cyan-ink",
          navy ? "bg-white/10 text-white [&_option]:text-ink" : "bg-hush text-ink",
        )}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code} lang={l.html}>
            {l.label}
          </option>
        ))}
      </select>
      <ChevronDown className={cn("pointer-events-none absolute right-3 size-4", navy ? "text-white/75" : "text-muted")} aria-hidden />
    </div>
  );
}
