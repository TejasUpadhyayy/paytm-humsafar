"use client";

import { useSWRConfig } from "swr";
import { Segmented } from "@/components/ui/segmented";
import { api } from "@/lib/api";
import { LANGUAGES, type Language } from "@/lib/i18n";
import { usePreferences } from "@/lib/store";
import { useSurface, useT } from "@/lib/surface";

/** Signed-in choices are stored with the account, so they follow the person to another device. */
export function LanguageSwitch({ signedIn, tone, className }: { signedIn?: boolean; tone?: "light" | "navy"; className?: string }) {
  const { t, lang } = useT();
  const surface = useSurface();
  const { mutate } = useSWRConfig();
  const setLanguage = usePreferences((s) => s.setLanguage);

  const choose = async (language: Language) => {
    setLanguage(language);
    if (!signedIn) return;
    await api(surface, "/auth/language", { body: { language } }).catch(() => undefined);
    await mutate([surface, "/auth/me"]);
  };

  return (
    <Segmented
      label={t("lang.label")}
      value={lang}
      tone={tone}
      className={className}
      options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
      onChange={choose}
    />
  );
}
