import { AuthError, RateLimitError } from "@cue/core"
import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { StrictMode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { createDevServices } from "@/lib/dev-services"
import { NoKeyError, ServicesProvider } from "@/lib/services"
import { DEBRIEFED_CALL } from "./__fixtures__/debriefed-call"
import { PostContent } from "./post-content"

let query = "id=call-1"
const push = vi.fn()
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(query), useRouter: () => ({ push }) }))

const setup = (calls = [DEBRIEFED_CALL], strict = false) => {
  const services = createDevServices({ calls, speed: 0 })
  const tree = (
    <ServicesProvider services={services}>
      <PostContent />
    </ServicesProvider>
  )
  render(strict ? <StrictMode>{tree}</StrictMode> : tree)
  return services
}

const { summary, followUp, crm, ...undebriefed } = DEBRIEFED_CALL
const debrief = { summary: summary!, followUp: followUp!, crm: crm!, meddpicc: {} }
/** Ended a minute ago, so the page writes the debrief on arrival. */
const fresh = (call: typeof undebriefed): typeof undebriefed => ({ ...call, startedAt: Date.now() - 120_000, endedAt: Date.now() - 60_000 })

beforeEach(() => {
  query = "id=call-1"
  push.mockReset()
})

describe("PostContent", () => {
  it("shows the title, a friendly meta row and the key numbers", async () => {
    setup()
    expect(await screen.findByRole("heading", { level: 1, name: "Acme Logistics, discovery" })).toBeTruthy()
    expect(screen.getByText(/Nov 30/).textContent).toMatch(/Nov 30, .*\d:\d\d.*32 min.*Practice/)
    const numbers = screen.getByRole("region", { name: "Key numbers" })
    for (const label of ["Duration", "Your talk share", "Questions asked", "Reply latency (p50)"]) expect(within(numbers).getByText(label)).toBeTruthy()
    expect(numbers.textContent).toContain("1 of 3")
    expect(numbers.textContent).toContain("38%")
  })

  it("names a call saved with the old date title after its bot", async () => {
    setup([{ ...DEBRIEFED_CALL, title: "Practice 12/1/2026, 8:02:03 PM", botId: "coach-ray", botRole: "coach" }])
    expect(await screen.findByRole("heading", { level: 1, name: "Objection drills with Ray" })).toBeTruthy()
  })

  it("persists a ticked next step", async () => {
    const user = userEvent.setup()
    const { store } = setup()
    await user.click(await screen.findByRole("checkbox", { name: /Send the SAP connector overview/ }))
    expect((await store.getCall("call-1"))?.summary?.nextSteps[0]?.done).toBe(true)
  })

  it("persists a CRM accept toggle, defaulting to accepted", async () => {
    const user = userEvent.setup()
    const { store } = setup()
    expect((await screen.findByRole("switch", { name: "Accept Stage" })).getAttribute("aria-checked")).toBe("true")
    await user.click(screen.getByRole("switch", { name: "Accept Stage" }))
    expect((await store.getCall("call-1"))?.crm?.fields[0]?.accepted).toBe(false)
  })

  it("shows the sales debrief sections with MEDDPICC evidence", async () => {
    setup()
    for (const name of ["MEDDPICC coverage", "Follow-up email", "CRM changes"]) expect(await screen.findByRole("region", { name })).toBeTruthy()
    expect(within(screen.getByRole("region", { name: "MEDDPICC coverage" })).getByText("Flexport demo last month")).toBeTruthy()
    expect(screen.getByRole("tab", { name: "Moments" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Practice again" })).toBeTruthy()
  })

  it("lets a live call start a follow-up and reports cue latency", async () => {
    setup([{ ...DEBRIEFED_CALL, mode: "live" }])
    expect((await screen.findByRole("link", { name: "Start follow-up call" })).getAttribute("href")).toBe("/live?mode=live")
    expect(screen.getByText("Cue latency (p50)")).toBeTruthy()
  })

  describe("generating", () => {
    it("writes the debrief by itself for a call that just ended, once, and saves it", async () => {
      const services = setup([fresh(undebriefed)])
      const generate = vi.spyOn(services, "generateDebrief").mockResolvedValue(debrief)
      expect(await screen.findByText(/Acme plans dispatch/)).toBeTruthy()
      expect(generate).toHaveBeenCalledOnce()
      expect((await services.store.getCall("call-1"))?.summary?.overview).toBe(summary!.overview)
    })

    it("shows a progress state while it writes", async () => {
      let finish!: (d: typeof debrief) => void
      const services = createDevServices({ calls: [fresh(undebriefed)], speed: 0 })
      vi.spyOn(services, "generateDebrief").mockReturnValue(new Promise((r) => (finish = r)))
      render(
        <ServicesProvider services={services}>
          <PostContent />
        </ServicesProvider>,
      )
      expect(await screen.findByRole("status", { name: "Writing your debrief…" })).toBeTruthy()
      await act(async () => finish(debrief))
      expect(await screen.findByText(/Acme plans dispatch/)).toBeTruthy()
      expect(screen.queryByRole("status", { name: "Writing your debrief…" })).toBeNull()
    })

    it("lets only one request through when React remounts the page", async () => {
      const signals: AbortSignal[] = []
      const services = createDevServices({ calls: [fresh(undebriefed)], speed: 0 })
      vi.spyOn(services, "generateDebrief").mockImplementation(async (_call, signal) => {
        signals.push(signal!)
        await new Promise((r) => setTimeout(r, 5))
        return debrief
      })
      render(
        <StrictMode>
          <ServicesProvider services={services}>
            <PostContent />
          </ServicesProvider>
        </StrictMode>,
      )
      expect(await screen.findByText(/Acme plans dispatch/)).toBeTruthy()
      expect(signals.filter((s) => !s.aborted)).toHaveLength(1)
    })

    it("leaves an older call for the user to start", async () => {
      const services = setup([undebriefed])
      const generate = vi.spyOn(services, "generateDebrief").mockResolvedValue(debrief)
      expect(await screen.findByRole("button", { name: "Generate debrief" })).toBeTruthy()
      expect(generate).not.toHaveBeenCalled()
    })

    it("does not write a debrief for a call where nothing was said", async () => {
      const services = setup([{ ...fresh(undebriefed), segments: [] }])
      const generate = vi.spyOn(services, "generateDebrief").mockResolvedValue(debrief)
      expect(await screen.findByText("Nothing was said in this call")).toBeTruthy()
      expect(generate).not.toHaveBeenCalled()
    })

    it("generates a missing debrief on request and shows it", async () => {
      const user = userEvent.setup()
      const services = setup([undebriefed])
      const generate = vi.spyOn(services, "generateDebrief").mockResolvedValue(debrief)
      await user.click(await screen.findByRole("button", { name: "Generate debrief" }))
      expect(await screen.findByText(/Acme plans dispatch/)).toBeTruthy()
      expect(generate).toHaveBeenCalledOnce()
    })

    it("regenerates from the menu", async () => {
      const user = userEvent.setup()
      const services = setup()
      const generate = vi.spyOn(services, "generateDebrief").mockResolvedValue({ ...debrief, summary: { ...summary!, overview: "A fresh overview." } })
      await user.click(await screen.findByRole("button", { name: "More actions" }))
      await user.click(await screen.findByRole("menuitem", { name: "Regenerate debrief" }))
      expect(await screen.findByText("A fresh overview.")).toBeTruthy()
      expect(generate).toHaveBeenCalledOnce()
    })

    it("keeps coverage the call already showed when the debrief reports a gap", async () => {
      const services = setup([fresh(undebriefed)])
      vi.spyOn(services, "generateDebrief").mockResolvedValue({ ...debrief, meddpicc: { identify_pain: { covered: false }, budget: { covered: true, evidence: "Q2 budget" } } })
      await screen.findByText(/Acme plans dispatch/)
      const { meddpicc } = (await services.store.getCall("call-1"))!
      expect(meddpicc.identify_pain?.covered).toBe(true)
      expect(meddpicc.budget?.covered).toBe(true)
    })

    it.each([
      ["no key saved", new NoKeyError("anthropic"), /no model key/, true],
      ["a rejected key", new AuthError("401"), /key was not accepted/, true],
      ["a rate limit", new RateLimitError("429"), /rate limiting/, false],
      ["another failure", new Error("boom"), /Something went wrong/, false],
    ])("explains %s and offers a retry", async (_name, error, message, settings) => {
      const user = userEvent.setup()
      const services = setup([fresh(undebriefed)])
      const generate = vi.spyOn(services, "generateDebrief").mockRejectedValueOnce(error).mockResolvedValue(debrief)
      const alert = await screen.findByRole("alert")
      expect(alert.textContent).toMatch(message)
      expect(!!within(alert).queryByRole("link", { name: "Open settings" })).toBe(settings)
      if (settings) expect(within(alert).getByRole("link", { name: "Open settings" }).getAttribute("href")).toBe("/settings?tab=ai&from=%2Fpost%3Fid%3Dcall-1")
      await user.click(within(alert).getByRole("button", { name: "Try again" }))
      expect(await screen.findByText(/Acme plans dispatch/)).toBeTruthy()
      expect(generate).toHaveBeenCalledTimes(2)
    })

    it("does not start over after a failure", async () => {
      const services = setup([fresh(undebriefed)])
      const generate = vi.spyOn(services, "generateDebrief").mockRejectedValue(new Error("boom"))
      await screen.findByRole("alert")
      await act(() => new Promise((r) => setTimeout(r, 20)))
      expect(generate).toHaveBeenCalledOnce()
    })
  })

  it("deletes the call from the header menu and goes back to History", async () => {
    const user = userEvent.setup()
    const { store } = setup()
    await user.click(await screen.findByRole("button", { name: "More actions" }))
    await user.click(await screen.findByRole("menuitem", { name: "Delete call" }))
    await user.click(await screen.findByRole("button", { name: "Delete" }))
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/history"))
    expect(await store.getCall("call-1")).toBeNull()
  })

  it("says so when the call is not on this device", async () => {
    query = "id=nope"
    setup()
    expect(await screen.findByText("That call is not on this device")).toBeTruthy()
  })

  it("asks for a call when there is no id", async () => {
    query = ""
    setup()
    expect(await screen.findByText("Pick a call to review")).toBeTruthy()
  })

  describe("coach calls", () => {
    const learning = {
      skills: ["Open-ended questions", "Pain discovery"],
      drills: [
        { skill: "Open-ended questions", score: 4, reason: "Asked how dispatch runs today." },
        { skill: "Pain discovery", score: 2, reason: "Skipped the cost of a late load." },
      ],
      bestMoment: { quote: "Walk me through how dispatch runs today." },
      improvements: [{ point: "Quantify the pain", example: "What does one late load cost you?" }],
      nextLesson: "Handling a price objection",
    }
    const { followUp: _f, crm: _c, ...base } = DEBRIEFED_CALL
    const coachCall = { ...base, botId: "cue-coach", botRole: "coach" as const, learning }

    it("shows the score, drills, quote, fixes and next lesson beside the key numbers", async () => {
      setup([coachCall])
      const overall = await screen.findByRole("region", { name: "Overall" })
      expect(within(overall).getByText("3.0")).toBeTruthy()
      expect(overall.textContent).toContain("2 drills run")
      expect(overall.textContent).toContain("Strongest on Open-ended questions, most room in Pain discovery")
      expect(screen.getByText("Pain discovery", { selector: "span.font-medium" })).toBeTruthy()
      expect(screen.getByLabelText("2 out of 5")).toBeTruthy()
      expect(screen.getByText("Walk me through how dispatch runs today.")).toBeTruthy()
      expect(screen.getByText("What does one late load cost you?")).toBeTruthy()
      expect(screen.getByRole("link", { name: "Start next lesson" }).getAttribute("href")).toBe("/live?mode=practice&bot=cue-coach")
      expect(screen.getByRole("link", { name: "Practice again" }).getAttribute("href")).toBe("/live?mode=practice&bot=cue-coach")
      expect(screen.getByRole("region", { name: "Key numbers" })).toBeTruthy()
      expect(screen.queryByText("Cues used")).toBeNull()
      expect(screen.queryByRole("tab", { name: "Moments" })).toBeNull()
      expect(screen.getByRole("tab", { name: "Transcript" })).toBeTruthy()
    })

    it("writes the report by itself, naming the coach while it works", async () => {
      let finish!: (d: { summary: typeof summary; meddpicc: object; learning: typeof learning }) => void
      const { learning: _l, ...bare } = coachCall
      const services = createDevServices({ calls: [fresh(bare)], speed: 0 })
      vi.spyOn(services, "generateDebrief").mockReturnValue(new Promise((r) => (finish = r as typeof finish)))
      render(
        <ServicesProvider services={services}>
          <PostContent />
        </ServicesProvider>,
      )
      expect(await screen.findByRole("status", { name: "Theo is writing your report…" })).toBeTruthy()
      await act(async () => finish({ summary: DEBRIEFED_CALL.summary, meddpicc: {}, learning }))
      expect(await screen.findByRole("link", { name: "Start next lesson" })).toBeTruthy()
      expect((await services.store.getCall("call-1"))?.learning?.nextLesson).toBe("Handling a price objection")
    })

    it("offers to generate the report for an older call", async () => {
      const user = userEvent.setup()
      const { learning: _l, ...bare } = coachCall
      const services = setup([bare])
      const generate = vi.spyOn(services, "generateDebrief").mockResolvedValue({ summary: DEBRIEFED_CALL.summary!, meddpicc: {}, learning })
      await user.click(await screen.findByRole("button", { name: "Generate report" }))
      expect(await screen.findByRole("link", { name: "Start next lesson" })).toBeTruthy()
      expect(generate).toHaveBeenCalledOnce()
    })

    it("leaves buyer calls on the sales debrief", async () => {
      setup([{ ...DEBRIEFED_CALL, botRole: "buyer" }])
      expect(await screen.findByRole("region", { name: "CRM changes" })).toBeTruthy()
      expect(screen.queryByRole("tab", { name: "Learning report" })).toBeNull()
    })
  })
})
