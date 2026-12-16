"use client";

import Link from "next/link";
import { Wordmark } from "@/components/shared/logo";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/surface";

export default function NotFound() {
  const { t } = useT();
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 px-6 text-center">
      <Wordmark />
      <h1 className="mt-8 text-2xl font-extrabold tracking-[-0.02em]">{t("lost.title")}</h1>
      <p className="max-w-[40ch] text-muted">{t("lost.body")}</p>
      <Button asChild className="mt-4">
        <Link href="/">{t("lost.do")}</Link>
      </Button>
    </main>
  );
}
