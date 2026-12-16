"use client";

import { motion } from "motion/react";
import { LoaderCircle, Mic, Square } from "lucide-react";
import { useEffect, useRef, type RefObject } from "react";
import { useT } from "@/lib/surface";
import { cn } from "@/lib/utils";
import type { VoiceState } from "./voice";

const BARS = 25;

/** The wave is the microphone's real level. With no signal the bars rest as a line of dots. */
function Wave({ analyser, active, flip }: { analyser: RefObject<AnalyserNode | null>; active: boolean; flip?: boolean }) {
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bars = node.current?.children;
    if (!bars || !active) return;
    let frame = 0;
    const data = new Uint8Array(128);
    const draw = (time: number) => {
      const source = analyser.current;
      if (source) source.getByteFrequencyData(data);
      for (let i = 0; i < bars.length; i++) {
        const near = flip ? i : bars.length - 1 - i;
        // Without access to the level, a slow ripple still shows that listening is on.
        const level = source ? (data[3 + near * 2] ?? 0) / 255 : 0.12 + 0.1 * Math.sin(time / 260 - near / 2);
        const taper = 1 - near / (bars.length + 4);
        (bars[i] as HTMLElement).style.transform = `scaleY(${0.07 + level * taper * 0.93})`;
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      for (const bar of bars) (bar as HTMLElement).style.transform = "";
    };
  }, [active, analyser, flip]);
  return (
    <div ref={node} className="flex h-14 min-w-0 flex-1 items-center justify-between gap-[3px] overflow-hidden" aria-hidden>
      {Array.from({ length: BARS }, (_, i) => (
        <span
          key={i}
          className={cn("h-full w-[3px] shrink-0 rounded-full transition-colors duration-300", active ? "bg-cyan" : "bg-white/22")}
          style={{ transform: "scaleY(0.07)" }}
        />
      ))}
    </div>
  );
}

interface Props {
  state: VoiceState;
  analyser: RefObject<AnalyserNode | null>;
  onStart: () => void;
  onStop: () => void;
}

export function VoiceButton({ state, analyser, onStart, onStop }: Props) {
  const { t } = useT();
  const on = state === "listening";
  const label = t(on ? "away.listening" : state === "writing" ? "away.writing" : "away.speak");
  const Icon = state === "writing" ? LoaderCircle : on ? Square : Mic;
  return (
    <div className="flex flex-col items-center">
      <div className="flex w-full max-w-[520px] items-center gap-4">
        <Wave analyser={analyser} active={on} />
        <motion.button
          type="button"
          onClick={on ? onStop : onStart}
          disabled={state === "writing"}
          aria-pressed={on}
          aria-label={label}
          whileTap={{ scale: 0.94 }}
          className={cn(
            "relative grid size-20 shrink-0 place-items-center rounded-full transition-colors duration-300",
            on ? "bg-white text-navy" : "bg-cyan text-navy-deep hover:bg-[#33c8f5]",
          )}
        >
          {on && <span className="absolute inset-0 animate-[ring_1.8s_ease-out_infinite] rounded-full bg-cyan" aria-hidden />}
          <span className={cn("absolute inset-0 rounded-full", on ? "bg-white" : "bg-transparent")} aria-hidden />
          <Icon
            className={cn("relative", on ? "size-7 fill-current" : "size-8", state === "writing" && "animate-spin")}
            strokeWidth={2}
            aria-hidden
          />
        </motion.button>
        <Wave analyser={analyser} active={on} flip />
      </div>
      <p className="mt-3 text-sm font-semibold text-white/85" aria-live="polite">
        {label}
      </p>
    </div>
  );
}
