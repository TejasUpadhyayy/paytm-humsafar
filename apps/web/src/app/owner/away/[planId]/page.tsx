import { PlanFlow } from "@/components/away/plan-flow";

export default async function Page({ params }: { params: Promise<{ planId: string }> }) {
  return <PlanFlow planId={(await params).planId} />;
}
