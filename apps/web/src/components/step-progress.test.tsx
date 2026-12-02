import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { StepProgress } from "./step-progress"

describe("StepProgress", () => {
  it("reports the step to assistive tech", () => {
    render(<StepProgress step={2} total={4} />)
    const bar = screen.getByRole("progressbar", { name: "Setup progress" })
    expect(bar.getAttribute("aria-valuenow")).toBe("2")
    expect(bar.getAttribute("aria-valuemax")).toBe("4")
    expect(bar.getAttribute("aria-valuetext")).toBe("Step 2 of 4")
  })

  it("fills one segment per completed step", () => {
    render(<StepProgress step={3} total={4} />)
    const segments = screen.getByRole("progressbar").children
    expect(segments).toHaveLength(4)
    expect([...segments].filter((s) => s.hasAttribute("data-done"))).toHaveLength(3)
  })
})
