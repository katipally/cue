import { ToastProvider, TooltipProvider } from "@cue/ui"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { createDevServices } from "@/lib/dev-services"
import { type Services, ServicesProvider } from "@/lib/services"
import { ModelsCard } from "./models-card"

const show = (services: Services) =>
  render(
    <ServicesProvider services={services}>
      <ToastProvider>
        <TooltipProvider>
          <ModelsCard />
        </TooltipProvider>
      </ToastProvider>
    </ServicesProvider>,
  )

describe("ModelsCard removal", () => {
  it("shows each model's size on the device and removes one after confirming", async () => {
    show(createDevServices({ speed: 0 }))
    expect(await screen.findByText("Installed (24 MB)")).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: "Remove Voice" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText(/frees 16 MB/)).toBeTruthy()
    expect(within(dialog).getByText(/downloaded again/)).toBeTruthy()
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }))
    expect(await screen.findByText("Not installed")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Remove Voice" })).toBeNull()
    expect(screen.getByRole("button", { name: "Install voice models" })).toBeTruthy()
  })

  it("removes everything and offers the download again", async () => {
    show(createDevServices({ speed: 0 }))
    await userEvent.click(await screen.findByRole("button", { name: "Remove all models" }))
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove" }))
    expect(await screen.findByRole("button", { name: "Install voice models" })).toBeTruthy()
    expect(screen.getAllByText("Not installed")).toHaveLength(5)
    expect(screen.queryByRole("button", { name: "Remove all models" })).toBeNull()
  })

  it("keeps Remove focusable but inert during a call, and says why", async () => {
    show({ ...createDevServices({ speed: 0 }), modelsInUse: true })
    const remove = await screen.findByRole("button", { name: "Remove Voice" })
    expect(remove.getAttribute("aria-disabled")).toBe("true")
    await userEvent.click(remove)
    expect(screen.queryByRole("dialog")).toBeNull()
    await userEvent.hover(remove)
    expect(await screen.findByText("End the call first")).toBeTruthy()
  })
})
