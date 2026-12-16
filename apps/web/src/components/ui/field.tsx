import { useId } from "react";
import { cn } from "@/lib/utils";

const box =
  "w-full rounded-control border border-line bg-white px-3.5 text-[0.9375rem] text-ink placeholder:text-faint transition-colors hover:border-faint focus:border-cyan-ink focus:outline-2 focus:outline-cyan/35 focus:outline-offset-0 aria-invalid:border-critical-mark";

interface Base {
  label: string;
  error?: string;
  hint?: React.ReactNode;
  prefix?: string;
}

export function Field({ label, error, hint, prefix, className, ...props }: Base & React.ComponentProps<"input">) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-body">
        {label}
      </label>
      <div className="relative">
        {prefix && (
          <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center font-semibold text-muted">
            {prefix}
          </span>
        )}
        <input
          id={id}
          className={cn(box, "h-12", prefix && "pl-8 tabular")}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${id}-note` : undefined}
          {...props}
        />
      </div>
      {(error || hint) && (
        <p id={`${id}-note`} className={cn("mt-1.5 text-[0.8125rem]", error ? "text-critical" : "text-muted")}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function TextField({ label, error, hint, className, ...props }: Base & React.ComponentProps<"textarea">) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-body">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        className={cn(box, "resize-none py-3 leading-relaxed")}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-note` : undefined}
        {...props}
      />
      {(error || hint) && (
        <p id={`${id}-note`} className={cn("mt-1.5 text-[0.8125rem]", error ? "text-critical" : "text-muted")}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
