import { describe, expect, it } from 'vitest'
import type { PlaybookDoc, TranscriptSegment } from '@cue/shared'
import { buildTriggerConfig, detectTriggers, isQuestion, priority, type DetectState, type Trigger } from '../cue/triggers'
import { samplePlaybook } from '../fixtures'

const cfg = buildTriggerConfig(samplePlaybook, ['Descartes'])
const state: DetectState = { uncovered: [], finalCount: 0, processAfter: 20 }
const mk = (text: string, speaker: 'rep' | 'prospect' = 'prospect', isFinal = true): TranscriptSegment => ({ id: 's', seq: 1, speaker, text, isFinal, tStart: 0, tEnd: 1 })
const detect = (text: string, speaker: 'rep' | 'prospect' = 'prospect', st = state) => detectTriggers(mk(text, speaker), cfg, st)
const of = (ts: Trigger[], type: string) => ts.find((t) => t.type === type)

describe('objection detector', () => {
  it.each(['Nineteen per truck is too expensive for us', 'Our budget is tight this year', "Honestly we can't afford that right now", 'The price seems steep'])(
    'strong price pushback: %s',
    (text) => expect(of(detect(text), 'objection')!.score).toBeGreaterThanOrEqual(0.9),
  )
  it.each(["I'm not sure it fits", 'We already use another tool', 'It looks too complex for my team', "I don't see the value"])('soft objection: %s', (text) =>
    expect(of(detect(text), 'objection')!.score).toBeGreaterThanOrEqual(0.8),
  )
  it('treats a plain price question as a question, not pushback', () => {
    const ts = detect('What does it cost per vehicle?')
    expect(of(ts, 'objection')).toBeUndefined()
    expect(of(ts, 'question')).toBeDefined()
  })
  it('flags a bare price mention weakly', () => expect(of(detect('We should talk about pricing at some point'), 'objection')!.score).toBe(0.5))
  it('ignores rep speech', () => expect(of(detect('That is too expensive', 'rep'), 'objection')).toBeUndefined())
})

describe('competitor detector', () => {
  it('finds names from battlecard docs and the configured list', () => {
    expect(of(detect('Flexport demoed last month'), 'competitor')).toMatchObject({ score: 0.95, detail: 'Flexport' })
    expect(of(detect('We also saw Descartes'), 'competitor')).toBeDefined()
  })
  it('scores rep mentions lower and still reports them', () => expect(of(detect('How do you compare to Flexport', 'rep'), 'competitor')!.score).toBe(0.7))
  it('uses generic vendor language when no name matches', () => expect(of(detect('We are evaluating other vendors'), 'competitor')!.score).toBe(0.6))
  it('does not fire on substrings', () => expect(of(detect('We love flexports of every kind'), 'competitor')).toBeUndefined())
  it('derives names from messy battlecard titles', () => {
    const docs: PlaybookDoc[] = [{ id: 'b', name: 'Battlecard vs Project44.pdf', kind: 'battlecard', size: 0, chunks: [] }]
    expect(buildTriggerConfig(docs).competitorRe!.test('we use project44 today')).toBe(true)
  })
  it('ignores years and stopwords in battlecard titles', () => {
    const docs: PlaybookDoc[] = [{ id: 'b', name: 'Battlecard 2024 vs the Flexport.pdf', kind: 'battlecard', size: 0, chunks: [] }]
    const re = buildTriggerConfig(docs).competitorRe!
    expect(re.test('we use flexport')).toBe(true)
    expect(re.test('budget for 2024 and the team')).toBe(false)
  })
})

describe('question detector', () => {
  it('scores by form', () => {
    expect(isQuestion('Does it integrate with SAP?')).toBe(0.9)
    expect(isQuestion('how long does rollout take')).toBe(0.75)
    expect(isQuestion('I was wondering whether you support SSO')).toBe(0.7)
    expect(isQuestion('We run two depots')).toBe(0)
    expect(isQuestion('Right?')).toBe(0)
  })
  it('only cues prospect questions', () => {
    expect(of(detect('When can we start?'), 'question')).toBeDefined()
    expect(of(detect('When can we start?', 'rep'), 'question')).toBeUndefined()
  })
  it('handles a leading filler word', () => expect(isQuestion('So how does billing work')).toBe(0.75))
})

