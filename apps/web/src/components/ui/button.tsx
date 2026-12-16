import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

const button = cva(
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-control font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0",
  {
    variants: {
      look: {
        primary: "bg-navy text-white hover:bg-navy-lift",
        accent: "bg-cyan text-navy-deep hover:bg-[#33c8f5]",
        outline: "border border-line bg-white text-ink hover:border-faint hover:bg-canvas",
        quiet: "text-cyan-ink hover:bg-cyan-wash",
        danger: "border border-[#f3c5c0] bg-white text-critical hover:bg-critical-wash",
        glass: "border border-white/25 text-white hover:bg-white/10",
      },
      size: {
        sm: "h-9 px-3 text-[0.8125rem]",
        md: "h-11 px-4 text-sm",
        lg: "h-13 px-5 text-[0.9375rem]",
        icon: "size-10",
      },
    },
    defaultVariants: { look: "primary", size: "md" },
  },
);

interface Props extends React.ComponentProps<"button">, VariantProps<typeof button> {
  asChild?: boolean;
  busy?: boolean;
}

export function Button({ className, look, size, asChild, busy, children, disabled, ...props }: Props) {
  const classes = cn(button({ look, size }), className);
  if (asChild)
    return (
      <Slot className={classes} {...props}>
        {children}
      </Slot>
    );
  return (
    <button type="button" className={classes} disabled={disabled || busy} aria-busy={busy || undefined} {...props}>
      {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}
