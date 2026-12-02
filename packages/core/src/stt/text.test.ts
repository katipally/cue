import { describe, expect, it } from 'vitest'
import { applyKeyterms, cleanTranscript, isJunk, isRepeatLoop, isTooDense } from './text'

describe('isJunk', () => {
  it.each(['', ' ', 'a', 'You', 'you.', 'Thank you.', 'Thanks for watching!', 'Please subscribe'])('drops %j', (t) => expect(isJunk(t)).toBe(true))
  it.each(['okay', 'yeah', 'no', 'thank you for the demo', 'you are right'])('keeps %j', (t) => expect(isJunk(t)).toBe(false))
  it.each(['Like and subscribe.', 'See you in the next video!', 'Bye.', 'Thank you so much for watching.'])('drops the Whisper hallucination %j', (t) => expect(isJunk(t)).toBe(true))
  it('drops a decoding loop', () => expect(isJunk('I want to go. I want to go. I want to go. I want to go.')).toBe(true))
})

describe('isRepeatLoop', () => {
  it.each(['the the the the the', 'I am sure. I am sure. I am sure. I am sure.', 'we can we can we can we can we can'])('flags %j', (t) => expect(isRepeatLoop(t)).toBe(true))
  it.each(['no no', 'yes yes yes', 'we need the budget approved before the end of the quarter', 'one two three four five six seven eight'])('keeps %j', (t) => expect(isRepeatLoop(t)).toBe(false))
})

describe('isTooDense', () => {
  it('flags more words than the audio can hold', () => {
    expect(isTooDense('one two three four five six seven eight nine ten', 800)).toBe(true)
    expect(isTooDense('what does it cost for ten seats', 2500)).toBe(false)
    expect(isTooDense('yes', 100)).toBe(false)
  })
})

describe('cleanTranscript', () => {
  it('removes sound tags and fillers', () => {
    expect(cleanTranscript('um so [BLANK_AUDIO] we uh need (coughs) a plan')).toBe('So we need a plan')
    expect(cleanTranscript('Um, so what is it')).toBe('So what is it')
  })

  it('does not eat words that merely start like a filler', () => {
    expect(cleanTranscript('the umbrella and the error')).toBe('The umbrella and the error')
  })

  it('capitalizes the pronoun and the first letter', () => {
    expect(cleanTranscript("i think i'll send it, and i'm sure")).toBe("I think I'll send it, and I'm sure")
  })

  it('ends a final with a full stop or a question mark, and leaves partials open', () => {
    expect(cleanTranscript('we can start monday', [], true)).toBe('We can start monday.')
    expect(cleanTranscript('how much does it cost', [], true)).toBe('How much does it cost?')
    expect(cleanTranscript('how much does it cost the way you priced the whole bundle across every single region', [], true)).toMatch(/\.$/)
    expect(cleanTranscript('Already done.', [], true)).toBe('Already done.')
    expect(cleanTranscript('we can start monday')).toBe('We can start monday')
  })

  it('is empty when nothing is left', () => {
    expect(cleanTranscript(' [music] um ')).toBe('')
  })
})

describe('applyKeyterms', () => {
  const terms = ['Salesforce', 'HubSpot', 'GSAP', 'Gong']

  it('joins words heard apart', () => {
    expect(applyKeyterms('we use sales force and hub spot daily', terms)).toBe('we use Salesforce and HubSpot daily')
  })

  it('keeps punctuation after the term', () => {
    expect(applyKeyterms('is it sales force, or not', terms)).toBe('is it Salesforce, or not')
  })

  it('fixes case only where the term makes it safe', () => {
    expect(applyKeyterms('hubspot and gsap and gong', terms)).toBe('HubSpot and GSAP and gong')
  })

  it('leaves text alone without terms', () => {
    expect(applyKeyterms('sales force', [])).toBe('sales force')
  })
})
