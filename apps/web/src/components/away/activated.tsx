"use client";

import gsap from "gsap";
import Link from "next/link";
import { useLayoutEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/surface";
import type { Delegation } from "@/lib/types";

/**
 * The handover itself. The owner's arch is already standing. Its light crosses to the second arch,
 * which draws itself and keeps the colour, while the first one rests.
 */
export function Activated({ delegation }: { delegation: Delegation }) {
  const { t } = useT();
  const root = useRef<HTMLDivElement>(null);
  const { delegate, ends_at: end, starts_at: start, destination, status } = delegation;

  useLayoutEffect(() => {
    const context = gsap.context(() => {
      const first = root.current?.querySelector<SVGPathElement>("[data-first]");
      const second = root.current?.querySelector<SVGPathElement>("[data-second]");
      const light = root.current?.querySelector<SVGCircleElement>("[data-light]");
      if (!first || !second || !light) return;
      const a = first.getTotalLength();
      const b = second.getTotalLength();
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      gsap.set(second, { strokeDasharray: b, strokeDashoffset: b });
      const travel = (path: SVGPathElement, length: number, at: number) => {
        const point = path.getPointAtLength(length * at);
        light.setAttribute("cx", String(point.x));
        light.setAttribute("cy", String(point.y));
      };
      travel(first, a, 0);
      const one = { at: 0 };
      const two = { at: 0 };
      const timeline = gsap
        .timeline()
        .fromTo(root.current, { clipPath: "circle(0% at 50% 62%)" }, { clipPath: "circle(140% at 50% 62%)", duration: 0.75, ease: "power3.inOut" })
        .to(light, { opacity: 1, duration: 0.2 }, 0.55)
        .to(one, { at: 1, duration: 0.85, ease: "power2.inOut", onUpdate: () => travel(first, a, one.at) }, 0.6)
        .to(first, { stroke: "#ffffff", opacity: 0.28, duration: 0.7 }, 1.15)
        .to(two, { at: 1, duration: 1, ease: "power2.inOut", onUpdate: () => travel(second, b, two.at) }, 1.4)
        .to(second, { strokeDashoffset: 0, duration: 1, ease: "power2.inOut" }, 1.4)
        .to(light, { opacity: 0, duration: 0.25 }, 2.3)
        .from("[data-line]", { opacity: 0, y: 18, duration: 0.6, stagger: 0.12, ease: "power3.out" }, 1.9);
      if (calm) timeline.progress(1);
    }, root);
    return () => context.revert();
  }, []);

  return (
    <div ref={root} data-immersive className="on-navy fixed inset-0 z-40 flex flex-col items-center justify-center overflow-y-auto bg-navy px-6 text-center text-white" role="status">
      <svg viewBox="0 0 230 150" className="w-[220px] lg:w-[290px]" fill="none" aria-hidden>
        <path data-first d="M22 132V74a46 46 0 0 1 92 0v58" stroke="#fff" strokeWidth="19" strokeLinecap="round" />
        <path data-second d="M114 132V62a46 46 0 0 1 92 0v70" stroke="#00BAF2" strokeWidth="19" strokeLinecap="round" />
        <circle data-light r="5" fill="#002970" opacity="0" />
      </svg>
      <h1 data-line className="mt-9 max-w-[16em] text-[1.875rem] font-extrabold leading-[1.15] tracking-[-0.03em] lg:text-[2.75rem]">
        {t("done.title")}
      </h1>
      <p data-line className="mt-3 max-w-[30em] text-[1.0625rem] text-white/88 lg:text-xl">
        {status === "scheduled" ? t("done.starts", { name: delegate.name, start }) : t("done.body", { name: delegate.name, end })}
      </p>
      <p data-line className="mt-2 text-[1.0625rem] font-bold text-cyan lg:text-xl">
        {destination ? t("done.trip", { place: destination }) : t("done.rest")}
      </p>
      <div data-line className="mt-9">
        <Button asChild look="accent" size="lg" className="min-w-[200px]">
          <Link href="/owner">{t("done.watch")}</Link>
        </Button>
      </div>
    </div>
  );
}
