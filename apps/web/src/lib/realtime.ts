"use client";

import { useEffect, useState } from "react";
import { useSWRConfig } from "swr";
import { useMe, useSurface } from "./surface";

/**
 * Events are hints, not data: they say "something changed" and the screen refetches through the
 * API, so permissions are checked again on every update.
 */
export function useRealtime() {
  const surface = useSurface();
  const { data: me } = useMe();
  const { mutate } = useSWRConfig();
  const [online, setOnline] = useState(true);
  const realtime = me?.realtime;
  const kind = realtime?.kind;
  const url = realtime?.kind === "supabase" ? realtime.url : null;
  const key = realtime?.kind === "supabase" ? realtime.key : null;
  const token = realtime?.kind === "supabase" ? realtime.token : null;
  const business = me?.business.id;

  useEffect(() => {
    if (!kind) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void mutate((k) => Array.isArray(k) && k[0] === surface && k[1] !== "/auth/me");
      }, 90);
    };

    if (kind === "sse") {
      const source = new EventSource(`/api/events?surface=${surface}`);
      let dropped = false;
      source.onopen = () => {
        setOnline(true);
        if (dropped) refresh();
        dropped = false;
      };
      source.onerror = () => {
        dropped = true;
        setOnline(false);
      };
      source.onmessage = (event: MessageEvent<string>) => {
        const { type } = JSON.parse(event.data) as { type: string };
        if (type !== "ready" && type !== "ping") refresh();
      };
      return () => {
        clearTimeout(timer);
        source.close();
      };
    }

    if (!url || !key || !token) return;
    let stop = () => {};
    let cancelled = false;
    void import("@supabase/supabase-js").then(({ createClient }) => {
      if (cancelled) return;
      const client = createClient(url, key, { auth: { persistSession: false } });
      void client.realtime.setAuth(token);
      const channel = client
        .channel(`humsafar:${surface}`)
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "realtime_events", filter: `business_id=eq.${business}` },
          refresh,
        )
        .subscribe((status) => setOnline(status === "SUBSCRIBED"));
      stop = () => void client.removeChannel(channel);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      stop();
    };
  }, [surface, kind, url, key, token, business, mutate]);

  return online;
}
