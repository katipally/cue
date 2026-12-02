import type { Metadata } from "next"
import { Suspense } from "react"
import { LiveView } from "./live-view"

export const metadata: Metadata = { title: "Live call" }

export default function LivePage() {
  return (
    <Suspense>
      <LiveView />
    </Suspense>
  )
}
