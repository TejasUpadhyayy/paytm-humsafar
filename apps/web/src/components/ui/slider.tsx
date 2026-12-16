"use client";

import * as Radix from "@radix-ui/react-slider";

interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Recommended value, shown as a tick on the track. */
  mark?: number;
  valueText?: string;
  onChange: (value: number) => void;
  onCommit: (value: number) => void;
}

export function Slider({ label, value, min, max, step, mark, valueText, onChange, onCommit }: Props) {
  const at = mark === undefined ? null : ((mark - min) / (max - min)) * 100;
  return (
    <Radix.Root
      className="relative flex h-7 w-full touch-none select-none items-center"
      value={[value]}
      min={min}
      max={max}
      step={step}
      onValueChange={([v]) => v !== undefined && onChange(v)}
      onValueCommit={([v]) => v !== undefined && onCommit(v)}
    >
      <Radix.Track className="relative h-1.5 grow rounded-full bg-line">
        <Radix.Range className="absolute h-full rounded-full bg-navy" />
        {at !== null && at >= 0 && at <= 100 && (
          <span
            className="absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan"
            style={{ left: `${at}%` }}
          />
        )}
      </Radix.Track>
      <Radix.Thumb
        aria-label={label}
        aria-valuetext={valueText}
        className="block size-6 cursor-grab rounded-full border-[6px] border-navy bg-white shadow-[0_1px_4px_rgb(0_27_77/0.3)] active:cursor-grabbing"
      />
    </Radix.Root>
  );
}
