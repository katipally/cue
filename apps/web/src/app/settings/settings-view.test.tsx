import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { createDevServices } from "@/lib/dev-services"
import { ServicesProvider } from "@/lib/services"
import { SettingsView } from "./settings-view"

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }), useSearchParams: () => new URLSearchParams("tab=playbook") }))

describe("SettingsView", () => {
  it("has no Playbook tab: knowledge lives in bots", () => {
    render(
      <ServicesProvider services={createDevServices({ speed: 0 })}>
        <SettingsView />
      </ServicesProvider>,
    )
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Speech", "Audio", "AI key", "Privacy", "Appearance"])
    expect(screen.getByRole("tab", { name: "Speech" }).getAttribute("aria-selected")).toBe("true")
  })
})
