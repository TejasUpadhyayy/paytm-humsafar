"use client";

import { MotionConfig } from "motion/react";
import { useEffect } from "react";
import { SWRConfig } from "swr";
import { ApiError } from "@/lib/api";
import { LANGUAGES } from "@/lib/i18n";
import { usePreferences } from "@/lib/store";

export function Providers({ children }: { children: React.ReactNode }) {
  const language = usePreferences((s) => s.language);

  useEffect(() => {
    document.documentElement.lang = LANGUAGES.find((l) => l.code === language)?.html ?? "en";
  }, [language]);

  useEffect(() => {
    if (window.self !== window.top) document.documentElement.dataset.framed = "";
  }, []);

  return (
    <SWRConfig
      value={{
        keepPreviousData: true,
        dedupingInterval: 400,
        shouldRetryOnError: (error: unknown) => !(error instanceof ApiError) || error.status === 0 || error.status >= 500,
        errorRetryInterval: 3000,
      }}
    >
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </SWRConfig>
  );
}