describe('buying signal detector', () => {
  it.each(['What are the next steps?', 'We want to go live in Q2', 'Can we start a pilot?', 'Send me the contract'])('strong: %s', (text) =>
    expect(of(detect(text), 'signal')!.score).toBe(0.9),
  )
  it.each(['Our deadline is end of quarter', 'We would need a proposal'])('moderate: %s', (text) => expect(of(detect(text), 'signal')!.score).toBe(0.7))
  it('ignores rep speech and neutral text', () => {
    expect(of(detect('next steps are a pilot', 'rep'), 'signal')).toBeUndefined()
    expect(detect('We run two depots with fourteen dispatchers')).toEqual([])
  })
})

describe('product detector', () => {
  it('uses base terms and acronyms from product docs', () => {
    expect(of(detect('We rely on SSO and Okta'), 'product')).toBeDefined()
    expect(of(detect('Our ERP is SAP'), 'product')!.detail).toBeDefined()
    expect(of(detect('Do you have a webhook API?'), 'product')!.score).toBe(0.95)
  })
  it('ignores shouted stopwords and one-off caps in product docs, keeps digits and repeats', () => {
    const doc: PlaybookDoc = {
      id: 'p', name: 'product.md', kind: 'product', size: 1,
      chunks: [{ id: 'p-1', text: 'THE platform. NOTE: ACME is new. WIDGET ships. WIDGET scales. S/4HANA works. SOC2 holds.' }],
    }
    const c = buildTriggerConfig([doc])
    const hit = (text: string) => c.productRe.test(text)
    expect(hit('Is the rollout soon?')).toBe(false)
    expect(hit('We have a note about acme')).toBe(false)
    expect(hit('Does the widget scale?')).toBe(true)
    expect(hit('We run s/4hana')).toBe(true)
    expect(hit('Need soc2')).toBe(true)
  })
  it('boosts a product question above a bare mention', () => {
    const asked = of(detect('Does it integrate with SAP?'), 'product')!
    const bare = of(detect('We use SAP today'), 'product')!
    expect(priority(asked)).toBeGreaterThan(priority(bare))
  })
})

describe('process detector', () => {
  it('fires on a final segment once the call is long enough and a gap remains', () => {
    const late = { uncovered: ['economic_buyer', 'champion'], finalCount: 20, processAfter: 20 }
    expect(of(detect('Okay thanks', 'rep', late), 'process')).toMatchObject({ detail: 'economic_buyer' })
    expect(of(detect('Okay thanks', 'rep', { ...late, finalCount: 19 }), 'process')).toBeUndefined()
    expect(of(detect('Okay thanks', 'rep', { ...late, uncovered: [] }), 'process')).toBeUndefined()
    expect(of(detectTriggers(mk('Okay thanks', 'rep', false), cfg, late), 'process')).toBeUndefined()
  })
})

describe('priority and speed', () => {
  it('orders objections above questions at equal confidence', () => {
    const o = of(detect('Our budget is tight'), 'objection')!
    const q = of(detect('When can we meet?'), 'question')!
    expect(priority(o)).toBeGreaterThan(priority(q))
  })
  it('runs well under 5 ms on a long segment', () => {
    const long = 'We run trucks and dispatchers and depots. '.repeat(200)
    detect(long)
    // The median shrugs off the few runs a busy CI machine stalls.
    const runs = Array.from({ length: 21 }, () => {
      const t0 = performance.now()
      detect(long)
      return performance.now() - t0
    }).sort((a, b) => a - b)
    expect(runs[10]).toBeLessThan(5)
  })
})
