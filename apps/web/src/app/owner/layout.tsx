import type { Metadata } from "next";
import { OwnerShell } from "@/components/owner/shell";

export const metadata: Metadata = { title: "Owner" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <OwnerShell>{children}</OwnerShell>;
}
