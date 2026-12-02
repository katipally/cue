import { describe, expect, it } from 'vitest'
import { PartialGate } from './partials'

describe('PartialGate', () => {
  it('shows a growing hypothesis at once', () => {
    const g = new PartialGate()
    expect(g.next('How')).toBe('How')
    expect(g.next('How much')).toBe('How much')
    expect(g.next('How much does it')).toBe('How much does it')
  })

  it('lets the last two words be revised at once', () => {
    const g = new PartialGate()
    g.next('what is the pricing')
    expect(g.next('what is the prison')).toBe('what is the prison')
    expect(g.next('what is a price')).toBe('what is a price')
  })

  it('holds a rewrite of earlier words until the next hypothesis agrees', () => {
    const g = new PartialGate()
    g.next('send me the quote for the team')
    expect(g.next('sand mean the quote for the team')).toBeNull()
    expect(g.next('sand mean the quote for the team')).toBe('sand mean the quote for the team')
  })

  it('holds a hypothesis that drops shown words', () => {
    const g = new PartialGate()
    g.next('one two three four five six')
    expect(g.next('one two')).toBeNull()
    expect(g.next('one two three four five six seven')).toBe('one two three four five six seven')
  })

  it('ignores case and punctuation when comparing', () => {
    const g = new PartialGate()
    g.next('Send me the quote for the team')
    expect(g.next('send me the quote, for the team.')).toBe('send me the quote, for the team.')
  })

  it('starts fresh after reset', () => {
    const g = new PartialGate()
    g.next('one two three four five six')
    g.reset()
    expect(g.next('seven')).toBe('seven')
  })
})
