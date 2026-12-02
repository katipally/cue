import type { TranscriptSegment } from "@cue/shared"
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ChatScroller } from "./chat-scroller"
import { Composer } from "./composer"
import { MessageList } from "./message-list"

const seg = (id: string, speaker: "rep" | "prospect", text: string, over: Partial<TranscriptSegment> = {}): TranscriptSegment => ({
  id,
  speaker,
  text,
  isFinal: true,
  tStart: 65_000,
  tEnd: 66_000,
  seq: Number(id.replace(/\D/g, "")) || 0,
  ...over,
})

const row = (text: string) => screen.getByText(text).closest("li") as HTMLElement

describe("MessageList", () => {
  it("puts the rep on the right and the other side on the left", () => {
    render(<MessageList segments={[seg("s1", "rep", "Hello"), seg("s2", "prospect", "Hi there")]} otherName="Buyer" />)
    expect(row("Hello").dataset.speaker).toBe("rep")
    expect(row("Hello").className).toContain("justify-end")
    expect(row("Hi there").dataset.speaker).toBe("prospect")
    expect(row("Hi there").className).toContain("justify-start")
  })

  it("labels each message for screen readers and stamps its call time", () => {
    render(<MessageList segments={[seg("s1", "prospect", "Hi there")]} otherName="Buyer" />)
    expect(row("Hi there").textContent).toContain("Buyer: ")
    expect(row("Hi there").textContent).toContain("1:05")
  })

  it("shows the avatar once per run of messages", () => {
    const { container } = render(<MessageList segments={[seg("s1", "prospect", "One"), seg("s2", "prospect", "Two"), seg("s3", "rep", "Three")]} otherName="Buyer" bot />)
    expect(container.querySelectorAll(".ds-orb")).toHaveLength(1)
  })

  it("renders an unfinished line as a ghost and solidifies it when final", () => {
    const { rerender } = render(<MessageList segments={[seg("s1", "rep", "I was thinking", { isFinal: false })]} otherName="Buyer" />)
    expect(row("I was thinking").dataset.ghost).toBe("true")
    rerender(<MessageList segments={[seg("s1", "rep", "I was thinking about pricing")]} otherName="Buyer" />)
    expect(row("I was thinking about pricing").dataset.ghost).toBe("false")
  })

  it("ends an interrupted message with an ellipsis", () => {
    render(<MessageList segments={[seg("s1", "prospect", "Well, the thing is", { interrupted: true }), seg("s2", "prospect", "Complete.")]} otherName="Buyer" />)
    expect(screen.getByText("Well, the thing is").textContent).toMatch(/Well, the thing is…$/)
    expect(screen.getByText("Complete.").textContent).not.toContain("…")
  })

  it("shows the typing indicator only while typing, after the last message", () => {
    const { rerender } = render(<MessageList segments={[seg("s1", "rep", "Hello")]} otherName="Buyer" bot typing />)
    expect(screen.getByRole("status", { name: "Buyer is typing" })).toBeTruthy()
    rerender(<MessageList segments={[seg("s1", "rep", "Hello")]} otherName="Buyer" bot />)
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("keeps a bubble's DOM node when other messages change", () => {
    const first = seg("s1", "prospect", "Stable")
    const { rerender } = render(<MessageList segments={[first]} otherName="Buyer" />)
    const before = row("Stable")
    rerender(<MessageList segments={[first, seg("s2", "rep", "More")]} otherName="Buyer" />)
    expect(row("Stable")).toBe(before)
  })
})

function scrollModel(el: HTMLElement, { scrollHeight = 1000, clientHeight = 200 } = {}) {
  let top = 0
  Object.defineProperties(el, {
    scrollHeight: { configurable: true, get: () => scrollHeight },
    clientHeight: { configurable: true, get: () => clientHeight },
    scrollTop: { configurable: true, get: () => top, set: (v: number) => (top = v) },
  })
  return { get top() { return top }, set top(v: number) { top = v } }
}

describe("ChatScroller", () => {
  const empty = <p>Nothing yet</p>
  const base = [seg("s1", "prospect", "First")]

  it("shows the empty state until something is said", () => {
    render(<ChatScroller label="Conversation" segments={[]} otherName="Buyer" empty={empty} />)
    expect(screen.getByText("Nothing yet")).toBeTruthy()
  })

  it("follows new messages, then pauses when the reader scrolls up and offers a New messages pill", async () => {
    const { rerender } = render(<ChatScroller label="Conversation" segments={base} otherName="Buyer" empty={empty} />)
    const log = screen.getByRole("log", { name: "Conversation" })
    const scroll = scrollModel(log)

    rerender(<ChatScroller label="Conversation" segments={[...base, seg("s2", "rep", "Second")]} otherName="Buyer" empty={empty} />)
    expect(scroll.top).toBe(1000)
    expect(screen.queryByRole("button", { name: /New messages/ })).toBeNull()

    scroll.top = 100
    fireEvent.scroll(log)
    expect(screen.queryByRole("button", { name: /New messages/ })).toBeNull()

    rerender(<ChatScroller label="Conversation" segments={[...base, seg("s2", "rep", "Second"), seg("s3", "prospect", "Third")]} otherName="Buyer" empty={empty} />)
    expect(scroll.top).toBe(100)
    const pill = screen.getByRole("button", { name: /New messages/ })

    await userEvent.click(pill)
    expect(scroll.top).toBe(1000)
    expect(screen.queryByRole("button", { name: /New messages/ })).toBeNull()
  })

  it("mounts only the newest messages and loads earlier ones on request", async () => {
    const many = Array.from({ length: 130 }, (_, i) => seg(`s${i}`, i % 2 ? "rep" : "prospect", `line ${i}`))
    render(<ChatScroller label="Conversation" segments={many} otherName="Buyer" empty={empty} />)
    expect(screen.getAllByRole("listitem")).toHaveLength(100)
    expect(screen.queryByText("line 0")).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Show earlier messages" }))
    expect(screen.getAllByRole("listitem")).toHaveLength(130)
    expect(screen.queryByRole("button", { name: "Show earlier messages" })).toBeNull()
  })

  it("announces the latest finished message, not partials", () => {
    render(<ChatScroller label="Conversation" segments={[seg("s1", "prospect", "Done"), seg("s2", "rep", "Mid-sen", { isFinal: false })]} otherName="Buyer" empty={empty} />)
    expect(document.querySelector("[aria-live=polite]")?.textContent).toBe("Buyer: Done")
  })
})

describe("Composer", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
  })
  const props = { status: "listening" as const, getLevel: () => 0, onSend: () => {} }

  it("sends typed text on Enter and clears the box", async () => {
    const onSend = vi.fn()
    render(<Composer {...props} onSend={onSend} />)
    const box = screen.getByLabelText("Type instead")
    expect(screen.getByRole("button", { name: "Send" })).toHaveProperty("disabled", true)
    await userEvent.type(box, "Can you send pricing?{Enter}")
    expect(onSend).toHaveBeenCalledWith("Can you send pricing?")
    expect((box as HTMLInputElement).value).toBe("")
  })

  it("does not send blank text", async () => {
    const onSend = vi.fn()
    render(<Composer {...props} onSend={onSend} />)
    await userEvent.type(screen.getByLabelText("Type instead"), "   {Enter}")
    expect(onSend).not.toHaveBeenCalled()
  })

  it("reports the mic state", () => {
    const { rerender } = render(<Composer {...props} />)
    expect(screen.getByRole("status").textContent).toBe("Listening…")
    rerender(<Composer {...props} status="muted" />)
    expect(screen.getByRole("status").textContent).toBe("Muted")
    rerender(<Composer {...props} status="speaking" />)
    expect(screen.getByRole("status").textContent).toBe("Speaking")
  })
})
