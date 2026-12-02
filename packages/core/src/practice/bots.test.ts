import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { samplePlaybook } from '../fixtures'
import type { Bot } from '@cue/shared'
import { PHONON_VOICES } from '../tts/voices'
import { BUILT_IN_BOTS } from './bots'
import { createPracticeProspect, type ProspectUtterance } from './prospect'
import type { LlmClient, LlmRequest } from '../types'

function fakeLlm(reply = 'Okay.') {
  const requests: LlmRequest[] = []
  const llm: LlmClient = {
    warm: async () => {},
    async *stream(req) {
      requests.push(req)
      yield reply
    },
  }
  return { llm, requests }
}

const withDocs = (b: Bot): Bot => ({ ...b, docs: samplePlaybook })
const coaches = BUILT_IN_BOTS.filter((b) => b.role === 'coach').map(withDocs)
const [coach] = [coaches[0]!]
const buyer = withDocs(BUILT_IN_BOTS.find((b) => b.role === 'buyer')!)
const collect = (p: ReturnType<typeof createPracticeProspect>) => {
  const out: ProspectUtterance[] = []
  p.onUtterance((u) => out.push(u))
  return out
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('prompts', () => {
  it('coach: instructions, initiative rules and the document list are in the system prompt', async () => {
    const { llm, requests } = fakeLlm()
    const p = createPracticeProspect({ llm, bot: coach })
    p.hear('Hi.')
    await vi.advanceTimersByTimeAsync(2000)
    const { system } = requests[0]!
    expect(system).toContain('Theo')
    expect(system).toMatch(/SPIN/)
    expect(system).toMatch(/take the initiative/)
    expect(system).toMatch(/one question at a time/)
    expect(system).toMatch(/teach one concept.*check understanding.*drill.*feedback at once.*one specific thing that worked.*one thing to change.*better example phrasing/)
    expect(system).toMatch(/two sentence recap/)
    expect(system).toMatch(/not in the documents/)
    expect(system).toMatch(/pricing\.md \(pricing\).*battlecard-flexport\.md \(battlecard\)/)
    expect(system).not.toMatch(/Never reveal that you are an AI/)
  })

  it('coach: the rep\'s turn carries the best matching chunks, and the system prompt stays cacheable', async () => {
    const { llm, requests } = fakeLlm()
    const p = createPracticeProspect({ llm, bot: coach })
    p.hear('How much does the Scale plan cost per vehicle?')
    await vi.advanceTimersByTimeAsync(2000)
    const last = requests[0]!.messages.at(-1)!.content
    expect(last).toContain('How much does the Scale plan cost')
    expect(last).toMatch(/\[pricing\.md\].*\$19 per vehicle/s)
    expect(requests[0]!.cacheSystem).toBe(true)
    expect(requests[0]!.system).not.toContain('$19')
  })

  it('coach says nothing matched when nothing does; a bot without docs never adds excerpts', async () => {
    const { llm, requests } = fakeLlm()
    const p = createPracticeProspect({ llm, bot: coach })
    p.hear('Zzyzx quux.')
    await vi.advanceTimersByTimeAsync(2000)
    expect(requests[0]!.messages.at(-1)!.content).toMatch(/No excerpt matched/)

    const bare = createPracticeProspect({ llm, bot: { ...coach, docs: [] } })
    bare.hear('How much does the Scale plan cost?')
    await vi.advanceTimersByTimeAsync(2000)
    expect(requests[1]!.messages.at(-1)!.content).toBe('How much does the Scale plan cost?')
    expect(requests[1]!.system).not.toMatch(/Documents you know/)
  })

  it('three coaches teach with distinct names, voices and styles, none sharing a voice with a buyer', async () => {
    expect(coaches).toHaveLength(3)
    expect(new Set(coaches.map((c) => c.name)).size).toBe(3)
    expect(new Set(coaches.map((c) => c.voice)).size).toBe(3)
    const buyerVoices = BUILT_IN_BOTS.filter((b) => b.role === 'buyer').map((b) => b.voice)
    for (const c of coaches) {
      expect(buyerVoices).not.toContain(c.voice)
      expect(PHONON_VOICES.map((v) => v.name)).toContain(c.voice)
      expect(c.description.length).toBeGreaterThan(0)
    }
    const styles = [/SPIN/, /LAER/, /mutual action plans/]
    const systems: string[] = []
    for (const [i, c] of coaches.entries()) {
      const { llm, requests } = fakeLlm()
      const p = createPracticeProspect({ llm, bot: c })
      p.hear('Hi.')
      await vi.advanceTimersByTimeAsync(2000)
      systems.push(requests[0]!.system)
      expect(requests[0]!.system).toMatch(styles[i]!)
      expect(requests[0]!.system).toContain(c.name)
    }
    expect(systems[0]).not.toMatch(/LAER/)
  })

  it('buyer: stays in character with buyer rules and no coaching rules', async () => {
    const { llm, requests } = fakeLlm()
    const p = createPracticeProspect({ llm, bot: buyer })
    p.hear('Hi Dana, what does Waypoint cost?')
    await vi.advanceTimersByTimeAsync(2000)
    const { system, maxTokens, messages } = requests[0]!
    expect(system).toContain('Dana')
    expect(system).toMatch(/Never reveal that you are an AI/)
    expect(system).not.toMatch(/take the initiative/)
    expect(maxTokens).toBe(120)
    expect(messages.at(-1)!.content).toMatch(/react to it as a buyer/i)
  })
})

describe('opening', () => {
  it('the coach speaks first: asks what deal the rep is preparing for', async () => {
    const { llm, requests } = fakeLlm('Hi! Which deal are we prepping?')
    const p = createPracticeProspect({ llm, bot: coach })
    const out = collect(p)
    p.open()
    await vi.advanceTimersByTimeAsync(1500)
    expect(requests[0]!.messages).toHaveLength(1)
    expect(requests[0]!.messages[0]!.content).toMatch(/introduce yourself as Theo.*mini lesson is.*diagnostic question/)
    expect(out.at(-1)).toMatchObject({ text: 'Hi! Which deal are we prepping?', isFinal: true })
  })

  it('a bot\'s own opening replaces the role default', async () => {
    const { llm, requests } = fakeLlm()
    const p = createPracticeProspect({ llm, bot: { ...coach, opening: 'Say hello, then ask about pricing.' } })
    p.open()
    await vi.advanceTimersByTimeAsync(1500)
    expect(requests[0]!.messages[0]!.content).toBe('Say hello, then ask about pricing.')
  })

  it('a buyer only greets', async () => {
    const { llm, requests } = fakeLlm()
    const p = createPracticeProspect({ llm, bot: buyer })
    p.open()
    await vi.advanceTimersByTimeAsync(1500)
    expect(requests[0]!.messages[0]!.content).not.toMatch(/diagnostic question/)
  })
})

describe('silence nudge', () => {
  async function started(reply: string, bot = coach) {
    const f = fakeLlm(reply)
    const p = createPracticeProspect({ llm: f.llm, bot })
    const out = collect(p)
    p.open()
    await vi.advanceTimersByTimeAsync(1500)
    return { ...f, p, out }
  }

  it('after an unanswered question the coach nudges about 8 s later, helps more the second time, and stops after two', async () => {
    const { requests, out, p } = await started('Which deal are we prepping?')
    expect(requests).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(6000)
    expect(requests).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(3000)
    expect(requests).toHaveLength(2)
    expect(requests[1]!.messages.at(-1)!.content).toMatch(/quiet for a few seconds.*small hint/)
    await vi.advanceTimersByTimeAsync(9000)
    expect(requests).toHaveLength(3)
    expect(requests[2]!.messages.at(-1)!.content).toMatch(/still quiet.*first few words/)
    expect(out.filter((u) => u.isFinal)).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(requests).toHaveLength(3)
    p.dispose()
  })

  it('the rep answering cancels it, and a later question gets its own nudge', async () => {
    const { requests, p } = await started('Which deal are we prepping?')
    await vi.advanceTimersByTimeAsync(5000)
    p.hear('A renewal with Acme.')
    await vi.advanceTimersByTimeAsync(2000)
    expect(requests).toHaveLength(2)
    expect(requests[1]!.messages.at(-1)!.content).toMatch(/^A renewal with Acme\./)
    await vi.advanceTimersByTimeAsync(6000)
    expect(requests).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(4000)
    expect(requests).toHaveLength(3)
    expect(requests[2]!.messages.at(-1)!.content).toMatch(/small hint/)
    p.dispose()
  })

  it('never nudges when the coach did not ask a question, or for a buyer', async () => {
    const statement = await started('Great, let us start.')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(statement.requests).toHaveLength(1)

    const asked = await started('Why does price worry you?', buyer)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(asked.requests).toHaveLength(1)
  })

  it('dispose clears the timer', async () => {
    const { p } = await started('Which deal?')
    p.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('the rep speaking over the nudge keeps the history clean: no synthetic prompt left behind', async () => {
    const { requests, p } = await started('Which deal?')
    await vi.advanceTimersByTimeAsync(8100)
    p.hear('Sorry, thinking. A renewal.')
    await vi.advanceTimersByTimeAsync(3000)
    const last = requests.at(-1)!.messages
    expect(last.map((m) => m.role)).toEqual(expect.arrayContaining(['user']))
    expect(last.at(-1)!.content).toMatch(/Sorry, thinking/)
    p.dispose()
  })
})
