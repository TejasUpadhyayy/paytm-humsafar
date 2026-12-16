"use client";

import { AnimatePresence, motion } from "motion/react";
import { CirclePause, CirclePlay, House, OctagonX, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AccessEditor } from "@/components/away/access-editor";
import { LimitsEditor } from "@/components/away/limits";
import { Page, PageTitle } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { Empty, Failed, Skeleton } from "@/components/ui/feedback";
import { Panel } from "@/components/ui/panel";
import { Sheet } from "@/components/ui/sheet";
import { useToasts } from "@/lib/store";
import { useAction, useApi, useSend, useT } from "@/lib/surface";
import type { Delegation, LimitKey, OwnerHome, SupplierRef } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Team {
  suppliers: SupplierRef[];
  grantable: string[];
  never: string[];
}

interface Draft {
  limits?: Partial<Record<LimitKey, number>>;
  permissions?: Record<string, boolean>;
  supplier_ids?: string[];
}

type Control = "pause" | "resume" | "return" | "revoke";

function ControlRow({ icon: Icon, title, body, onClick, busy, danger }: { icon: LucideIcon; title: string; body: string; onClick: () => void; busy: boolean; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={busy} className="flex w-full items-start gap-3.5 px-4 py-3.5 text-left hover:bg-canvas disabled:opacity-50 sm:px-5">
      <Icon className={cn("mt-0.5 size-5 shrink-0", danger ? "text-critical" : "text-cyan-ink")} aria-hidden />
      <span>
        <span className={cn("block text-[0.9375rem] font-semibold", danger && "text-critical")}>{title}</span>
        <span className="mt-0.5 block text-[0.8125rem] text-muted">{body}</span>
      </span>
    </button>
  );
}

function Controls({ delegation }: { delegation: Delegation }) {
  const { t } = useT();
  const router = useRouter();
  const send = useSend();
  const push = useToasts((s) => s.push);
  const { busy, run } = useAction();
  const [sure, setSure] = useState(false);
  const name = delegation.delegate.name;
  const scheduled = delegation.status === "scheduled";

  const act = async (control: Control) => {
    let report = false;
    const ok = await run(control, async () => {
      report = (await send<{ has_report: boolean }>(`/owner/delegations/${delegation.id}/${control}`)).has_report;
    });
    if (!ok) return;
    setSure(false);
    if (control === "pause") push({ text: t("watch.paused", { name }), tone: "info" });
    else if (control === "resume") push({ text: t("access.resumed", { name }), tone: "success" });
    else if (report) router.push(`/owner/report/${delegation.id}`);
    else {
      push({ text: t("access.cancelled"), tone: "info" });
      router.push("/owner");
    }
  };

  return (
    <Panel title={t("access.control")}>
      <div className="hairlines mt-1">
        {delegation.status === "active" && (
          <ControlRow icon={CirclePause} title={t("access.pause")} body={t("access.pauseBody")} busy={busy !== null} onClick={() => void act("pause")} />
        )}
        {delegation.status === "paused" && (
          <ControlRow icon={CirclePlay} title={t("access.resume")} body={t("access.resumeBody", { name })} busy={busy !== null} onClick={() => void act("resume")} />
        )}
        {scheduled ? (
          <ControlRow icon={OctagonX} danger title={t("access.cancel")} body={t("access.cancelBody")} busy={busy !== null} onClick={() => void act("revoke")} />
        ) : (
          <>
            <ControlRow icon={House} title={t("access.return")} body={t("access.returnBody")} busy={busy !== null} onClick={() => void act("return")} />
            <ControlRow icon={OctagonX} danger title={t("access.revoke")} body={t("access.revokeBody")} busy={busy !== null} onClick={() => setSure(true)} />
          </>
        )}
      </div>
      <Sheet
        open={sure}
        onOpenChange={setSure}
        title={t("access.confirmTitle", { name })}
        footer={
          <div className="flex gap-2">
            <Button look="outline" size="lg" className="flex-1" onClick={() => setSure(false)}>
              {t("do.cancel")}
            </Button>
            <Button look="danger" size="lg" className="flex-1" busy={busy === "revoke"} onClick={() => void act("revoke")}>
              {t("access.confirm")}
            </Button>
          </div>
        }
      >
        <p className="text-[0.9375rem] text-body">{t("access.revokeBody")}</p>
      </Sheet>
    </Panel>
  );
}

