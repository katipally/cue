import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { createDevServices } from "@/lib/dev-services"
import { ServicesProvider } from "@/lib/services"
import { SettingsView } from "./settings-view"

const query = vi.hoisted(() => ({ value: "tab=playbook" }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams(query.value) }))

const show = (services = createDevServices({ speed: 0 })) =>
  render(
    <ServicesProvider services={services}>
      <SettingsView />
    </ServicesProvider>,
  )

describe("SettingsView", () => {
  it("has no Playbook tab: knowledge lives in bots", () => {
    show()
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Voice models", "Audio", "AI connection", "Privacy", "Appearance"])
    expect(screen.getByRole("tab", { name: "Voice models" }).getAttribute("aria-selected")).toBe("true")
  })

  it("opens the AI connection from ?tab=ai and offers Back only once connected", async () => {
    query.value = "tab=ai&from=%2Flive%3Fmode%3Dpractice"
    const services = createDevServices({ speed: 0 })
    show(services)
    expect(screen.getByRole("tab", { name: "AI connection" }).getAttribute("aria-selected")).toBe("true")
    expect(await screen.findByText("Not connected")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Back" })).toBeNull()
  })

  it("sends Back to where the person came from, and only to a path in this app", async () => {
    query.value = "tab=ai&from=%2Flive%3Fmode%3Dpractice"
    const services = createDevServices({ speed: 0 })
    await services.store.setApiKey("anthropic", "k")
    const first = show(services)
    expect((await screen.findByRole("link", { name: "Back" })).getAttribute("href")).toBe("/live?mode=practice")
    first.unmount()
    query.value = "tab=ai&from=%2F%2Fevil.test"
    show(services)
    expect((await screen.findByRole("link", { name: "Back" })).getAttribute("href")).toBe("/")
  })
})
