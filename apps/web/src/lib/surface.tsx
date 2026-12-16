"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import useSWR, { type SWRConfiguration } from "swr";
import { api, ApiError } from "./api";
import { hasKey, translate, type Key, type Language, type Translate, type Values } from "./i18n";
import { useClock, usePreferences, useToasts } from "./store";
import type { Me, Surface } from "./types";

const SurfaceContext = createContext<Surface>("owner");
export const SurfaceProvider = SurfaceContext.Provider;
export const useSurface = () => useContext(SurfaceContext);

/** Data for the signed-in person. Realtime hints refresh every key of the same surface. */
export function useApi<T>(path: string | null, options?: SWRConfiguration<T, ApiError>) {
  const surface = useSurface();
  return useSWR<T, ApiError>(path ? [surface, path] : null, ([s, p]: [Surface, string]) => api<T>(s, p), options);
}

export function useSend() {
  const surface = useSurface();
  return useCallback(
    <T,>(path: string, body?: unknown, method: "POST" | "PATCH" = "POST") =>
      api<T>(surface, path, { body: body ?? {}, method }),
    [surface],
  );
}

export const useMe = () => useApi<Me>("/auth/me", { revalidateOnFocus: false });

const LanguageContext = createContext<Language | null>(null);

/** Shows children in another person's language, e.g. the preview of the employee's screen. */
export const LanguageOverride = LanguageContext.Provider;

export function useLanguage(): Language {
  const override = useContext(LanguageContext);
  const chosen = usePreferences((s) => s.language);
  return override ?? chosen;
}

export function useT(): { t: Translate; lang: Language } {
  const lang = useLanguage();
  return useMemo(() => ({ lang, t: (key: Key, values?: Values) => translate(lang, key, values) }), [lang]);
}

export function useErrorText() {
  const { t } = useT();
  return useCallback(
    (error: unknown) => {
      const key = error instanceof ApiError ? `error.${error.code}` : "error.unknown";
      return t(hasKey(key) ? key : "error.unknown");
    },
    [t],
  );
}

/** Runs an action, reports a failure as a toast, and says whether it worked. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const explain = useErrorText();
  const push = useToasts((s) => s.push);
  const run = useCallback(
    async (name: string, work: () => Promise<unknown>) => {
      setBusy(name);
      try {
        await work();
        return true;
      } catch (error) {
        push({ text: explain(error), tone: "critical" });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [explain, push],
  );
  return { busy, run };
}

/** Business time, ticking. */
export function useNow(every = 30_000) {
  const offset = useClock((s) => s.offset);
  const [device, setDevice] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setDevice(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return device + offset;
}
