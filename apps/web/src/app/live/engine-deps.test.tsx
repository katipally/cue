import { LIVE_COPILOT } from "@cue/core"
import type { PlaybookDoc } from "@cue/shared"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { createDevServices } from "@/lib/dev-services"
import { ServicesProvider } from "@/lib/services"
import { useEngineDeps } from "./engine-deps"

const allInstalled = { callReady: true, installed: { stt: true, tts: true, turn: true } }

const { createCueEngine, createPracticeProspect } = vi.hoisted(() => ({ createCueEngine: vi.fn(() => ({})), createPracticeProspect: vi.fn(() => ({ onError: () => {} })) }))
vi.mock("@cue/core", async (importOriginal) => ({ ...(await importOriginal<typeof import("@cue/core")>()), createCueEngine, createPracticeProspect }))

const doc: PlaybookDoc = { id: "d", name: "pricing.md", kind: "pricing", size: 3, chunks: [{ id: "d:0", text: "Cueflow costs 20 dollars." }] }

describe("useEngineDeps knowledge", () => {
  it("configures a live call from the live copilot: its docs, competitors and methodology", async () => {
    const services = createDevServices({ speed: 0, bots: [{ ...LIVE_COPILOT, docs: [doc], competitors: ["Gong"], methodology: "bant" }] })
    const loadStt = vi.spyOn(services, "loadStt")
    const wrapper = ({ children }: { children: ReactNode }) => <ServicesProvider services={services}>{children}</ServicesProvider>
    const { result } = renderHook(() => useEngineDeps("live", null, allInstalled), { wrapper })
    await waitFor(() => expect(result.current.stage).toBe("ready"))
    await waitFor(() => expect(result.current.bot?.id).toBe(LIVE_COPILOT.id))

    expect(loadStt).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ docs: [doc], competitors: ["Gong"] }))
    let deps: ReturnType<typeof result.current.build> | undefined
    act(() => {
      deps = result.current.build()
    })
    expect(deps?.methodology).toBe("bant")
    expect(deps?.bot).toEqual({ id: LIVE_COPILOT.id, role: "copilot" })
    expect(createCueEngine).toHaveBeenCalledWith(expect.objectContaining({ playbook: [doc], competitors: ["Gong"], methodology: "bant" }))
  })
})

describe("useEngineDeps removed models", () => {
  const run = async (installed: { stt: boolean; tts: boolean; turn: boolean }) => {
    const services = createDevServices({ speed: 0 })
    const loadTts = vi.spyOn(services, "loadTts")
    const wrapper = ({ children }: { children: ReactNode }) => <ServicesProvider services={services}>{children}</ServicesProvider>
    const { result } = renderHook(() => useEngineDeps("practice", null, { callReady: true, installed }), { wrapper })
    await waitFor(() => expect(result.current.stage).toBe("ready"))
    await waitFor(() => expect(result.current.bot).toBeTruthy())
    act(() => void result.current.build())
    return { loadTts, result }
  }

  it("does not load the voice or the turn model once they are removed", async () => {
    createPracticeProspect.mockClear()
    const { loadTts, result } = await run({ stt: true, tts: false, turn: false })
    expect(loadTts).not.toHaveBeenCalled()
    expect(result.current.notice).toMatch(/text only/)
    expect(createPracticeProspect).toHaveBeenCalledWith(expect.objectContaining({ tts: undefined, turnModel: null }))
  })

  it("loads them while they are installed", async () => {
    createPracticeProspect.mockClear()
    const { loadTts } = await run({ stt: true, tts: true, turn: true })
    expect(loadTts).toHaveBeenCalled()
    expect(createPracticeProspect).toHaveBeenCalledWith(expect.objectContaining({ turnModel: undefined }))
  })
})
