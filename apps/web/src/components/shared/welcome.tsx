"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, ChevronDown, Store } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import useSWR from "swr";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Failed, Skeleton } from "@/components/ui/feedback";
import { Field } from "@/components/ui/field";
import { api } from "@/lib/api";
import { initials } from "@/lib/format";
import { SurfaceProvider, useAction, useT } from "@/lib/surface";
import type { Surface } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LanguageSwitch } from "./language-switch";
import { Wordmark } from "./logo";
import { Toaster } from "./toaster";

interface Accounts {
  business: { id: string; name: string; location: string; industry: string };
  accounts: { user_id: string; name: string; role: Surface; title: string }[];
}

interface Opened {
  surface: Surface;
  home: string;
}

const credentials = z.object({
  email: z.email("welcome.emailBad"),
  password: z.string().min(1, "welcome.passBad"),
});
type Credentials = z.infer<typeof credentials>;

function EmailForm({ onOpen }: { onOpen: (opened: Opened) => void }) {
  const { t } = useT();
  const { busy, run } = useAction();
  const form = useForm<Credentials>({ resolver: zodResolver(credentials), defaultValues: { email: "", password: "" } });
  const { errors } = form.formState;
  return (
    <form
      noValidate
      className="space-y-4 pt-4"
      onSubmit={form.handleSubmit((values) =>
        run("login", async () => onOpen(await api<Opened>("owner", "/auth/login", { body: values }))).then(() => undefined),
      )}
    >
      <Field
        label={t("welcome.email")}
        type="email"
        autoComplete="username"
        error={errors.email && t("welcome.emailBad")}
        {...form.register("email")}
      />
      <Field
        label={t("welcome.pass")}
        type="password"
        autoComplete="current-password"
        error={errors.password && t("welcome.passBad")}
        {...form.register("password")}
      />
      <Button type="submit" size="lg" className="w-full" busy={busy === "login"}>
        {t("welcome.signIn")}
      </Button>
    </form>
  );
}

/**
 * Two arches, one walking away and one staying. The line between them is the shop's day: it keeps
 * going after the first arch leaves.
 */
function Arches() {
  return (
    <svg viewBox="0 0 530 260" className="w-full max-w-[520px]" fill="none" aria-hidden>
      <motion.path
        d="M40 236V120a72 72 0 0 1 144 0v116"
        stroke="#fff"
        strokeWidth="34"
        strokeLinecap="round"
        initial={{ pathLength: 0, opacity: 0 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 1, ease: [0.22, 0.8, 0.28, 1] }}
      />
      <motion.path
        d="M184 236V96a72 72 0 0 1 144 0v140"
        stroke="#00BAF2"
        strokeWidth="34"
        strokeLinecap="round"
        initial={{ pathLength: 0, opacity: 0 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 1, delay: 0.45, ease: [0.22, 0.8, 0.28, 1] }}
      />
      <motion.path
        d="M328 236H505"
        stroke="#00BAF2"
        strokeWidth="34"
        strokeLinecap="round"
        initial={{ pathLength: 0, opacity: 0 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.7, delay: 1.25, ease: [0.22, 0.8, 0.28, 1] }}
      />
    </svg>
  );
}

