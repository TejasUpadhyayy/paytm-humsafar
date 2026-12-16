import { Suspense } from "react";
import { Conversation } from "@/components/away/conversation";

export default function Page() {
  return (
    <Suspense>
      <Conversation />
    </Suspense>
  );
}
