"use client"

import { ToastProvider, TooltipProvider } from "@cue/ui"
import { ThemeProvider } from "next-themes"
import { useMemo, useSyncExternalStore } from "react"
import { createDevServices } from "@/lib/dev-services"
import { FIXTURE_CALLS } from "@/lib/dev-fixtures"
import { createRealServices } from "@/lib/real-services"
import { ServicesProvider } from "@/lib/services"
import { AppearanceSync } from "./appearance-sync"

// Keyless runs (e2e, previews) opt into in-memory services with NEXT_PUBLIC_CUE_DEV_SERVICES=1 or ?dev=1.
// Production builds ignore both unless built with NEXT_PUBLIC_CUE_ALLOW_DEV=1, so a shared link cannot swap in fake services.
const devAllowed = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_CUE_ALLOW_DEV === "1"
const envDevServices = devAllowed && process.env.NEXT_PUBLIC_CUE_DEV_SERVICES === "1"
const wantsDevServices = () => envDevServices || (devAllowed && new URLSearchParams(location.search).get("dev") === "1")
const subscribeNever = () => () => {}

const makeServices = (dev: boolean) =>
  dev ? createDevServices(process.env.NEXT_PUBLIC_CUE_SEED ? { calls: FIXTURE_CALLS } : {}) : createRealServices()

export function Providers({ children }: { children: React.ReactNode }) {
  // The server cannot see ?dev=1, so hydration renders the env-only choice and the query switches it after.
  const dev = useSyncExternalStore(subscribeNever, wantsDevServices, () => envDevServices)
  const services = useMemo(() => makeServices(dev), [dev])
  return (
    <ThemeProvider attribute="data-theme" defaultTheme="system" enableSystem disableTransitionOnChange>
      <ServicesProvider services={services}>
        <AppearanceSync />
        <TooltipProvider>
          <ToastProvider key={String(dev)}>{children}</ToastProvider>
        </TooltipProvider>
      </ServicesProvider>
    </ThemeProvider>
  )
}
