import { cn } from "@/lib/utils";

interface Props {
  title?: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  id?: string;
}

export function Panel({ title, aside, children, className, id }: Props) {
  return (
    <section id={id} className={cn("panel overflow-clip", className)} aria-label={typeof title === "string" ? title : undefined}>
      {title && (
        <div className="flex min-h-13 items-center justify-between gap-3 px-4 pt-3 sm:px-5">
          <h2 className="text-[0.9375rem] font-bold">{title}</h2>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

/** One line of a list: what it is on the left, how much on the right. */
export function Row({
  title,
  sub,
  value,
  note,
  className,
}: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  value?: React.ReactNode;
  note?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-4 px-4 py-3 sm:px-5", className)}>
      <div className="min-w-0">
        <p className="truncate text-[0.9375rem] font-semibold">{title}</p>
        {sub && <p className="mt-0.5 text-[0.8125rem] text-muted">{sub}</p>}
      </div>
      {(value || note) && (
        <div className="shrink-0 text-right">
          {value && <p className="tabular text-[0.9375rem] font-semibold">{value}</p>}
          {note && <div className="mt-0.5 text-[0.8125rem] text-muted">{note}</div>}
        </div>
      )}
    </div>
  );
}