function Manage({ delegation, team }: { delegation: Delegation; team: Team }) {
  const { t } = useT();
  const send = useSend();
  const push = useToasts((s) => s.push);
  const { busy, run } = useAction();
  const [draft, setDraft] = useState<Draft>({});
  const name = delegation.delegate.name;
  const dirty = Object.keys(draft).length > 0;

  const save = async () => {
    if (!(await run("save", () => send(`/owner/delegations/${delegation.id}`, draft, "PATCH")))) return;
    setDraft({});
    push({ text: t("access.saved"), tone: "success" });
  };

  return (
    <Page>
      <PageTitle title={t("access.title", { name })} body={t("access.body", { name })} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="space-y-5 lg:order-2">
          <Controls delegation={delegation} />
        </div>
        <div className="space-y-5">
          <Panel title={t("access.limits")}>
            <LimitsEditor
              limits={{ ...delegation.limits, ...draft.limits }}
              onCommit={(key, value) => setDraft((d) => ({ ...d, limits: { ...d.limits, [key]: value } }))}
            />
            <p className="tabular border-t border-line px-4 py-3 text-[0.8125rem] text-muted sm:px-5">
              {t("access.used", { spent: delegation.allowance.spent_total_paise, total: delegation.limits.total })}
            </p>
          </Panel>
          <AccessEditor
            name={name}
            permissions={{ ...delegation.permissions, ...draft.permissions }}
            grantable={team.grantable}
            suppliers={team.suppliers}
            supplierIds={draft.supplier_ids ?? delegation.supplier_ids}
            never={team.never}
            onPermission={(key, on) => setDraft((d) => ({ ...d, permissions: { ...d.permissions, [key]: on } }))}
            onSuppliers={(supplier_ids) => setDraft((d) => ({ ...d, supplier_ids }))}
          />
        </div>
      </div>
      <AnimatePresence>
        {dirty && (
          <motion.div
            initial={{ y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="sticky bottom-[76px] z-20 mt-5 flex items-center gap-3 rounded-panel border border-line bg-white p-3 shadow-float lg:bottom-5"
          >
            <span className="min-w-0 flex-1 pl-2 text-sm font-semibold">{t("access.unsaved")}</span>
            <Button look="quiet" onClick={() => setDraft({})}>
              {t("access.discard")}
            </Button>
            <Button busy={busy === "save"} onClick={() => void save()}>
              {t("access.save")}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </Page>
  );
}

export function DelegationScreen() {
  const { t } = useT();
  const home = useApi<OwnerHome>("/owner/home?days=30");
  const team = useApi<Team>("/owner/team");
  if ((home.error && !home.data) || (team.error && !team.data))
    return (
      <Failed
        onRetry={() => {
          void home.mutate();
          void team.mutate();
        }}
      />
    );
  if (!home.data || !team.data)
    return (
      <Page>
        <Skeleton className="h-8 w-56" />
        <Skeleton className="mt-6 h-96" />
      </Page>
    );
  const { delegation } = home.data;
  if (!delegation)
    return (
      <Page className="max-w-[760px]">
        <PageTitle title={t("nav.away")} />
        <div className="panel">
          <Empty title={t("access.none")} body={t("access.noneBody")}>
            <Button asChild>
              <Link href="/owner/away">{t("home.awayDo")}</Link>
            </Button>
          </Empty>
        </div>
      </Page>
    );
  return <Manage key={delegation.id} delegation={delegation} team={team.data} />;
}
