import { useCallback, useEffect, useRef, useState } from "react"

/** Where the overlay is shown. `panel` is the in-page fallback when no second window can open. */
export type PopOut = { kind: "window"; win: Window } | { kind: "panel" } | null

type Active = { kind: "window"; win: Window; release: () => void } | { kind: "panel" } | null

const SIZE = { width: 360, height: 520 }
const ROOT_ATTRS = ["class", "lang", "data-theme", "data-motion"]

const isStylesheet = (node: Node): node is HTMLStyleElement | HTMLLinkElement =>
  node instanceof HTMLStyleElement || (node instanceof HTMLLinkElement && node.rel === "stylesheet")

/** Copies the opener's styles and root attributes into `to` and keeps following later changes. Returns the stop function. */
function mirrorPage(from: Document, to: Document) {
  // Relative URLs inside inline CSS need the opener's base. Cloning the nodes, not their rules, keeps each linked sheet's own URL, so next/font files resolve.
  to.head.append(Object.assign(to.createElement("base"), { href: from.baseURI }))
  for (const node of from.head.querySelectorAll("style, link[rel=stylesheet]")) to.head.append(node.cloneNode(true))
  to.body.className = from.body.className

  const syncRoot = () => {
    for (const attr of ROOT_ATTRS) {
      const value = from.documentElement.getAttribute(attr)
      if (value === null) to.documentElement.removeAttribute(attr)
      else to.documentElement.setAttribute(attr, value)
    }
  }
  syncRoot()
  const root = new MutationObserver(syncRoot)
  root.observe(from.documentElement, { attributes: true, attributeFilter: ROOT_ATTRS })
  const head = new MutationObserver((records) => {
    for (const node of records.flatMap((r) => [...r.addedNodes])) if (isStylesheet(node)) to.head.append(node.cloneNode(true))
  })
  head.observe(from.head, { childList: true })
  return () => {
    root.disconnect()
    head.disconnect()
  }
}

async function openWindow(): Promise<Window | null> {
  if ("documentPictureInPicture" in window) {
    try {
      return await window.documentPictureInPicture.requestWindow(SIZE)
    } catch {}
  }
  return window.open("", "cue-overlay", `popup,width=${SIZE.width},height=${SIZE.height}`)
}

/** Document Picture-in-Picture first, then a small popup, then an in-page panel. */
export function usePopOut(title: string) {
  const [popOut, setPopOut] = useState<PopOut>(null)
  const active = useRef<Active>(null)
  const opening = useRef(false)
  const unmounted = useRef(false)

  const close = useCallback(() => {
    const a = active.current
    active.current = null
    if (a?.kind === "window") {
      a.release()
      if (!a.win.closed) a.win.close()
    }
    setPopOut(null)
  }, [])

  const open = useCallback(async () => {
    const a = active.current
    if (a?.kind === "window") {
      if (!a.win.closed) return a.win.focus()
      close()
    } else if (a || opening.current) return
    opening.current = true
    const win = await openWindow().finally(() => {
      opening.current = false
    })
    if (unmounted.current) return win?.close()
    if (!win) {
      active.current = { kind: "panel" }
      return setPopOut({ kind: "panel" })
    }
    const stop = mirrorPage(document, win.document)
    win.document.title = title
    const onHide = () => {
      if (active.current?.kind === "window" && active.current.win === win) close()
    }
    win.addEventListener("pagehide", onHide)
    active.current = { kind: "window", win, release() {
        stop()
        win.removeEventListener("pagehide", onHide)
      },
    }
    setPopOut({ kind: "window", win })
  }, [title, close])

  useEffect(() => {
    unmounted.current = false
    return () => {
      unmounted.current = true
      close()
    }
  }, [close])

  return { popOut, open, close }
}
