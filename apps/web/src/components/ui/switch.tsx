"use client";

import * as Radix from "@radix-ui/react-switch";
import { cn } from "@/lib/utils";

export function Switch({ className, ...props }: React.ComponentProps<typeof Radix.Root>) {
  return (
    <Radix.Root
      className={cn(
        "relative h-7 w-12 shrink-0 rounded-full bg-[#cfd6e1] transition-colors duration-200 data-[state=checked]:bg-navy disabled:cursor-not-allowed disabled:opacity-55",
        className,
      )}
      {...props}
    >
      <Radix.Thumb className="block size-[22px] translate-x-[3px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_27_77/0.35)] transition-transform duration-200 ease-out-soft data-[state=checked]:translate-x-[23px]" />
    </Radix.Root>
  );
}