function WelcomeScreen() {
  const { t } = useT();
  const router = useRouter();
  const { data, error, mutate } = useSWR<Accounts>("accounts", () => api<Accounts>("owner", "/auth/accounts"));
  const { busy, run } = useAction();
  const [email, setEmail] = useState(false);

  const open = ({ home }: Opened) => router.push(home);
  const enter = (userId: string) =>
    run(userId, async () => open(await api<Opened>("owner", "/auth/demo", { body: { user_id: userId } })));
  const owner = data?.accounts.find((a) => a.role === "owner");

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="on-navy relative flex flex-col justify-between overflow-hidden bg-navy px-5 pb-8 pt-5 text-white sm:px-10 lg:px-14 lg:pb-14 lg:pt-10">
        <Wordmark onNavy />
        <div className="hidden py-10 lg:block">
          <Arches />
        </div>
        <div className="pt-12 lg:pt-0">
          <h1 className="max-w-[18em] text-[1.75rem] font-extrabold leading-[1.18] tracking-[-0.025em] sm:text-[2.125rem] lg:text-[2.5rem]">
            {t("welcome.headline")}
          </h1>
          <p className="mt-4 max-w-[54ch] text-[0.9375rem] leading-relaxed text-white/82 lg:text-base">{t("welcome.body")}</p>
          <p className="mt-5 text-lg font-bold text-cyan">{t("app.tagline")}</p>
        </div>
      </section>

      <section className="flex flex-col px-5 pb-6 pt-6 sm:px-10 lg:px-14 lg:pt-10">
        <div className="lg:self-end">
          <LanguageSwitch className="flex w-full lg:w-auto" />
        </div>
        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center py-8">
          {error && !data ? (
            <Failed onRetry={() => void mutate()} />
          ) : !data || !owner ? (
            <div className="space-y-4">
              <Skeleton className="h-16" />
              <Skeleton className="h-13" />
              <Skeleton className="h-40" />
            </div>
          ) : (
            <>
              <p className="text-sm font-semibold text-muted">{t("welcome.business")}</p>
              <div className="mt-2 flex items-center gap-3.5">
                <span className="grid size-11 shrink-0 place-items-center rounded-control bg-cyan-wash text-cyan-ink">
                  <Store className="size-[22px]" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[1.0625rem] font-bold">{data.business.name}</p>
                  <p className="truncate text-sm text-muted">{data.business.location}</p>
                </div>
              </div>

              <Button size="lg" className="mt-6 w-full" busy={busy === owner.user_id} disabled={busy !== null} onClick={() => void enter(owner.user_id)}>
                {t("welcome.demo")}
                <ArrowRight className="size-[18px]" aria-hidden />
              </Button>
              <p className="mt-2 text-center text-[0.8125rem] text-muted">{t("welcome.demoHint")}</p>

              <h2 className="mt-8 text-sm font-semibold text-muted">{t("welcome.others")}</h2>
              <ul className="panel hairlines mt-2 overflow-hidden">
                {data.accounts
                  .filter((a) => a.role === "employee")
                  .map((account) => (
                    <li key={account.user_id}>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void enter(account.user_id)}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-canvas disabled:opacity-60"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-hush text-xs font-bold text-body">
                          {initials(account.name)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold">{account.name}</span>
                          <span className="block text-[0.8125rem] text-muted">{account.title}</span>
                        </span>
                        <ArrowRight className="size-4 text-faint" aria-hidden />
                      </button>
                    </li>
                  ))}
              </ul>

              <button
                type="button"
                aria-expanded={email}
                onClick={() => setEmail(!email)}
                className="mt-5 flex items-center gap-1.5 self-start rounded-md text-sm font-semibold text-cyan-ink"
              >
                {t("welcome.password")}
                <ChevronDown className={cn("size-4 transition-transform", email && "rotate-180")} aria-hidden />
              </button>
              <AnimatePresence initial={false}>
                {email && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="-mx-1 overflow-hidden px-1"
                  >
                    <EmailForm onOpen={open} />
                  </motion.div>
                )}
              </AnimatePresence>
            </>
          )}
        </div>
        <p className="mb-3 hidden text-center lg:block">
          <Link href="/stage" className="rounded-md text-[0.8125rem] font-semibold text-cyan-ink hover:underline">
            {t("welcome.stage")}
          </Link>
        </p>
        <p className="mx-auto max-w-[46ch] text-center text-xs leading-relaxed text-muted">{t("welcome.disclaimer")}</p>
      </section>
    </div>
  );
}

export function Welcome() {
  return (
    <SurfaceProvider value="owner">
      <WelcomeScreen />
      <Toaster />
    </SurfaceProvider>
  );
}
