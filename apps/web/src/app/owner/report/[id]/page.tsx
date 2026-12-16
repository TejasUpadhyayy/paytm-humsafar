import { ReportScreen } from "@/components/owner/report";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ReportScreen id={(await params).id} />;
}
