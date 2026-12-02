export interface SseEvent { event?: string; data: string }

/** O(total bytes): each byte is scanned once for the blank-line delimiter. */
export async function* sseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      buf += decoder.decode(value, { stream: !done })
      const blocks = buf.split(/\r\n\r\n|\n\n|\r\r/)
      buf = done ? '' : blocks.pop()!
      for (const block of blocks) {
        const ev = parseBlock(block)
        if (ev) yield ev
      }
      if (done) return
    }
  } finally {
    reader.cancel().catch(() => {})
  }
}

function parseBlock(block: string): SseEvent | undefined {
  let event: string | undefined
  const data: string[] = []
  for (const line of block.split(/\r\n|\n|\r/)) {
    if (!line || line.startsWith(':')) continue
    const i = line.indexOf(':')
    const field = i < 0 ? line : line.slice(0, i)
    const val = i < 0 ? '' : line.slice(i + 1).replace(/^ /, '')
    if (field === 'event') event = val
    else if (field === 'data') data.push(val)
  }
  return data.length ? { event, data: data.join('\n') } : undefined
}
