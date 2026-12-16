"use client";

import { Check, Lock } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { Switch } from "@/components/ui/switch";
import type { Key } from "@/lib/i18n";
import { useT } from "@/lib/surface";
import type { SupplierRef } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Props {
  name: string;
  permissions: Record<string, boolean>;
  grantable: string[];
  suppliers: SupplierRef[];
  supplierIds: string[];
  never: string[];
  onPermission: (key: string, on: boolean) => void;
  onSuppliers: (ids: string[]) => void;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What the delegate may do, whom they may pay, and what no setting can ever unlock. */
export function AccessEditor({ name, permissions, grantable, suppliers, supplierIds, never, onPermission, onSuppliers }: Props) {
  const { t } = useT();
  return (
    <div className="space-y-5">
      <Panel title={t("perms.title", { name })}>
        <ul className="hairlines mt-1">
          {grantable.map((key) => {
            const fixed = key === "view_tasks";
            return (
              <li key={key}>
                <label className={cn("flex min-h-14 items-center justify-between gap-4 px-4 py-2.5 sm:px-5", !fixed && "cursor-pointer hover:bg-canvas")}>
                  <span>
                    <span className="block text-[0.9375rem] font-medium">{t(`perm.${key}` as Key)}</span>
                    {fixed && <span className="block text-[0.8125rem] text-muted">{t("perms.always")}</span>}
                  </span>
                  <Switch checked={permissions[key] ?? false} disabled={fixed} onCheckedChange={(on) => onPermission(key, on)} />
                </label>
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel
        title={t("perms.suppliers", { name })}
        aside={
          <span className="tabular text-sm font-semibold text-muted">
            {supplierIds.length}/{suppliers.length}
          </span>
        }
      >
        {supplierIds.length === 0 && <p className="px-4 text-sm font-medium text-warning sm:px-5">{t("perms.suppliersNone")}</p>}
        <ul className="grid gap-x-4 px-2 pb-2 pt-1 sm:grid-cols-2 sm:px-3">
          {suppliers.map((supplier) => {
            const on = supplierIds.includes(supplier.id);
            return (
              <li key={supplier.id}>
                <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-control px-2 py-1.5 hover:bg-canvas">
                  <input
                    type="checkbox"
                    className="peer sr-only"
                    checked={on}
                    onChange={() => onSuppliers(on ? supplierIds.filter((id) => id !== supplier.id) : [...supplierIds, supplier.id])}
                  />
                  <span
                    aria-hidden
                    className={cn(
                      "grid size-[22px] shrink-0 place-items-center rounded-[6px] border-2 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-cyan-ink",
                      on ? "border-navy bg-navy text-white" : "border-[#c5cedb]",
                    )}
                  >
                    {on && <Check className="size-3.5" strokeWidth={3.5} />}
                  </span>
                  <span className="min-w-0">
                    <span className={cn("block truncate text-sm font-medium", !on && "text-muted")}>{supplier.name}</span>
                    <span className="block text-xs text-muted">{supplier.category}</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel title={t("perms.never", { name })}>
        <ul className="space-y-2.5 px-4 pb-2 pt-1 sm:px-5">
          {never.map((key) => (
            <li key={key} className="flex items-center gap-3 text-sm">
              <Lock className="size-4 shrink-0 text-faint" aria-hidden />
              {capital(t(`perm.${key}` as Key))}
            </li>
          ))}
        </ul>
        <p className="px-4 pb-4 pt-1 text-[0.8125rem] text-muted sm:px-5">{t("perms.neverNote")}</p>
      </Panel>
    </div>
  );
}
