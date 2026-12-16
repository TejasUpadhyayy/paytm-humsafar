"use client";

import { useId } from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

interface Props<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: React.ReactNode; title?: string }[];
  onChange: (value: T) => void;
  className?: string;
  tone?: "light" | "navy";
}

/** A radio group drawn as one control. */
export function Segmented<T extends string>({ label, value, options, onChange, className, tone = "light" }: Props<T>) {
  const id = useId();
  const navy = tone === "navy";
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("inline-flex rounded-control p-[3px]", navy ? "bg-white/10" : "bg-hush", className)}
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <label
            key={option.value}
            title={option.title}
            className={cn(
              "relative flex h-8 flex-1 cursor-pointer items-center justify-center whitespace-nowrap px-3 text-[0.8125rem] font-semibold transition-colors",
              "has-focus-visible:rounded-[8px] has-focus-visible:outline-2 has-focus-visible:outline-cyan-ink",
              on ? (navy ? "text-navy" : "text-ink") : navy ? "text-white/75 hover:text-white" : "text-muted hover:text-ink",
            )}
          >
            <input
              type="radio"
              name={id}
              className="sr-only"
              checked={on}
              onChange={() => onChange(option.value)}
            />
            {on && (
              <motion.span
                layoutId={id}
                className="absolute inset-0 rounded-[8px] bg-white shadow-[0_1px_2px_rgb(16_24_40/0.12)]"
                transition={{ type: "spring", bounce: 0, duration: 0.3 }}
              />
            )}
            <span className="relative">{option.label}</span>
          </label>
        );
      })}
    </div>
  );
}
