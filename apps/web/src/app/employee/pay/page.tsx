import { Suspense } from "react";
import { PayScreen } from "@/components/employee/pay";

export default function Page() {
  return (
    <Suspense>
      <PayScreen />
    </Suspense>
  );
}
