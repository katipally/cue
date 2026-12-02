import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { DEBRIEFED_CALL } from "./__fixtures__/debriefed-call"
import { Moments } from "./moments"

describe("Moments transcript view", () => {
  it("shows every line as a read-only bubble, rep and prospect on opposite sides", async () => {
    render(<Moments record={DEBRIEFED_CALL} />)
    await userEvent.click(screen.getByRole("radio", { name: "Transcript" }))
    const items = screen.getAllByRole("listitem")
    expect(items).toHaveLength(DEBRIEFED_CALL.segments.length)
    expect(items.some((li) => li.className.includes("justify-end"))).toBe(DEBRIEFED_CALL.segments.some((s) => s.speaker === "rep"))
    expect(screen.queryByLabelText("Type instead")).toBeNull()
  })
})
