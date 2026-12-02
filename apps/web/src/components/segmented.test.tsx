import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it } from "vitest"
import { Segmented } from "./segmented"

const OPTIONS = [
  { value: "a", label: "One" },
  { value: "b", label: "Two" },
  { value: "c", label: "Three" },
] as const

function Harness({ onChange }: { onChange?: (v: string) => void }) {
  const [value, setValue] = useState<"a" | "b" | "c">("a")
  return (
    <Segmented
      label="Mode"
      value={value}
      options={OPTIONS}
      onChange={(v) => {
        setValue(v)
        onChange?.(v)
      }}
    />
  )
}

describe("Segmented", () => {
  it("exposes a named radio group with the current value checked", () => {
    render(<Harness />)
    expect(screen.getByRole("radiogroup", { name: "Mode" })).toBeTruthy()
    expect((screen.getByRole("radio", { name: "One" }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole("radio", { name: "Two" }) as HTMLInputElement).checked).toBe(false)
  })

  it("moves the selection with the arrow keys and reports it", async () => {
    const seen: string[] = []
    const user = userEvent.setup()
    render(<Harness onChange={(v) => seen.push(v)} />)
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "One" }))
    await user.keyboard("{ArrowRight}")
    expect((screen.getByRole("radio", { name: "Two" }) as HTMLInputElement).checked).toBe(true)
    await user.keyboard("{ArrowRight}{ArrowLeft}")
    expect(seen).toEqual(["b", "c", "b"])
  })

  it("selects on click", async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByText("Three"))
    expect((screen.getByRole("radio", { name: "Three" }) as HTMLInputElement).checked).toBe(true)
  })
})
