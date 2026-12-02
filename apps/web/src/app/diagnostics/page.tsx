import type { Metadata } from "next"
import { PageTitle } from "@/components/page-title"
import { DiagnosticsView } from "./diagnostics-view"

export const metadata: Metadata = { title: "Diagnostics" }

export default function DiagnosticsPage() {
  return (
    <>
      <PageTitle title="Diagnostics" description="Checks that this browser and this build can load and run the on-device speech models." />
      <DiagnosticsView />
    </>
  )
}
