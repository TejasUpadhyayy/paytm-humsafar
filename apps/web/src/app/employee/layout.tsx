import type { Metadata } from "next";
import { EmployeeShell } from "@/components/employee/shell";

export const metadata: Metadata = { title: "Shop" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <EmployeeShell>{children}</EmployeeShell>;
}
