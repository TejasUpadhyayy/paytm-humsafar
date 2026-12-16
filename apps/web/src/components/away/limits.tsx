"use client";

import { AnimatePresence, motion } from "motion/react";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { Slider } from "@/components/ui/slider";
import { inr, rupeeAmount } from "@/lib/format";
import { hasKey } from "@/lib/i18n";
import { useT } from "@/lib/surface";
import type { LimitKey, Recommendation } from "@/lib/types";
import { cn } from "@/lib/utils";

export const LIMIT_KEYS: LimitKey[] = ["per_payment", "daily", "total", "reserve"];

/** A slider needs a ceiling: three times what is sensible, rounded to a clean number. */
function ceiling(base: number) {
  const step = base > 5_000_000 ? 1_000_000 : 500_000;
  return Math.max(step, Math.ceil((base * 3) / step) * step);
}

interface RowProps {
  name: LimitKey;
  value: number;
  base: number;
  why?: Recommendation;
  open: boolean;
  onToggle: () => void;
  onCommit: (value: number) => void;
}

function LimitRow({ name, value, base, why, open, onToggle, onCommit }: RowProps) {
  const { t } = useT();
  const id = useId();
  const [draft, setDraft] = useState<number | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const shown = draft ?? value;
  const label = t(`plan.${name}`);
  const max = Math.max(ceiling(base), value);
  const reason = why && hasKey(why.reason_key) ? t(why.reason_key, why.params) : null;
  const commit = (next: number) => {
    setDraft(null);
    setTyped(null);
    if (next !== value) onCommit(next);
  };

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-canvas sm:px-5"
      >
        <span className="min-w-0 flex-1 text-[0.9375rem] font-medium">{label}</span>
        <span className="tabular text-lg font-bold tracking-[-0.01em]">{inr(shown)}</span>
        <ChevronDown className={cn("size-4 shrink-0 text-faint transition-transform duration-200", open && "rotate-180")} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={id}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 0.8, 0.28, 1] }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-4 sm:px-5">
              {reason && <p className="text-sm text-body">{reason}</p>}
              <div className="mt-3 flex items-center gap-4">
                <Slider
                  label={label}
                  value={shown}
                  min={0}
                  max={max}
                  step={50_000}
                  mark={why?.value}
                  valueText={inr(shown)}
                  onChange={setDraft}
                  onCommit={(v) => commit(name === "reserve" ? v : Math.max(50_000, v))}
                />
                <label className="relative w-[118px] shrink-0">
                  <span className="sr-only">{label}</span>
                  <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-muted">₹</span>
                  <input
                    inputMode="numeric"
                    value={typed ?? inr(shown).replace(/[^\d,]/g, "")}
                    onChange={(e) => setTyped(e.target.value)}
                    onBlur={() => {
                      if (typed === null) return;
                      const parsed = rupeeAmount.safeParse(typed);
                      commit(parsed.success ? parsed.data : value);
                    }}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                    className="tabular h-10 w-full rounded-control border border-line pl-7 pr-2 text-right text-sm font-semibold focus:border-cyan-ink"
                  />
                </label>
              </div>
              {why && why.value !== value && (
                <button
                  type="button"
                  onClick={() => commit(why.value)}
                  className="mt-2 rounded-md text-[0.8125rem] font-semibold text-cyan-ink hover:underline"
                >
                  {t("plan.useSuggested", { amount: why.value })}
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface Props {
  limits: Record<LimitKey, number>;
  recommended?: Record<LimitKey, Recommendation>;
  onCommit: (key: LimitKey, value: number) => void;
}

export function LimitsEditor({ limits, recommended, onCommit }: Props) {
  const [open, setOpen] = useState<LimitKey | null>(null);
  // Fixed on first render, so the slider's scale does not shift while it is being dragged.
  const [start] = useState(limits);
  return (
    <div className="hairlines">
      {LIMIT_KEYS.map((key) => (
        <LimitRow
          key={key}
          name={key}
          value={limits[key]}
          base={recommended?.[key].value ?? start[key]}
          why={recommended?.[key]}
          open={open === key}
          onToggle={() => setOpen(open === key ? null : key)}
          onCommit={(value) => onCommit(key, value)}
        />
      ))}
    </div>
  );
}
