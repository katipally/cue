import { describe, expect, it } from 'vitest'
import { saidCue } from './cue-match'

const SAY = "Happy to keep it tight, Dana, before I walk through the plan, what's the biggest challenge on your side"

describe('saidCue', () => {
  it.each([
    ['the exact line', SAY],
    ['a word or two dropped', "Happy to keep it tight Dana what's the biggest challenge on your side"],
    ['speech-to-text slips', 'Happy to keep it tight Dana before I walk threw the plan whats the biggest challenges on your side'],
    ['different casing and punctuation', "HAPPY TO KEEP IT TIGHT. DANA - before i walk through the plan, what's the biggest challenge on your side?"],
  ])('matches %s', (_, said) => expect(saidCue(said, SAY)).toBe(true))

  it.each([
    ['unrelated speech', 'Thanks for making time today, how is your week going'],
    ['one shared word', 'The plan is on my desk'],
    ['silence', ''],
  ])('rejects %s', (_, said) => expect(saidCue(said, SAY)).toBe(false))

  it('never matches a line with no content words', () => {
    expect(saidCue('it is what it is', 'it is what it is')).toBe(false)
  })

  it('accepts a one-word line only when that word is said', () => {
    expect(saidCue('Pricing', 'Pricing')).toBe(true)
    expect(saidCue('Timing', 'Pricing')).toBe(false)
  })
})
