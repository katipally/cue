import { useEffect, useRef, useState } from "react"

const FLASH_MS = 1600

/** Copies text and reports `true` briefly. A blocked clipboard leaves it false. */
export function useCopy() {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      return
    }
    setCopied(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), FLASH_MS)
  }
  return [copied, copy] as const
}
