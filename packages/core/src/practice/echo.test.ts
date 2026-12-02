import { describe, expect, it } from 'vitest'
import { createEchoFilter } from './echo'

describe('echo filter', () => {
  const bot = 'Sounds simple, right? Walk me through the rollout plan.'

  it('flags rep text that repeats the bot, ignoring case and punctuation', () => {
    const f = createEchoFilter()
    f.spoke('a', bot, 1000)
    expect(f.isEcho('sounds simple right walk me through', 1500)).toBe(true)
  })

  it('flags an echo that finishes transcribing shortly after the bot stops', () => {
    const f = createEchoFilter()
    f.spoke('a', bot, 1000)
    expect(f.isEcho('Sounds simple, right?', 1700)).toBe(true)
    expect(f.isEcho('Sounds simple, right?', 1900)).toBe(false)
  })

  it('keeps real words, partial overlap and one-word replies', () => {
    const f = createEchoFilter()
    f.spoke('a', bot, 1000)
    expect(f.isEcho('Hold on, what about the pricing plan?', 1200)).toBe(false)
    expect(f.isEcho('right', 1200)).toBe(false)
  })

  it('forgets bot speech older than 15 s and follows an utterance as it grows', () => {
    const f = createEchoFilter()
    f.spoke('a', 'Sounds simple', 0)
    f.spoke('a', bot, 500)
    expect(f.isEcho('walk me through the rollout', 900)).toBe(true)
    f.spoke('b', 'Something else entirely here', 20_000)
    expect(f.isEcho('walk me through the rollout', 20_100)).toBe(false)
  })

  it('never drops the rep before the bot has spoken', () => {
    const echo = createEchoFilter()
    expect(echo.isEcho('what deal are you preparing for today', 0)).toBe(false)
    echo.spoke('p1', 'hi what deal are you preparing for', 1000)
    expect(echo.isEcho('what deal are you preparing for', 20_000)).toBe(false)
  })
})
