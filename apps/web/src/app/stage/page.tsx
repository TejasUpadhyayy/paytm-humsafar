import type { Metadata } from "next";
import { Stage } from "@/components/stage/stage";

export const metadata: Metadata = { title: "Presenter" };

export default function Page() {
  return <Stage />;
}
