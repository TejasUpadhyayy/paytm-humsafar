"use client";

import { RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const WIDTH = 390;
const HEIGHT = 844;

interface Props {
  who: string;
  role: string;
  src: string;
  aside?: React.ReactNode;
}

/** The real app in a phone-sized frame, scaled to fit the stage. */
export function Phone({ who, role, src, aside }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const watcher = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setScale(Math.min(1, width / (WIDTH + 16), height / (HEIGHT + 16)));
    });
    watcher.observe(node);
    return () => watcher.disconnect();
  }, []);

  return (
    <section className="flex min-h-0 min-w-0 flex-col" aria-label={`${who}, ${role}`}>
      <div className="mb-2.5 flex h-9 items-center justify-between gap-3 px-1">
        <p className="truncate text-sm">
          <span className="font-bold">{who}</span> <span className="text-muted">{role}</span>
        </p>
        <span className="flex items-center gap-1">
          {aside}
          <button
            type="button"
            onClick={() => setVersion((v) => v + 1)}
            aria-label={`Reload ${who}'s phone`}
            title="Reload"
            className="grid size-9 place-items-center rounded-control text-muted hover:bg-hush"
          >
            <RotateCw className="size-4" aria-hidden />
          </button>
        </span>
      </div>
      <div ref={box} className="relative min-h-0 flex-1">
        {scale > 0 && (
          <div
            className="absolute left-1/2 top-0 origin-top overflow-hidden rounded-[38px] border-8 border-[#0b1220] bg-white shadow-float"
            style={{ width: WIDTH + 16, height: HEIGHT + 16, transform: `translateX(-50%) scale(${scale})` }}
          >
            <iframe key={version} src={src} title={`${who}'s phone`} width={WIDTH} height={HEIGHT} allow="microphone" className="block border-0" />
          </div>
        )}
      </div>
    </section>
  );
}
