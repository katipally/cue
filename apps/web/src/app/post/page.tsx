import type { Metadata } from "next"
import { Suspense } from "react"
import { PostContent } from "./post-content"

export const metadata: Metadata = { title: "Call review" }

export default function PostPage() {
  return (
    <Suspense>
      <PostContent />
    </Suspense>
  )
}
