"use client";

import { useT } from "@/lib/surface";
import type { Engine } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Says plainly whether a model or the built-in rules wrote the text above. */
export function EngineNote({ engine, className }: { engine: Engine; className?: string }) {
  const { t } = useT();
  const key =
    engine.mode === "live" ? "engine.live" : engine.reason === "no_api_key" ? "engine.fallback" : "engine.failed";
  return <p className={cn("text-xs text-muted", className)}>{t(key, { model: engine.model })}</p>;
}
