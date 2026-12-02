/**
 * Incremental scanner for one top-level JSON object. Exposes each top-level field in `fields`
 * as soon as its value is complete. O(total chars) across all pushes.
 */
export class PartialJson {
  fields: Record<string, unknown> = {}
  done = false
  private buf = ''
  private i = 0
  private depth = 0
  private inStr = false
  private esc = false
  private key: string | null = null
  private keyStart = -1
  private valStart = -1

  push(chunk: string): void {
    this.buf += chunk
    for (; this.i < this.buf.length && !this.done; this.i++) this.step(this.buf[this.i]!, this.i)
  }

  private step(c: string, i: number): void {
    if (this.inStr) {
      if (this.esc) this.esc = false
      else if (c === '\\') this.esc = true
      else if (c === '"') {
        this.inStr = false
        if (this.depth !== 1) return
        if (this.key === null) this.key = JSON.parse(this.buf.slice(this.keyStart, i + 1))
        else if (this.buf[this.valStart] === '"') this.commit(i + 1)
      }
      return
    }
    if (this.depth === 0) {
      if (c === '{') this.depth = 1
      return
    }
    const atValue = this.depth === 1 && this.key !== null
    switch (c) {
      case '"':
        this.inStr = true
        if (this.depth === 1) this[this.key === null ? 'keyStart' : 'valStart'] = i
        return
      case '{':
      case '[':
        if (atValue && this.valStart < 0) this.valStart = i
        this.depth++
        return
      case '}':
      case ']':
        if (this.depth === 1) {
          this.commitScalar(i)
          this.done = true
        } else if (--this.depth === 1 && this.key !== null) this.commit(i + 1)
        return
      case ',':
        if (this.depth === 1) {
          this.commitScalar(i)
          this.key = null
          this.valStart = -1
        }
        return
      case ':':
      case ' ':
      case '\n':
      case '\r':
      case '\t':
        return
      default:
        if (atValue && this.valStart < 0) this.valStart = i
    }
  }

  private commitScalar(end: number): void {
    if (this.key !== null && this.valStart >= 0 && this.buf[this.valStart] !== '"') this.commit(end)
  }

  private commit(end: number): void {
    try {
      this.fields[this.key!] = JSON.parse(this.buf.slice(this.valStart, end))
    } catch {
      // malformed value: leave the field unset so validation fails
    }
    this.key = null
    this.valStart = -1
  }
}
