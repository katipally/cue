import { describe, expect, it, vi } from 'vitest'
import { chunkText, DocTooLargeError, inferKind, parseDoc } from './playbook'

const file = (name: string, body: string) => new File([body], name)

function tinyPdf(text: string): string {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${`BT /F1 12 Tf 10 50 Td (${text}) Tj ET`.length} >>\nstream\nBT /F1 12 Tf 10 50 Td (${text}) Tj ET\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets = objs.map((o, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  return out + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
}

describe('chunkText', () => {
  it('returns nothing for blank input', () => {
    expect(chunkText('  \n\n ')).toEqual([])
  })

  it('merges short paragraphs up to the target and keeps paragraph breaks', () => {
    const chunks = chunkText('One.\n\nTwo.\n\nThree.', 400)
    expect(chunks).toEqual(['One.\n\nTwo.\n\nThree.'])
  })

  it('starts a new chunk at a paragraph boundary when the next one would overflow', () => {
    const a = 'a'.repeat(250)
    const b = 'b'.repeat(250)
    expect(chunkText(`${a}\n\n${b}`)).toEqual([a, b])
  })

  it('splits an oversized paragraph on sentence boundaries', () => {
    const sentence = 'This is a sentence of moderate length that ends cleanly.'
    const chunks = chunkText(Array(20).fill(sentence).join(' '))
    expect(chunks.length).toBeGreaterThan(1)
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(400)
      expect(c.endsWith('.')).toBe(true)
    }
    expect(chunks.join(' ')).toBe(Array(20).fill(sentence).join(' '))
  })

  it('hard-splits a single huge token run without losing text', () => {
    const chunks = chunkText('x'.repeat(1000))
    expect(chunks.every((c) => c.length <= 400)).toBe(true)
    expect(chunks.join('')).toBe('x'.repeat(1000))
  })

  it('hard-splits long unpunctuated text at spaces', () => {
    const words = Array(300).fill('word').join(' ')
    const chunks = chunkText(words)
    expect(chunks.every((c) => c.length <= 400 && !c.startsWith(' ') && !c.endsWith(' '))).toBe(true)
    expect(chunks.join(' ')).toBe(words)
  })

  it('handles very large input in linear time', () => {
    const t = performance.now()
    expect(chunkText(Array(20000).fill('Sentence number one. Another sentence here.').join('\n\n')).length).toBeGreaterThan(100)
    expect(performance.now() - t).toBeLessThan(1000)
  })
})

describe('inferKind', () => {
  it.each([
    ['battlecard-flexport.md', 'battlecard'],
    ['Pricing 2026.pdf', 'pricing'],
    ['case-study-acme.txt', 'case_study'],
    ['product-overview.md', 'product'],
    ['Acme Battlecard.pdf', 'battlecard'],
    ['Q3 PRICING sheet.txt', 'pricing'],
    ['2026 Case Study - Acme.pdf', 'case_study'],
    ['our-product.md', 'product'],
    ['notes.md', 'other'],
  ])('%s -> %s', (name, kind) => expect(inferKind(name)).toBe(kind))
})

describe('parseDoc limits', () => {
  it('rejects oversized files before reading them', async () => {
    const f = file('big.md', 'x'.repeat(100))
    const text = vi.spyOn(f, 'text')
    const err = await parseDoc(f, { maxBytes: 50 }).catch((e) => e)
    expect(err).toBeInstanceOf(DocTooLargeError)
    expect(err).toMatchObject({ reason: 'bytes', limit: 50 })
    expect(text).not.toHaveBeenCalled()
  })

  it('rejects pdfs with too many pages', async () => {
    const err = await parseDoc(file('a.pdf', tinyPdf('Acme')), { maxPages: 0 }).catch((e) => e)
    expect(err).toMatchObject({ name: 'DocTooLargeError', reason: 'pages', limit: 0 })
  })
})

describe('parseDoc', () => {
  it('parses markdown with ids, kind, and size', async () => {
    const doc = await parseDoc(file('battlecard-flexport.md', '# Flexport\n\nThey are pricey.\n\nWe integrate with SAP.'))
    expect(doc).toMatchObject({ name: 'battlecard-flexport.md', kind: 'battlecard' })
    expect(doc.size).toBeGreaterThan(0)
    expect(doc.chunks[0]!.id).toBe(`${doc.id}:0`)
    expect(doc.chunks[0]!.text).toContain('SAP')
  })

  it('parses txt', async () => {
    expect((await parseDoc(file('pricing.txt', 'Starter $10'))).kind).toBe('pricing')
  })

  it('rejects docx with a clear message', async () => {
    await expect(parseDoc(file('deck.docx', 'x'))).rejects.toThrow(/\.docx is not supported/)
  })

  it('rejects unknown types and empty files', async () => {
    await expect(parseDoc(file('a.xyz', 'x'))).rejects.toThrow(/Unsupported file type \.xyz/)
    await expect(parseDoc(file('empty.md', '  '))).rejects.toThrow(/no readable text/)
  })

  it('extracts text from a pdf', async () => {
    const doc = await parseDoc(file('case-acme.pdf', tinyPdf('Acme cut dispatch time by 30 percent')))
    expect(doc.kind).toBe('case_study')
    expect(doc.chunks.map((c) => c.text).join(' ')).toContain('Acme cut dispatch time by 30 percent')
  })
})
