import type { PlaybookDoc } from '@cue/shared'

const TARGET = 400
const DEFAULT_MAX_BYTES = 20 * 1024 * 1024
const DEFAULT_MAX_PAGES = 200

export interface ParseDocOptions { maxBytes?: number; maxPages?: number }

/** `limit` is bytes for reason 'bytes' and pages for reason 'pages'. */
export class DocTooLargeError extends Error {
  constructor(readonly reason: 'bytes' | 'pages', readonly limit: number, name: string) {
    super(`${name} is over the ${reason === 'bytes' ? `${Math.round(limit / 1024 / 1024)} MB size` : `${limit} page`} limit.`)
    this.name = 'DocTooLargeError'
  }
}

const KIND_BY_NAME: [RegExp, PlaybookDoc['kind']][] = [
  [/battle[-_ ]?card/, 'battlecard'],
  [/pricing/, 'pricing'],
  [/\bcases?\b|case[-_ ]?stud/, 'case_study'],
  [/product/, 'product'],
]

export function inferKind(filename: string): PlaybookDoc['kind'] {
  const name = filename.toLowerCase()
  return KIND_BY_NAME.find(([re]) => re.test(name))?.[1] ?? 'other'
}

function splitLong(s: string, target: number): string[] {
  const out: string[] = []
  while (s.length > target) {
    let cut = s.lastIndexOf(' ', target)
    if (cut <= 0) cut = target
    out.push(s.slice(0, cut))
    s = s.slice(cut).trimStart()
  }
  if (s) out.push(s)
  return out
}

/** Packs paragraphs, then sentences of oversized paragraphs, into chunks of at most `target` chars. O(n). */
export function chunkText(text: string, target = TARGET): string[] {
  const units: { text: string; sep: string }[] = []
  for (const para of text.split(/\n\s*\n/).map((p) => p.replace(/[ \t]+/g, ' ').trim()).filter(Boolean)) {
    const pieces = para.length <= target ? [para] : para.split(/(?<=[.!?])\s+/).flatMap((s) => splitLong(s, target))
    for (const [i, p] of pieces.entries()) units.push({ text: p, sep: i === 0 ? '\n\n' : ' ' })
  }

  const chunks: string[] = []
  let cur = ''
  for (const u of units) {
    const joined = cur ? cur + u.sep + u.text : u.text
    if (cur && joined.length > target) {
      chunks.push(cur)
      cur = u.text
    } else cur = joined
  }
  if (cur) chunks.push(cur)
  return chunks
}

async function pdfText(file: File, maxPages: number): Promise<string> {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  GlobalWorkerOptions.workerSrc ||= new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString()
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const pdf = await task.promise
  try {
    if (pdf.numPages > maxPages) throw new DocTooLargeError('pages', maxPages, file.name)
    const pages: string[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent()
      pages.push(items.map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : ' ') : '')).join(''))
    }
    return pages.join('\n\n')
  } finally {
    await task.destroy()
  }
}

export async function parseDoc(file: File, { maxBytes = DEFAULT_MAX_BYTES, maxPages = DEFAULT_MAX_PAGES }: ParseDocOptions = {}): Promise<PlaybookDoc> {
  if (file.size > maxBytes) throw new DocTooLargeError('bytes', maxBytes, file.name)
  const ext = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1]
  let text: string
  if (ext === 'md' || ext === 'txt') text = await file.text()
  else if (ext === 'pdf') text = await pdfText(file, maxPages)
  else if (ext === 'docx') throw new Error('.docx is not supported yet. Export it as PDF, Markdown, or plain text.')
  else throw new Error(`Unsupported file type${ext ? ` .${ext}` : ''}. Use .md, .txt, or .pdf.`)

  const id = crypto.randomUUID()
  const chunks = chunkText(text).map((t, i) => ({ id: `${id}:${i}`, text: t }))
  if (!chunks.length) throw new Error(`${file.name} has no readable text.`)
  return { id, name: file.name, kind: inferKind(file.name), size: file.size, chunks }
}
