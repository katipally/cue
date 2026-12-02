import { describe, expect, it } from 'vitest'
import { buildIndex, tokenize } from '../cue/retrieval'
import { samplePlaybook } from '../fixtures'

describe('tokenize', () => {
  it('lowercases, drops stopwords, and stems lightly', () => {
    expect(tokenize('The Integrations are running; prices rose')).toEqual(['integration', 'runn', 'pric', 'ros'])
  })
  it('collapses plural and singular to one term', () => {
    expect(tokenize('vehicles')).toEqual(tokenize('vehicle'))
    expect(tokenize('policies')).toEqual(tokenize('policy'))
  })
})

describe('BM25 index', () => {
  const index = buildIndex(samplePlaybook)

  it('ranks the SAP connector chunk first for an SAP question', () => {
    const [top] = index.search('does it integrate with SAP ECC?', 3)
    expect(top!.doc).toBe('product.md')
    expect(top!.text).toMatch(/certified SAP connector/)
  })
  it('ranks pricing chunks for a plan price question', () => {
    const hits = index.search('how much is the Scale plan per vehicle per month', 3)
    expect(hits[0]!.doc).toBe('pricing.md')
    expect(hits.every((h, i) => i === 0 || hits[i - 1]!.score >= h.score)).toBe(true)
  })
  it('ranks the battlecard for competitor mentions', () => {
    expect(index.search('Flexport demoed last month', 1)[0]!.doc).toBe('battlecard-flexport.md')
  })
  it('respects k and returns nothing for unmatched or empty queries', () => {
    expect(index.search('sap integration pricing pilot', 2)).toHaveLength(2)
    expect(index.search('zzzzqqq', 3)).toEqual([])
    expect(index.search('', 3)).toEqual([])
  })
  it('looks chunks up by id and survives an empty playbook', () => {
    expect(index.chunk('pricing-1')?.doc).toBe('pricing.md')
    expect(buildIndex([]).search('anything', 3)).toEqual([])
  })
  it('prefers the rarer term via idf', () => {
    const idx = buildIndex([
      { id: 'd', name: 'd.md', kind: 'other', size: 0, chunks: [{ id: 'a', text: 'pilot pilot pilot' }, { id: 'b', text: 'pilot zebra' }, { id: 'c', text: 'pilot pilot' }] },
    ])
    expect(idx.search('zebra pilot', 1)[0]!.chunkId).toBe('b')
  })
})
