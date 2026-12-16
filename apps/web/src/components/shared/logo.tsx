import { cn } from "@/lib/utils";

/** Two arches side by side: the owner, and the one who walks with them. */
export function Mark({ className, onNavy }: { className?: string; onNavy?: boolean }) {
  return (
    <svg viewBox="0 0 28 20" className={cn("h-5 w-7", className)} fill="none" aria-hidden>
      <path d="M2.5 17.5V10a5.5 5.5 0 0 1 11 0v7.5" stroke={onNavy ? "#fff" : "#002970"} strokeWidth="4" strokeLinecap="round" />
      <path d="M14.5 17.5V8a5.5 5.5 0 0 1 11 0v9.5" stroke="#00BAF2" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export function Wordmark({ onNavy, className }: { onNavy?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <Mark onNavy={onNavy} />
      <span className={cn("font-['Manrope_Variable'] text-[1.0625rem] font-extrabold tracking-[-0.02em]", onNavy ? "text-white" : "text-navy")} lang="en">
        Pay<span className="text-cyan">tm</span> Humsafar
      </span>
    </span>
  );
}
