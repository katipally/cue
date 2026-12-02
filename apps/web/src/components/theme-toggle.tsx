"use client"

import { Button } from "@cue/ui"
import { Monitor, Moon, Sun } from "lucide-react"
import { useTheme } from "next-themes"
import { useEffect, useState } from "react"

const NEXT = { system: "light", light: "dark", dark: "system" } as const
const ICON = { system: Monitor, light: Sun, dark: Moon } as const

export function ThemeToggle() {
  const { theme = "system", setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const current = mounted && theme in NEXT ? (theme as keyof typeof NEXT) : "system"
  const Icon = ICON[current]
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`Theme: ${current}. Switch to ${NEXT[current]}.`}
      onClick={() => setTheme(NEXT[current])}
    >
      <Icon />
    </Button>
  )
}
