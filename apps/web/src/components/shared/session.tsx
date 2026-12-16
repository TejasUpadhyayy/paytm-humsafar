"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Failed } from "@/components/ui/feedback";
import { usePreferences } from "@/lib/store";
import { SurfaceProvider, useMe } from "@/lib/surface";
import type { Me, Surface } from "@/lib/types";
import { Mark } from "./logo";
import { Toaster } from "./toaster";

function Gate({ children }: { children: (me: Me) => React.ReactNode }) {
  const { data: me, error, mutate } = useMe();
  const router = useRouter();
  const setLanguage = usePreferences((s) => s.setLanguage);
  const signedOut = error?.status === 401 || error?.status === 403;

  useEffect(() => {
    if (signedOut) router.replace("/");
  }, [signedOut, router]);

  useEffect(() => {
    if (me) setLanguage(me.user.language);
  }, [me, setLanguage]);

  if (error && !signedOut && !me)
    return (
      <div className="grid min-h-dvh place-items-center">
        <Failed onRetry={() => void mutate()} />
      </div>
    );
  if (!me || signedOut)
    return (
      <div className="grid min-h-dvh place-items-center" role="status" aria-label="Loading">
        <Mark className="h-8 w-11 animate-[skeleton_1.4s_ease-in-out_infinite]" />
      </div>
    );
  return <>{children(me)}</>;
}

/** Signed-in area for one kind of account. Each kind has its own cookie, so both can be open. */
export function Session({ surface, children }: { surface: Surface; children: (me: Me) => React.ReactNode }) {
  return (
    <SurfaceProvider value={surface}>
      <Gate>{children}</Gate>
      <Toaster />
    </SurfaceProvider>
  );
}
