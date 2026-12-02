import { describe, expect, it } from 'vitest'
import type { PlaybookDoc } from '@cue/shared'
import { cleanKeyterms, knowledgeKeyterms } from './keyterms'

const doc = (id: string, texts: string[], kind: PlaybookDoc['kind'] = 'product'): PlaybookDoc => ({
  id,
  name: id,
  kind,
  size: 0,
  chunks: texts.map((text, i) => ({ id: `${id}:${i}`, text })),
})

describe('cleanKeyterms', () => {
  it('drops commas, blanks, short and repeated terms, and caps the list', () => {
    expect(cleanKeyterms(['Acme, Inc', ' ', 'x', 'acme inc', 'Gong'])).toEqual(['Acme Inc', 'Gong'])
    expect(cleanKeyterms(['aa', 'bb', 'cc'], 2)).toEqual(['aa', 'bb'])
  })
})

describe('knowledgeKeyterms', () => {
  it('puts competitors first, then distinctive tokens by frequency', () => {
    const docs = [doc('p', ['CueFlow syncs with HubSpot. CueFlow is SOC2 ready, SOC2 audited. Plain Words stay out.'])]
    expect(knowledgeKeyterms({ docs, competitors: ['Gong', 'Clari'] })).toEqual(['Gong', 'Clari', 'CueFlow', 'SOC2', 'HubSpot'])
  })

  it('is empty without documents or competitors', () => {
    expect(knowledgeKeyterms({ docs: [], competitors: [] })).toEqual([])
  })
})
