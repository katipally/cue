"use client"

import {
  Button,
  cn,
  Sheet,
  SheetPanel,
  SheetPopup,
  SheetTitle,
  SheetTrigger,
} from "@cue/ui"
import { Menu, Plus } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"
import { useServices } from "@/lib/services"
import { ThemeToggle } from "./theme-toggle"
import { Wordmark } from "./wordmark"

const NAV = [
  { href: "/", label: "Bots" },
  { href: "/history", label: "History" },
  { href: "/settings", label: "Settings" },
] as const

const isCurrent = (pathname: string, href: string) => (href === "/" ? pathname === "/" || pathname.startsWith("/bots") : pathname.startsWith(href))

/** Scripted stand-ins sound and read like the real thing at a glance, so say when they are in use. */
function DevBadge() {
  const { mocks } = useServices()
  if (!mocks?.length) return null
  return (
    <span role="status" aria-label={`Dev mode: mock ${mocks.join(", ")}`} className="rounded-full border border-border bg-muted px-fluid-3 py-0.5 text-xs font-medium text-muted-foreground">
      Dev mode<span className="hidden @xl:inline">: mock {mocks.join(", ")}</span>
    </span>
  )
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="@container sticky top-0 z-10 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl items-center gap-fluid-6 px-fluid-6 py-fluid-1">
          <Wordmark />
          <nav aria-label="Main" className="hidden items-center gap-fluid-1 @2xl:flex">
            {NAV.map((item) => {
              const current = isCurrent(pathname, item.href)
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "relative inline-flex min-h-11 items-center rounded-md px-fluid-3 text-sm font-medium text-muted-foreground outline-none transition-colors duration-fast hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                    "after:absolute after:inset-x-fluid-3 after:bottom-1.5 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-foreground after:transition-transform after:duration-base after:ease-out",
                    current && "text-foreground after:scale-x-100",
                  )}
                >
                  {item.label}
                </Link>
              )
            })}
          </nav>
          <div className="ml-auto flex items-center gap-fluid-2">
            <DevBadge />
            <Button size="sm" render={<Link href="/" />}>
              <Plus />
              New call
            </Button>
            <ThemeToggle />
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger render={<Button variant="ghost" size="icon" aria-label="Open menu" className="@2xl:hidden" />}>
                <Menu />
              </SheetTrigger>
              <SheetPopup side="right">
                <SheetPanel>
                  <SheetTitle className="mb-fluid-4">Menu</SheetTitle>
                  <nav aria-label="Main" className="flex flex-col gap-fluid-1">
                    {NAV.map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMenuOpen(false)}
                        aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
                        className={cn(
                          "flex min-h-11 items-center rounded-md px-fluid-3 font-medium text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                          isCurrent(pathname, item.href) && "bg-muted text-foreground",
                        )}
                      >
                        {item.label}
                      </Link>
                    ))}
                  </nav>
                </SheetPanel>
              </SheetPopup>
            </Sheet>
          </div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
    </div>
  )
}
