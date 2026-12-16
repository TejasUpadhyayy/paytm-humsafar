"use client";

import { useLayoutEffect, useRef } from "react";
import { animate, useReducedMotion } from "motion/react";
import { inr } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Props {
  paise: number;
  compact?: boolean;
  sign?: boolean;
  className?: string;
}

/** A rupee figure that rolls to its new value when the data changes. It never rolls on first paint. */
export function Money({ paise, compact, sign, className }: Props) {
  const node = useRef<HTMLSpanElement>(null);
  const shown = useRef(paise);
  const still = useReducedMotion();
  const text = inr(paise, { compact, sign });

  useLayoutEffect(() => {
    const element = node.current;
    if (!element || shown.current === paise) return;
    if (still) {
      shown.current = paise;
      element.textContent = text;
      return;
    }
    element.textContent = inr(shown.current, { compact, sign });
    const controls = animate(shown.current, paise, {
      duration: 0.7,
      ease: [0.22, 0.8, 0.28, 1],
      onUpdate: (value) => {
        shown.current = value;
        element.textContent = inr(Math.round(value / 100) * 100, { compact, sign });
      },
      onComplete: () => {
        shown.current = paise;
        element.textContent = text;
      },
    });
    return () => controls.stop();
  }, [paise, text, compact, sign, still]);

  return (
    <span className={cn("tabular", className)}>
      <span ref={node} aria-hidden suppressHydrationWarning>
        {text}
      </span>
      <span className="sr-only">{text}</span>
    </span>
  );
}
