"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"

/** Setup now lives on the home screen. Old links land there. */
export default function SetupRedirect() {
  const router = useRouter()
  useEffect(() => router.replace("/"), [router])
  return null
}
