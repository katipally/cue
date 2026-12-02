export class Emitter<A extends unknown[]> {
  private cbs = new Set<(...a: A) => void>()

  on(cb: (...a: A) => void): () => void {
    this.cbs.add(cb)
    return () => this.cbs.delete(cb)
  }

  emit(...a: A): void {
    for (const cb of this.cbs) cb(...a)
  }

  clear(): void {
    this.cbs.clear()
  }
}

/** Turns per-file byte counts into one 0..1 value. Files may appear late, so it can dip when one does. */
export function byteProgress(cb?: (p: number) => void) {
  const files = new Map<string, [loaded: number, total: number]>()
  return (file: string, loaded: number, total: number | null | undefined) => {
    if (!cb || !total) return
    files.set(file, [loaded, total])
    let l = 0
    let t = 0
    for (const [fl, ft] of files.values()) {
      l += fl
      t += ft
    }
    cb(Math.min(1, l / t))
  }
}
